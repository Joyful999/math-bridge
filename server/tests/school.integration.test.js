'use strict';
// Needs MySQL + schema (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../app');
const { pool, ping } = require('../config/database');
const mailer = require('../services/mailer');

const stamp = Date.now(), pw = 'Passw0rdOK1';
const E = { sa: `tschool${stamp}sa@example.com`, a1: `tschool${stamp}a1@example.com`, a2: `tschool${stamp}a2@example.com`, tch: `tschool${stamp}tc@example.com` };
let server, base, dbUp = false, tok = {}, inst1, inst2, sessionId, classId, membershipId, invToken;
const PDF = Buffer.from('%PDF-1.4\n%test\n');

const call = (path, { method = 'GET', body, t, form } = {}) => fetch(base + '/api/v1' + path, {
  method, headers: { ...(form ? {} : { 'content-type': 'application/json' }), 'x-mb-client': 'web', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: form || (method !== 'GET' && method !== 'HEAD' && body ? JSON.stringify(body) : undefined) });
const json = (r) => r.json();
const login = async (email) => (await json(await call('/auth/login', { method: 'POST', body: { email, password: pw } }))).data.access_token;
const school = (name, email) => ({ name, type: 'secondary_school', email: `tschool${stamp}${name.length}@example.com`, state: 'Lagos', admin: { first_name: 'Ada', last_name: 'Head', email, password: pw } });
const upload = (t, buf, name = 'doc.pdf') => { const f = new FormData(); f.append('doc_type', 'CAC certificate'); f.append('file', new Blob([buf]), name); return call('/school/documents', { method: 'POST', t, form: f }); };

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  const [u] = await pool.query("INSERT INTO users (public_id,email,password_hash,status,email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), E.sa, await bcrypt.hash(pw, 10)]);
  await pool.query("INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?, 'S', 'A')", [u.insertId]);
  await pool.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'super_admin'", [u.insertId]);
  tok.sa = await login(E.sa);
});
test.after(async () => {
  if (dbUp) {
    await pool.query('DELETE FROM institutions WHERE email LIKE ?', [`tschool${stamp}%@example.com`]);
    await pool.query('DELETE FROM users WHERE email LIKE ?', [`tschool${stamp}%@example.com`]);
  }
  server.close(); await pool.end();
});
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

