'use strict';
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { slugify } = require('../utils/json');
const { detectType } = require('../utils/files');

const UPLOAD_ROOT = path.join(__dirname, '..', 'uploads');

const audit = (c, actor, action, type, id, meta) =>
  c.query('INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES (?,?,?,?,?)', [actor, action, type, id, meta ? JSON.stringify(meta) : null]);

async function refs(c, d) {
  const [[s]] = await c.query('SELECT id FROM subjects WHERE slug = ? AND is_active = 1', [d.subject_slug]);
  if (!s) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown subject.', { subject_slug: 'Unknown subject.' });
  const [[lv]] = await c.query('SELECT id FROM education_levels WHERE code = ?', [d.level]);
  let classId = null;
  if (d.class_code) {
    const [[cl]] = await c.query('SELECT id FROM educational_classes WHERE code = ? AND education_level_id = ?', [d.class_code, lv.id]);
    if (!cl) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown class for that level.', { class_code: 'Unknown class for that level.' });
    classId = cl.id;
  }
  return { subjectId: s.id, levelId: lv.id, classId };
}
const writeSections = async (c, lessonId, sections) => {
  await c.query('DELETE FROM lesson_sections WHERE lesson_id = ?', [lessonId]);
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    await c.query('INSERT INTO lesson_sections (lesson_id, position, section_type, title, body) VALUES (?,?,?,?,?)', [lessonId, i + 1, s.section_type, s.title || null, s.body]);
  }
};

