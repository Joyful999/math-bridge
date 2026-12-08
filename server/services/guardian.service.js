'use strict';
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { newToken, sha256 } = require('../utils/tokens');
const { sqlDate } = require('../utils/json');
const { ageOn } = require('../utils/validators');
const { effectiveConsent, TYPES } = require('../utils/consent');
const { notify } = require('../utils/notify');
const L = require('./learning.service');
const mailer = require('./mailer');

const nf = () => new ApiError(404, 'NOT_FOUND', 'Not found.');
const audit = (c, actor, learnerId, action, meta) => c.query('INSERT INTO access_audit_logs (actor_user_id, learner_id, action, resource, metadata) VALUES (?,?,?,?,?)', [actor, learnerId, action, 'guardian', meta ? JSON.stringify(meta) : null]);

// Minor status comes from the date of birth, so a learner who turns 18 stops being treated as a minor.
async function isMinor(learnerId, conn = pool) {
  const [[r]] = await conn.query('SELECT p.date_of_birth AS dob FROM learners l JOIN user_profiles p ON p.user_id = l.user_id WHERE l.id = ?', [learnerId]);
  return !r?.dob || ageOn(String(r.dob).slice(0, 10)) < 18;
}
async function consents(learnerId, conn = pool) {
  const [rows] = await conn.query("SELECT gc.id, gc.guardian_id, gc.consent_type, gc.status FROM guardian_consents gc JOIN learner_guardians lg ON lg.guardian_id = gc.guardian_id AND lg.learner_id = gc.learner_id AND lg.status = 'verified' WHERE gc.learner_id = ?", [learnerId]);
  return effectiveConsent(rows);
}
// For Stage 7: adults decide for themselves; minors need an effective guardian consent of that type.
async function consentAllows(learnerId, type) { return !(await isMinor(learnerId)) || (await consents(learnerId))[type] === true; }

// The guardian may only act for a learner they hold a verified link to; anything else is "not found".
async function childFor(userId, learnerId) {
  const [[r]] = await pool.query(
    `SELECT l.id, l.platform_id, l.education_level_id, lg.guardian_id, p.first_name, p.last_name, lv.name AS level_name, ec.name AS class_name
     FROM guardians g JOIN learner_guardians lg ON lg.guardian_id = g.id AND lg.status = 'verified' JOIN learners l ON l.id = lg.learner_id
     JOIN user_profiles p ON p.user_id = l.user_id LEFT JOIN education_levels lv ON lv.id = l.education_level_id LEFT JOIN educational_classes ec ON ec.id = l.educational_class_id
     WHERE g.user_id = ? AND l.id = ?`, [userId, learnerId]);
  if (!r) throw nf(); return r;
}
async function currentPolicyVersion(c) { const [[s]] = await c.query("SELECT setting_value AS v FROM platform_settings WHERE setting_key = 'guardian_consent_policy_version'"); try { return JSON.parse(s.v); } catch { return String(s?.v || 'unknown'); } }

// ---- invitations ----
async function lookupInvitation(userId, token) {
  const [[inv]] = await pool.query("SELECT gi.id, gi.guardian_email, p.first_name FROM guardian_invitations gi JOIN learners l ON l.id = gi.learner_id JOIN user_profiles p ON p.user_id = l.user_id WHERE gi.token_hash = ? AND gi.status = 'pending' AND gi.expires_at > UTC_TIMESTAMP()", [sha256(token)]);
  if (!inv) throw new ApiError(400, 'INVALID_TOKEN', 'This invitation is invalid or has expired.');
  const [[u]] = await pool.query('SELECT email FROM users WHERE id = ?', [userId]);
  if (u.email !== inv.guardian_email) throw new ApiError(403, 'EMAIL_MISMATCH', 'This invitation was sent to a different email address. Register or log in with the address it was sent to.');
  return { child_first_name: inv.first_name };
}
async function acceptInvitation(userId, ip, { token, relationship, consents: given }) {
  return withTransaction(async (c) => {
    const [[inv]] = await c.query("SELECT id, learner_id, guardian_email FROM guardian_invitations WHERE token_hash = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP() FOR UPDATE", [sha256(token)]);
    if (!inv) throw new ApiError(400, 'INVALID_TOKEN', 'This invitation is invalid or has expired.');
    const [[u]] = await c.query('SELECT u.email, g.id AS guardian_id FROM users u JOIN guardians g ON g.user_id = u.id WHERE u.id = ?', [userId]);
    if (!u || u.email !== inv.guardian_email) throw new ApiError(403, 'EMAIL_MISMATCH', 'This invitation was sent to a different email address.');
    if (!(await isMinor(inv.learner_id, c))) throw new ApiError(409, 'NOT_A_MINOR', 'This learner is now an adult and manages their own account.');
    await c.query("INSERT INTO learner_guardians (learner_id, guardian_id, relationship, status, verified_at) VALUES (?,?,?, 'verified', UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE status = 'verified', relationship = VALUES(relationship), verified_at = UTC_TIMESTAMP(), revoked_at = NULL", [inv.learner_id, u.guardian_id, relationship]);
    const pv = await currentPolicyVersion(c);
    for (const t of TYPES) await c.query('INSERT INTO guardian_consents (learner_id, guardian_id, consent_type, status, policy_version, ip_address) VALUES (?,?,?,?,?,?)', [inv.learner_id, u.guardian_id, t, given[t] ? 'granted' : 'revoked', pv, ip]);
    await c.query("UPDATE guardian_invitations SET status = 'accepted' WHERE id = ?", [inv.id]);
    const [[lu]] = await c.query('SELECT user_id FROM learners WHERE id = ?', [inv.learner_id]);
    await notify(c, lu.user_id, 'guardian.linked', 'A parent or guardian was linked to your account', 'They can see your learning progress and manage your consents.', { learner_id: inv.learner_id });
    await audit(c, userId, inv.learner_id, 'guardian.linked', { consents: given, policy_version: pv });
    return { learner_id: inv.learner_id };
  });
}

