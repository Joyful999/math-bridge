'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { newToken, sha256 } = require('../utils/tokens');
const { sqlDate } = require('../utils/json');
const { notify } = require('../utils/notify');
const mailer = require('./mailer');

const HIGHER = ['university', 'polytechnic', 'college_of_education', 'other_higher'];
const audit = (c, actor, action, instId, meta) => c.query("INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES (?,?,'institution',?,?)", [actor, action, instId, meta ? JSON.stringify(meta) : null]);
const dup = (e, field, msg) => { if (e.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE', msg, { [field]: msg }); throw e; };
// Confirms a row belongs to this institution before it is used. Foreign IDs are reported as "not found", never as "forbidden".
async function owned(conn, table, id, instId) {
  const [[r]] = await conn.query(`SELECT id FROM ${table} WHERE id = ? AND institution_id = ?`, [id, instId]);
  if (!r) throw new ApiError(404, 'NOT_FOUND', 'Not found.'); return r;
}

// ---- sessions / departments / programmes ----
const sessions = async (i) => (await pool.query('SELECT id, name, starts_on, ends_on, is_current FROM academic_sessions WHERE institution_id = ? ORDER BY starts_on DESC', [i.id]))[0];
async function addSession(i, u, d) {
  try { const [r] = await pool.query('INSERT INTO academic_sessions (institution_id, name, starts_on, ends_on) VALUES (?,?,?,?)', [i.id, d.name, d.starts_on, d.ends_on]); await audit(pool, u, 'session.created', i.id, { id: r.insertId }); return { id: r.insertId }; }
  catch (e) { return dup(e, 'name', 'A session with that name already exists.'); }
}
const setCurrentSession = (i, u, id) => withTransaction(async (c) => {
  await owned(c, 'academic_sessions', id, i.id);
  await c.query('UPDATE academic_sessions SET is_current = 0 WHERE institution_id = ?', [i.id]);
  await c.query('UPDATE academic_sessions SET is_current = 1 WHERE id = ?', [id]);
  await audit(c, u, 'session.set_current', i.id, { id }); return { id, is_current: true };
});
const departments = async (i) => (await pool.query('SELECT id, name FROM departments WHERE institution_id = ? ORDER BY name', [i.id]))[0];
async function addDepartment(i, u, d) { try { const [r] = await pool.query('INSERT INTO departments (institution_id, name) VALUES (?,?)', [i.id, d.name]); return { id: r.insertId }; } catch (e) { return dup(e, 'name', 'That department already exists.'); } }
const programmes = async (i) => (await pool.query('SELECT p.id, p.name, p.department_id, d.name AS department FROM programmes p LEFT JOIN departments d ON d.id = p.department_id WHERE p.institution_id = ? ORDER BY p.name', [i.id]))[0];
async function addProgramme(i, u, d) {
  if (!HIGHER.includes(i.type)) throw new ApiError(422, 'NOT_APPLICABLE', 'Programmes apply to universities, polytechnics and colleges.');
  if (d.department_id) await owned(pool, 'departments', d.department_id, i.id);
  try { const [r] = await pool.query('INSERT INTO programmes (institution_id, department_id, name) VALUES (?,?,?)', [i.id, d.department_id || null, d.name]); return { id: r.insertId }; } catch (e) { return dup(e, 'name', 'That programme already exists.'); }
}

// ---- classes ----
async function addClass(i, u, d) {
  await owned(pool, 'academic_sessions', d.academic_session_id, i.id);
  if (d.department_id) await owned(pool, 'departments', d.department_id, i.id);
  if (d.programme_id) await owned(pool, 'programmes', d.programme_id, i.id);
  let ec = null;
  if (d.class_code) { const [[x]] = await pool.query('SELECT id FROM educational_classes WHERE code = ?', [d.class_code]); if (!x) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown class level.', { class_code: 'Unknown class level.' }); ec = x.id; }
  try { const [r] = await pool.query('INSERT INTO classes (institution_id, academic_session_id, educational_class_id, department_id, programme_id, name) VALUES (?,?,?,?,?,?)', [i.id, d.academic_session_id, ec, d.department_id || null, d.programme_id || null, d.name]); await audit(pool, u, 'class.created', i.id, { id: r.insertId }); return { id: r.insertId }; }
  catch (e) { return dup(e, 'name', 'A class with that name already exists in this session.'); }
}
const classes = async (i) => (await pool.query(
  `SELECT c.id, c.name, s.name AS session, d.name AS department, p.name AS programme,
          (SELECT COUNT(*) FROM class_subjects cs WHERE cs.class_id = c.id) AS subjects,
          (SELECT COUNT(*) FROM learner_school_relationships r WHERE r.class_id = c.id AND r.status = 'active') AS learners
   FROM classes c JOIN academic_sessions s ON s.id = c.academic_session_id LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN programmes p ON p.id = c.programme_id
   WHERE c.institution_id = ? ORDER BY s.starts_on DESC, c.name`, [i.id]))[0];
async function classDetail(i, id) {
  await owned(pool, 'classes', id, i.id);
  const [subs] = await pool.query('SELECT cs.id, s.slug, s.name FROM class_subjects cs JOIN subjects s ON s.id = cs.subject_id WHERE cs.class_id = ? ORDER BY s.name', [id]);
  const [ts] = await pool.query("SELECT ta.id, ta.class_subject_id, p.first_name, p.last_name FROM teacher_assignments ta JOIN institution_memberships m ON m.id = ta.membership_id JOIN user_profiles p ON p.user_id = m.user_id WHERE ta.class_subject_id IN (SELECT id FROM class_subjects WHERE class_id = ?)", [id]);
  return { id, subjects: subs.map((s) => ({ ...s, teachers: ts.filter((t) => t.class_subject_id === s.id).map((t) => ({ assignment_id: t.id, name: `${t.first_name} ${t.last_name}` })) })) };
}
async function ensureClassSubject(c, instId, classId, slug) {
  await owned(c, 'classes', classId, instId);
  const [[s]] = await c.query('SELECT id FROM subjects WHERE slug = ? AND is_active = 1', [slug]);
  if (!s) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown subject.', { subject_slug: 'Unknown subject.' });
  await c.query('INSERT IGNORE INTO class_subjects (class_id, subject_id) VALUES (?,?)', [classId, s.id]);
  const [[cs]] = await c.query('SELECT id FROM class_subjects WHERE class_id = ? AND subject_id = ?', [classId, s.id]); return cs.id;
}
const addClassSubject = async (i, u, classId, slug) => ({ id: await ensureClassSubject(pool, i.id, classId, slug) });
async function removeClassSubject(i, csId) {
  const [r] = await pool.query('DELETE cs FROM class_subjects cs JOIN classes c ON c.id = cs.class_id WHERE cs.id = ? AND c.institution_id = ?', [csId, i.id]);
  if (!r.affectedRows) throw new ApiError(404, 'NOT_FOUND', 'Not found.'); return { removed: true };
}

// ---- teachers ----
async function inviteTeacher(i, u, d) {
  const [m] = await pool.query("SELECT 1 FROM institution_memberships m JOIN users x ON x.id = m.user_id WHERE m.institution_id = ? AND x.email = ? AND m.status = 'active'", [i.id, d.email]);
  if (m.length) throw new ApiError(409, 'DUPLICATE', 'That person is already a member of your institution.', { email: 'Already a member.' });
  const t = newToken();
  await withTransaction(async (c) => {
    await c.query("UPDATE teacher_invitations SET status = 'revoked' WHERE institution_id = ? AND email = ? AND status = 'pending'", [i.id, d.email]);
    await c.query('INSERT INTO teacher_invitations (institution_id, email, first_name, last_name, token_hash, invited_by, expires_at) VALUES (?,?,?,?,?,?,?)', [i.id, d.email, d.first_name, d.last_name, t.hash, u, sqlDate(Date.now() + 7 * 86400000)]);
    await audit(c, u, 'teacher.invited', i.id, { email: d.email });
  });
  await mailer.teacherInvite(d.email, i.name, t.raw); return { message: 'Invitation sent.' };
}
const invitations = async (i) => (await pool.query("SELECT id, email, first_name, last_name, expires_at FROM teacher_invitations WHERE institution_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP() ORDER BY id DESC", [i.id]))[0];
async function revokeInvitation(i, u, id) {
  const [r] = await pool.query("UPDATE teacher_invitations SET status = 'revoked' WHERE id = ? AND institution_id = ? AND status = 'pending'", [id, i.id]);
  if (!r.affectedRows) throw new ApiError(404, 'NOT_FOUND', 'Not found.'); await audit(pool, u, 'teacher.invitation_revoked', i.id, { id }); return { revoked: true };
}
async function teachers(i) {
  const [ts] = await pool.query("SELECT m.id AS membership_id, u.email, p.first_name, p.last_name FROM institution_memberships m JOIN users u ON u.id = m.user_id JOIN user_profiles p ON p.user_id = u.id WHERE m.institution_id = ? AND m.member_role = 'teacher' AND m.status = 'active' ORDER BY p.last_name", [i.id]);
  const [as] = await pool.query('SELECT ta.id, ta.membership_id, c.name AS class_name, s.name AS subject FROM teacher_assignments ta JOIN class_subjects cs ON cs.id = ta.class_subject_id JOIN classes c ON c.id = cs.class_id JOIN subjects s ON s.id = cs.subject_id WHERE c.institution_id = ?', [i.id]);
  return ts.map((t) => ({ ...t, assignments: as.filter((a) => a.membership_id === t.membership_id).map(({ id, class_name, subject }) => ({ id, class_name, subject })) }));
}
async function removeTeacher(i, u, membershipId) {
  return withTransaction(async (c) => {
    const [[m]] = await c.query("SELECT id, user_id FROM institution_memberships WHERE id = ? AND institution_id = ? AND member_role = 'teacher' AND status = 'active' FOR UPDATE", [membershipId, i.id]);
    if (!m) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    await c.query("UPDATE institution_memberships SET status = 'removed' WHERE id = ?", [m.id]);
    await c.query('DELETE FROM teacher_assignments WHERE membership_id = ?', [m.id]);
    const [[o]] = await c.query("SELECT COUNT(*) AS n FROM institution_memberships WHERE user_id = ? AND member_role = 'teacher' AND status = 'active'", [m.user_id]);
    if (!o.n) await c.query("DELETE ur FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'teacher'", [m.user_id]);
    await audit(c, u, 'teacher.removed', i.id, { membership_id: membershipId }); return { removed: true };
  });
}
async function assignTeacher(i, u, d) {
  return withTransaction(async (c) => {
    const [[m]] = await c.query("SELECT id, user_id FROM institution_memberships WHERE id = ? AND institution_id = ? AND member_role = 'teacher' AND status = 'active'", [d.membership_id, i.id]);
    if (!m) throw new ApiError(404, 'NOT_FOUND', 'Teacher not found.');
    const csId = await ensureClassSubject(c, i.id, d.class_id, d.subject_slug);
    try { const [r] = await c.query('INSERT INTO teacher_assignments (membership_id, class_subject_id) VALUES (?,?)', [m.id, csId]);
      await audit(c, u, 'teacher.assigned', i.id, { membership_id: m.id, class_subject_id: csId });
      await notify(c, m.user_id, 'teacher.assigned', 'New teaching assignment', 'You have been assigned to a class.', { class_id: d.class_id });
      return { id: r.insertId }; } catch (e) { return dup(e, 'subject_slug', 'Already assigned.'); }
  });
}
async function unassignTeacher(i, u, id) {
  const [r] = await pool.query('DELETE ta FROM teacher_assignments ta JOIN institution_memberships m ON m.id = ta.membership_id WHERE ta.id = ? AND m.institution_id = ?', [id, i.id]);
  if (!r.affectedRows) throw new ApiError(404, 'NOT_FOUND', 'Not found.'); return { removed: true };
}

// ---- invitation acceptance (public link; identity is proven by the emailed token) ----
async function acceptInvitation(token, password, authedUserId) {
  return withTransaction(async (c) => {
    const [[inv]] = await c.query("SELECT ti.*, i.name AS inst_name, i.status AS inst_status FROM teacher_invitations ti JOIN institutions i ON i.id = ti.institution_id WHERE ti.token_hash = ? AND ti.status = 'pending' AND ti.expires_at > UTC_TIMESTAMP() FOR UPDATE", [sha256(token)]);
    if (!inv) throw new ApiError(400, 'INVALID_TOKEN', 'This invitation is invalid or has expired.');
    if (inv.inst_status !== 'approved') throw new ApiError(409, 'INSTITUTION_NOT_APPROVED', 'This institution is not active.');
    const [[ex]] = await c.query('SELECT id FROM users WHERE email = ? FOR UPDATE', [inv.email]);
    let userId;
    if (ex) {
      if (authedUserId !== ex.id) throw new ApiError(401, 'LOGIN_REQUIRED', 'An account with this email already exists. Log in with it, then open the invitation link again.');
      userId = ex.id;
    } else {
      if (!password) throw new ApiError(400, 'VALIDATION_FAILED', 'Choose a password to create your account.', { password: 'Required.' });
      const [u] = await c.query("INSERT INTO users (public_id, email, password_hash, status, email_verified_at) VALUES (?,?,?, 'active', UTC_TIMESTAMP())", [crypto.randomUUID(), inv.email, await bcrypt.hash(password, 12)]);
      userId = u.insertId;
      await c.query('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES (?,?,?)', [userId, inv.first_name, inv.last_name]);
    }
    const [[adm]] = await c.query("SELECT id FROM institution_memberships WHERE institution_id = ? AND user_id = ? AND member_role = 'admin' AND status = 'active'", [inv.institution_id, userId]);
    if (adm) throw new ApiError(409, 'DUPLICATE', 'This account already administers the institution.');
    await c.query("INSERT INTO user_roles (user_id, role_id, granted_by) SELECT ?, id, ? FROM roles WHERE name = 'teacher' ON DUPLICATE KEY UPDATE user_id = user_id", [userId, inv.invited_by]);
    await c.query("INSERT INTO institution_memberships (institution_id, user_id, member_role, status, invited_by) VALUES (?,?,'teacher','active',?) ON DUPLICATE KEY UPDATE status = 'active', member_role = 'teacher'", [inv.institution_id, userId, inv.invited_by]);
    await c.query("UPDATE teacher_invitations SET status = 'accepted' WHERE id = ?", [inv.id]);
    await audit(c, userId, 'teacher.joined', inv.institution_id, { invitation_id: inv.id });
    if (inv.invited_by) await notify(c, inv.invited_by, 'teacher.joined', `${inv.first_name} ${inv.last_name} joined`, `${inv.email} accepted your invitation.`);
    return { institution: inv.inst_name, account_created: !ex };
  });
}

// ---- teacher workspace: only their own assignments ----
async function teacherOverview(userId) {
  const [rows] = await pool.query(
    `SELECT i.name AS institution, cs.id AS class_subject_id, c.id AS class_id, c.name AS class_name, ses.name AS session, s.name AS subject, ta.id AS assignment_id,
            (SELECT COUNT(*) FROM learner_school_relationships r WHERE r.class_id = c.id AND r.status = 'active') AS learners
     FROM teacher_assignments ta JOIN institution_memberships m ON m.id = ta.membership_id AND m.status = 'active' AND m.member_role = 'teacher'
     JOIN institutions i ON i.id = m.institution_id AND i.status = 'approved'
     JOIN class_subjects cs ON cs.id = ta.class_subject_id JOIN classes c ON c.id = cs.class_id
     JOIN academic_sessions ses ON ses.id = c.academic_session_id JOIN subjects s ON s.id = cs.subject_id WHERE m.user_id = ? ORDER BY c.name, s.name`, [userId]);
  const classIds = new Set(rows.map((r) => r.class_id));
  return { assignments: rows, totals: { classes: classIds.size, subjects: rows.length, learners: [...classIds].reduce((n, id) => n + Number(rows.find((r) => r.class_id === id).learners), 0) } };
}

module.exports = { sessions, addSession, setCurrentSession, departments, addDepartment, programmes, addProgramme, classes, addClass, classDetail, addClassSubject, removeClassSubject,
  inviteTeacher, invitations, revokeInvitation, teachers, removeTeacher, assignTeacher, unassignTeacher, acceptInvitation, teacherOverview };
