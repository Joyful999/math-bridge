'use strict';
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { sqlDate } = require('../utils/json');
const { notify, notifyGuardians } = require('../utils/notify');
const { summarise } = require('../utils/report');

const accessLog = (c, actor, learnerId, instId, action, resource, meta) => c.query('INSERT INTO access_audit_logs (actor_user_id, learner_id, institution_id, action, resource, metadata) VALUES (?,?,?,?,?,?)', [actor, learnerId, instId, action, resource, meta ? JSON.stringify(meta) : null]);
const nf = () => new ApiError(404, 'NOT_FOUND', 'Not found.');

// The teacher must hold an active assignment for this class subject in an approved institution. Otherwise: "not found".
async function assignedTo(userId, csId, conn = pool) {
  const [[r]] = await conn.query(
    `SELECT cs.id AS class_subject_id, c.id AS class_id, c.name AS class_name, s.name AS subject, i.id AS institution_id
     FROM teacher_assignments ta JOIN institution_memberships m ON m.id = ta.membership_id AND m.status = 'active' AND m.member_role = 'teacher'
     JOIN institutions i ON i.id = m.institution_id AND i.status = 'approved'
     JOIN class_subjects cs ON cs.id = ta.class_subject_id JOIN classes c ON c.id = cs.class_id JOIN subjects s ON s.id = cs.subject_id
     WHERE ta.class_subject_id = ? AND m.user_id = ? LIMIT 1`, [csId, userId]);
  if (!r) throw nf(); return r;
}
async function assignmentFor(userId, id, conn = pool) {
  const [[a]] = await conn.query('SELECT * FROM assignments WHERE id = ?', [id]);
  if (!a) throw nf();
  return { a, ctx: await assignedTo(userId, a.class_subject_id, conn) };
}
const enrolled = async (conn, classId) => (await conn.query(
  `SELECT l.id AS learner_id, l.user_id, l.platform_id, CONCAT(p.first_name, ' ', p.last_name) AS name, r.id AS relationship_id
   FROM learner_school_relationships r JOIN learners l ON l.id = r.learner_id JOIN user_profiles p ON p.user_id = l.user_id
   WHERE r.class_id = ? AND r.status = 'active' ORDER BY p.last_name, p.first_name`, [classId]))[0];
async function notifyEnrolled(c, classId, a) {
  for (const l of await enrolled(c, classId)) await notify(c, l.user_id, 'assignment.new', `New assignment: ${a.title}`, `Due ${a.due_at}`, { assignment_id: a.id });
}

