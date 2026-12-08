'use strict';
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { newCode, normalise, display, hashCode, SCOPES } = require('../utils/linkcode');
const { sqlDate } = require('../utils/json');
const { notify } = require('../utils/notify');
const G = require('./guardian.service');

const nf = () => new ApiError(404, 'NOT_FOUND', 'Not found.');
const BAD_CODE = () => new ApiError(400, 'INVALID_CODE', 'This code is not valid. Ask the learner to generate a new one.');
const log = (c, actor, learnerId, instId, action, resource, meta) => c.query('INSERT INTO access_audit_logs (actor_user_id, learner_id, institution_id, action, resource, metadata) VALUES (?,?,?,?,?,?)', [actor, learnerId, instId, action, resource || null, meta ? JSON.stringify(meta) : null]);
async function ttl(c) { const [[s]] = await c.query("SELECT setting_value AS v FROM platform_settings WHERE setting_key = 'linking_code_ttl_minutes'"); return Math.min(60, Math.max(1, Number(JSON.parse(s?.v ?? '15')) || 15)); }
async function tellLearnerSide(c, learnerId, type, title, body, data) { // the learner and every verified guardian
  const [[l]] = await c.query('SELECT user_id FROM learners WHERE id = ?', [learnerId]); await notify(c, l.user_id, type, title, body, data);
  const [gs] = await c.query("SELECT g.user_id FROM learner_guardians lg JOIN guardians g ON g.id = lg.guardian_id WHERE lg.learner_id = ? AND lg.status = 'verified'", [learnerId]);
  for (const g of gs) await notify(c, g.user_id, type, title, body, data);
}
async function tellSchool(c, instId, type, title, body, data) {
  const [as] = await c.query("SELECT user_id FROM institution_memberships WHERE institution_id = ? AND member_role = 'admin' AND status = 'active'", [instId]);
  for (const a of as) await notify(c, a.user_id, type, title, body, data);
}
// Who may share what: adults decide for themselves; for minors, extra scopes need the guardians' effective data_sharing consent.
async function allowedScopes(c, learnerId, wanted) {
  const w = (wanted || []).filter((x) => SCOPES.includes(x));
  if (!(await G.isMinor(learnerId, c))) return [...new Set(w)];
  return (await G.consents(learnerId, c)).data_sharing ? [...new Set(w)] : [];
}
async function grant(c, relId, scopes) { for (const s of ['profile_basic', ...scopes]) await c.query('INSERT INTO access_permissions (relationship_id, scope) VALUES (?,?)', [relId, s]); }

// ---- codes (learner side) ----
async function issueCode(c, learnerId, purpose, ip) {
  const [[n]] = await c.query('SELECT COUNT(*) AS n FROM linking_codes WHERE learner_id = ? AND created_at > (UTC_TIMESTAMP() - INTERVAL 1 HOUR)', [learnerId]);
  if (n.n >= 5) throw new ApiError(429, 'RATE_LIMITED', 'You have generated too many codes. Try again in an hour.');
  await c.query('UPDATE linking_codes SET revoked_at = UTC_TIMESTAMP() WHERE learner_id = ? AND purpose = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()', [learnerId, purpose]);
  const minutes = await ttl(c); const code = newCode(); const exp = sqlDate(Date.now() + minutes * 60000);
  const [r] = await c.query('INSERT INTO linking_codes (learner_id, purpose, code_hash, expires_at, created_ip) VALUES (?,?,?,?,?)', [learnerId, purpose, hashCode(code), exp, ip || null]);
  return { id: r.insertId, code: display(code), expires_at: exp, ttl_minutes: minutes };
}
async function generateCode(learnerId, actorUserId, ip) {
  return withTransaction(async (c) => {
    if (!(await G.consentAllows(learnerId, 'school_link'))) throw new ApiError(403, 'CONSENT_REQUIRED', 'A parent or guardian must allow school connections before you can generate a code.');
    const r = await issueCode(c, learnerId, 'link', ip);
    await log(c, actorUserId, learnerId, null, 'linking.code_generated', `code:${r.id}`); return { code: r.code, expires_at: r.expires_at, ttl_minutes: r.ttl_minutes };
  });
}
const activeCode = async (learnerId) => (await pool.query("SELECT purpose, expires_at FROM linking_codes WHERE learner_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY id DESC", [learnerId]))[0];
async function revokeCodes(learnerId, actorUserId) {
  const [r] = await pool.query("UPDATE linking_codes SET revoked_at = UTC_TIMESTAMP() WHERE learner_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()", [learnerId]);
  await log(pool, actorUserId, learnerId, null, 'linking.code_revoked', null, { count: r.affectedRows }); return { revoked: r.affectedRows };
}
// Consumes a valid code (single-use) inside the caller's transaction. Every failure looks the same to the school.
async function consumeCode(c, code, purpose) {
  const [[lc]] = await c.query('SELECT id, learner_id FROM linking_codes WHERE code_hash = ? AND purpose = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() FOR UPDATE', [hashCode(normalise(code)), purpose]);
  if (!lc) throw BAD_CODE();
  await c.query('UPDATE linking_codes SET used_at = UTC_TIMESTAMP() WHERE id = ?', [lc.id]); return lc;
}