// ---- guardian portal ----
const children = async (userId) => {
  const [rows] = await pool.query(
    `SELECT l.id AS learner_id, l.platform_id, p.first_name, p.last_name, lv.name AS level_name, ec.name AS class_name, lg.relationship
     FROM guardians g JOIN learner_guardians lg ON lg.guardian_id = g.id AND lg.status = 'verified' JOIN learners l ON l.id = lg.learner_id JOIN user_profiles p ON p.user_id = l.user_id
     LEFT JOIN education_levels lv ON lv.id = l.education_level_id LEFT JOIN educational_classes ec ON ec.id = l.educational_class_id WHERE g.user_id = ? ORDER BY p.first_name`, [userId]);
  return Promise.all(rows.map(async (r) => ({ ...r, minor: await isMinor(r.learner_id), consents: await consents(r.learner_id) })));
};
async function progress(userId, learnerId) {
  const c = await childFor(userId, learnerId);
  return { child: { id: c.id, name: `${c.first_name} ${c.last_name}`, platform_id: c.platform_id, level: c.level_name, class_name: c.class_name }, ...(await L.dashboard(null, { id: c.id, education_level_id: c.education_level_id })) };
}
async function results(userId, learnerId) {
  const c = await childFor(userId, learnerId);
  const [quizzes] = await pool.query("SELECT COALESCE(l.title, q.title) AS title, q.quiz_type, a.score, a.max_score, a.percentage, a.passed, a.submitted_at FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id LEFT JOIN lessons l ON l.id = q.lesson_id WHERE a.learner_id = ? AND a.status = 'submitted' ORDER BY a.submitted_at DESC LIMIT 100", [c.id]);
  const [completed] = await pool.query("SELECT l.title, s.name AS subject, p.completed_at FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id JOIN subjects s ON s.id = l.subject_id WHERE p.learner_id = ? AND p.status = 'completed' ORDER BY p.completed_at DESC LIMIT 100", [c.id]);
  const [work] = await pool.query(
    `SELECT a.title, i.name AS institution, a.max_score, g.score, s.status, s.submitted_at,
            (SELECT GROUP_CONCAT(f.comment SEPARATOR '\n') FROM teacher_feedback f WHERE f.submission_id = s.id) AS feedback
     FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id JOIN learner_school_relationships r ON r.id = s.relationship_id JOIN institutions i ON i.id = r.institution_id
     LEFT JOIN grades g ON g.submission_id = s.id WHERE s.learner_id = ? ORDER BY s.submitted_at DESC LIMIT 100`, [c.id]);
  return { quizzes: quizzes.map((q) => ({ ...q, percentage: Number(q.percentage), passed: !!q.passed })), completed_lessons: completed, school_work: work.map((w) => ({ ...w, score: w.score == null ? null : Number(w.score) })) };
}
async function setConsent(userId, ip, learnerId, type, granted) {
  const c = await childFor(userId, learnerId);
  if (!(await isMinor(c.id))) throw new ApiError(409, 'NOT_A_MINOR', 'This learner is now an adult and manages their own consents.');
  return withTransaction(async (conn) => {
    const pv = await currentPolicyVersion(conn);
    await conn.query('INSERT INTO guardian_consents (learner_id, guardian_id, consent_type, status, policy_version, ip_address) VALUES (?,?,?,?,?,?)', [c.id, c.guardian_id, type, granted ? 'granted' : 'revoked', pv, ip]);
    const [[lu]] = await conn.query('SELECT user_id FROM learners WHERE id = ?', [c.id]);
    await notify(conn, lu.user_id, 'consent.changed', 'A consent setting changed', `Your guardian ${granted ? 'allowed' : 'withdrew'}: ${type.replace('_', ' ')}.`, { type, granted });
    await audit(conn, userId, c.id, granted ? 'consent.granted' : 'consent.revoked', { type, policy_version: pv });
    const effective = await consents(c.id, conn);
    if (!effective.data_sharing) {
      const [r] = await conn.query("UPDATE access_permissions ap JOIN learner_school_relationships r ON r.id = ap.relationship_id SET ap.revoked_at = UTC_TIMESTAMP() WHERE r.learner_id = ? AND r.status = 'active' AND ap.revoked_at IS NULL AND ap.scope <> 'profile_basic'", [c.id]);
      if (r.affectedRows) { await notify(conn, lu.user_id, 'permission.changed', 'Schools can no longer see your progress', 'Your guardian withdrew data sharing.', { auto: true }); await audit(conn, userId, c.id, 'permissions.revoked_by_consent', { count: r.affectedRows }); }
    }
    return { type, granted, effective };
  });
}
async function unlink(userId, learnerId) {
  const c = await childFor(userId, learnerId);
  await withTransaction(async (conn) => {
    await conn.query("UPDATE learner_guardians SET status = 'revoked', revoked_at = UTC_TIMESTAMP() WHERE learner_id = ? AND guardian_id = ?", [c.id, c.guardian_id]);
    await audit(conn, userId, c.id, 'guardian.unlinked');
  });
  return { unlinked: true };
}