// ---- teacher ----
async function createAssignment(userId, d) {
  return withTransaction(async (c) => {
    const ctx = await assignedTo(userId, d.class_subject_id, c);
    if (d.quiz_id) {
      const [[q]] = await c.query('SELECT id, status FROM quizzes WHERE id = ? AND institution_id = ?', [d.quiz_id, ctx.institution_id]);
      if (!q) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown quiz.', { quiz_id: 'Unknown quiz.' });
      if (d.publish && q.status !== 'published') throw new ApiError(422, 'NOT_READY', 'Publish the quiz before assigning it.');
    }
    if (d.publish && Date.parse(d.due_at) <= Date.now()) throw new ApiError(400, 'VALIDATION_FAILED', 'Deadline must be in the future.', { due_at: 'Deadline must be in the future.' });
    const [r] = await c.query('INSERT INTO assignments (class_subject_id, created_by, quiz_id, title, instructions, due_at, max_score, status) VALUES (?,?,?,?,?,?,?,?)',
      [d.class_subject_id, userId, d.quiz_id || null, d.title, d.instructions || null, sqlDate(d.due_at), d.quiz_id ? 100 : d.max_score, d.publish ? 'published' : 'draft']);
    if (d.publish) await notifyEnrolled(c, ctx.class_id, { id: r.insertId, title: d.title, due_at: sqlDate(d.due_at) });
    return { id: r.insertId, status: d.publish ? 'published' : 'draft' };
  });
}
async function setStatus(userId, id, to) {
  return withTransaction(async (c) => {
    const { a, ctx } = await assignmentFor(userId, id, c);
    const ok = (to === 'published' && a.status === 'draft') || (to === 'closed' && a.status === 'published');
    if (!ok) throw new ApiError(409, 'INVALID_STATE', `Cannot change an assignment from ${a.status} to ${to}.`);
    if (to === 'published') {
      if (Date.parse(a.due_at.replace(' ', 'T') + 'Z') <= Date.now()) throw new ApiError(422, 'NOT_READY', 'The deadline has passed. Create a new assignment with a future deadline.');
      if (a.quiz_id) { const [[q]] = await c.query('SELECT status FROM quizzes WHERE id = ?', [a.quiz_id]); if (q.status !== 'published') throw new ApiError(422, 'NOT_READY', 'Publish the quiz first.'); }
      await notifyEnrolled(c, ctx.class_id, a);
    }
    await c.query('UPDATE assignments SET status = ? WHERE id = ?', [to, id]); return { id, status: to };
  });
}
async function listAssignments(userId, csId) {
  await assignedTo(userId, csId);
  return (await pool.query(
    `SELECT a.id, a.title, a.due_at, a.max_score, a.status, a.quiz_id,
            (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS submissions,
            (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id AND s.status = 'graded') AS graded
     FROM assignments a WHERE a.class_subject_id = ? ORDER BY a.due_at DESC`, [csId]))[0];
}
async function assignmentDetail(userId, id) {
  const { a, ctx } = await assignmentFor(userId, id);
  const people = await enrolled(pool, ctx.class_id);
  let roster;
  if (a.quiz_id) {
    const [best] = await pool.query("SELECT learner_id, MAX(percentage) AS best, COUNT(*) AS attempts FROM quiz_attempts WHERE quiz_id = ? AND status = 'submitted' GROUP BY learner_id", [a.quiz_id]);
    roster = people.map((p) => { const b = best.find((x) => x.learner_id === p.learner_id); return { learner_id: p.learner_id, platform_id: p.platform_id, name: p.name, status: b ? 'attempted' : 'not_started', best_percentage: b ? Number(b.best) : null, attempts: b ? b.attempts : 0 }; });
  } else {
    // Everyone currently enrolled, plus anyone who submitted while enrolled in this school (history is kept after they leave).
    const [subs] = await pool.query(
      `SELECT s.id, s.learner_id, s.body, s.status, s.submitted_at, g.score, l.platform_id, CONCAT(p.first_name, ' ', p.last_name) AS name,
              (SELECT GROUP_CONCAT(f.comment SEPARATOR '\n') FROM teacher_feedback f WHERE f.submission_id = s.id) AS feedback
       FROM assignment_submissions s JOIN learners l ON l.id = s.learner_id JOIN user_profiles p ON p.user_id = l.user_id
       JOIN learner_school_relationships r ON r.id = s.relationship_id AND r.institution_id = ?
       LEFT JOIN grades g ON g.submission_id = s.id WHERE s.assignment_id = ?`, [ctx.institution_id, id]);
    const done = new Set(subs.map((s) => s.learner_id));
    roster = [...subs.map((s) => ({ learner_id: s.learner_id, platform_id: s.platform_id, name: s.name, status: s.status, submission_id: s.id, body: s.body, submitted_at: s.submitted_at, late: s.submitted_at > a.due_at, score: s.score == null ? null : Number(s.score), feedback: s.feedback })),
      ...people.filter((p) => !done.has(p.learner_id)).map((p) => ({ learner_id: p.learner_id, platform_id: p.platform_id, name: p.name, status: 'not_submitted' }))];
  }
  await accessLog(pool, userId, null, ctx.institution_id, 'assignment.results_viewed', `assignment:${id}`, { learners: roster.length });
  return { assignment: { id: a.id, title: a.title, instructions: a.instructions, due_at: a.due_at, max_score: a.max_score, status: a.status, quiz_id: a.quiz_id, class_name: ctx.class_name, subject: ctx.subject }, roster };
}
async function grade(userId, submissionId, { score, feedback }) {
  const r = await withTransaction(async (c) => {
    const [[s]] = await c.query('SELECT s.id, s.learner_id, s.assignment_id, s.relationship_id FROM assignment_submissions s WHERE s.id = ? FOR UPDATE', [submissionId]);
    if (!s) throw nf();
    const { a, ctx } = await assignmentFor(userId, s.assignment_id, c);
    const [[rel]] = await c.query('SELECT institution_id FROM learner_school_relationships WHERE id = ?', [s.relationship_id]);
    if (rel.institution_id !== ctx.institution_id) throw nf(); // the work must belong to this school's period
    if (a.quiz_id) throw new ApiError(422, 'AUTO_GRADED', 'Quiz assignments are graded automatically.');
    if (score > a.max_score) throw new ApiError(400, 'VALIDATION_FAILED', `Score cannot exceed ${a.max_score}.`, { score: `Maximum is ${a.max_score}.` });
    await c.query('INSERT INTO grades (submission_id, graded_by, score) VALUES (?,?,?) ON DUPLICATE KEY UPDATE score = VALUES(score), graded_by = VALUES(graded_by), graded_at = UTC_TIMESTAMP()', [s.id, userId, score]);
    await c.query("UPDATE assignment_submissions SET status = 'graded' WHERE id = ?", [s.id]);
    if (feedback) await c.query('INSERT INTO teacher_feedback (submission_id, teacher_user_id, comment) VALUES (?,?,?)', [s.id, userId, feedback]);
    const [[lu]] = await c.query('SELECT user_id FROM learners WHERE id = ?', [s.learner_id]);
    await notify(c, lu.user_id, 'assignment.graded', `Graded: ${a.title}`, `You scored ${score}/${a.max_score}.`, { assignment_id: a.id });
    await accessLog(c, userId, s.learner_id, ctx.institution_id, 'submission.graded', `submission:${s.id}`, { score });
    return { submission_id: s.id, score, status: 'graded', _learner: s.learner_id, _title: a.title, _max: a.max_score };
  });
  await notifyGuardians(r._learner, 'guardian.child_graded', '{name} received a grade', `${r._title}: ${r.score}/${r._max}`);
  delete r._learner; delete r._title; delete r._max; return r;
}
async function classReport(userId, csId) {
  const ctx = await assignedTo(userId, csId);
  const [as] = await pool.query("SELECT id, max_score FROM assignments WHERE class_subject_id = ? AND status IN ('published','closed')", [csId]);
  const people = await enrolled(pool, ctx.class_id);
  const [subs] = await pool.query("SELECT s.assignment_id, s.learner_id, g.score FROM assignment_submissions s LEFT JOIN grades g ON g.submission_id = s.id JOIN assignments a ON a.id = s.assignment_id WHERE a.class_subject_id = ? AND a.quiz_id IS NULL", [csId]);
  const [qb] = await pool.query("SELECT a.id AS assignment_id, qa.learner_id, MAX(qa.percentage) AS percentage FROM assignments a JOIN quiz_attempts qa ON qa.quiz_id = a.quiz_id AND qa.status = 'submitted' WHERE a.class_subject_id = ? GROUP BY a.id, qa.learner_id", [csId]);
  await accessLog(pool, userId, null, ctx.institution_id, 'class_report.viewed', `class_subject:${csId}`);
  return { class_name: ctx.class_name, subject: ctx.subject, ...summarise(as, people.map((p) => ({ learner_id: p.learner_id, platform_id: p.platform_id, name: p.name })), subs, qb) };
}

