'use strict';
const path = require('path');
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { jparse, sqlDate } = require('../utils/json');
const { notifyGuardians } = require('../utils/notify');

const { computeStreak, dayKey } = require('../utils/streak');
const UPLOAD_ROOT = path.join(__dirname, '..', 'uploads');
const LEARNER_SCOPE = `(
  l.audience = 'platform' OR
  (l.audience = 'class' AND l.class_subject_id IS NOT NULL AND ? IS NOT NULL AND EXISTS (
    SELECT 1 FROM class_subjects cs JOIN classes cl ON cl.id = cs.class_id
    JOIN learner_school_relationships r ON r.class_id = cl.id AND r.institution_id = cl.institution_id
    WHERE cs.id = l.class_subject_id AND r.learner_id = ? AND r.status = 'active'
  ))
)`;

async function findAccessibleLesson(slug, learnerId, columns) {
  const [[l]] = await pool.query(`SELECT ${columns} FROM lessons l WHERE l.slug = ? AND l.status = 'published' AND ${LEARNER_SCOPE}`, [slug, learnerId, learnerId]);
  if (!l) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  return l;
}

async function listLessons({ page, limit, subject, level }, learnerId) {
  const where = ["l.status = 'published'", LEARNER_SCOPE];
  const args = [learnerId, learnerId];
  if (subject) { where.push('s.slug = ?'); args.push(String(subject)); }
  if (level) { where.push('lv.code = ?'); args.push(String(level)); }
  const from = `FROM lessons l JOIN subjects s ON s.id = l.subject_id
    JOIN education_levels lv ON lv.id = l.education_level_id
    LEFT JOIN educational_classes c ON c.id = l.educational_class_id WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, args);
  const [rows] = await pool.query(
    `SELECT l.id, l.slug, l.title, l.description, l.topic, l.duration_minutes,
            s.name AS subject, lv.code AS level, c.name AS class_name ${from}
     ORDER BY l.published_at DESC, l.id DESC LIMIT ? OFFSET ?`, [...args, limit, (page - 1) * limit]);
  return { rows, meta: { page, limit, total } };
}

async function lessonBySlug(slug, learnerId = null) {
  const [[l]] = await pool.query(
    `SELECT l.id, l.slug, l.title, l.topic, l.description, l.objectives, l.introduction, l.summary, l.duration_minutes, l.version, l.audience,
            s.name AS subject, s.slug AS subject_slug, lv.code AS level, c.name AS class_name
     FROM lessons l JOIN subjects s ON s.id = l.subject_id JOIN education_levels lv ON lv.id = l.education_level_id
     LEFT JOIN educational_classes c ON c.id = l.educational_class_id WHERE l.slug = ? AND l.status = 'published' AND ${LEARNER_SCOPE}`, [slug, learnerId, learnerId]);
  if (!l) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  const [sections] = await pool.query('SELECT position, section_type, title, body FROM lesson_sections WHERE lesson_id = ? ORDER BY position', [l.id]);
  const [resources] = await pool.query('SELECT id, title, mime_type, size_bytes FROM learning_resources WHERE lesson_id = ?', [l.id]);
  const [[quiz]] = await pool.query("SELECT q.id, q.title, q.quiz_type, q.time_limit_seconds, q.pass_mark, q.max_attempts, (SELECT COUNT(*) FROM questions x WHERE x.quiz_id = q.id) AS question_count FROM quizzes q WHERE q.lesson_id = ? AND q.status = 'published' ORDER BY q.id LIMIT 1", [l.id]);
  return { ...l, objectives: jparse(l.objectives, []), sections, resources: resources.map((r) => ({ ...r, url: `/lessons/${encodeURIComponent(slug)}/resources/${r.id}` })), quiz: quiz || null };
}

async function lessonState(learnerId, slug) {
  const l = await findAccessibleLesson(slug, learnerId, 'l.id');
  const [[p]] = await pool.query('SELECT status, last_section_position, time_spent_seconds, completed_at FROM lesson_progress WHERE learner_id = ? AND lesson_id = ?', [learnerId, l.id]);
  const [b] = await pool.query('SELECT 1 FROM lesson_bookmarks WHERE learner_id = ? AND lesson_id = ?', [learnerId, l.id]);
  return { progress: p || null, bookmarked: b.length > 0 };
}

async function resourceFile(slug, resourceId, learnerId = null) {
  const [[resource]] = await pool.query(
    `SELECT r.file_path, r.mime_type FROM learning_resources r JOIN lessons l ON l.id = r.lesson_id
     WHERE l.slug = ? AND l.status = 'published' AND r.id = ? AND ${LEARNER_SCOPE}`,
    [slug, resourceId, learnerId, learnerId]);
  if (!resource) throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  return resource;
}

// Merge-safe progress update: time only ever adds, completion never reverts, position follows the newest client clock.
// A client_uuid makes the call idempotent so an offline queue can safely retry.
async function saveProgress(learnerId, userId, slug, d) {
  const l = await findAccessibleLesson(slug, learnerId, 'l.id, l.title');
  const now = Date.now(); const cu = d.client_updated_at ? Math.min(Date.parse(d.client_updated_at), now + 300000) : null;
  const cuSql = cu ? sqlDate(cu) : null;
  const r = await withTransaction(async (c) => {
    if (d.client_uuid) {
      try { await c.query("INSERT INTO offline_sync_records (user_id, client_uuid, kind, payload, status) VALUES (?,?,'lesson_progress',?, 'applied')", [userId, d.client_uuid, JSON.stringify({ slug, ...d })]); }
      catch (e) { if (e.code === 'ER_DUP_ENTRY') return { duplicate: true }; throw e; }
    }
    const [[prev]] = await c.query('SELECT status FROM lesson_progress WHERE learner_id = ? AND lesson_id = ?', [learnerId, l.id]);
    const firstCompletion = !!d.completed && prev?.status !== 'completed';
    const status = d.completed ? 'completed' : 'in_progress';
    await c.query(
      `INSERT INTO lesson_progress (learner_id, lesson_id, status, last_section_position, time_spent_seconds, completed_at, client_updated_at)
       VALUES (?,?,?,?,?, ${d.completed ? 'UTC_TIMESTAMP()' : 'NULL'}, ?)
       ON DUPLICATE KEY UPDATE
         time_spent_seconds = time_spent_seconds + VALUES(time_spent_seconds),
         last_section_position = IF(VALUES(client_updated_at) IS NOT NULL AND (client_updated_at IS NULL OR VALUES(client_updated_at) >= client_updated_at), VALUES(last_section_position), last_section_position),
         client_updated_at = GREATEST(COALESCE(client_updated_at, VALUES(client_updated_at)), COALESCE(VALUES(client_updated_at), client_updated_at)),
         status = IF(status = 'completed', 'completed', VALUES(status)),
         completed_at = COALESCE(completed_at, VALUES(completed_at))`,
      [learnerId, l.id, status, d.last_section_position, d.time_spent_delta, cuSql]);
    const [[p]] = await c.query('SELECT status, last_section_position, time_spent_seconds, completed_at FROM lesson_progress WHERE learner_id = ? AND lesson_id = ?', [learnerId, l.id]);
    return { duplicate: false, progress: p, firstCompletion };
  });
  if (r.firstCompletion) await notifyGuardians(learnerId, 'guardian.child_completed', '{name} completed a lesson', l.title, { lesson_id: l.id });
  delete r.firstCompletion; return r;
}

async function setBookmark(learnerId, slug, on) {
  const l = await findAccessibleLesson(slug, learnerId, 'l.id');
  if (on) await pool.query('INSERT IGNORE INTO lesson_bookmarks (learner_id, lesson_id) VALUES (?,?)', [learnerId, l.id]);
  else await pool.query('DELETE FROM lesson_bookmarks WHERE learner_id = ? AND lesson_id = ?', [learnerId, l.id]);
  return { bookmarked: on };
}
const bookmarks = async (learnerId) => (await pool.query(
  `SELECT l.slug, l.title, l.duration_minutes, s.name AS subject FROM lesson_bookmarks b JOIN lessons l ON l.id = b.lesson_id
   JOIN subjects s ON s.id = l.subject_id WHERE b.learner_id = ? AND l.status = 'published'
   AND (l.audience = 'platform' OR (l.audience = 'class' AND l.class_subject_id IS NOT NULL AND EXISTS (
     SELECT 1 FROM class_subjects cs JOIN classes cl ON cl.id = cs.class_id
     JOIN learner_school_relationships r ON r.class_id = cl.id AND r.institution_id = cl.institution_id
     WHERE cs.id = l.class_subject_id AND r.learner_id = b.learner_id AND r.status = 'active'
   ))) ORDER BY b.created_at DESC`, [learnerId]))[0];

async function profile(userId) {
  const [[r]] = await pool.query(
    `SELECT u.email, p.first_name, p.last_name, p.phone, p.state, p.country, p.date_of_birth, l.id AS learner_id, l.platform_id, l.is_minor,
            lv.code AS level, lv.name AS level_name, ec.code AS class_code, ec.name AS class_name, lp.bio, lp.interests, pr.daily_goal_minutes
     FROM users u JOIN user_profiles p ON p.user_id = u.id JOIN learners l ON l.user_id = u.id
     JOIN education_levels lv ON lv.id = l.education_level_id LEFT JOIN educational_classes ec ON ec.id = l.educational_class_id
     LEFT JOIN learner_profiles lp ON lp.learner_id = l.id LEFT JOIN learner_preferences pr ON pr.learner_id = l.id WHERE u.id = ?`, [userId]);
  if (!r) throw new ApiError(404, 'NOT_FOUND', 'Learner profile not found.');
  return { ...r, is_minor: !!r.is_minor, interests: jparse(r.interests, []) };
}
async function updateProfile(userId, learner, d) {
  await withTransaction(async (c) => {
    const up = {}; for (const k of ['first_name', 'last_name', 'phone', 'state', 'country']) if (d[k] !== undefined) up[k] = d[k];
    if (Object.keys(up).length) await c.query('UPDATE user_profiles SET ? WHERE user_id = ?', [up, userId]);
    if (d.class_code !== undefined) {
      let cid = null;
      if (d.class_code) { const [[x]] = await c.query('SELECT id FROM educational_classes WHERE code = ? AND education_level_id = ?', [d.class_code, learner.education_level_id]); if (!x) throw new ApiError(400, 'VALIDATION_FAILED', 'That class does not belong to your level.', { class_code: 'Not valid for your level.' }); cid = x.id; }
      await c.query('UPDATE learners SET educational_class_id = ? WHERE id = ?', [cid, learner.id]);
    }
    if (d.bio !== undefined) await c.query('UPDATE learner_profiles SET bio = ? WHERE learner_id = ?', [d.bio, learner.id]);
    if (d.interests !== undefined) await c.query('UPDATE learner_profiles SET interests = ? WHERE learner_id = ?', [JSON.stringify(d.interests), learner.id]);
    if (d.daily_goal_minutes !== undefined) await c.query('UPDATE learner_preferences SET daily_goal_minutes = ? WHERE learner_id = ?', [d.daily_goal_minutes, learner.id]);
  });
  return profile(userId);
}

// Every number here is computed from stored records.
async function dashboard(userId, learner) {
  const L = learner.id, lvl = learner.education_level_id;
  const [[avail]] = await pool.query(
    `SELECT COUNT(*) AS n FROM lessons l WHERE l.status = 'published' AND l.education_level_id = ?
     AND (l.audience = 'platform' OR (l.audience = 'class' AND l.class_subject_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM class_subjects cs JOIN classes cl ON cl.id = cs.class_id
       JOIN learner_school_relationships r ON r.class_id = cl.id AND r.institution_id = cl.institution_id
       WHERE cs.id = l.class_subject_id AND r.learner_id = ? AND r.status = 'active'
     )))`, [lvl, L]);
  const [[prog]] = await pool.query(
    `SELECT SUM(p.status = 'completed') AS completed, SUM(p.status = 'in_progress') AS started, COALESCE(SUM(p.time_spent_seconds),0) AS seconds
     FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.learner_id = ? AND l.status = 'published' AND ${LEARNER_SCOPE}`, [L, L, L]);
  const [[qz]] = await pool.query("SELECT COUNT(*) AS attempts, AVG(percentage) AS avg FROM quiz_attempts WHERE learner_id = ? AND status = 'submitted'", [L]);
  const [subjects] = await pool.query(
    `SELECT s.name AS subject, ROUND(AVG(a.percentage),1) AS average, COUNT(*) AS attempts FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
     JOIN lessons l ON l.id = q.lesson_id JOIN subjects s ON s.id = l.subject_id WHERE a.learner_id = ? AND a.status = 'submitted' GROUP BY s.id ORDER BY s.name`, [L]);
  const [cont] = await pool.query(
    `SELECT l.slug, l.title, l.duration_minutes, s.name AS subject, p.last_section_position FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
     JOIN subjects s ON s.id = l.subject_id WHERE p.learner_id = ? AND p.status = 'in_progress' AND l.status = 'published' AND ${LEARNER_SCOPE} ORDER BY p.updated_at DESC LIMIT 3`, [L, L, L]);
  const [rec] = await pool.query(
    `SELECT l.slug, l.title, l.duration_minutes, l.topic, s.name AS subject FROM lessons l JOIN subjects s ON s.id = l.subject_id
     WHERE l.status = 'published' AND l.education_level_id = ? AND l.id NOT IN (SELECT lesson_id FROM lesson_progress WHERE learner_id = ?)
       AND ${LEARNER_SCOPE}
     ORDER BY l.published_at DESC LIMIT 5`, [lvl, L, L, L]);
  const [pa] = await pool.query("SELECT l.title, p.status, p.updated_at AS at FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.learner_id = ? ORDER BY p.updated_at DESC LIMIT 6", [L]);
  const [qa] = await pool.query("SELECT COALESCE(l.title, q.title) AS title, a.percentage, a.passed, a.submitted_at AS at FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id LEFT JOIN lessons l ON l.id = q.lesson_id WHERE a.learner_id = ? AND a.status = 'submitted' ORDER BY a.submitted_at DESC LIMIT 6", [L]);
  const activity = [...pa.map((r) => ({ type: r.status === 'completed' ? 'lesson_completed' : 'lesson_started', title: r.title, at: r.at })),
    ...qa.map((r) => ({ type: 'quiz_attempt', title: r.title, percentage: Number(r.percentage), passed: !!r.passed, at: r.at }))].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8);
  const [days] = await pool.query(
    "SELECT updated_at AS t FROM lesson_progress WHERE learner_id = ? UNION SELECT submitted_at FROM quiz_attempts WHERE learner_id = ? AND submitted_at IS NOT NULL", [L, L]);
  const completed = Number(prog.completed || 0);
  return {
    stats: { available_lessons: avail.n, lessons_started: Number(prog.started || 0), lessons_completed: completed,
      progress_percent: avail.n ? Math.min(100, Math.round((completed / avail.n) * 100)) : 0, minutes_learned: Math.round(Number(prog.seconds) / 60),
      quiz_attempts: qz.attempts, quiz_average: qz.avg == null ? null : Math.round(Number(qz.avg) * 10) / 10, streak_days: computeStreak(days.map((r) => dayKey(r.t))) },
    subject_performance: subjects.map((s) => ({ ...s, average: Number(s.average) })), continue_learning: cont, recommended: rec, recent_activity: activity,
  };
}

module.exports = { lessonBySlug, listLessons, resourceFile, UPLOAD_ROOT, lessonState, saveProgress, setBookmark, bookmarks, profile, updateProfile, dashboard };
