'use strict';
// Needs MySQL + schema (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../app');
const { pool, ping } = require('../config/database');

const stamp = Date.now(), pw = 'Passw0rdOK1';
const adminEmail = `tlearning${stamp}a@example.com`, learnerEmail = `tlearning${stamp}l@example.com`;
let server, base, dbUp = false, adminTok, learnerTok, lessonId, slug, quizId, qIds;

const call = (path, { method = 'GET', body, tok } = {}) => fetch(base + '/api/v1' + path, {
  method, headers: { 'content-type': 'application/json', 'x-mb-client': 'web', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const json = async (r) => r.json();

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  const [u] = await pool.query("INSERT INTO users (public_id,email,password_hash,status,email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), adminEmail, await bcrypt.hash(pw, 10)]);
  await pool.query("INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?, 'A', 'D')", [u.insertId]);
  await pool.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'super_admin'", [u.insertId]);
  await call('/auth/register', { method: 'POST', body: { role: 'learner', first_name: 'Lola', last_name: 'Bello', email: learnerEmail, password: pw, date_of_birth: '2012-01-01', level: 'secondary', class_code: 'JSS1', guardian_email: 'g@example.com' } });
  adminTok = (await json(await call('/auth/login', { method: 'POST', body: { email: adminEmail, password: pw } }))).data.access_token;
  learnerTok = (await json(await call('/auth/login', { method: 'POST', body: { email: learnerEmail, password: pw } }))).data.access_token;
});
test.after(async () => {
  try {
    if (dbUp) {
      await pool.query("DELETE FROM quiz_attempts WHERE quiz_id IN (SELECT id FROM quizzes WHERE title LIKE ?)", [`T${stamp}%`]);
      await pool.query('DELETE FROM quizzes WHERE title LIKE ?', [`T${stamp}%`]);
      await pool.query('DELETE FROM lessons WHERE title LIKE ?', [`T${stamp}%`]);
      await pool.query('DELETE FROM users WHERE email LIKE ?', [`tlearning${stamp}%@example.com`]);
    }
  } finally {
    server.close(); await pool.end();
  }
});
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

const lesson = () => ({ title: `T${stamp} lesson`, subject_slug: 'mathematics', level: 'secondary', class_code: 'JSS1', topic: 'Test', sections: [{ body: 'one' }, { body: 'two' }] });

test('learners cannot use admin endpoints; anonymous cannot use learner endpoints', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/admin/lessons', { tok: learnerTok })).status, 403);
  assert.strictEqual((await call('/admin/lessons')).status, 401);
  assert.strictEqual((await call('/learner/dashboard')).status, 401);
  assert.strictEqual((await call('/learner/dashboard', { tok: adminTok })).status, 403);
});
test('draft lessons are invisible; publishing needs sections; published lessons appear', async (t) => {
  if (need(t)) return;
  const bad = await call('/admin/lessons', { method: 'POST', tok: adminTok, body: { ...lesson(), sections: [] } });
  assert.strictEqual(bad.status, 400);
  const c = await json(await call('/admin/lessons', { method: 'POST', tok: adminTok, body: lesson() }));
  lessonId = c.data.id; slug = c.data.slug;
  assert.strictEqual((await call(`/lessons/${slug}`)).status, 404, 'draft hidden');
  assert.strictEqual((await call(`/admin/lessons/${lessonId}/publish`, { method: 'POST', tok: adminTok })).status, 200);
  const r = await json(await call(`/lessons/${slug}`));
  assert.strictEqual(r.data.sections.length, 2);
  const list = await json(await call('/lessons?limit=50'));
  assert.ok(list.data.some((l) => l.slug === slug));
  await call(`/admin/lessons/${lessonId}/unpublish`, { method: 'POST', tok: adminTok });
  assert.strictEqual((await call(`/lessons/${slug}`)).status, 404, 'unpublished hidden');
  await call(`/admin/lessons/${lessonId}/publish`, { method: 'POST', tok: adminTok });
});
test('quiz creation validates questions; learner view hides all answers', async (t) => {
  if (need(t)) return;
  const badQ = await call('/admin/quizzes', { method: 'POST', tok: adminTok, body: { title: `T${stamp} q`, questions: [{ question_type: 'multiple_choice', prompt: 'x', options: [{ option_text: 'a', is_correct: true }, { option_text: 'b', is_correct: true }] }] } });
  assert.strictEqual(badQ.status, 400);
  const c = await json(await call('/admin/quizzes', { method: 'POST', tok: adminTok, body: { lesson_id: lessonId, title: `T${stamp} quiz`, quiz_type: 'graded', max_attempts: 2, pass_mark: 50, questions: [
    { question_type: 'multiple_choice', prompt: '2+2?', marks: 2, explanation: 'four', options: [{ option_text: '4', is_correct: true }, { option_text: '5', is_correct: false }] },
    { question_type: 'true_false', prompt: 'Sky is green', true_false_answer: false },
    { question_type: 'short_answer', prompt: 'Capital of Nigeria?', accepted_answers: ['Abuja'] }] } }));
  quizId = c.data.id;
  assert.strictEqual((await call(`/learner/quizzes/${quizId}`, { tok: learnerTok })).status, 404, 'draft quiz hidden');
  await call(`/admin/quizzes/${quizId}/publish`, { method: 'POST', tok: adminTok });
  const q = await json(await call(`/learner/quizzes/${quizId}`, { tok: learnerTok }));
  const raw = JSON.stringify(q);
  assert.ok(!/is_correct|accepted_answers|explanation|Abuja/.test(raw), 'no answer leakage');
  qIds = q.data.questions;
});
test('server grades; idempotent resubmission; attempt limit; learner cannot set a score', async (t) => {
  if (need(t)) return;
  const q = await json(await call(`/learner/quizzes/${quizId}`, { tok: learnerTok }));
  const [mcq, tfq, sa] = q.data.questions;
  const uuid = crypto.randomUUID();
  const body = { client_uuid: uuid, score: 999, percentage: 100, answers: [{ question_id: mcq.id, option_id: mcq.options[1].id }, { question_id: tfq.id, option_id: tfq.options.find((o) => o.option_text === 'False').id }, { question_id: sa.id, answer_text: ' abuja ' }] };
  const r1 = await json(await call(`/learner/quizzes/${quizId}/attempts`, { method: 'POST', tok: learnerTok, body }));
  assert.strictEqual(r1.data.score, 2, 'client-sent score ignored; 1 + 1 marks earned');
  assert.strictEqual(r1.data.max_score, 4); assert.ok(r1.data.passed === true);
  assert.ok(!('correct_answer' in r1.data.review[0]), 'graded quiz hides answers while attempts remain');
  const r2 = await call(`/learner/quizzes/${quizId}/attempts`, { method: 'POST', tok: learnerTok, body });
  assert.strictEqual(r2.status, 200); assert.strictEqual((await json(r2)).data.duplicate, true);
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM quiz_attempts WHERE client_uuid = ?', [uuid]); assert.strictEqual(n.n, 1);
  const r3 = await json(await call(`/learner/quizzes/${quizId}/attempts`, { method: 'POST', tok: learnerTok, body: { ...body, client_uuid: crypto.randomUUID() } }));
  assert.ok('correct_answer' in r3.data.review[0], 'answers revealed once attempts are used up');
  assert.strictEqual((await call(`/learner/quizzes/${quizId}/attempts`, { method: 'POST', tok: learnerTok, body: { ...body, client_uuid: crypto.randomUUID() } })).status, 403);
});
test('progress: time accumulates, completion sticks, duplicates are ignored, older clock cannot rewind position', async (t) => {
  if (need(t)) return;
  const p = (body) => call(`/learner/lessons/${slug}/progress`, { method: 'POST', tok: learnerTok, body });
  const id1 = crypto.randomUUID();
  await p({ client_uuid: id1, last_section_position: 2, time_spent_delta: 30, client_updated_at: '2026-11-15T10:00:00.000Z' });
  const dup = await json(await p({ client_uuid: id1, last_section_position: 2, time_spent_delta: 30, client_updated_at: '2026-11-15T10:00:00.000Z' }));
  assert.strictEqual(dup.data.duplicate, true);
  await p({ last_section_position: 1, time_spent_delta: 10, client_updated_at: '2026-11-15T09:00:00.000Z' });
  await p({ last_section_position: 2, time_spent_delta: 5, completed: true });
  await p({ last_section_position: 0, time_spent_delta: 0, completed: false });
  const s = await json(await call(`/learner/lessons/${slug}/state`, { tok: learnerTok }));
  assert.strictEqual(s.data.progress.time_spent_seconds, 45); assert.strictEqual(s.data.progress.status, 'completed');
  assert.strictEqual(s.data.progress.last_section_position, 2);
});
test('bookmarks, dashboard figures and profile update come from real records', async (t) => {
  if (need(t)) return;
  await call(`/learner/bookmarks/${slug}`, { method: 'PUT', tok: learnerTok });
  assert.ok((await json(await call('/learner/bookmarks', { tok: learnerTok }))).data.some((b) => b.slug === slug));
  const d = (await json(await call('/learner/dashboard', { tok: learnerTok }))).data;
  assert.ok(d.stats.lessons_completed >= 1); assert.ok(d.stats.quiz_attempts >= 2); assert.ok(d.stats.streak_days >= 1);
  assert.ok(d.subject_performance.some((s) => s.subject === 'Mathematics'));
  const up = await call('/learner/profile', { method: 'PATCH', tok: learnerTok, body: { state: 'Lagos', daily_goal_minutes: 30, interests: ['Maths'] } });
  assert.strictEqual((await json(up)).data.state, 'Lagos');
  assert.strictEqual((await call('/learner/profile', { method: 'PATCH', tok: learnerTok, body: { class_code: 'L100' } })).status, 400, 'class must match level');
  assert.strictEqual((await call('/learner/profile', { method: 'PATCH', tok: learnerTok, body: { role: 'super_admin' } })).status, 400);
});