const createLesson = (actor, d) => withTransaction(async (c) => {
  const r = await refs(c, d);
  let slug = slugify(d.title);
  const [taken] = await c.query('SELECT slug FROM lessons WHERE slug LIKE ?', [slug + '%']);
  if (taken.some((t) => t.slug === slug)) slug = `${slug}-${taken.length + 1}`;
  const [ins] = await c.query(
    `INSERT INTO lessons (subject_id, education_level_id, educational_class_id, topic, title, slug, description, objectives, introduction, summary, duration_minutes, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [r.subjectId, r.levelId, r.classId, d.topic, d.title, slug, d.description || null, JSON.stringify(d.objectives), d.introduction || null, d.summary || null, d.duration_minutes, actor]);
  await writeSections(c, ins.insertId, d.sections);
  await audit(c, actor, 'lesson.created', 'lesson', ins.insertId, { slug });
  return { id: ins.insertId, slug, status: 'draft' };
});

async function teacherClassSubject(actor, instId, classSubjectId, c = pool) {
  const [[r]] = await c.query(
    `SELECT cs.id, s.slug AS subject_slug, lv.code AS level, ec.code AS class_code, i.type
     FROM teacher_assignments ta
     JOIN institution_memberships m ON m.id = ta.membership_id AND m.user_id = ? AND m.institution_id = ? AND m.status = 'active' AND m.member_role = 'teacher'
     JOIN class_subjects cs ON cs.id = ta.class_subject_id
     JOIN classes cl ON cl.id = cs.class_id AND cl.institution_id = m.institution_id
     JOIN institutions i ON i.id = cl.institution_id
     JOIN subjects s ON s.id = cs.subject_id
     LEFT JOIN educational_classes ec ON ec.id = cl.educational_class_id
     LEFT JOIN education_levels lv ON lv.id = ec.education_level_id
     WHERE cs.id = ?`,
    [actor, instId, classSubjectId]);
  if (!r) throw new ApiError(404, 'NOT_FOUND', 'Class subject not found.');
  return { ...r, level: r.level || (['university', 'polytechnic', 'college_of_education', 'other_higher'].includes(r.type) ? 'tertiary' : r.type === 'primary_school' ? 'primary' : 'secondary') };
}

function scopedLessonInput(d, subject) {
  return { ...d, subject_slug: subject.subject_slug, level: subject.level, ...(subject.class_code ? { class_code: subject.class_code } : {}) };
}

async function listTeacherLessons(actor, instId, classSubjectId) {
  await teacherClassSubject(actor, instId, classSubjectId);
  return (await pool.query(
    `SELECT l.id, l.slug, l.title, l.topic, l.status, l.version, l.created_by,
       (SELECT COUNT(*) FROM learning_resources r WHERE r.lesson_id = l.id) AS resources
     FROM lessons l WHERE l.audience = 'class' AND l.class_subject_id = ? ORDER BY l.id DESC`,
    [classSubjectId]))[0];
}

const createTeacherLesson = (actor, instId, classSubjectId, d) => withTransaction(async (c) => {
  const target = await teacherClassSubject(actor, instId, classSubjectId, c);
  const r = await refs(c, scopedLessonInput(d, target));
  const slug = `${slugify(d.title)}-${crypto.randomBytes(5).toString('hex')}`;
  const [ins] = await c.query(
    `INSERT INTO lessons (subject_id, education_level_id, educational_class_id, topic, title, slug, description, objectives, introduction, summary, duration_minutes, created_by, audience, class_subject_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'class', ?)`,
    [r.subjectId, r.levelId, r.classId, d.topic, d.title, slug, d.description || null, JSON.stringify(d.objectives), d.introduction || null, d.summary || null, d.duration_minutes, actor, classSubjectId]);
  await writeSections(c, ins.insertId, d.sections);
  await audit(c, actor, 'lesson.created', 'lesson', ins.insertId, { slug, class_subject_id: classSubjectId });
  return { id: ins.insertId, slug, status: 'draft' };
});

const updateTeacherLesson = (actor, instId, classSubjectId, lessonId, d) => withTransaction(async (c) => {
  const target = await teacherClassSubject(actor, instId, classSubjectId, c);
  const [[ex]] = await c.query("SELECT id, slug FROM lessons WHERE id = ? AND audience = 'class' AND class_subject_id = ? AND created_by = ? FOR UPDATE", [lessonId, classSubjectId, actor]);
  if (!ex) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  const r = await refs(c, scopedLessonInput(d, target));
  await c.query(
    `UPDATE lessons SET subject_id=?, education_level_id=?, educational_class_id=?, topic=?, title=?, description=?, objectives=?, introduction=?, summary=?, duration_minutes=?, version=version+1 WHERE id=?`,
    [r.subjectId, r.levelId, r.classId, d.topic, d.title, d.description || null, JSON.stringify(d.objectives), d.introduction || null, d.summary || null, d.duration_minutes, lessonId]);
  await writeSections(c, lessonId, d.sections);
  await audit(c, actor, 'lesson.updated', 'lesson', lessonId, { class_subject_id: classSubjectId });
  return { id: lessonId, slug: ex.slug };
});

async function setTeacherLessonStatus(actor, instId, classSubjectId, lessonId, status) {
  await teacherClassSubject(actor, instId, classSubjectId);
  return withTransaction(async (c) => {
    const [[l]] = await c.query("SELECT id FROM lessons WHERE id = ? AND audience = 'class' AND class_subject_id = ? AND created_by = ? FOR UPDATE", [lessonId, classSubjectId, actor]);
    if (!l) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
    if (status === 'published') {
      const [[n]] = await c.query('SELECT COUNT(*) AS n FROM lesson_sections WHERE lesson_id = ?', [lessonId]);
      if (!n.n) throw new ApiError(422, 'NOT_READY', 'Add at least one section before publishing.');
    }
    await c.query('UPDATE lessons SET status = ?, published_at = IF(? = "published", COALESCE(published_at, UTC_TIMESTAMP()), published_at) WHERE id = ?', [status, status, lessonId]);
    await audit(c, actor, `lesson.${status}`, 'lesson', lessonId, { class_subject_id: classSubjectId });
    return { id: lessonId, status };
  });
}

async function addTeacherResource(actor, instId, classSubjectId, lessonId, title, file) {
  const [[l]] = await pool.query("SELECT id FROM lessons WHERE id = ? AND audience = 'class' AND class_subject_id = ? AND created_by = ?", [lessonId, classSubjectId, actor]);
  if (!l) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  await teacherClassSubject(actor, instId, classSubjectId);
  const t = detectType(file?.buffer);
  if (!t) throw new ApiError(400, 'UNSUPPORTED_FILE', 'Upload a PDF, PNG or JPEG file.');
  if (file.buffer.length > 5 * 1024 * 1024) throw new ApiError(400, 'UPLOAD_FAILED', 'File is larger than 5 MB.');
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM learning_resources WHERE lesson_id = ?', [lessonId]);
  if (n.n >= 10) throw new ApiError(422, 'LIMIT_REACHED', 'You can upload at most 10 resources per lesson.');
  const rel = path.join('learning-resources', String(instId), `${crypto.randomBytes(16).toString('hex')}${t.ext}`);
  const full = path.join(UPLOAD_ROOT, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, file.buffer, { flag: 'wx' });
  try {
    const [r] = await pool.query('INSERT INTO learning_resources (lesson_id, title, file_path, mime_type, size_bytes) VALUES (?,?,?,?,?)', [lessonId, title.trim().slice(0, 190), rel, t.mime, file.buffer.length]);
    await audit(pool, actor, 'lesson.resource_uploaded', 'lesson', lessonId, { resource_id: r.insertId });
    return { id: r.insertId, title: title.trim().slice(0, 190), mime_type: t.mime, size_bytes: file.buffer.length };
  } catch (e) {
    await fs.unlink(full);
    throw e;
  }
}

const updateLesson = (actor, id, d) => withTransaction(async (c) => {
  const [[ex]] = await c.query('SELECT id, slug FROM lessons WHERE id = ? FOR UPDATE', [id]);
  if (!ex) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  const r = await refs(c, d);
  await c.query(`UPDATE lessons SET subject_id=?, education_level_id=?, educational_class_id=?, topic=?, title=?, description=?, objectives=?, introduction=?, summary=?, duration_minutes=?, version=version+1 WHERE id=?`,
    [r.subjectId, r.levelId, r.classId, d.topic, d.title, d.description || null, JSON.stringify(d.objectives), d.introduction || null, d.summary || null, d.duration_minutes, id]);
  await writeSections(c, id, d.sections);
  await audit(c, actor, 'lesson.updated', 'lesson', id);
  return { id, slug: ex.slug };
});

const setLessonStatus = (actor, id, status) => withTransaction(async (c) => {
  const [[l]] = await c.query('SELECT id FROM lessons WHERE id = ? FOR UPDATE', [id]);
  if (!l) throw new ApiError(404, 'NOT_FOUND', 'Lesson not found.');
  if (status === 'published') {
    const [[n]] = await c.query('SELECT COUNT(*) AS n FROM lesson_sections WHERE lesson_id = ?', [id]);
    if (!n.n) throw new ApiError(422, 'NOT_READY', 'Add at least one section before publishing.');
  }
  await c.query('UPDATE lessons SET status = ?, published_at = IF(? = "published", COALESCE(published_at, UTC_TIMESTAMP()), published_at) WHERE id = ?', [status, status, id]);
  await audit(c, actor, `lesson.${status}`, 'lesson', id);
  return { id, status };
});

const listLessons = async () => (await pool.query(
  `SELECT l.id, l.slug, l.title, l.status, l.version, s.name AS subject, lv.code AS level FROM lessons l
   JOIN subjects s ON s.id = l.subject_id JOIN education_levels lv ON lv.id = l.education_level_id ORDER BY l.id DESC LIMIT 200`))[0];

const createQuiz = (actor, d, institutionId = null) => withTransaction(async (c) => {
  if (d.lesson_id) { const [l] = await c.query('SELECT id FROM lessons WHERE id = ?', [d.lesson_id]); if (!l.length) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown lesson.', { lesson_id: 'Unknown lesson.' }); }
  const [q] = await c.query('INSERT INTO quizzes (lesson_id, institution_id, created_by, title, quiz_type, time_limit_seconds, pass_mark, max_attempts) VALUES (?,?,?,?,?,?,?,?)',
    [d.lesson_id || null, institutionId, actor, d.title, d.quiz_type, d.time_limit_seconds ?? null, d.pass_mark, d.max_attempts ?? null]);
  for (let i = 0; i < d.questions.length; i++) {
    const x = d.questions[i];
    const [qi] = await c.query('INSERT INTO questions (quiz_id, question_type, prompt, explanation, accepted_answers, marks, position) VALUES (?,?,?,?,?,?,?)',
      [q.insertId, x.question_type, x.prompt, x.explanation || null, x.question_type === 'short_answer' ? JSON.stringify(x.accepted_answers) : null, x.marks, i + 1]);
    const opts = x.question_type === 'true_false'
      ? [{ option_text: 'True', is_correct: x.true_false_answer }, { option_text: 'False', is_correct: !x.true_false_answer }]
      : x.question_type === 'multiple_choice' ? x.options : [];
    for (let j = 0; j < opts.length; j++) await c.query('INSERT INTO question_options (question_id, option_text, is_correct, position) VALUES (?,?,?,?)', [qi.insertId, opts[j].option_text, opts[j].is_correct ? 1 : 0, j + 1]);
  }
  await audit(c, actor, 'quiz.created', 'quiz', q.insertId);
  return { id: q.insertId, status: 'draft' };
});

const setQuizStatus = (actor, id, status) => withTransaction(async (c) => {
  const [[q]] = await c.query('SELECT id FROM quizzes WHERE id = ? FOR UPDATE', [id]);
  if (!q) throw new ApiError(404, 'NOT_FOUND', 'Quiz not found.');
  await c.query('UPDATE quizzes SET status = ? WHERE id = ?', [status, id]);
  await audit(c, actor, `quiz.${status}`, 'quiz', id);
  return { id, status };
});

const setTeacherQuizStatus = async (actor, instId, id, status) => {
  const [r] = await pool.query('UPDATE quizzes SET status = ? WHERE id = ? AND institution_id = ? AND created_by = ?', [status, id, instId, actor]);
  if (!r.affectedRows) throw new ApiError(404, 'NOT_FOUND', 'Quiz not found.');
  await pool.query("INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id) VALUES (?,?, 'quiz', ?)", [actor, `quiz.${status}`, id]); return { id, status };
};
const listInstitutionQuizzes = async (instId, userId) => (await pool.query('SELECT id, title, quiz_type, status FROM quizzes WHERE institution_id = ? AND created_by = ? ORDER BY id DESC LIMIT 100', [instId, userId]))[0];

module.exports = { setTeacherQuizStatus, listInstitutionQuizzes, createLesson, updateLesson, setLessonStatus, listLessons, createQuiz, setQuizStatus, listTeacherLessons, createTeacherLesson, updateTeacherLesson, setTeacherLessonStatus, addTeacherResource };
