'use strict';
// A copy of the personal data MATHBRIDGE holds about the signed-in person (access / portability).
const { pool } = require('../config/database');
const { ApiError } = require('../utils/response');
const { jparse } = require('../utils/json');

async function exportMyData(userId) {
  const q = async (sql, a = []) => (await pool.query(sql, a))[0];
  const [u] = await q('SELECT u.public_id, u.email, u.status, u.email_verified_at, u.created_at, u.last_login_at, p.first_name, p.last_name, p.phone, p.date_of_birth, p.country, p.state FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?', [userId]);
  if (!u) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  const out = { generated_at: new Date().toISOString(), account: u, roles: (await q('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', [userId])).map((r) => r.name) };
  const [l] = await q('SELECT l.id, l.platform_id, l.is_minor, lv.name AS level, ec.name AS class_name, lp.bio, lp.interests, pr.daily_goal_minutes FROM learners l LEFT JOIN education_levels lv ON lv.id = l.education_level_id LEFT JOIN educational_classes ec ON ec.id = l.educational_class_id LEFT JOIN learner_profiles lp ON lp.learner_id = l.id LEFT JOIN learner_preferences pr ON pr.learner_id = l.id WHERE l.user_id = ?', [userId]);
  if (l) {
    const L = l.id;
    out.learner = { platform_id: l.platform_id, minor: !!l.is_minor, level: l.level, class: l.class_name, bio: l.bio, interests: jparse(l.interests, []), daily_goal_minutes: l.daily_goal_minutes };
    out.lesson_progress = await q('SELECT ls.title, p.status, p.time_spent_seconds, p.started_at, p.completed_at FROM lesson_progress p JOIN lessons ls ON ls.id = p.lesson_id WHERE p.learner_id = ? ORDER BY p.started_at', [L]);
    out.bookmarks = await q('SELECT ls.title, b.created_at FROM lesson_bookmarks b JOIN lessons ls ON ls.id = b.lesson_id WHERE b.learner_id = ?', [L]);
    out.quiz_attempts = await q("SELECT a.id, qz.title, a.score, a.max_score, a.percentage, a.passed, a.submitted_at FROM quiz_attempts a JOIN quizzes qz ON qz.id = a.quiz_id WHERE a.learner_id = ? AND a.status = 'submitted' ORDER BY a.submitted_at DESC LIMIT 1000", [L]);
    out.assignment_submissions = await q("SELECT a.title, s.body, s.status, s.submitted_at, g.score, a.max_score, (SELECT GROUP_CONCAT(f.comment SEPARATOR '\n') FROM teacher_feedback f WHERE f.submission_id = s.id) AS teacher_feedback FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id LEFT JOIN grades g ON g.submission_id = s.id WHERE s.learner_id = ? ORDER BY s.submitted_at DESC LIMIT 1000", [L]);
    out.school_connections = await q('SELECT i.name AS institution, r.status, r.started_at, r.ended_at, r.end_reason, (SELECT GROUP_CONCAT(ap.scope) FROM access_permissions ap WHERE ap.relationship_id = r.id AND ap.revoked_at IS NULL) AS shared FROM learner_school_relationships r JOIN institutions i ON i.id = r.institution_id WHERE r.learner_id = ?', [L]);
    out.guardians = await q("SELECT p.first_name, p.last_name, lg.relationship, lg.status, lg.verified_at FROM learner_guardians lg JOIN guardians g ON g.id = lg.guardian_id JOIN user_profiles p ON p.user_id = g.user_id WHERE lg.learner_id = ?", [L]);
    out.guardian_consents = await q('SELECT consent_type, status, policy_version, created_at FROM guardian_consents WHERE learner_id = ? ORDER BY id', [L]);
    out.who_accessed_my_records = await q('SELECT x.action, x.resource, x.created_at, i.name AS institution FROM access_audit_logs x LEFT JOIN institutions i ON i.id = x.institution_id WHERE x.learner_id = ? ORDER BY x.id DESC LIMIT 1000', [L]);
  }
  const [g] = await q('SELECT id FROM guardians WHERE user_id = ?', [userId]);
  if (g) {
    out.children = await q("SELECT p.first_name, p.last_name, l.platform_id, lg.relationship, lg.status FROM learner_guardians lg JOIN learners l ON l.id = lg.learner_id JOIN user_profiles p ON p.user_id = l.user_id WHERE lg.guardian_id = ?", [g.id]);
    out.consents_i_gave = await q('SELECT learner_id, consent_type, status, policy_version, created_at FROM guardian_consents WHERE guardian_id = ? ORDER BY id', [g.id]);
  }
  out.institution_memberships = await q('SELECT i.name AS institution, m.member_role, m.status FROM institution_memberships m JOIN institutions i ON i.id = m.institution_id WHERE m.user_id = ?', [userId]);
  out.notifications = await q('SELECT type, title, body, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 500', [userId]);
  await pool.query("INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id) VALUES (?, 'account.data_exported', 'user', ?)", [userId, userId]);
  return out;
}
module.exports = { exportMyData };