// ---- school submits a link code ----
async function submitLinkCode(inst, userId, ip, code) {
  try {
    return await withTransaction(async (c) => {
      const lc = await consumeCode(c, code, 'link');
      const [act] = await c.query("SELECT 1 FROM learner_school_relationships WHERE learner_id = ? AND institution_id = ? AND status = 'active'", [lc.learner_id, inst.id]);
      if (act.length) throw new ApiError(409, 'ALREADY_LINKED', 'This learner is already linked to your institution.');
      const [r] = await c.query('INSERT INTO linking_requests (learner_id, institution_id, linking_code_id, submitted_by, expires_at) VALUES (?,?,?,?,?)', [lc.learner_id, inst.id, lc.id, userId, sqlDate(Date.now() + 7 * 86400000)]);
      await tellLearnerSide(c, lc.learner_id, 'link.request', `${inst.name} wants to connect`, 'Review and approve or decline the request.', { request_id: r.insertId });
      await log(c, userId, lc.learner_id, inst.id, 'linking.request_submitted', `request:${r.insertId}`);
      return { request_id: r.insertId, status: 'pending', message: 'Request sent. The learner (or their guardian) must approve it.' };
    });
  } catch (e) { if (e.code === 'INVALID_CODE') await log(pool, userId, null, inst.id, 'linking.code_rejected', null, { ip }); throw e; }
}
const schoolLinkRequests = async (inst) => (await pool.query(
  `SELECT lr.id, lr.status, lr.created_at, lr.decided_at, CASE WHEN lr.status = 'approved' THEN l.platform_id END AS platform_id,
          CASE WHEN lr.status = 'approved' THEN CONCAT(p.first_name, ' ', p.last_name) END AS name
   FROM linking_requests lr JOIN learners l ON l.id = lr.learner_id JOIN user_profiles p ON p.user_id = l.user_id WHERE lr.institution_id = ? ORDER BY lr.id DESC LIMIT 100`, [inst.id]))[0];

