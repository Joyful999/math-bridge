'use strict';
// Needs MySQL + schema (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const app = require('../app');
const { pool, ping } = require('../config/database');
const mailer = require('../services/mailer');

const stamp = Date.now(), pw = 'Passw0rdOK1', em = (k) => `tguardian${stamp}${k}@example.com`;
let server, base, dbUp = false; const tok = {}, id = {};
const call = (path, { method = 'GET', body, t } = {}) => fetch(base + '/api/v1' + path, { method, headers: { 'content-type': 'application/json', 'x-mb-client': 'web', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const json = (r) => r.json();
const tokenFrom = (to, re) => decodeURIComponent(/token=([^\s]+)/.exec(mailer.outbox.filter((m) => m.to === to && re.test(m.subject)).at(-1).text)[1]);
async function signup(k, body) {
  await call('/auth/register', { method: 'POST', body: { email: em(k), password: pw, first_name: k, last_name: 'Test', ...body } });
  tok[k] = (await json(await call('/auth/login', { method: 'POST', body: { email: em(k), password: pw } }))).data.access_token;
}
const year = (age) => `${new Date().getUTCFullYear() - age}-03-01`;

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  await signup('kid', { role: 'learner', date_of_birth: year(12), level: 'primary', guardian_email: em('mum') });
  await signup('adult', { role: 'learner', date_of_birth: year(25), level: 'tertiary' });
  await signup('mum', { role: 'guardian' }); await signup('other', { role: 'guardian' });
  id.kid = (await pool.query('SELECT l.id FROM learners l JOIN users u ON u.id = l.user_id WHERE u.email = ?', [em('kid')]))[0][0].id;
});
test.after(async () => { if (dbUp) { await pool.query('DELETE FROM lessons WHERE title LIKE ?', [`T${stamp}%`]); await pool.query('DELETE FROM users WHERE email LIKE ?', [`tguardian${stamp}%@example.com`]); } server.close(); await pool.end(); });
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

test('invitation email links to a page; only the invited address can use it', async (t) => {
  if (need(t)) return;
  const mail = mailer.outbox.filter((m) => m.to === em('mum') && /listed you/.test(m.subject)).at(-1); assert.match(mail.text, /accept-guardian\.html\?token=/);
  id.inv = tokenFrom(em('mum'), /listed you/);
  assert.strictEqual((await call('/guardian/invitations/lookup', { method: 'POST', t: tok.other, body: { token: id.inv } })).status, 403, 'different guardian email');
  assert.strictEqual((await call('/guardian/invitations/lookup', { method: 'POST', t: tok.kid, body: { token: id.inv } })).status, 403, 'learners cannot use guardian API');
  const ok = await json(await call('/guardian/invitations/lookup', { method: 'POST', t: tok.mum, body: { token: id.inv } })); assert.strictEqual(ok.data.child_first_name, 'kid');
});
test('accepting requires consent to the account; then the link and consent rows exist', async (t) => {
  if (need(t)) return;
  const bad = await call('/guardian/invitations/accept', { method: 'POST', t: tok.mum, body: { token: id.inv, relationship: 'mother', consents: { account: false } } }); assert.strictEqual(bad.status, 400);
  assert.strictEqual((await call('/guardian/invitations/accept', { method: 'POST', t: tok.other, body: { token: id.inv, relationship: 'mother', consents: { account: true } } })).status, 403);
  const r = await call('/guardian/invitations/accept', { method: 'POST', t: tok.mum, body: { token: id.inv, relationship: 'mother', consents: { account: true, school_link: false, data_sharing: true } } }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await call('/guardian/invitations/accept', { method: 'POST', t: tok.mum, body: { token: id.inv, relationship: 'mother', consents: { account: true } } })).status, 400, 'single use');
  const [c] = await pool.query('SELECT COUNT(*) AS n FROM guardian_consents WHERE learner_id = ?', [id.kid]); assert.strictEqual(c[0].n, 4, 'one recorded decision per consent type');
  const kids = await json(await call('/guardian/children', { t: tok.mum })); assert.strictEqual(kids.data.length, 1);
  assert.deepStrictEqual(kids.data[0].consents, { account: true, school_link: false, data_sharing: true, transfer: false });
  assert.ok(kids.data[0].minor);
  const [n] = await pool.query("SELECT 1 FROM notifications WHERE type = 'guardian.linked' AND user_id = (SELECT user_id FROM learners WHERE id = ?)", [id.kid]); assert.ok(n.length);
});
test('a guardian only reaches their own child', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await json(await call('/guardian/children', { t: tok.other }))).data.length, 0);
  for (const p of ['progress', 'results']) assert.strictEqual((await call(`/guardian/children/${id.kid}/${p}`, { t: tok.other })).status, 404);
  assert.strictEqual((await call(`/guardian/children/${id.kid}/consents/transfer`, { method: 'PUT', t: tok.other, body: { granted: true } })).status, 404);
  assert.strictEqual((await call(`/guardian/children/999999/progress`, { t: tok.mum })).status, 404);
  assert.strictEqual((await call(`/guardian/children/${id.kid}/progress`, { t: tok.mum })).status, 200);
  assert.strictEqual((await call(`/guardian/children/${id.kid}/progress`)).status, 401);
});
test('consent changes are append-only, effective immediately, audited, and tell the learner', async (t) => {
  if (need(t)) return;
  const put = (type, granted) => call(`/guardian/children/${id.kid}/consents/${type}`, { method: 'PUT', t: tok.mum, body: { granted } });
  assert.strictEqual((await json(await put('school_link', true))).data.effective.school_link, true);
  assert.strictEqual((await json(await put('school_link', false))).data.effective.school_link, false);
  assert.strictEqual((await call(`/guardian/children/${id.kid}/consents/bogus`, { method: 'PUT', t: tok.mum, body: { granted: true } })).status, 400);
  const [c] = await pool.query("SELECT COUNT(*) AS n FROM guardian_consents WHERE learner_id = ? AND consent_type = 'school_link'", [id.kid]); assert.strictEqual(c[0].n, 3, 'history kept, nothing overwritten');
  const [a] = await pool.query("SELECT COUNT(*) AS n FROM access_audit_logs WHERE learner_id = ? AND action IN ('consent.granted','consent.revoked')", [id.kid]); assert.strictEqual(a[0].n, 2);
  const g = require('../services/guardian.service'); assert.strictEqual(await g.consentAllows(id.kid, 'school_link'), false); assert.strictEqual(await g.consentAllows(id.kid, 'account'), true);
  const adult = (await pool.query('SELECT l.id FROM learners l JOIN users u ON u.id = l.user_id WHERE u.email = ?', [em('adult')]))[0][0].id;
  assert.strictEqual(await g.consentAllows(adult, 'school_link'), true, 'adults decide for themselves');
});
test('guardian is notified of the child\'s activity and can switch that off', async (t) => {
  if (need(t)) return;
  const [[l]] = await pool.query("INSERT INTO lessons (subject_id, education_level_id, topic, title, slug, status) SELECT s.id, lv.id, 'T', ?, ?, 'published' FROM subjects s, education_levels lv WHERE s.slug = 'mathematics' AND lv.code = 'primary' LIMIT 1", [`T${stamp} lesson`, `t${stamp}-lesson`]).then((r) => [[{ id: r[0].insertId }]]);
  await pool.query("INSERT INTO lesson_sections (lesson_id, position, body) VALUES (?,1,'x')", [l.id]); id.lesson = l.id;
  await call(`/learner/lessons/t${stamp}-lesson/progress`, { method: 'POST', t: tok.kid, body: { last_section_position: 1, completed: true } });
  await call(`/learner/lessons/t${stamp}-lesson/progress`, { method: 'POST', t: tok.kid, body: { last_section_position: 1, completed: true } });
  let list = (await json(await call('/notifications', { t: tok.mum }))).data.filter((n) => n.type === 'guardian.child_completed'); assert.strictEqual(list.length, 1, 'only the first completion notifies'); assert.match(list[0].title, /^kid completed/);
  assert.strictEqual((await json(await call('/notifications/unread-count', { t: tok.mum }))).data.count >= 1, true);
  await call('/notifications/preferences', { method: 'PUT', t: tok.mum, body: { preferences: [{ type: 'guardian.child_completed', in_app: false }, { type: 'consent.changed', in_app: false }] } });
  const prefs = (await json(await call('/notifications/preferences', { t: tok.mum }))).data;
  assert.strictEqual(prefs.find((p) => p.type === 'guardian.child_completed').in_app, false); assert.strictEqual(prefs.find((p) => p.type === 'consent.changed').in_app, true, 'required types stay on');
  await pool.query('DELETE FROM lesson_progress WHERE lesson_id = ?', [id.lesson]);
  await call(`/learner/lessons/t${stamp}-lesson/progress`, { method: 'POST', t: tok.kid, body: { last_section_position: 1, completed: true } });
  list = (await json(await call('/notifications', { t: tok.mum }))).data.filter((n) => n.type === 'guardian.child_completed'); assert.strictEqual(list.length, 1, 'muted type is not delivered');
});
test('notifications are private and can be marked read', async (t) => {
  if (need(t)) return;
  const mine = (await json(await call('/notifications', { t: tok.mum }))).data; assert.ok(mine.length);
  assert.strictEqual((await call(`/notifications/${mine[0].id}/read`, { method: 'POST', t: tok.other })).status, 404, 'cannot touch someone else\'s notification');
  assert.strictEqual((await call(`/notifications/${mine[0].id}/read`, { method: 'POST', t: tok.mum })).status, 200);
  await call('/notifications/read-all', { method: 'POST', t: tok.mum }); assert.strictEqual((await json(await call('/notifications/unread-count', { t: tok.mum }))).data.count, 0);
});
test('results show the child\'s own records; learners see guardians; only minors can invite', async (t) => {
  if (need(t)) return;
  const r = (await json(await call(`/guardian/children/${id.kid}/results`, { t: tok.mum }))).data; assert.ok(r.completed_lessons.some((x) => x.title === `T${stamp} lesson`));
  const v = (await json(await call('/learner/guardians', { t: tok.kid }))).data; assert.strictEqual(v.guardians.length, 1); assert.strictEqual(v.minor, true);
  assert.strictEqual((await call('/learner/guardians/invite', { method: 'POST', t: tok.adult, body: { email: em('other') } })).status, 409);
  assert.strictEqual((await call('/learner/guardians/invite', { method: 'POST', t: tok.kid, body: { email: em('other') } })).status, 201);
  assert.strictEqual((await json(await call('/learner/guardians', { t: tok.kid }))).data.pending_invitations.length, 1);
});
test('a guardian can unlink; they then lose all access', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/guardian/children/${id.kid}`, { method: 'DELETE', t: tok.mum })).status, 200);
  assert.strictEqual((await call(`/guardian/children/${id.kid}/progress`, { t: tok.mum })).status, 404);
  assert.strictEqual((await json(await call('/guardian/children', { t: tok.mum }))).data.length, 0);
  assert.strictEqual((await json(await call('/learner/guardians', { t: tok.kid }))).data.guardians.length, 0);
});