// ---- learner ----
const MINE = `FROM learner_school_relationships r JOIN class_subjects cs ON cs.class_id = r.class_id
  JOIN assignments a ON a.class_subject_id = cs.id AND a.status IN ('published','closed') JOIN classes c ON c.id = cs.class_id JOIN subjects s ON s.id = cs.subject_id
  JOIN institutions i ON i.id = r.institution_id AND i.status = 'approved'
  LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id AND sub.learner_id = r.learner_id LEFT JOIN grades g ON g.submission_id = sub.id
  WHERE r.learner_id = ? AND r.status = 'active'`;
const learnerAssignments = async (learnerId) => (await pool.query(
  `SELECT a.id, a.title, a.due_at, a.max_score, a.status, a.quiz_id, s.name AS subject, c.name AS class_name, i.name AS institution, sub.status AS submission_status, sub.submitted_at, g.score,
          (SELECT MAX(qa.percentage) FROM quiz_attempts qa WHERE qa.quiz_id = a.quiz_id AND qa.learner_id = r.learner_id AND qa.status = 'submitted') AS quiz_best ${MINE} ORDER BY a.due_at DESC`, [learnerId]))[0];
async function learnerAssignment(learnerId, id) {
  const [[a]] = await pool.query(`SELECT a.id, a.title, a.instructions, a.due_at, a.max_score, a.status, a.quiz_id, s.name AS subject, c.name AS class_name, r.id AS relationship_id, sub.id AS submission_id, sub.body, sub.status AS submission_status, sub.submitted_at, g.score ${MINE} AND a.id = ?`, [learnerId, id]);
  if (!a) throw nf();
  const [fb] = a.submission_id && a.submission_status === 'graded' ? await pool.query('SELECT comment, created_at FROM teacher_feedback WHERE submission_id = ? ORDER BY id', [a.submission_id]) : [[]];
  return { ...a, feedback: fb };
}
async function submit(learnerId, id, { client_uuid, body }) {
  const a = await learnerAssignment(learnerId, id);
  if (a.quiz_id) throw new ApiError(422, 'QUIZ_ASSIGNMENT', 'Complete this assignment by taking its quiz.');
  if (a.status === 'closed') throw new ApiError(409, 'ASSIGNMENT_CLOSED', 'This assignment is closed.');
  const [[ex]] = await pool.query('SELECT id, client_uuid, status FROM assignment_submissions WHERE assignment_id = ? AND learner_id = ?', [id, learnerId]);
  const late = Date.now() > Date.parse(a.due_at.replace(' ', 'T') + 'Z');
  if (ex) {
    if (ex.client_uuid === client_uuid) return { duplicate: true, status: ex.status, late };
    if (ex.status !== 'submitted') throw new ApiError(409, 'ALREADY_GRADED', 'This work has been graded and can no longer be changed.');
    await pool.query("UPDATE assignment_submissions SET body = ?, submitted_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'submitted'", [body, ex.id]);
    return { duplicate: false, resubmitted: true, status: 'submitted', late };
  }
  try { await pool.query("INSERT INTO assignment_submissions (assignment_id, learner_id, relationship_id, client_uuid, body) VALUES (?,?,?,?,?)", [id, learnerId, a.relationship_id, client_uuid, body]); }
  catch (e) { if (e.code === 'ER_DUP_ENTRY') return { duplicate: true, status: 'submitted', late }; throw e; }
  return { duplicate: false, status: 'submitted', late };
}