// ---- learner / guardian decide ----
async function decideLink({ learnerId, requestId, actorUserId, actorType, approve, scopes }) {
  return withTransaction(async (c) => {
    const [[rq]] = await c.query("SELECT id, institution_id FROM linking_requests WHERE id = ? AND learner_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP() FOR UPDATE", [requestId, learnerId]);
    if (!rq) throw nf();
    const minor = await G.isMinor(learnerId, c);
    if (approve && minor && actorType !== 'guardian') throw new ApiError(403, 'GUARDIAN_REQUIRED', 'A parent or guardian must approve school connections for learners under 18.');
    const [[inst]] = await c.query('SELECT id, name, status FROM institutions WHERE id = ?', [rq.institution_id]);
    if (!approve) {
      await c.query("UPDATE linking_requests SET status = 'rejected', decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?", [actorUserId, requestId]);
      await tellSchool(c, inst.id, 'link.rejected', 'A learner declined your connection request', null, { request_id: requestId });
      await log(c, actorUserId, learnerId, inst.id, 'linking.rejected', `request:${requestId}`); return { status: 'rejected' };
    }
    if (inst.status !== 'approved') throw new ApiError(409, 'INSTITUTION_NOT_APPROVED', 'This institution is not currently active.');
    if (minor && !(await G.consents(learnerId, c)).school_link) throw new ApiError(403, 'CONSENT_REQUIRED', 'School connections are not currently allowed by the guardian consents.');
    const granted = await allowedScopes(c, learnerId, scopes);
    let relId;
    try { const [r] = await c.query("INSERT INTO learner_school_relationships (learner_id, institution_id) VALUES (?,?)", [learnerId, inst.id]); relId = r.insertId; }
    catch (e) { if (e.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'ALREADY_LINKED', 'Already linked to this institution.'); throw e; }
    await grant(c, relId, granted);
    await c.query("UPDATE linking_requests SET status = 'approved', decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?", [actorUserId, requestId]);
    await tellSchool(c, inst.id, 'link.approved', 'A learner approved your connection request', 'They now appear in your learners list.', { request_id: requestId });
    await log(c, actorUserId, learnerId, inst.id, 'linking.approved', `relationship:${relId}`, { scopes: ['profile_basic', ...granted], by: actorType }); return { status: 'approved', relationship_id: relId, shared: ['profile_basic', ...granted] };
  });
}

// ---- connections: view, permissions, departure ----
async function connections(learnerId) {
  const [rels] = await pool.query("SELECT r.id, r.status, r.started_at, r.ended_at, r.end_reason, i.name AS institution, i.type, c.name AS class_name FROM learner_school_relationships r JOIN institutions i ON i.id = r.institution_id LEFT JOIN classes c ON c.id = r.class_id WHERE r.learner_id = ? ORDER BY r.id DESC", [learnerId]);
  const [perms] = rels.length ? await pool.query('SELECT relationship_id, scope FROM access_permissions WHERE relationship_id IN (?) AND revoked_at IS NULL', [rels.map((r) => r.id)]) : [[]];
  const [reqs] = await pool.query("SELECT lr.id, lr.created_at, lr.expires_at, i.name AS institution, i.type FROM linking_requests lr JOIN institutions i ON i.id = lr.institution_id WHERE lr.learner_id = ? AND lr.status = 'pending' AND lr.expires_at > UTC_TIMESTAMP()", [learnerId]);
  const [trs] = await pool.query("SELECT t.id, t.status, t.from_relationship_id, t.scopes, t.expires_at, i.name AS to_institution FROM transfer_requests t LEFT JOIN institutions i ON i.id = t.to_institution_id WHERE t.learner_id = ? AND t.status IN ('awaiting_school','pending_approval') AND t.expires_at > UTC_TIMESTAMP()", [learnerId]);
  return { minor: await G.isMinor(learnerId), consents: await G.consents(learnerId), active_code: (await activeCode(learnerId))[0] || null,
    connections: rels.map((r) => ({ ...r, shared: perms.filter((p) => p.relationship_id === r.id).map((p) => p.scope) })), pending_requests: reqs,
    transfers: trs.map((t) => ({ ...t, scopes: typeof t.scopes === 'string' ? JSON.parse(t.scopes) : t.scopes || [] })) };
}
async function setPermission({ learnerId, relId, scope, enabled, actorUserId, actorType }) {
  if (!SCOPES.includes(scope)) throw new ApiError(400, 'VALIDATION_FAILED', 'This permission cannot be changed. Disconnect from the school instead.', { scope: 'Invalid scope.' });
  return withTransaction(async (c) => {
    const [[r]] = await c.query("SELECT r.id, r.institution_id, i.name FROM learner_school_relationships r JOIN institutions i ON i.id = r.institution_id WHERE r.id = ? AND r.learner_id = ? AND r.status = 'active' FOR UPDATE", [relId, learnerId]);
    if (!r) throw nf();
    if (enabled) {
      const minor = await G.isMinor(learnerId, c);
      if (minor && actorType !== 'guardian') throw new ApiError(403, 'GUARDIAN_REQUIRED', 'A parent or guardian must turn sharing on for learners under 18.');
      if (!(await allowedScopes(c, learnerId, [scope])).length) throw new ApiError(403, 'CONSENT_REQUIRED', 'Data sharing is not allowed by the guardian consents.');
      const [ex] = await c.query('SELECT 1 FROM access_permissions WHERE relationship_id = ? AND scope = ? AND revoked_at IS NULL AND valid_until IS NULL', [relId, scope]);
      if (!ex.length) await c.query('INSERT INTO access_permissions (relationship_id, scope) VALUES (?,?)', [relId, scope]);
    } else await c.query('UPDATE access_permissions SET revoked_at = UTC_TIMESTAMP() WHERE relationship_id = ? AND scope = ? AND revoked_at IS NULL', [relId, scope]);
    await tellSchool(c, r.institution_id, 'permission.changed', 'A learner changed what you can see', null, { relationship_id: relId });
    await log(c, actorUserId, learnerId, r.institution_id, enabled ? 'permission.granted' : 'permission.revoked', `relationship:${relId}`, { scope, by: actorType }); return { scope, enabled };
  });
}
// Ends a relationship. The school keeps only the records of its own period; its live access stops now.
async function endRelationship({ relId, learnerId, instId, actorUserId, reason }) {
  return withTransaction(async (c) => {
    const [[r]] = await c.query(`SELECT id, learner_id, institution_id FROM learner_school_relationships WHERE id = ? AND status = 'active' AND ${learnerId ? 'learner_id' : 'institution_id'} = ? FOR UPDATE`, [relId, learnerId || instId]);
    if (!r) throw nf();
    await c.query("UPDATE learner_school_relationships SET status = 'ended', ended_at = UTC_TIMESTAMP(), ended_by = ?, end_reason = ? WHERE id = ?", [actorUserId, reason, relId]);
    await c.query('UPDATE access_permissions SET valid_until = UTC_TIMESTAMP() WHERE relationship_id = ? AND valid_until IS NULL', [relId]);
    await tellSchool(c, r.institution_id, 'link.ended', 'A learner connection ended', null, { relationship_id: relId });
    if (reason === 'school_removed') await tellLearnerSide(c, r.learner_id, 'link.ended', 'A school ended your connection', null, { relationship_id: relId });
    await log(c, actorUserId, r.learner_id, r.institution_id, 'relationship.ended', `relationship:${relId}`, { reason }); return { ended: true };
  });
}

