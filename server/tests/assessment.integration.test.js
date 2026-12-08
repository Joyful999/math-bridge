'use strict';
// Needs MySQL + schema (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const bcrypt = require('bcryptjs');
const app = require('../app');
const { pool, ping } = require('../config/database');
const { safeResolve } = require('../utils/files');

const stamp = Date.now(), pw = 'Passw0rdOK1', em = (k) => `tassessment${stamp}${k}@example.com`;
let server, base, dbUp = false, hash; const tok = {}, id = {};
const call = (path, { method = 'GET', body, t } = {}) => fetch(base + '/api/v1' + path, { method, headers: { 'content-type': 'application/json', 'x-mb-client': 'web', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const json = (r) => r.json();
const future = (d = 7) => new Date(Date.now() + d * 86400000).toISOString();

async function mkUser(k, role, first = 'Test') {
  const [u] = await pool.query("INSERT INTO users (public_id,email,password_hash,status,email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), em(k), hash]);
  await pool.query('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?,?,?)', [u.insertId, first, k]);
  await pool.query('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?', [u.insertId, role]);
  tok[k] = (await json(await call('/auth/login', { method: 'POST', body: { email: em(k), password: pw } }))).data.access_token; return u.insertId;
}
async function mkLearner(k) {
  const uid = await mkUser(k, 'learner');
  const [l] = await pool.query("INSERT INTO learners (user_id, platform_id, education_level_id) SELECT ?, ?, id FROM education_levels WHERE code = 'secondary'", [uid, 'MB-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8)]);
  return l.insertId;
}
const enrol = async (learnerId, instId, classId, status = 'active') => (await pool.query('INSERT INTO learner_school_relationships (learner_id, institution_id, class_id, status) VALUES (?,?,?,?)', [learnerId, instId, classId, status]))[0].insertId;

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  hash = await bcrypt.hash(pw, 10);
  const mkInst = async (n) => (await pool.query("INSERT INTO institutions (public_id,name,type,email,state,status) VALUES (?,?, 'secondary_school', ?, 'Lagos', 'approved')", [crypto.randomUUID(), `T${stamp}${n}`, em('inst' + n)]))[0].insertId;
  id.i1 = await mkInst(1); id.i2 = await mkInst(2);
  const adminU = await mkUser('admin', 'school_admin'); await pool.query("INSERT INTO institution_memberships (institution_id,user_id,member_role,status) VALUES (?,?, 'admin','active')", [id.i1, adminU]);
  const mkTeacher = async (k, inst) => { const u = await mkUser(k, 'teacher'); return (await pool.query("INSERT INTO institution_memberships (institution_id,user_id,member_role,status) VALUES (?,?, 'teacher','active')", [inst, u]))[0].insertId; };
  id.m1 = await mkTeacher('tchA', id.i1); id.m2 = await mkTeacher('tchB', id.i1);
  const [s1] = await pool.query("INSERT INTO academic_sessions (institution_id,name,starts_on,ends_on,is_current) VALUES (?, '2026/27','2026-09-01','2027-07-01',1)", [id.i1]);
  const [s2] = await pool.query("INSERT INTO academic_sessions (institution_id,name,starts_on,ends_on,is_current) VALUES (?, '2026/27','2026-09-01','2027-07-01',1)", [id.i2]);
  id.cA = (await pool.query('INSERT INTO classes (institution_id, academic_session_id, name) VALUES (?,?,?)', [id.i1, s1.insertId, 'JSS 1A']))[0].insertId;
  id.cB = (await pool.query('INSERT INTO classes (institution_id, academic_session_id, name) VALUES (?,?,?)', [id.i1, s1.insertId, 'JSS 1B']))[0].insertId;
  id.cX = (await pool.query('INSERT INTO classes (institution_id, academic_session_id, name) VALUES (?,?,?)', [id.i2, s2.insertId, 'Other school']))[0].insertId;
  await pool.query("INSERT INTO class_subjects (class_id, subject_id) SELECT ?, id FROM subjects WHERE slug = 'mathematics'", [id.cA]);
  id.cs = (await pool.query("SELECT cs.id FROM class_subjects cs WHERE cs.class_id = ?", [id.cA]))[0][0].id;
  await pool.query('INSERT INTO teacher_assignments (membership_id, class_subject_id) VALUES (?,?)', [id.m1, id.cs]); // tchA assigned, tchB is not
  id.lA = await mkLearner('lrnA'); id.lB = await mkLearner('lrnB'); id.lC = await mkLearner('lrnC');
  id.rA = await enrol(id.lA, id.i1, id.cA); await enrol(id.lB, id.i1, id.cB); id.rC = await enrol(id.lC, id.i1, id.cA);
});
test.after(async () => {
  try {
    if (dbUp) {
      await pool.query("DELETE FROM quiz_attempts WHERE quiz_id IN (SELECT id FROM quizzes WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?))", [`T${stamp}%`]);
      await pool.query("DELETE FROM quizzes WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?)", [`T${stamp}%`]);
      await pool.query("DELETE FROM assignment_submissions WHERE relationship_id IN (SELECT id FROM learner_school_relationships WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?))", [`T${stamp}%`]);
      await pool.query("DELETE FROM learner_school_relationships WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?)", [`T${stamp}%`]);
      const [files] = await pool.query("SELECT r.file_path FROM learning_resources r JOIN lessons l ON l.id = r.lesson_id WHERE l.title LIKE ? AND l.audience = 'class'", [`T${stamp} teacher lesson%`]);
      for (const file of files) { const full = safeResolve(path.join(__dirname, '..', 'uploads'), file.file_path); if (full) await fs.unlink(full); }
      await pool.query("DELETE FROM lessons WHERE title LIKE ? AND audience = 'class'", [`T${stamp} teacher lesson%`]);
      await pool.query('DELETE FROM institutions WHERE name LIKE ?', [`T${stamp}%`]);
      await pool.query('DELETE FROM users WHERE email LIKE ?', [`tassessment${stamp}%@example.com`]);
    }
  } finally {
    server.close(); await pool.end();
  }
});
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

test('assignment lifecycle: draft is invisible to learners; publish notifies the enrolled class only', async (t) => {
  if (need(t)) return;
  const c = await call('/teacher/assignments', { method: 'POST', t: tok.tchA, body: { class_subject_id: id.cs, title: 'Fractions homework', instructions: 'Do page 4', due_at: future(), max_score: 20 } });
  assert.strictEqual(c.status, 201); id.a1 = (await json(c)).data.id;
  assert.strictEqual((await json(await call('/learner/assignments', { t: tok.lrnA }))).data.length, 0, 'draft hidden');
  assert.strictEqual((await call(`/teacher/assignments/${id.a1}/publish`, { method: 'POST', t: tok.tchA })).status, 200);
  assert.strictEqual((await call(`/teacher/assignments/${id.a1}/publish`, { method: 'POST', t: tok.tchA })).status, 409);
  assert.strictEqual((await json(await call('/learner/assignments', { t: tok.lrnA }))).data.length, 1);
  assert.strictEqual((await json(await call('/learner/assignments', { t: tok.lrnB }))).data.length, 0, 'other class sees nothing');
  const [n] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE type = 'assignment.new' AND user_id IN (SELECT user_id FROM learners WHERE id IN (?,?,?))", [id.lA, id.lB, id.lC]); assert.strictEqual(n[0].n, 2);
});
test('a teacher who is not assigned to the class cannot see, create or grade', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/teacher/class-subjects/${id.cs}/assignments`, { t: tok.tchB })).status, 404);
  assert.strictEqual((await call('/teacher/assignments', { method: 'POST', t: tok.tchB, body: { class_subject_id: id.cs, title: 'x', due_at: future() } })).status, 404);
  assert.strictEqual((await call(`/teacher/assignments/${id.a1}`, { t: tok.tchB })).status, 404);
  assert.strictEqual((await call(`/teacher/class-subjects/${id.cs}/report`, { t: tok.tchB })).status, 404);
  assert.strictEqual((await call(`/teacher/assignments/${id.a1}`, { t: tok.lrnA })).status, 403, 'learners cannot use teacher API');
});
test('submissions: only enrolled learners; duplicate IDs are idempotent; resubmission allowed until graded', async (t) => {
  if (need(t)) return;
  const u1 = crypto.randomUUID();
  assert.strictEqual((await call(`/learner/assignments/${id.a1}/submit`, { method: 'POST', t: tok.lrnB, body: { client_uuid: crypto.randomUUID(), body: 'sneaky' } })).status, 404);
  const s1 = await call(`/learner/assignments/${id.a1}/submit`, { method: 'POST', t: tok.lrnA, body: { client_uuid: u1, body: 'first answer' } }); assert.strictEqual(s1.status, 201);
  const s2 = await call(`/learner/assignments/${id.a1}/submit`, { method: 'POST', t: tok.lrnA, body: { client_uuid: u1, body: 'first answer' } }); assert.strictEqual((await json(s2)).data.duplicate, true);
  const s3 = await call(`/learner/assignments/${id.a1}/submit`, { method: 'POST', t: tok.lrnA, body: { client_uuid: crypto.randomUUID(), body: 'better answer' } }); assert.strictEqual((await json(s3)).data.resubmitted, true);
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM assignment_submissions WHERE assignment_id = ?', [id.a1]); assert.strictEqual(n.n, 1);
  assert.strictEqual((await call(`/learner/assignments/${id.a1}/submit`, { method: 'POST', t: tok.lrnA, body: { client_uuid: crypto.randomUUID(), body: '' } })).status, 400);
});
test('grading: bounds enforced, learner sees grade and feedback, graded work is locked, access is audited', async (t) => {
  if (need(t)) return;
  const d = await json(await call(`/teacher/assignments/${id.a1}`, { t: tok.tchA }));
  const row = d.data.roster.find((r) => r.status === 'submitted'); assert.strictEqual(row.body, 'better answer');
  assert.strictEqual(d.data.roster.filter((r) => r.status === 'not_submitted').length, 1, 'lrnC has not submitted');
  assert.strictEqual((await call(`/teacher/submissions/${row.submission_id}/grade`, { method: 'POST', t: tok.tchA, body: { score: 25 } })).status, 400, 'above max');
  assert.strictEqual((await call(`/teacher/submissions/${row.submission_id}/grade`, { method: 'POST', t: tok.tchA, body: { score: -1 } })).status, 400);
  assert.strictEqual((await call(`/teacher/submissions/${row.submission_id}/grade`, { method: 'POST', t: tok.tchB, body: { score: 10 } })).status, 404, 'unassigned teacher');
  assert.strictEqual((await call(`/teacher/submissions/${row.submission_id}/grade`, { method: 'POST', t: tok.tchA, body: { score: 16, feedback: 'Good work, check Q3.' } })).status, 200);
  const mine = await json(await call(`/learner/assignments/${id.a1}`, { t: tok.lrnA }));
  assert.strictEqual(Number(mine.data.score), 16); assert.strictEqual(mine.data.feedback[0].comment, 'Good work, check Q3.');
  assert.strictEqual((await call(`/learner/assignments/${id.a1}/submit`, { method: 'POST', t: tok.lrnA, body: { client_uuid: crypto.randomUUID(), body: 'changed after grading' } })).status, 409);
  const [al] = await pool.query("SELECT COUNT(*) AS n FROM access_audit_logs WHERE action IN ('submission.graded','assignment.results_viewed') AND institution_id = ?", [id.i1]); assert.ok(al[0].n >= 2);
  const [gn] = await pool.query("SELECT 1 FROM notifications WHERE type = 'assignment.graded'"); assert.ok(gn.length);
});
test('closed assignments reject submissions; deadlines and states are validated', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/teacher/assignments', { method: 'POST', t: tok.tchA, body: { class_subject_id: id.cs, title: 'Past', due_at: new Date(Date.now() - 86400000).toISOString(), publish: true } })).status, 400);
  const a = (await json(await call('/teacher/assignments', { method: 'POST', t: tok.tchA, body: { class_subject_id: id.cs, title: 'Short task', due_at: future(), publish: true } }))).data.id;
  assert.strictEqual((await call(`/teacher/assignments/${a}/close`, { method: 'POST', t: tok.tchA })).status, 200);
  assert.strictEqual((await call(`/learner/assignments/${a}/submit`, { method: 'POST', t: tok.lrnC, body: { client_uuid: crypto.randomUUID(), body: 'late' } })).status, 409);
});
test('quiz assignment: school quiz is hidden from outsiders, auto-graded, and visible to the teacher', async (t) => {
  if (need(t)) return;
  const q = await json(await call('/teacher/quizzes', { method: 'POST', t: tok.tchA, body: { title: `T${stamp} class quiz`, quiz_type: 'graded', pass_mark: 50, questions: [
    { question_type: 'multiple_choice', prompt: '1+1?', options: [{ option_text: '2', is_correct: true }, { option_text: '3', is_correct: false }] }, { question_type: 'true_false', prompt: 'Earth is flat', true_false_answer: false }] } }));
  id.q = q.data.id;
  assert.strictEqual((await call('/teacher/assignments', { method: 'POST', t: tok.tchA, body: { class_subject_id: id.cs, title: 'Quiz task', due_at: future(), quiz_id: id.q, publish: true } })).status, 422, 'unpublished quiz');
  assert.strictEqual((await call(`/teacher/quizzes/${id.q}/publish`, { method: 'POST', t: tok.tchB })).status, 404, 'only the author publishes');
  await call(`/teacher/quizzes/${id.q}/publish`, { method: 'POST', t: tok.tchA });
  const a = await json(await call('/teacher/assignments', { method: 'POST', t: tok.tchA, body: { class_subject_id: id.cs, title: 'Quiz task', due_at: future(), quiz_id: id.q, publish: true } })); id.aq = a.data.id;
  assert.strictEqual((await call(`/learner/quizzes/${id.q}`, { t: tok.lrnB })).status, 404, 'learner in another class');
  const view = await json(await call(`/learner/quizzes/${id.q}`, { t: tok.lrnA })); assert.ok(!/is_correct/.test(JSON.stringify(view)));
  const [mcq, tf] = view.data.questions;
  const r = await json(await call(`/learner/quizzes/${id.q}/attempts`, { method: 'POST', t: tok.lrnA, body: { client_uuid: crypto.randomUUID(), answers: [{ question_id: mcq.id, option_id: mcq.options[0].id }, { question_id: tf.id, option_id: tf.options.find((o) => o.option_text === 'False').id }] } }));
  assert.strictEqual(r.data.percentage, 100);
  const d = await json(await call(`/teacher/assignments/${id.aq}`, { t: tok.tchA })); assert.strictEqual(d.data.roster.find((x) => x.best_percentage === 100).attempts, 1);
  assert.strictEqual((await call(`/learner/assignments/${id.aq}/submit`, { method: 'POST', t: tok.lrnA, body: { client_uuid: crypto.randomUUID(), body: 'x' } })).status, 422, 'quiz assignments are not written submissions');
  const rep = await json(await call(`/teacher/class-subjects/${id.cs}/report`, { t: tok.tchA }));
  assert.strictEqual(rep.data.learners, 2); assert.ok(rep.data.rows.find((x) => x.completed >= 2));
});
test('learner who leaves keeps no access, but the school keeps its historical record', async (t) => {
  if (need(t)) return;
  await pool.query("UPDATE learner_school_relationships SET status = 'ended', ended_at = UTC_TIMESTAMP(), end_reason = 'departure' WHERE id = ?", [id.rA]);
  assert.strictEqual((await json(await call('/learner/assignments', { t: tok.lrnA }))).data.length, 0);
  assert.strictEqual((await call(`/learner/assignments/${id.a1}`, { t: tok.lrnA })).status, 404);
  assert.strictEqual((await call(`/learner/quizzes/${id.q}`, { t: tok.lrnA })).status, 404, 'school quiz closes with the relationship');
  const d = await json(await call(`/teacher/assignments/${id.a1}`, { t: tok.tchA }));
  assert.ok(d.data.roster.some((r) => r.status === 'graded' && r.score === 16), 'historical graded work remains visible to School A');
});
test('school enrolments and reports are scoped to the school; class placement is validated', async (t) => {
  if (need(t)) return;
  const list = await json(await call('/school/enrolments', { t: tok.admin })); assert.strictEqual(list.data.length, 2, 'two active learners (lrnA left)');
  assert.strictEqual((await call(`/school/enrolments/${list.data[0].id}/class`, { method: 'PATCH', t: tok.admin, body: { class_id: id.cX } })).status, 404, 'other school class');
  const r = list.data.find((x) => x.class_name === 'JSS 1B');
  assert.strictEqual((await call(`/school/enrolments/${r.id}/class`, { method: 'PATCH', t: tok.admin, body: { class_id: id.cA } })).status, 200);
  assert.strictEqual((await json(await call('/learner/assignments', { t: tok.lrnB }))).data.length >= 1, true, 'moved into class A sees its assignments');
  const rep = await json(await call('/school/reports/overview', { t: tok.admin }));
  assert.ok(rep.data.classes.some((c) => c.name === 'JSS 1A')); assert.ok(rep.data.teachers.some((x) => x.assignments_created >= 1));
  assert.strictEqual((await call('/school/reports/overview', { t: tok.tchA })).status, 403);
});

test('teacher lessons and resources are private to the assigned class', async (t) => {
  if (need(t)) return;
  await pool.query('UPDATE learner_school_relationships SET class_id = ? WHERE learner_id = ? AND institution_id = ? AND status = \'active\'', [id.cB, id.lB, id.i1]);
  const lesson = await call(`/teacher/class-subjects/${id.cs}/lessons`, { method: 'POST', t: tok.tchA, body: {
    title: `T${stamp} teacher lesson`, topic: 'Fractions', duration_minutes: 15,
    sections: [{ section_type: 'content', body: 'Fractions describe equal parts.' }],
  } });
  assert.strictEqual(lesson.status, 201);
  const created = (await json(lesson)).data;
  assert.strictEqual((await call(`/teacher/class-subjects/${id.cs}/lessons`, { t: tok.tchB })).status, 404);
  assert.strictEqual((await call(`/teacher/class-subjects/${id.cs}/lessons/${created.id}/publish`, { method: 'POST', t: tok.tchB })).status, 404);
  assert.strictEqual((await call(`/teacher/class-subjects/${id.cs}/lessons`, { method: 'POST', t: tok.tchB, body: {
    title: 'Unassigned draft', topic: 'Fractions', sections: [{ body: 'Private' }],
  } })).status, 404);
  const form = new FormData(); form.append('title', 'Practice sheet'); form.append('file', new Blob(['%PDF-1.4\nMATHBRIDGE']), 'sheet.pdf');
  const upload = await fetch(`${base}/api/v1/teacher/class-subjects/${id.cs}/lessons/${created.id}/resources`, {
    method: 'POST', headers: { authorization: `Bearer ${tok.tchA}`, 'x-mb-client': 'web' }, body: form,
  });
  assert.strictEqual(upload.status, 201);
  assert.strictEqual((await call(`/teacher/class-subjects/${id.cs}/lessons/${created.id}/publish`, { method: 'POST', t: tok.tchA })).status, 200);
  assert.strictEqual((await call(`/lessons/${created.slug}`)).status, 404, 'public visitors do not see class content');
  assert.strictEqual((await call(`/lessons/${created.slug}`, { t: tok.lrnB })).status, 404, 'another class cannot see the lesson');
  assert.strictEqual((await call(`/learner/lessons/${created.slug}/state`, { t: tok.lrnB })).status, 404);
  assert.strictEqual((await call(`/learner/lessons/${created.slug}/progress`, { method: 'POST', t: tok.lrnB, body: { last_section_position: 1 } })).status, 404);
  const visible = await json(await call('/lessons?limit=50', { t: tok.lrnC }));
  const hidden = await json(await call('/lessons?limit=50', { t: tok.lrnB }));
  assert.ok(visible.data.some((l) => l.slug === created.slug));
  assert.ok(!hidden.data.some((l) => l.slug === created.slug));
  const learnerView = await json(await call(`/lessons/${created.slug}`, { t: tok.lrnC }));
  assert.strictEqual(learnerView.data.resources.length, 1);
  assert.strictEqual((await call(learnerView.data.resources[0].url, { t: tok.lrnB })).status, 404);
  const downloaded = await call(learnerView.data.resources[0].url, { t: tok.lrnC });
  assert.strictEqual(downloaded.status, 200); assert.match(await downloaded.text(), /^%PDF-1\.4/);
});
