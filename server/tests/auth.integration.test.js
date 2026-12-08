'use strict';
// Needs MySQL running with the schema applied (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const app = require('../app');
const { pool, ping } = require('../config/database');
const mailer = require('../services/mailer');

const stamp = Date.now(), email = `tauth${stamp}@example.com`, pw = 'Passw0rdOK1';
let server, base, dbUp = false, jar = '', access = '', loginResponse;

const call = (path, { method = 'POST', body, auth, cookie } = {}) => fetch(base + '/api/v1/auth' + path, {
  method, headers: { 'content-type': 'application/json', 'x-mb-client': 'web', ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(cookie ? { cookie } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const rtFrom = (res) => { const c = res.headers.getSetCookie().find((x) => x.startsWith('mb_rt=')); return c ? c.split(';')[0] : ''; };
const lastToken = () => decodeURIComponent(/token=([^\s]+)/.exec(mailer.outbox.at(-1).text)[1]);

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
});
test.after(async () => {
  try {
    if (dbUp) await pool.query('DELETE FROM users WHERE email LIKE ?', [`tauth${stamp}%@example.com`]);
  } finally {
    server.close(); await pool.end();
  }
});

const body = { role: 'learner', first_name: 'Tola', last_name: 'Ade', email, password: pw, date_of_birth: '1999-03-04', level: 'tertiary' };

test('register, duplicate gives the same response, no enumeration', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const a = await call('/register', { body }); const b = await call('/register', { body });
  assert.strictEqual(a.status, 201); assert.strictEqual(b.status, 201);
  assert.deepStrictEqual(await a.json(), await b.json());
});
test('new registrations receive a welcome email and can log in immediately', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const welcome = mailer.outbox.filter((m) => m.to === email && /Welcome/.test(m.subject)).at(-1);
  assert.ok(welcome);
  assert.match(welcome.text, /log in now/i);
  assert.doesNotMatch(welcome.text, /verify-email\.html|token=/);
  const [[user]] = await pool.query('SELECT status FROM users WHERE email = ?', [email]);
  assert.strictEqual(user.status, 'active');
  const [[tokens]] = await pool.query('SELECT COUNT(*) AS count FROM email_verification_tokens WHERE user_id = (SELECT id FROM users WHERE email = ?)', [email]);
  assert.strictEqual(tokens.count, 0);
  loginResponse = await call('/login', { body: { email, password: pw } });
  assert.strictEqual(loginResponse.status, 200);
  jar = rtFrom(loginResponse); access = (await loginResponse.json()).data.access_token;
  await pool.query("UPDATE users SET status = 'pending' WHERE email = ?", [email]);
  const legacy = await call('/login', { body: { email, password: pw } });
  assert.strictEqual(legacy.status, 200, 'existing pending accounts can log in without verifying');
  const [[activated]] = await pool.query('SELECT status FROM users WHERE email = ?', [email]);
  assert.strictEqual(activated.status, 'active');
});
test('invalid credentials are rejected identically for wrong password and unknown email', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const a = await call('/login', { body: { email, password: 'WrongPass1' } });
  const b = await call('/login', { body: { email: 'nobody@example.com', password: 'WrongPass1' } });
  assert.strictEqual(a.status, 401); assert.strictEqual(b.status, 401);
  assert.strictEqual((await a.json()).error.message, (await b.json()).error.message);
});
test('login session can read /me with a learner ID', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  assert.ok(/mb_rt=/.test(jar));
  const set = loginResponse.headers.getSetCookie().find((x) => x.startsWith('mb_rt='));
  assert.match(set, /HttpOnly/i); assert.match(set, /SameSite=Strict/i);
  const me = await (await call('/me', { method: 'GET', auth: access })).json();
  assert.match(me.data.learner.platform_id, /^MB-/); assert.deepStrictEqual(me.data.roles, ['learner']);
  assert.ok(!JSON.stringify(me).includes('password'));
});
test('unauthenticated and forged requests are blocked', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  assert.strictEqual((await call('/me', { method: 'GET' })).status, 401);
  assert.strictEqual((await call('/me', { method: 'GET', auth: 'forged.token.here' })).status, 401);
});
test('refresh rotates; reusing the old token revokes the whole session family', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const r1 = await call('/refresh', { cookie: jar }); assert.strictEqual(r1.status, 200);
  const jar2 = rtFrom(r1); assert.notStrictEqual(jar2, jar);
  assert.strictEqual((await call('/refresh', { cookie: jar })).status, 401, 'old token must fail');
  assert.strictEqual((await call('/refresh', { cookie: jar2 })).status, 401, 'reuse detection revokes the new token too');
});
test('refresh/logout require the client header (CSRF guard)', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const r = await fetch(base + '/api/v1/auth/refresh', { method: 'POST', headers: { cookie: jar } });
  assert.strictEqual(r.status, 403);
});
test('password reset works once and ends existing sessions', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const l = await call('/login', { body: { email, password: pw } }); const rt = rtFrom(l);
  await call('/forgot-password', { body: { email } }); const raw = lastToken();
  assert.strictEqual((await call('/reset-password', { body: { token: raw, password: 'Brand9NewPass' } })).status, 200);
  assert.strictEqual((await call('/reset-password', { body: { token: raw, password: 'Another9Pass' } })).status, 400);
  assert.strictEqual((await call('/refresh', { cookie: rt })).status, 401);
  assert.strictEqual((await call('/login', { body: { email, password: pw } })).status, 401);
  assert.strictEqual((await call('/login', { body: { email, password: 'Brand9NewPass' } })).status, 200);
});
test('logout revokes the refresh token', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const l = await call('/login', { body: { email, password: 'Brand9NewPass' } }); const rt = rtFrom(l);
  assert.strictEqual((await call('/logout', { cookie: rt })).status, 200);
  assert.strictEqual((await call('/refresh', { cookie: rt })).status, 401);
});
test('suspended accounts cannot log in or use existing tokens', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const l = await call('/login', { body: { email, password: 'Brand9NewPass' } }); const tok = (await l.json()).data.access_token;
  await pool.query("UPDATE users SET status = 'suspended' WHERE email = ?", [email]);
  assert.strictEqual((await call('/me', { method: 'GET', auth: tok })).status, 401);
  assert.strictEqual((await call('/login', { body: { email, password: 'Brand9NewPass' } })).status, 403);
});
test('minor registration creates a guardian invitation', async (t) => {
  if (!dbUp) return t.skip('MySQL not available');
  const e2 = `tauth${Date.now()}b@example.com`, y = new Date().getUTCFullYear() - 12;
  const r = await call('/register', { body: { ...body, email: e2, date_of_birth: `${y}-05-05`, level: 'primary', guardian_email: 'parent@example.com' } });
  assert.strictEqual(r.status, 201);
  const [[row]] = await pool.query('SELECT l.is_minor, (SELECT COUNT(*) FROM guardian_invitations g WHERE g.learner_id = l.id) AS inv FROM learners l JOIN users u ON u.id = l.user_id WHERE u.email = ?', [e2]);
  assert.strictEqual(row.is_minor, 1); assert.strictEqual(row.inv, 1);
});