// ---- transfers ----
async function startTransfer({ learnerId, actorUserId, actorType, fromRelId, scopes, ip }) {
  return withTransaction(async (c) => {
    const [[r]] = await c.query("SELECT id, institution_id FROM learner_school_relationships WHERE id = ? AND learner_id = ? AND status = 'ended' AND end_reason IN ('departure','school_removed')", [fromRelId, learnerId]);
    if (!r) throw new ApiError(400, 'VALIDATION_FAILED', 'Leave the current school first, then start a transfer.', { from_relationship_id: 'Not a school you have left.' });
    if ((await G.isMinor(learnerId, c))) {
      if (actorType !== 'guardian') throw new ApiError(403, 'GUARDIAN_REQUIRED', 'A parent or guardian must start a transfer for learners under 18.');
      const eff = await G.consents(learnerId, c); if (!eff.transfer || !eff.school_link) throw new ApiError(403, 'CONSENT_REQUIRED', 'Transfers are not allowed by the guardian consents.');
    }
    await c.query("UPDATE transfer_requests SET status = 'cancelled' WHERE learner_id = ? AND status IN ('awaiting_school','pending_approval')", [learnerId]);
    const code = await issueCode(c, learnerId, 'transfer', ip);
    const chosen = await allowedScopes(c, learnerId, scopes);
    const [t] = await c.query("INSERT INTO transfer_requests (learner_id, from_relationship_id, linking_code_id, scopes, status, expires_at) VALUES (?,?,?,?, 'awaiting_school', ?)", [learnerId, fromRelId, code.id, JSON.stringify(chosen), code.expires_at]);
    await log(c, actorUserId, learnerId, r.institution_id, 'transfer.authorised', `transfer:${t.insertId}`, { scopes: chosen }); return { transfer_id: t.insertId, code: code.code, expires_at: code.expires_at, ttl_minutes: code.ttl_minutes, will_share: ['profile_basic', ...chosen] };
  });
}
async function submitTransferCode(inst, userId, ip, code) {
  try {
    return await withTransaction(async (c) => {
      const lc = await consumeCode(c, code, 'transfer');
      const [[t]] = await c.query("SELECT t.id, r.institution_id AS from_inst FROM transfer_requests t JOIN learner_school_relationships r ON r.id = t.from_relationship_id WHERE t.linking_code_id = ? AND t.status = 'awaiting_school' FOR UPDATE", [lc.id]);
      if (!t) throw BAD_CODE();
      if (t.from_inst === inst.id) throw new ApiError(409, 'SAME_INSTITUTION', 'A transfer must be to a different institution.');
      await c.query("UPDATE transfer_requests SET to_institution_id = ?, status = 'pending_approval', expires_at = ? WHERE id = ?", [inst.id, sqlDate(Date.now() + 7 * 86400000), t.id]);
      await tellLearnerSide(c, lc.learner_id, 'transfer.request', `${inst.name} submitted your transfer code`, 'Approve or decline the transfer.', { transfer_id: t.id });
      await log(c, userId, lc.learner_id, inst.id, 'transfer.submitted', `transfer:${t.id}`);
      return { transfer_id: t.id, status: 'pending_approval', message: 'Sent. The learner (or their guardian) must approve it.' };
    });
  } catch (e) { if (e.code === 'INVALID_CODE') await log(pool, userId, null, inst.id, 'transfer.code_rejected', null, { ip }); throw e; }
}
async function decideTransfer({ learnerId, transferId, actorUserId, actorType, approve }) {
  return withTransaction(async (c) => {
    const [[t]] = await c.query("SELECT * FROM transfer_requests WHERE id = ? AND learner_id = ? AND status = 'pending_approval' AND expires_at > UTC_TIMESTAMP() FOR UPDATE", [transferId, learnerId]);
    if (!t) throw nf();
    const minor = await G.isMinor(learnerId, c);
    if (approve && minor && actorType !== 'guardian') throw new ApiError(403, 'GUARDIAN_REQUIRED', 'A parent or guardian must approve transfers for learners under 18.');
    if (!approve) {
      await c.query("UPDATE transfer_requests SET status = 'rejected', decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?", [actorUserId, t.id]);
      await tellSchool(c, t.to_institution_id, 'transfer.rejected', 'A transfer was declined', null, { transfer_id: t.id }); await log(c, actorUserId, learnerId, t.to_institution_id, 'transfer.rejected', `transfer:${t.id}`); return { status: 'rejected' };
    }
    const [[inst]] = await c.query('SELECT id, status FROM institutions WHERE id = ?', [t.to_institution_id]);
    if (inst.status !== 'approved') throw new ApiError(409, 'INSTITUTION_NOT_APPROVED', 'The new institution is not currently active.');
    if (minor) { const eff = await G.consents(learnerId, c); if (!eff.transfer || !eff.school_link) throw new ApiError(403, 'CONSENT_REQUIRED', 'Transfers are not allowed by the guardian consents.'); }
    const scopes = await allowedScopes(c, learnerId, typeof t.scopes === 'string' ? JSON.parse(t.scopes) : t.scopes);
    let relId; try { const [r] = await c.query('INSERT INTO learner_school_relationships (learner_id, institution_id) VALUES (?,?)', [learnerId, inst.id]); relId = r.insertId; } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'ALREADY_LINKED', 'Already linked to this institution.'); throw e; }
    await grant(c, relId, scopes);
    await c.query('INSERT INTO academic_record_transfers (transfer_request_id, source_relationship_id, target_relationship_id, scope) VALUES (?,?,?,?)', [t.id, t.from_relationship_id, relId, JSON.stringify({ shared: ['profile_basic', ...scopes], summary_only: true })]);
    await c.query("UPDATE transfer_requests SET status = 'approved', decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?", [actorUserId, t.id]);
    await tellSchool(c, inst.id, 'transfer.approved', 'A transfer was approved', 'The learner now appears in your learners list.', { transfer_id: t.id });
    await log(c, actorUserId, learnerId, inst.id, 'transfer.approved', `relationship:${relId}`, { shared: ['profile_basic', ...scopes], by: actorType }); return { status: 'approved', relationship_id: relId };
  });
}
async function cancelTransfer(learnerId, transferId, actorUserId) {
  const [r] = await pool.query("UPDATE transfer_requests SET status = 'cancelled' WHERE id = ? AND learner_id = ? AND status IN ('awaiting_school','pending_approval')", [transferId, learnerId]);
  if (!r.affectedRows) throw nf(); await log(pool, actorUserId, learnerId, null, 'transfer.cancelled', `transfer:${transferId}`); return { cancelled: true };
}
const schoolTransfers = async (inst) => (await pool.query("SELECT t.id, t.status, t.expires_at, CASE WHEN t.status = 'approved' THEN l.platform_id END AS platform_id FROM transfer_requests t JOIN learners l ON l.id = t.learner_id WHERE t.to_institution_id = ? ORDER BY t.id DESC LIMIT 100", [inst.id]))[0];

