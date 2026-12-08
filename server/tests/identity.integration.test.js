'use strict';
// Needs MySQL + schema (npm run db:init). Skips itself otherwise.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../app');
const { pool, ping } = require('../config/database');

const stamp = Date.now(), pw = 'Passw0rdOK1', em = (k) => `tidentity${stamp}${k}@example.com`;
let server, base, dbUp = false, hash; const tok = {}, id = {};
const call = (path, { method = 'GET', body, t } = {}) => fetch(base + '/api/v1' + path, { method, headers: { 'content-type': 'application/json', 'x-mb-client': 'web', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const json = (r) => r.json();
const yrs = (n) => `${new Date().getUTCFullYear() - n}-02-01`;
async function mkUser(k, role, dob) {
  const [u] = await pool.query("INSERT INTO users (public_id,email,password_hash,status,email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), em(k), hash]);
  await pool.query('INSERT INTO user_profiles (user_id, first_name, last_name, date_of_birth) VALUES (?,?,?,?)', [u.insertId, k, 'Test', dob || null]);
  await pool.query('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?', [u.insertId, role]);
  tok[k] = (await json(await call('/auth/login', { method: 'POST', body: { email: em(k), password: pw } }))).data.access_token; return u.insertId;
}
const mkLearner = async (k, dob) => { const u = await mkUser(k, 'learner', dob); return (await pool.query("INSERT INTO learners (user_id, platform_id, education_level_id) SELECT ?, ?, id FROM education_levels WHERE code = 'secondary'", [u, 'MB-' + crypto.randomBytes(4).toString('hex').toUpperCase()]))[0].insertId; };
const mkSchool = async (k) => { const [i] = await pool.query("INSERT INTO institutions (public_id,name,type,email,state,status) VALUES (?,?, 'secondary_school', ?, 'Lagos', 'approved')", [crypto.randomUUID(), `T${stamp}${k}`, em('i' + k)]);
  const u = await mkUser('adm' + k, 'school_admin'); await pool.query("INSERT INTO institution_memberships (institution_id,user_id,member_role,status) VALUES (?,?, 'admin','active')", [i.insertId, u]); return i.insertId; };
const code = async (who) => (await json(await call('/learner/identity/linking-codes', { method: 'POST', t: tok[who] }))).data;
const submit = (school, c, path = '/school/linking-requests') => call(path, { method: 'POST', t: tok['adm' + school], body: { code: c } });
const conns = async (who) => (await json(await call('/learner/identity/connections', { t: tok[who] }))).data;

test.before(async () => {
  try { dbUp = await ping(); } catch { dbUp = false; }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  if (!dbUp) return;
  hash = await bcrypt.hash(pw, 10);
  id.A = await mkSchool('A'); id.B = await mkSchool('B');
  id.ad = await mkLearner('ad', yrs(25)); await mkLearner('oth', yrs(30)); id.kid = await mkLearner('kid', yrs(12));
  const mum = await mkUser('mum', 'guardian'); await mkUser('mum2', 'guardian');
  const g = (await pool.query('INSERT INTO guardians (user_id) VALUES (?)', [mum]))[0].insertId; id.g = g;
  await pool.query("INSERT INTO learner_guardians (learner_id, guardian_id, relationship, status, verified_at) VALUES (?,?, 'mother','verified', UTC_TIMESTAMP())", [id.kid, g]);
  for (const t of ['account', 'school_link', 'data_sharing', 'transfer']) await pool.query("INSERT INTO guardian_consents (learner_id, guardian_id, consent_type, status, policy_version) VALUES (?,?,?, 'granted', 't')", [id.kid, g, t]);
  id.quiz = (await pool.query("INSERT INTO quizzes (title, status) VALUES (?, 'published')", [`T${stamp} quiz`]))[0].insertId;
});
test.after(async () => {
  try {
    if (dbUp) {
      await pool.query("DELETE FROM quiz_attempts WHERE quiz_id IN (SELECT id FROM quizzes WHERE title LIKE ?)", [`T${stamp}%`]);
      await pool.query('DELETE FROM quizzes WHERE title LIKE ?', [`T${stamp}%`]);
      await pool.query("DELETE FROM academic_record_transfers WHERE source_relationship_id IN (SELECT id FROM learner_school_relationships WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?)) OR target_relationship_id IN (SELECT id FROM learner_school_relationships WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?))", [`T${stamp}%`, `T${stamp}%`]);
      await pool.query("DELETE FROM transfer_requests WHERE from_relationship_id IN (SELECT id FROM learner_school_relationships WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?))", [`T${stamp}%`]);
      await pool.query('DELETE FROM learner_school_relationships WHERE institution_id IN (SELECT id FROM institutions WHERE name LIKE ?)', [`T${stamp}%`]);
      await pool.query('DELETE FROM institutions WHERE name LIKE ?', [`T${stamp}%`]);
      await pool.query('DELETE FROM users WHERE email LIKE ?', [`tidentity${stamp}%@example.com`]);
    }
  } finally {
    server.close(); await pool.end();
  }
});
const need = (t) => { if (!dbUp) { t.skip('MySQL not available'); return true; } };

test('link code: stored hashed, wrong code rejected and audited, single-use, uniform failure', async (t) => {
  if (need(t)) return;
  const c = await code('ad'); assert.match(c.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const [rows] = await pool.query('SELECT code_hash FROM linking_codes WHERE learner_id = ?', [id.ad]); assert.ok(rows.every((r) => !r.code_hash.includes(c.code.replace('-', '')) && r.code_hash.length === 64));
  const bad = await submit('A', 'ZZZZ-ZZZZ'); assert.strictEqual(bad.status, 400); assert.strictEqual((await json(bad)).error.code, 'INVALID_CODE');
  assert.ok((await pool.query("SELECT 1 FROM access_audit_logs WHERE action = 'linking.code_rejected' AND institution_id = ?", [id.A]))[0].length);
  const okRes = await submit('A', c.code.toLowerCase().replace('-', '')); assert.strictEqual(okRes.status, 201);
  assert.deepStrictEqual(Object.keys((await json(okRes)).data).sort(), ['message', 'request_id', 'status'], 'no learner identity in the response');
  assert.strictEqual((await submit('A', c.code)).status, 400, 'single use'); assert.strictEqual((await submit('B', c.code)).status, 400, 'other school also fails');
  const list = (await json(await call('/school/linking-requests', { t: tok.admA }))).data; assert.strictEqual(list[0].status, 'pending'); assert.strictEqual(list[0].platform_id, null);
  id.req1 = list[0].id;
});
test('only the learner can decide; approval grants scopes and nothing more', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/learner/identity/linking-requests/${id.req1}/approve`, { method: 'POST', t: tok.oth, body: {} })).status, 404, 'someone else\'s request');
  assert.strictEqual((await conns('ad')).pending_requests.length, 1);
  const r = await json(await call(`/learner/identity/linking-requests/${id.req1}/approve`, { method: 'POST', t: tok.ad, body: { scopes: ['progress', 'assessment_results', 'bogus'] } }));
  assert.deepStrictEqual(r.data.shared.sort(), ['assessment_results', 'profile_basic', 'progress']); id.relA = r.data.relationship_id;
  assert.strictEqual((await call(`/learner/identity/linking-requests/${id.req1}/approve`, { method: 'POST', t: tok.ad, body: {} })).status, 404, 'cannot decide twice');
  const e = (await json(await call('/school/enrolments', { t: tok.admA }))).data; assert.strictEqual(e.length, 1);
  const p = (await json(await call(`/school/enrolments/${id.relA}/progress`, { t: tok.admA }))).data;
  assert.ok(p.progress && p.assessment_results && !p.lesson_history, 'only approved scopes');
});
test('revoking a permission takes effect immediately; basic access cannot be toggled', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call(`/learner/identity/connections/${id.relA}/permissions`, { method: 'POST', t: tok.ad, body: { scope: 'profile_basic', enabled: false } })).status, 400);
  assert.strictEqual((await call(`/learner/identity/connections/${id.relA}/permissions`, { method: 'POST', t: tok.ad, body: { scope: 'assessment_results', enabled: false } })).status, 200);
  assert.ok(!('assessment_results' in (await json(await call(`/school/enrolments/${id.relA}/progress`, { t: tok.admA }))).data));
  assert.strictEqual((await call(`/learner/identity/connections/${id.relA}/permissions`, { method: 'POST', t: tok.oth, body: { scope: 'progress', enabled: false } })).status, 404);
  assert.strictEqual((await call(`/school/enrolments/${id.relA}/progress`, { t: tok.admB })).status, 404, 'another school cannot read this connection');
  assert.ok((await pool.query("SELECT 1 FROM access_audit_logs WHERE learner_id = ? AND action = 'permission.revoked'", [id.ad]))[0].length);
});
test('codes expire, can be revoked, and generation is rate-limited', async (t) => {
  if (need(t)) return;
  let c = await code('ad'); await pool.query('UPDATE linking_codes SET expires_at = (UTC_TIMESTAMP() - INTERVAL 1 MINUTE) WHERE learner_id = ?', [id.ad]);
  assert.strictEqual((await submit('B', c.code)).status, 400, 'expired');
  c = await code('ad'); assert.strictEqual((await call('/learner/identity/linking-codes', { method: 'DELETE', t: tok.ad })).status, 200); assert.strictEqual((await submit('B', c.code)).status, 400, 'revoked');
  c = await code('ad'); const c2 = await code('ad'); assert.strictEqual((await submit('B', c.code)).status, 400, 'a new code replaces the old one');
  assert.strictEqual((await call('/learner/identity/linking-codes', { method: 'POST', t: tok.ad })).status, 429, 'sixth code in an hour');
  await pool.query('UPDATE linking_codes SET revoked_at = UTC_TIMESTAMP(), created_at = (UTC_TIMESTAMP() - INTERVAL 2 HOUR) WHERE learner_id = ?', [id.ad]);
});
test('departure: school loses live access but keeps its own period; later activity is invisible', async (t) => {
  if (need(t)) return;
  await pool.query('UPDATE access_permissions SET valid_from = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE relationship_id = ?', [id.relA]);
  await pool.query("INSERT INTO quiz_attempts (learner_id, quiz_id, client_uuid, status, submitted_at, score, max_score, percentage, passed) VALUES (?,?,?, 'submitted', (UTC_TIMESTAMP() - INTERVAL 30 SECOND), 1, 1, 100, 1)", [id.ad, id.quiz, crypto.randomUUID()]);
  assert.strictEqual((await json(await call(`/school/enrolments/${id.relA}/progress`, { t: tok.admA }))).data.progress.quiz_attempts, 1);
  assert.strictEqual((await call(`/learner/identity/connections/${id.relA}/leave`, { method: 'POST', t: tok.oth })).status, 404);
  assert.strictEqual((await call(`/learner/identity/connections/${id.relA}/leave`, { method: 'POST', t: tok.ad })).status, 200);
  assert.strictEqual((await call(`/learner/identity/connections/${id.relA}/leave`, { method: 'POST', t: tok.ad })).status, 404, 'already ended');
  await pool.query("INSERT INTO quiz_attempts (learner_id, quiz_id, client_uuid, status, submitted_at, score, max_score, percentage, passed) VALUES (?,?,?, 'submitted', (UTC_TIMESTAMP() + INTERVAL 1 DAY), 1, 1, 100, 1)", [id.ad, id.quiz, crypto.randomUUID()]);
  assert.strictEqual((await json(await call('/school/enrolments', { t: tok.admA }))).data.length, 0, 'no live access');
  assert.strictEqual((await json(await call('/school/former-learners', { t: tok.admA }))).data.length, 1);
  const p = (await json(await call(`/school/enrolments/${id.relA}/progress`, { t: tok.admA }))).data;
  assert.strictEqual(p.read_only, true); assert.strictEqual(p.progress.quiz_attempts, 1, 'only activity from School A\'s period');
  assert.strictEqual((await call(`/school/enrolments/${id.relA}/transfer-summary`, { t: tok.admA })).status, 404);
});
test('transfer: authorised by the learner, submitted by the new school, approved, and limited to a summary', async (t) => {
  if (need(t)) return;
  assert.strictEqual((await call('/learner/identity/transfers', { method: 'POST', t: tok.oth, body: { from_relationship_id: id.relA } })).status, 400, 'not their relationship');
  const tr = await json(await call('/learner/identity/transfers', { method: 'POST', t: tok.ad, body: { from_relationship_id: id.relA, scopes: ['transfer_summary', 'progress'] } }));
  assert.strictEqual(tr.success, true); assert.deepStrictEqual(tr.data.will_share.sort(), ['profile_basic', 'progress', 'transfer_summary']);
  assert.strictEqual((await submit('B', tr.data.code)).status, 400, 'a transfer code is not a link code');
  assert.strictEqual((await submit('A', tr.data.code, '/school/transfer-requests')).status, 409, 'cannot transfer back to the same school');
  assert.strictEqual((await submit('B', tr.data.code, '/school/transfer-requests')).status, 201);
  assert.strictEqual((await submit('B', tr.data.code, '/school/transfer-requests')).status, 400, 'single use');
  const mine = (await conns('ad')).transfers[0]; assert.strictEqual(mine.status, 'pending_approval');
  assert.strictEqual((await call(`/learner/identity/transfers/${mine.id}/approve`, { method: 'POST', t: tok.oth, body: {} })).status, 404);
  const ap = await json(await call(`/learner/identity/transfers/${mine.id}/approve`, { method: 'POST', t: tok.ad, body: {} })); assert.strictEqual(ap.data.status, 'approved'); id.relB = ap.data.relationship_id;
  await pool.query("UPDATE quiz_attempts SET submitted_at = (SELECT MIN(valid_from) FROM access_permissions WHERE relationship_id = ?) WHERE learner_id = ? AND quiz_id = ? AND submitted_at <= UTC_TIMESTAMP()", [id.relB, id.ad, id.quiz]);
  assert.strictEqual((await json(await call('/school/enrolments', { t: tok.admB }))).data.length, 1);
  const s = await json(await call(`/school/enrolments/${id.relB}/transfer-summary`, { t: tok.admB })); assert.strictEqual(s.data.previous_school.name, `T${stamp}A`);
  assert.ok(!/feedback|comment|assignment_title|body/i.test(JSON.stringify(s.data)), 'aggregates only');
  const p = (await json(await call(`/school/enrolments/${id.relB}/progress`, { t: tok.admB }))).data; assert.strictEqual(p.progress.quiz_attempts, 0, 'School B sees nothing from before it was connected');
  assert.ok(!p.lesson_history);
  assert.strictEqual((await call(`/school/enrolments/${id.relB}/progress`, { t: tok.admA })).status, 404, 'School A cannot see School B');
  assert.strictEqual((await call(`/school/enrolments/${id.relB}/transfer-summary`, { t: tok.admA })).status, 404);
});
test('minors: the guardian approves, extra scopes need data-sharing consent, withdrawal revokes at once', async (t) => {
  if (need(t)) return;
  const c = await code('kid'); assert.ok(c.code);
  assert.strictEqual((await submit('A', c.code)).status, 201);
  const req = (await conns('kid')).pending_requests[0];
  assert.strictEqual((await call(`/learner/identity/linking-requests/${req.id}/approve`, { method: 'POST', t: tok.kid, body: {} })).status, 403, 'child cannot approve');
  assert.strictEqual((await call(`/guardian/children/${id.kid}/identity/linking-requests/${req.id}/approve`, { method: 'POST', t: tok.mum2, body: {} })).status, 404, 'unlinked guardian');
  const ap = await json(await call(`/guardian/children/${id.kid}/identity/linking-requests/${req.id}/approve`, { method: 'POST', t: tok.mum, body: { scopes: ['progress', 'lesson_history'] } }));
  assert.deepStrictEqual(ap.data.shared.sort(), ['lesson_history', 'profile_basic', 'progress']); id.relK = ap.data.relationship_id;
  assert.strictEqual((await call(`/guardian/children/${id.kid}/consents/data_sharing`, { method: 'PUT', t: tok.mum, body: { granted: false } })).status, 200);
  assert.deepStrictEqual((await conns('kid')).connections.find((x) => x.id === id.relK).shared, ['profile_basic'], 'extra scopes removed immediately');
  assert.strictEqual((await call(`/guardian/children/${id.kid}/identity/connections/${id.relK}/permissions`, { method: 'POST', t: tok.mum, body: { scope: 'progress', enabled: true } })).status, 403);
  assert.strictEqual((await call(`/learner/identity/connections/${id.relK}/permissions`, { method: 'POST', t: tok.kid, body: { scope: 'progress', enabled: true } })).status, 403);
  assert.ok((await json(await call(`/learner/identity/access-log`, { t: tok.kid }))).data.some((x) => x.action === 'linking.approved'));
  assert.strictEqual((await call(`/guardian/children/${id.kid}/consents/school_link`, { method: 'PUT', t: tok.mum, body: { granted: false } })).status, 200);
  assert.strictEqual((await call('/learner/identity/linking-codes', { method: 'POST', t: tok.kid })).status, 403, 'no new codes without guardian consent');
  assert.strictEqual((await call(`/guardian/children/${id.kid}/identity/connections/${id.relK}/leave`, { method: 'POST', t: tok.mum })).status, 200, 'guardian can always end a connection');
});