test('institutions register as pending; duplicate admin email gives the same response', async (t) => {
  if (need(t)) return;
  const r1 = await call('/institutions/register', { method: 'POST', body: school('Alpha College', E.a1) });
  assert.strictEqual(r1.status, 201);
  const r2 = await call('/institutions/register', { method: 'POST', body: school('Alpha College', E.a1) });
  assert.deepStrictEqual(await json(r2), await json(await call('/institutions/register', { method: 'POST', body: school('Alpha College', E.a1) })));
  assert.strictEqual((await call('/institutions/register', { method: 'POST', body: school('Beta Academy', E.a2) })).status, 201);
  assert.ok(mailer.outbox.some((m) => m.to === E.a1 && /Welcome/.test(m.subject)));
  assert.ok(mailer.outbox.some((m) => m.to === E.a2 && /Welcome/.test(m.subject)));
  assert.ok(mailer.outbox.filter((m) => [E.a1, E.a2].includes(m.to) && /Welcome/.test(m.subject)).every((m) => !/verify-email\.html|token=/.test(m.text)));
  tok.a1 = await login(E.a1); tok.a2 = await login(E.a2);
  const o = await json(await call('/school/overview', { t: tok.a1 }));
  assert.strictEqual(o.data.institution.status, 'pending'); inst1 = true;
  const rows = await json(await call('/admin/institutions?status=pending', { t: tok.sa }));
  assert.ok(rows.data.some((i) => i.name === 'Alpha College'));
  const [[a]] = await pool.query("SELECT id FROM institutions WHERE name = 'Alpha College' AND email LIKE ? ORDER BY id DESC LIMIT 1", [`tschool${stamp}%`]); inst1 = a.id;
  const [[b]] = await pool.query("SELECT id FROM institutions WHERE name = 'Beta Academy' AND email LIKE ? ORDER BY id DESC LIMIT 1", [`tschool${stamp}%`]); inst2 = b.id;
});
test('pending institution cannot manage classes or teachers', async (t) => {
  if (need(t)) return;
  for (const [m, p] of [['GET', '/school/classes'], ['POST', '/school/sessions'], ['POST', '/school/teachers/invite']]) {
    const r = await call(p, { method: m, t: tok.a1, body: {} }); assert.strictEqual(r.status, 403); assert.strictEqual((await json(r)).error.code, 'INSTITUTION_NOT_APPROVED');
  }
});
test('document upload checks real file type and approval needs a document', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await upload(tok.a1, Buffer.from('<html>evil</html>'), 'x.pdf')).status, 400, 'fake PDF rejected');
  assert.strictEqual((await call(`/admin/institutions/${inst1}/approve`, { method: 'POST', t: tok.sa })).status, 422, 'no documents yet');
  assert.strictEqual((await upload(tok.a1, PDF)).status, 201);
  const d = await json(await call(`/admin/institutions/${inst1}`, { t: tok.sa })); assert.strictEqual(d.data.documents.length, 1);
  const dl = await call(`/admin/institutions/${inst1}/documents/${d.data.documents[0].id}`, { t: tok.sa }); assert.strictEqual(dl.status, 200);
  assert.strictEqual((await call(`/admin/institutions/${inst1}/documents/${d.data.documents[0].id}`, { t: tok.a1 })).status, 403, 'school cannot use admin download');
});
test('only super admin can approve; approval notifies the school', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/admin/institutions/${inst1}/approve`, { method: 'POST', t: tok.a1 })).status, 403);
  assert.strictEqual((await call(`/admin/institutions/${inst1}/approve`, { method: 'POST', t: tok.sa })).status, 200);
  assert.strictEqual((await call(`/admin/institutions/${inst1}/approve`, { method: 'POST', t: tok.sa })).status, 409, 'cannot approve twice');
  const [n] = await pool.query("SELECT 1 FROM notifications WHERE type = 'institution.approved' AND user_id = (SELECT user_id FROM institution_memberships WHERE institution_id = ? LIMIT 1)", [inst1]); assert.ok(n.length);
  const [al] = await pool.query("SELECT 1 FROM audit_logs WHERE action = 'institution.approved' AND entity_id = ?", [inst1]); assert.ok(al.length);
});
test('approved school builds sessions, classes and subjects', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/school/sessions', { method: 'POST', t: tok.a1, body: { name: '2026/2027', starts_on: '2026-09-01', ends_on: '2025-01-01' } })).status, 400);
  sessionId = (await json(await call('/school/sessions', { method: 'POST', t: tok.a1, body: { name: '2026/2027', starts_on: '2026-09-01', ends_on: '2027-07-30' } }))).data.id;
  assert.strictEqual((await call(`/school/sessions/${sessionId}/current`, { method: 'POST', t: tok.a1 })).status, 200);
  classId = (await json(await call('/school/classes', { method: 'POST', t: tok.a1, body: { name: 'JSS 1A', academic_session_id: sessionId, class_code: 'JSS1' } }))).data.id;
  assert.strictEqual((await call('/school/classes', { method: 'POST', t: tok.a1, body: { name: 'JSS 1A', academic_session_id: sessionId } })).status, 409, 'duplicate class name');
  assert.strictEqual((await call(`/school/classes/${classId}/subjects`, { method: 'POST', t: tok.a1, body: { subject_slug: 'mathematics' } })).status, 201);
  assert.strictEqual((await call('/school/programmes', { method: 'POST', t: tok.a1, body: { name: 'Maths' } })).status, 422, 'programmes only for higher institutions');
  const o = await json(await call('/school/overview', { t: tok.a1 })); assert.strictEqual(o.data.counts.classes, 1);
});
test('teacher invitation: accept creates account, membership and role; token is single-use', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/school/teachers/invite', { method: 'POST', t: tok.a1, body: { email: E.tch, first_name: 'Tunde', last_name: 'Ojo' } })).status, 201);
  const m = mailer.outbox.filter((x) => x.to === E.tch).at(-1); invToken = decodeURIComponent(/token=([^\s]+)/.exec(m.text)[1]);
  assert.strictEqual((await call('/invitations/accept', { method: 'POST', body: { token: invToken } })).status, 400, 'new account needs a password');
  assert.strictEqual((await call('/invitations/accept', { method: 'POST', body: { token: invToken, password: pw } })).status, 200);
  assert.strictEqual((await call('/invitations/accept', { method: 'POST', body: { token: invToken, password: pw } })).status, 400, 'single use');
  tok.tch = await login(E.tch);
  const list = await json(await call('/school/teachers', { t: tok.a1 })); membershipId = list.data[0].membership_id; assert.strictEqual(list.data.length, 1);
});
test('assigning a teacher: teacher sees only their own classes', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/school/teacher-assignments', { method: 'POST', t: tok.a1, body: { membership_id: membershipId, class_id: classId, subject_slug: 'mathematics' } })).status, 201);
  assert.strictEqual((await call('/school/teacher-assignments', { method: 'POST', t: tok.a1, body: { membership_id: membershipId, class_id: classId, subject_slug: 'mathematics' } })).status, 409);
  const o = await json(await call('/teacher/overview', { t: tok.tch })); assert.strictEqual(o.data.assignments.length, 1); assert.strictEqual(o.data.assignments[0].class_name, 'JSS 1A');
  assert.strictEqual((await call('/school/overview', { t: tok.tch })).status, 403, 'teacher is not a school admin');
});
test('schools are isolated from each other', async (t) => {
  if (need(t)) return;
  await pool.query("UPDATE institutions SET status = 'approved' WHERE id = ?", [inst2]);
  assert.strictEqual((await call(`/school/classes/${classId}`, { t: tok.a2 })).status, 404, 'cannot read another school class');
  assert.strictEqual((await call('/school/teacher-assignments', { method: 'POST', t: tok.a2, body: { membership_id: membershipId, class_id: classId, subject_slug: 'mathematics' } })).status, 404);
  assert.strictEqual((await call(`/school/teachers/${membershipId}`, { method: 'DELETE', t: tok.a2 })).status, 404);
  assert.strictEqual((await call('/school/classes', { method: 'POST', t: tok.a2, body: { name: 'X', academic_session_id: sessionId } })).status, 404, 'cannot use another school session');
  assert.deepStrictEqual((await json(await call('/school/classes', { t: tok.a2 }))).data, []);
});
test('removing a teacher drops assignments and the teacher role', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/school/teachers/${membershipId}`, { method: 'DELETE', t: tok.a1 })).status, 200);
  assert.strictEqual((await call('/teacher/overview', { t: tok.tch })).status, 403);
});
test('suspended institution loses access to management endpoints', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/admin/institutions/${inst1}/suspend`, { method: 'POST', t: tok.sa, body: { reason: 'Investigation' } })).status, 200);
  assert.strictEqual((await call('/school/classes', { t: tok.a1 })).status, 403);
});