// ---- learner side ----
async function learnerView(learnerId) {
  const [gs] = await pool.query("SELECT p.first_name, p.last_name, lg.relationship, lg.status, lg.verified_at FROM learner_guardians lg JOIN guardians g ON g.id = lg.guardian_id JOIN user_profiles p ON p.user_id = g.user_id WHERE lg.learner_id = ? AND lg.status = 'verified'", [learnerId]);
  const [inv] = await pool.query("SELECT id, guardian_email, expires_at FROM guardian_invitations WHERE learner_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP()", [learnerId]);
  return { minor: await isMinor(learnerId), guardians: gs, pending_invitations: inv, consents: await consents(learnerId) };
}
async function invite(learnerId, userId, email) {
  if (!(await isMinor(learnerId))) throw new ApiError(409, 'NOT_A_MINOR', 'Guardian linking is for learners under 18.');
  const t = newToken(); let first;
  await withTransaction(async (c) => {
    const [[n]] = await c.query("SELECT COUNT(*) AS n FROM guardian_invitations WHERE learner_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP()", [learnerId]);
    if (n.n >= 5) throw new ApiError(429, 'RATE_LIMITED', 'Too many pending invitations. Cancel one first.');
    await c.query("UPDATE guardian_invitations SET status = 'cancelled' WHERE learner_id = ? AND guardian_email = ? AND status = 'pending'", [learnerId, email]);
    await c.query('INSERT INTO guardian_invitations (learner_id, guardian_email, token_hash, expires_at) VALUES (?,?,?,?)', [learnerId, email, t.hash, sqlDate(Date.now() + 14 * 86400000)]);
    [[first]] = await c.query('SELECT p.first_name FROM learners l JOIN user_profiles p ON p.user_id = l.user_id WHERE l.id = ?', [learnerId]);
  });
  await mailer.guardianInvite(email, first.first_name, t.raw); return { message: 'Invitation sent.' };
}
async function cancelInvitation(learnerId, id) {
  const [r] = await pool.query("UPDATE guardian_invitations SET status = 'cancelled' WHERE id = ? AND learner_id = ? AND status = 'pending'", [id, learnerId]);
  if (!r.affectedRows) throw nf(); return { cancelled: true };
}
module.exports = { childFor, isMinor, consents, consentAllows, lookupInvitation, acceptInvitation, children, progress, results, setConsent, unlink, learnerView, invite, cancelInvitation };