// ---- school admin: enrolments and reports ----
async function enrolments(inst, userId) {
  const [rows] = await pool.query(
    `SELECT r.id, l.platform_id, CONCAT(p.first_name, ' ', p.last_name) AS name, r.class_id, c.name AS class_name, r.started_at
     FROM learner_school_relationships r JOIN learners l ON l.id = r.learner_id JOIN user_profiles p ON p.user_id = l.user_id LEFT JOIN classes c ON c.id = r.class_id
     WHERE r.institution_id = ? AND r.status = 'active' ORDER BY p.last_name`, [inst.id]);
  await accessLog(pool, userId, null, inst.id, 'enrolments.listed', 'enrolments', { count: rows.length }); return rows;
}
async function setEnrolmentClass(inst, userId, relId, classId) {
  return withTransaction(async (c) => {
    const [[r]] = await c.query("SELECT id, learner_id FROM learner_school_relationships WHERE id = ? AND institution_id = ? AND status = 'active' FOR UPDATE", [relId, inst.id]);
    if (!r) throw nf();
    if (classId) { const [[k]] = await c.query('SELECT id FROM classes WHERE id = ? AND institution_id = ?', [classId, inst.id]); if (!k) throw nf(); }
    await c.query('UPDATE learner_school_relationships SET class_id = ? WHERE id = ?', [classId, relId]);
    await accessLog(c, userId, r.learner_id, inst.id, 'enrolment.class_set', `relationship:${relId}`, { class_id: classId }); return { id: relId, class_id: classId };
  });
}
async function schoolReport(inst, userId) {
  const q = async (sql) => (await pool.query(sql, [inst.id]))[0];
  const classes = await q(`SELECT c.id, c.name, (SELECT COUNT(*) FROM learner_school_relationships r WHERE r.class_id = c.id AND r.status = 'active') AS learners,
      (SELECT COUNT(*) FROM assignments a JOIN class_subjects cs ON cs.id = a.class_subject_id WHERE cs.class_id = c.id AND a.status IN ('published','closed')) AS assignments,
      (SELECT ROUND(AVG(g.score / a.max_score * 100), 1) FROM grades g JOIN assignment_submissions s ON s.id = g.submission_id JOIN assignments a ON a.id = s.assignment_id JOIN class_subjects cs ON cs.id = a.class_subject_id WHERE cs.class_id = c.id) AS average_percent
    FROM classes c WHERE c.institution_id = ? ORDER BY c.name`);
  const teachers = await q(`SELECT m.id AS membership_id, CONCAT(p.first_name, ' ', p.last_name) AS name,
      (SELECT COUNT(*) FROM assignments a WHERE a.created_by = m.user_id AND a.class_subject_id IN (SELECT cs.id FROM class_subjects cs JOIN classes c ON c.id = cs.class_id WHERE c.institution_id = m.institution_id)) AS assignments_created,
      (SELECT COUNT(*) FROM grades g WHERE g.graded_by = m.user_id) AS submissions_graded
    FROM institution_memberships m JOIN user_profiles p ON p.user_id = m.user_id WHERE m.institution_id = ? AND m.member_role = 'teacher' AND m.status = 'active'`);
  const [[part]] = await pool.query(`SELECT COUNT(DISTINCT r.learner_id) AS enrolled, COUNT(DISTINCT s.learner_id) AS active
    FROM learner_school_relationships r LEFT JOIN assignment_submissions s ON s.relationship_id = r.id WHERE r.institution_id = ? AND r.status = 'active'`, [inst.id]);
  await accessLog(pool, userId, null, inst.id, 'school_report.viewed', 'school_report');
  return { participation: { enrolled: part.enrolled, submitted_at_least_once: part.active }, classes: classes.map((c) => ({ ...c, average_percent: c.average_percent == null ? null : Number(c.average_percent) })), teachers };
}

module.exports = { createAssignment, setStatus, listAssignments, assignmentDetail, grade, classReport, learnerAssignments, learnerAssignment, submit, enrolments, setEnrolmentClass, schoolReport };
