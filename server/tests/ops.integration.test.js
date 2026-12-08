'use strict';
// Maintenance job and personal-data export. Needs MySQL + schema; skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../app');
const { pool, ping } = require('../config/database');
const maintenance = require('../scripts/maintenance');

const stamp = Date.now(), pw = 'Passw0rdOK1', em = (k) => `tops${stamp}${k}@example.com`;
let server, base, dbUp = false; const tok = {}, id = {};
const call = (path, { t } = {}) => fetch(base + '/api/v1' + path, { headers: { 'x-mb-client': 'web', ...(t ? { authorization: `Bearer ${t}` } : {}) } });
const json = (r) => r.json();

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  const hash = await bcrypt.hash(pw, 10);
  for (const k of ['a', 'b']) {
    const [u] = await pool.query("INSERT INTO users (public_id,email,password_hash,status,email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), em(k), hash]); id['u' + k] = u.insertId;
    await pool.query("INSERT INTO user_profiles (user_id, first_name, last_name, phone, date_of_birth) VALUES (?,?, 'Export', ?, '2000-01-01')", [u.insertId, k, k === 'a' ? '0800AAA' : '0800BBB']);
    await pool.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'learner'", [u.insertId]);
    id['l' + k] = (await pool.query("INSERT INTO learners (user_id, platform_id, education_level_id) SELECT ?, ?, id FROM education_levels WHERE code = 'secondary'", [u.insertId, 'MB-' + crypto.randomBytes(4).toString('hex').toUpperCase()]))[0].insertId;
    tok[k] = (await json(await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: em(k), password: pw }) }))).data.access_token;
  }
});
test.after(async () => { if (dbUp) await pool.query('DELETE FROM users WHERE email LIKE ?', [`tops${stamp}%@example.com`]); server.close(); await pool.end(); });
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

test('export returns the caller\'s own data only, no secrets, and is audited', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/me/export')).status, 401);
  const a = (await json(await call('/me/export', { t: tok.a }))).data; const raw = JSON.stringify(a);
  assert.strictEqual(a.account.email, em('a')); assert.strictEqual(a.account.phone, '0800AAA'); assert.ok(a.learner.platform_id);
  assert.ok(!raw.includes('0800BBB') && !raw.includes(em('b')), 'nothing from another account');
  assert.ok(!/password|refresh_token|code_hash|token_hash/i.test(raw), 'no credentials or token hashes');
  assert.ok((await pool.query("SELECT 1 FROM audit_logs WHERE action = 'account.data_exported' AND entity_id = ?", [id.ua]))[0].length);
});
test('maintenance expires stale requests and removes dead tokens, but never touches audit logs', async (t) => {
  if (need(t)) return;
  const old = "(UTC_TIMESTAMP() - INTERVAL 40 DAY)";
  await pool.query(`INSERT INTO sessions (user_id, refresh_token_hash, expires_at, revoked_at) VALUES (?,?, ${old}, ${old})`, [id.ua, crypto.randomBytes(32).toString('hex')]);
  const live = crypto.randomBytes(32).toString('hex'); await pool.query("INSERT INTO sessions (user_id, refresh_token_hash, expires_at) VALUES (?,?, (UTC_TIMESTAMP() + INTERVAL 10 DAY))", [id.ua, live]);
  await pool.query(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?,?, ${old})`, [id.ua, crypto.randomBytes(32).toString('hex')]);
  await pool.query("INSERT INTO guardian_invitations (learner_id, guardian_email, token_hash, expires_at) VALUES (?,?,?, (UTC_TIMESTAMP() - INTERVAL 1 DAY))", [id.la, em('g'), crypto.randomBytes(32).toString('hex')]);
  await pool.query("INSERT INTO access_audit_logs (learner_id, action) VALUES (?, 'test.keep')", [id.la]);
  const before = (await pool.query('SELECT (SELECT COUNT(*) FROM audit_logs) AS a, (SELECT COUNT(*) FROM access_audit_logs) AS b'))[0][0];
  const r = await maintenance.run();
  assert.ok(r['expired sessions removed'] >= 1 && r['old password-reset tokens removed'] >= 1 && r['guardian invitations expired'] >= 1);
  assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM sessions WHERE refresh_token_hash = ?', [live]))[0][0].n, 1, 'live sessions are kept');
  assert.strictEqual((await pool.query("SELECT status FROM guardian_invitations WHERE guardian_email = ?", [em('g')]))[0][0].status, 'expired');
  const after = (await pool.query('SELECT (SELECT COUNT(*) FROM audit_logs) AS a, (SELECT COUNT(*) FROM access_audit_logs) AS b'))[0][0];
  assert.deepStrictEqual(after, before, 'audit logs untouched');
  assert.deepStrictEqual(await maintenance.run().then((x) => Object.values(x).every((v) => v === 0)), true, 'running it again changes nothing');
});