// ---- what a school may see (scoped, and limited to its own period) ----
async function relFor(inst, relId) {
  const [[r]] = await pool.query("SELECT r.id, r.learner_id, r.status, r.started_at, r.ended_at, r.end_reason, l.platform_id, CONCAT(p.first_name, ' ', p.last_name) AS name, c.name AS class_name FROM learner_school_relationships r JOIN learners l ON l.id = r.learner_id JOIN user_profiles p ON p.user_id = l.user_id LEFT JOIN classes c ON c.id = r.class_id WHERE r.id = ? AND r.institution_id = ?", [relId, inst.id]);
  if (!r) throw nf(); return r;
}
async function schoolProgress(inst, userId, relId) {
  const r = await relFor(inst, relId); const now = sqlDate(Date.now());
  const [rows] = await pool.query('SELECT scope, valid_from, valid_until FROM access_permissions WHERE relationship_id = ? AND revoked_at IS NULL', [relId]);
  const win = {}; for (const p of rows) { const w = win[p.scope] ||= { from: p.valid_from, to: p.valid_until || now }; if (p.valid_from < w.from) w.from = p.valid_from; if ((p.valid_until || now) > w.to) w.to = p.valid_until || now; }
  const out = { learner: { name: r.name, platform_id: r.platform_id, class_name: r.class_name }, relationship: { status: r.status, started_at: r.started_at, ended_at: r.ended_at }, read_only: r.status !== 'active', shared: Object.keys(win) };
  if (win.progress) { const [[q]] = await pool.query("SELECT COUNT(*) AS n, ROUND(AVG(percentage),1) AS avg FROM quiz_attempts WHERE learner_id = ? AND status = 'submitted' AND submitted_at > ? AND submitted_at < ?", [r.learner_id, win.progress.from, win.progress.to]);
    const [[c]] = await pool.query("SELECT COUNT(*) AS n FROM lesson_progress WHERE learner_id = ? AND status = 'completed' AND completed_at > ? AND completed_at < ?", [r.learner_id, win.progress.from, win.progress.to]);
    out.progress = { lessons_completed: c.n, quiz_attempts: q.n, quiz_average: q.avg == null ? null : Number(q.avg) }; }
  if (win.assessment_results) out.assessment_results = (await pool.query("SELECT COALESCE(l.title, qz.title) AS title, a.percentage, a.passed, a.submitted_at FROM quiz_attempts a JOIN quizzes qz ON qz.id = a.quiz_id LEFT JOIN lessons l ON l.id = qz.lesson_id WHERE a.learner_id = ? AND a.status = 'submitted' AND a.submitted_at > ? AND a.submitted_at < ? ORDER BY a.submitted_at DESC LIMIT 100", [r.learner_id, win.assessment_results.from, win.assessment_results.to]))[0].map((x) => ({ ...x, percentage: Number(x.percentage), passed: !!x.passed }));
  if (win.lesson_history) out.lesson_history = (await pool.query("SELECT l.title, p.completed_at FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.learner_id = ? AND p.status = 'completed' AND p.completed_at > ? AND p.completed_at < ? ORDER BY p.completed_at DESC LIMIT 100", [r.learner_id, win.lesson_history.from, win.lesson_history.to]))[0];
  const [[w]] = await pool.query('SELECT COUNT(*) AS submitted, COUNT(g.id) AS graded, ROUND(AVG(g.score / a.max_score * 100), 1) AS avg FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id LEFT JOIN grades g ON g.submission_id = s.id WHERE s.relationship_id = ?', [relId]);
  out.school_work = { submitted: w.submitted, graded: w.graded, average_percent: w.avg == null ? null : Number(w.avg) }; // the school's own records, not scope-gated
  await log(pool, userId, r.learner_id, inst.id, 'learner_record.viewed', `relationship:${relId}`, { scopes: out.shared }); return out;
}
async function transferSummary(inst, userId, relId) {
  const r = await relFor(inst, relId); if (r.status !== 'active') throw nf();
  const [ok] = await pool.query("SELECT 1 FROM access_permissions WHERE relationship_id = ? AND scope = 'transfer_summary' AND revoked_at IS NULL AND valid_until IS NULL", [relId]);
  const [[t]] = await pool.query('SELECT source_relationship_id FROM academic_record_transfers WHERE target_relationship_id = ?', [relId]);
  if (!ok.length || !t) throw new ApiError(403, 'NOT_PERMITTED', 'No transfer summary has been shared with your institution.');
  const [[src]] = await pool.query('SELECT r.started_at, r.ended_at, i.name FROM learner_school_relationships r JOIN institutions i ON i.id = r.institution_id WHERE r.id = ?', [t.source_relationship_id]);
  const [[g]] = await pool.query('SELECT COUNT(g.id) AS graded, ROUND(AVG(g.score / a.max_score * 100), 1) AS avg FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id JOIN grades g ON g.submission_id = s.id WHERE s.relationship_id = ?', [t.source_relationship_id]);
  const [[pl]] = await pool.query("SELECT (SELECT COUNT(*) FROM lesson_progress WHERE learner_id = ? AND status = 'completed') AS lessons, (SELECT ROUND(AVG(percentage),1) FROM quiz_attempts WHERE learner_id = ? AND status = 'submitted') AS quiz_avg", [r.learner_id, r.learner_id]);
  await log(pool, userId, r.learner_id, inst.id, 'transfer_summary.viewed', `relationship:${relId}`);
  // Aggregates only: no teacher feedback, no individual assignments, nothing from any other school's classroom.
  return { learner: { name: r.name, platform_id: r.platform_id }, previous_school: { name: src.name, from: src.started_at, to: src.ended_at, graded_assignments: g.graded, average_percent: g.avg == null ? null : Number(g.avg) }, platform_learning: { lessons_completed: pl.lessons, quiz_average: pl.quiz_avg == null ? null : Number(pl.quiz_avg) } };
}
const formerLearners = async (inst) => (await pool.query("SELECT r.id, l.platform_id, CONCAT(p.first_name, ' ', p.last_name) AS name, r.started_at, r.ended_at, r.end_reason FROM learner_school_relationships r JOIN learners l ON l.id = r.learner_id JOIN user_profiles p ON p.user_id = l.user_id WHERE r.institution_id = ? AND r.status = 'ended' ORDER BY r.ended_at DESC", [inst.id]))[0];
const accessLog = async (learnerId) => (await pool.query("SELECT a.id, a.action, a.resource, a.created_at, i.name AS institution FROM access_audit_logs a LEFT JOIN institutions i ON i.id = a.institution_id WHERE a.learner_id = ? ORDER BY a.id DESC LIMIT 100", [learnerId]))[0];

module.exports = { generateCode, revokeCodes, submitLinkCode, schoolLinkRequests, decideLink, connections, setPermission, endRelationship, startTransfer, submitTransferCode, decideTransfer, cancelTransfer, schoolTransfers, schoolProgress, transferSummary, formerLearners, accessLog };
