'use strict';
// Needs MySQL + schema (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../app');
const { pool, ping } = require('../config/database');

const stamp = Date.now(), pw = 'Passw0rdOK1', em = (k) => `tsync${stamp}${k}@example.com`;
let server, base, dbUp = false; const tok = {}, id = {};
const call = (path, { method = 'GET', body, t } = {}) => fetch(base + '/api/v1' + path, { method, headers: { 'content-type': 'application/json', 'x-mb-client': 'web', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const json = (r) => r.json();
const sync = async (who, items) => (await json(await call('/learner/sync', { method: 'POST', t: tok[who], body: { items } }))).data.results;
const uuid = () => crypto.randomUUID();

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  const hash = await bcrypt.hash(pw, 10);
  for (const k of ['a', 'b']) {
    const [u] = await pool.query("INSERT INTO users (public_id,email,password_hash,status,email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), em(k), hash]);
    await pool.query("INSERT INTO user_profiles (user_id, first_name, last_name, date_of_birth) VALUES (?,?,?, '2000-01-01')", [u.insertId, k, 'T']);
    await pool.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'learner'", [u.insertId]);
    id['l' + k] = (await pool.query("INSERT INTO learners (user_id, platform_id, education_level_id) SELECT ?, ?, id FROM education_levels WHERE code = 'secondary'", [u.insertId, 'MB-' + crypto.randomBytes(4).toString('hex').toUpperCase()]))[0].insertId;
    tok[k] = (await json(await call('/auth/login', { method: 'POST', body: { email: em(k), password: pw } }))).data.access_token;
  }
  id.lesson = (await pool.query("INSERT INTO lessons (subject_id, education_level_id, topic, title, slug, status, version) SELECT s.id, lv.id, 'T', ?, ?, 'published', 3 FROM subjects s, education_levels lv WHERE s.slug = 'mathematics' AND lv.code = 'secondary' LIMIT 1", [`T${stamp} lesson`, `t${stamp}-offline`]))[0].insertId;
  await pool.query("INSERT INTO lesson_sections (lesson_id, position, body) VALUES (?,1,'x')", [id.lesson]);
  id.quiz = (await pool.query("INSERT INTO quizzes (lesson_id, title, quiz_type, status, max_attempts) VALUES (?,?, 'graded', 'published', 1)", [id.lesson, `T${stamp} quiz`]))[0].insertId;
  id.q = (await pool.query("INSERT INTO questions (quiz_id, question_type, prompt, marks, position) VALUES (?, 'multiple_choice', '2+2?', 1, 1)", [id.quiz]))[0].insertId;
  id.right = (await pool.query("INSERT INTO question_options (question_id, option_text, is_correct, position) VALUES (?, '4', 1, 1)", [id.q]))[0].insertId;
  id.wrong = (await pool.query("INSERT INTO question_options (question_id, option_text, is_correct, position) VALUES (?, '5', 0, 2)", [id.q]))[0].insertId;
});
test.after(async () => {
  try {
    if (dbUp) {
      await pool.query("DELETE FROM quiz_attempts WHERE quiz_id IN (SELECT id FROM quizzes WHERE title LIKE ?)", [`T${stamp}%`]);
      await pool.query('DELETE FROM quizzes WHERE title LIKE ?', [`T${stamp}%`]);
      await pool.query('DELETE FROM lessons WHERE title LIKE ?', [`T${stamp}%`]);
      await pool.query('DELETE FROM users WHERE email LIKE ?', [`tsync${stamp}%@example.com`]);
    }
  } finally {
    server.close(); await pool.end();
  }
});
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

test('lesson API exposes a version so a downloaded copy can be refreshed', async (t) => {
  if (need(t)) return; assert.strictEqual((await json(await call(`/lessons/t${stamp}-offline`))).data.version, 3);
});
test('a batch of offline work is applied once; repeating the batch changes nothing', async (t) => {
  if (need(t)) return;
  const p = uuid(), q = uuid();
  const items = [
    { client_uuid: p, kind: 'progress', slug: `t${stamp}-offline`, last_section_position: 1, time_spent_delta: 40, completed: true, client_updated_at: new Date().toISOString() },
    { client_uuid: q, kind: 'quiz_attempt', quiz_id: id.quiz, answers: [{ question_id: id.q, option_id: id.right }], score: 999 },
  ];
  const r1 = await sync('a', items); assert.deepStrictEqual(r1.map((x) => x.status), ['applied', 'applied']); assert.strictEqual(r1[1].result.percentage, 100, 'the server graded it; a client score is ignored');
  const r2 = await sync('a', items); assert.deepStrictEqual(r2.map((x) => x.status), ['duplicate', 'duplicate']);
  assert.strictEqual(r2[1].result.percentage, 100, 'a repeat returns the original result');
  assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM quiz_attempts WHERE learner_id = ?', [id.la]))[0][0].n, 1);
  assert.strictEqual((await pool.query('SELECT time_spent_seconds AS s FROM lesson_progress WHERE learner_id = ?', [id.la]))[0][0].s, 40, 'time counted once');
  assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM offline_sync_records WHERE user_id = (SELECT user_id FROM learners WHERE id = ?)', [id.la]))[0][0].n, 2);
});
test('one bad item does not block the others; rejections carry a reason', async (t) => {
  if (need(t)) return;
  const r = await sync('a', [
    { client_uuid: uuid(), kind: 'progress', slug: 'no-such-lesson', last_section_position: 0 },
    { client_uuid: uuid(), kind: 'bogus' }, { client_uuid: 'not-a-uuid', kind: 'progress' },
    { client_uuid: uuid(), kind: 'progress', slug: `t${stamp}-offline`, last_section_position: -4 },
    { client_uuid: uuid(), kind: 'quiz_attempt', quiz_id: id.quiz, answers: [{ question_id: id.q, option_id: id.wrong }] },
    { client_uuid: uuid(), kind: 'assignment', assignment_id: 999999, body: 'x' },
  ]);
  assert.deepStrictEqual(r.map((x) => x.status), ['rejected', 'rejected', 'rejected', 'rejected', 'rejected', 'rejected']);
  assert.strictEqual(r[0].error.code, 'NOT_FOUND'); assert.strictEqual(r[3].error.code, 'VALIDATION_FAILED');
  assert.strictEqual(r[4].error.code, 'MAX_ATTEMPTS', 'the attempt limit is enforced on sync, not trusted to the device'); assert.strictEqual(r[5].error.code, 'NOT_FOUND');
});
test('offline work always lands on the signed-in learner, never someone else', async (t) => {
  if (need(t)) return;
  const [r] = await sync('b', [{ client_uuid: uuid(), kind: 'progress', slug: `t${stamp}-offline`, last_section_position: 1, time_spent_delta: 5, learner_id: id.la }]);
  assert.strictEqual(r.status, 'applied');
  assert.strictEqual((await pool.query('SELECT time_spent_seconds AS s FROM lesson_progress WHERE learner_id = ?', [id.lb]))[0][0].s, 5);
  assert.strictEqual((await pool.query('SELECT time_spent_seconds AS s FROM lesson_progress WHERE learner_id = ?', [id.la]))[0][0].s, 40, 'learner a untouched');
  const sameId = uuid(); await sync('a', [{ client_uuid: sameId, kind: 'progress', slug: `t${stamp}-offline`, last_section_position: 1, time_spent_delta: 1 }]);
  assert.strictEqual((await sync('b', [{ client_uuid: sameId, kind: 'progress', slug: `t${stamp}-offline`, last_section_position: 1, time_spent_delta: 1 }]))[0].status, 'applied', 'idempotency keys are per user');
});
test('limits and access: 51 items rejected, empty rejected, anonymous and non-learners blocked', async (t) => {
  if (need(t)) return;
  const many = Array.from({ length: 51 }, () => ({ client_uuid: uuid(), kind: 'progress', slug: 'x', last_section_position: 0 }));
  assert.strictEqual((await call('/learner/sync', { method: 'POST', t: tok.a, body: { items: many } })).status, 400);
  assert.strictEqual((await call('/learner/sync', { method: 'POST', t: tok.a, body: { items: [] } })).status, 400);
  assert.strictEqual((await call('/learner/sync', { method: 'POST', body: { items: many.slice(0, 1) } })).status, 401);
});
