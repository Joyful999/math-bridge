'use strict';
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const crypto = require('crypto');
const auth = require('./auth.service');
const { jparse, slugify } = require('../utils/json');
const { fillDays } = require('../utils/series');
const { SETTINGS, READONLY } = require('../utils/admin.validators');

const nf = () => new ApiError(404, 'NOT_FOUND', 'Not found.');
const audit = (c, actor, action, type, id, meta) => c.query('INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES (?,?,?,?,?)', [actor, action, type, id || null, meta ? JSON.stringify(meta) : null]);
const like = (s) => `%${String(s).replace(/[\\%_]/g, (m) => '\\' + m)}%`;
const paging = (q) => { const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 25)); const page = Math.max(1, parseInt(q.page, 10) || 1); return { limit, page, offset: (page - 1) * limit }; };

// ---- analytics: every number is counted from stored records ----
async function analytics(days = 30) {
  days = [7, 30, 90].includes(days) ? days : 30; const n = async (sql, a = []) => Number((await pool.query(sql, a))[0][0].n);
  const [roles] = await pool.query('SELECT r.name, COUNT(DISTINCT u.id) AS n FROM roles r LEFT JOIN user_roles ur ON ur.role_id = r.id LEFT JOIN users u ON u.id = ur.user_id AND u.status <> \'deleted\' GROUP BY r.id ORDER BY r.id');
  const [inst] = await pool.query('SELECT status, COUNT(*) AS n FROM institutions GROUP BY status');
  const [usersByStatus] = await pool.query('SELECT status, COUNT(*) AS n FROM users GROUP BY status');
  const day = (col, table, extra = '') => pool.query(`SELECT DATE(${col}) AS day, COUNT(*) AS n FROM ${table} WHERE ${col} >= (UTC_DATE() - INTERVAL ? DAY) ${extra} GROUP BY DATE(${col})`, [days - 1]).then(([r]) => fillDays(r, days));
  const [top] = await pool.query("SELECT l.title, s.name AS subject, COUNT(*) AS completions FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id JOIN subjects s ON s.id = l.subject_id WHERE p.status = 'completed' GROUP BY l.id ORDER BY completions DESC, l.title LIMIT 5");
  const [bySubject] = await pool.query("SELECT s.name AS subject, COUNT(DISTINCT l.id) AS lessons, COUNT(p.id) AS completions FROM subjects s LEFT JOIN lessons l ON l.subject_id = s.id AND l.status = 'published' LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.status = 'completed' GROUP BY s.id HAVING lessons > 0 ORDER BY completions DESC");
  const [byMonth] = await pool.query("SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS n FROM institutions WHERE created_at >= (UTC_DATE() - INTERVAL 6 MONTH) GROUP BY month ORDER BY month");
  const [recent] = await pool.query('SELECT a.action, a.entity_type, a.created_at, u.email AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id ORDER BY a.id DESC LIMIT 8');
  return {
    window_days: days,
    totals: {
      users: await n("SELECT COUNT(*) AS n FROM users WHERE status <> 'deleted'"), learners: await n('SELECT COUNT(*) AS n FROM learners'),
      teachers: Number(roles.find((r) => r.name === 'teacher')?.n || 0), guardians: Number(roles.find((r) => r.name === 'guardian')?.n || 0),
      institutions: await n('SELECT COUNT(*) AS n FROM institutions'), pending_institutions: await n("SELECT COUNT(*) AS n FROM institutions WHERE status = 'pending'"),
      published_lessons: await n("SELECT COUNT(*) AS n FROM lessons WHERE status = 'published'"), completed_lessons: await n("SELECT COUNT(*) AS n FROM lesson_progress WHERE status = 'completed'"),
      quiz_attempts: await n("SELECT COUNT(*) AS n FROM quiz_attempts WHERE status = 'submitted'"), assignments: await n("SELECT COUNT(*) AS n FROM assignments WHERE status <> 'draft'"),
      active_links: await n("SELECT COUNT(*) AS n FROM learner_school_relationships WHERE status = 'active'"),
      active_users_7d: await n('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE created_at >= (UTC_TIMESTAMP() - INTERVAL 7 DAY)'),
      active_users_30d: await n('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE created_at >= (UTC_TIMESTAMP() - INTERVAL 30 DAY)'),
    },
    users_by_role: roles.map((r) => ({ role: r.name, n: Number(r.n) })), users_by_status: usersByStatus.map((r) => ({ status: r.status, n: Number(r.n) })), institutions_by_status: inst.map((r) => ({ status: r.status, n: Number(r.n) })),
    series: { registrations: await day('created_at', 'users'), lesson_completions: await day('completed_at', 'lesson_progress', "AND status = 'completed'"), quiz_attempts: await day('submitted_at', 'quiz_attempts', "AND status = 'submitted'") },
    top_lessons: top.map((r) => ({ ...r, completions: Number(r.completions) })), subjects: bySubject.map((r) => ({ ...r, lessons: Number(r.lessons), completions: Number(r.completions) })),
    institutions_by_month: byMonth.map((r) => ({ month: r.month, n: Number(r.n) })), recent_activity: recent,
  };
}

// ---- users ----
async function listUsers(q) {
  const { limit, page, offset } = paging(q); const where = ["u.status <> 'deleted'"]; const a = [];
  if (q.q) { where.push('(u.email LIKE ? OR p.first_name LIKE ? OR p.last_name LIKE ? OR CONCAT(p.first_name, " ", p.last_name) LIKE ?)'); a.push(like(q.q), like(q.q), like(q.q), like(q.q)); }
  if (q.status && ['pending', 'active', 'suspended'].includes(q.status)) { where.push('u.status = ?'); a.push(q.status); }
  if (q.role) { where.push('EXISTS (SELECT 1 FROM user_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = u.id AND r.name = ?)'); a.push(String(q.role)); }
  const from = `FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, a);
  const [rows] = await pool.query(`SELECT u.id, u.public_id, u.email, u.status, u.created_at, u.last_login_at, p.first_name, p.last_name,
    (SELECT GROUP_CONCAT(r.name ORDER BY r.name) FROM user_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = u.id) AS roles ${from} ORDER BY u.id DESC LIMIT ? OFFSET ?`, [...a, limit, offset]);
  return { rows: rows.map((r) => ({ ...r, roles: r.roles ? r.roles.split(',') : [] })), meta: { page, limit, total } };
}
async function userDetail(id) {
  const [[u]] = await pool.query('SELECT u.id, u.public_id, u.email, u.status, u.email_verified_at, u.created_at, u.last_login_at, p.first_name, p.last_name, p.phone, p.country, p.state FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?', [id]);
  if (!u) throw nf();
  const [roles] = await pool.query('SELECT r.name FROM user_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = ?', [id]);
  const [mem] = await pool.query('SELECT i.name AS institution, m.member_role, m.status FROM institution_memberships m JOIN institutions i ON i.id = m.institution_id WHERE m.user_id = ?', [id]);
  const [[ses]] = await pool.query('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()', [id]);
  const [[lr]] = await pool.query('SELECT platform_id FROM learners WHERE user_id = ?', [id]);
  const [activity] = await pool.query(
    "SELECT action, created_at FROM audit_logs WHERE (entity_type = 'user' AND entity_id = ?) OR actor_user_id = ? ORDER BY id DESC LIMIT 10", [id, id]);
  return { ...u, roles: roles.map((r) => r.name), memberships: mem, active_sessions: ses.n, platform_id: lr?.platform_id || null, recent_activity: activity };
}
async function createUser(actor, input) {
  const password = crypto.randomBytes(32).toString('base64url');
  const created = await auth.register({ ...input, password }, actor);
  await auth.forgotPassword(input.email);
  return userDetail(created.id);
}
async function updateUserProfile(actor, id, d) {
  return withTransaction(async (c) => {
    const [[u]] = await c.query('SELECT id, status FROM users WHERE id = ? FOR UPDATE', [id]);
    if (!u || u.status === 'deleted') throw nf();
    const fields = { first_name: d.first_name, last_name: d.last_name };
    for (const k of ['phone', 'country', 'state']) if (d[k] !== undefined) fields[k] = d[k] || null;
    await c.query('UPDATE user_profiles SET ? WHERE user_id = ?', [fields, id]);
    await audit(c, actor, 'user.profile_updated', 'user', id, { fields: Object.keys(fields) });
    return { id };
  });
}
async function requestPasswordReset(actor, id) {
  const [[u]] = await pool.query('SELECT email, status FROM users WHERE id = ?', [id]);
  if (!u || u.status === 'deleted') throw nf();
  if (!['active', 'pending'].includes(u.status)) throw new ApiError(409, 'INVALID_STATE', 'Reactivate this account before sending a recovery link.');
  await auth.forgotPassword(u.email);
  await audit(pool, actor, 'user.password_recovery_sent', 'user', id);
  return { requested: true };
}
async function deleteUser(actor, id, reason) {
  return withTransaction(async (c) => {
    const [[u]] = await c.query('SELECT id, status FROM users WHERE id = ? FOR UPDATE', [id]);
    if (!u) throw nf();
    if (id === actor) throw new ApiError(409, 'NOT_ALLOWED', 'You cannot deactivate your own account.');
    if (u.status === 'deleted') throw new ApiError(409, 'INVALID_STATE', 'This account is already deactivated.');
    const [isAdmin] = await c.query("SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'super_admin'", [id]);
    if (isAdmin.length && u.status === 'active' && (await activeAdmins(c)) <= 1) throw new ApiError(409, 'NOT_ALLOWED', 'This is the last active super administrator.');
    await c.query("UPDATE users SET status = 'deleted' WHERE id = ?", [id]);
    await c.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [id]);
    await c.query('UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL', [id]);
    await audit(c, actor, 'user.deactivated', 'user', id, { reason });
    return { id, status: 'deleted' };
  });
}
const activeAdmins = async (c) => (await c.query("SELECT COUNT(*) AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.name = 'super_admin' WHERE u.status = 'active'"))[0][0].n;
async function setUserStatus(actor, id, suspend, reason) {
  return withTransaction(async (c) => {
    const [[u]] = await c.query('SELECT id, status, email_verified_at FROM users WHERE id = ? FOR UPDATE', [id]); if (!u) throw nf();
    if (u.status === 'deleted') throw new ApiError(409, 'INVALID_STATE', 'A deactivated account cannot be changed.');
    if (suspend) {
      if (id === actor) throw new ApiError(409, 'NOT_ALLOWED', 'You cannot suspend your own account.');
      const [isAdmin] = await c.query("SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'super_admin'", [id]);
      if (isAdmin.length && u.status === 'active' && (await activeAdmins(c)) <= 1) throw new ApiError(409, 'NOT_ALLOWED', 'This is the last active super administrator.');
      if (u.status === 'suspended') throw new ApiError(409, 'INVALID_STATE', 'Already suspended.');
      await c.query("UPDATE users SET status = 'suspended' WHERE id = ?", [id]); await c.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [id]); // signed out everywhere, now
    } else {
      if (u.status !== 'suspended') throw new ApiError(409, 'INVALID_STATE', 'This account is not suspended.');
      await c.query('UPDATE users SET status = ? WHERE id = ?', [u.email_verified_at ? 'active' : 'pending', id]);
    }
    await audit(c, actor, suspend ? 'user.suspended' : 'user.reactivated', 'user', id, { reason }); return { id, status: suspend ? 'suspended' : (u.email_verified_at ? 'active' : 'pending') };
  });
}
async function roleOverview() {
  const [roles] = await pool.query('SELECT r.id, r.name, r.description, (SELECT COUNT(*) FROM user_roles x WHERE x.role_id = r.id) AS users FROM roles r ORDER BY r.id');
  const [perms] = await pool.query('SELECT rp.role_id, p.code, p.description FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id ORDER BY p.code');
  return roles.map((r) => ({ name: r.name, description: r.description, users: Number(r.users), permissions: perms.filter((p) => p.role_id === r.id).map(({ code, description }) => ({ code, description })) }));
}
async function setSuperAdmin(actor, id, grant) {
  return withTransaction(async (c) => {
    const [[u]] = await c.query('SELECT id, status FROM users WHERE id = ? FOR UPDATE', [id]); if (!u) throw nf();
    if (grant) {
      if (u.status !== 'active') throw new ApiError(409, 'INVALID_STATE', 'Only an active, verified account can become a super administrator.');
      await c.query("INSERT INTO user_roles (user_id, role_id, granted_by) SELECT ?, id, ? FROM roles WHERE name = 'super_admin' ON DUPLICATE KEY UPDATE user_id = user_id", [id, actor]);
    } else {
      if (id === actor) throw new ApiError(409, 'NOT_ALLOWED', 'You cannot remove your own super administrator access.');
      if ((await activeAdmins(c)) <= 1) throw new ApiError(409, 'NOT_ALLOWED', 'This is the last active super administrator.');
      await c.query("DELETE ur FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'super_admin'", [id]);
    }
    await audit(c, actor, grant ? 'role.super_admin_granted' : 'role.super_admin_revoked', 'user', id); return { id, super_admin: grant };
  });
}

// ---- reference data ----
const subjects = async () => (await pool.query('SELECT s.id, s.slug, s.name, s.is_active, (SELECT COUNT(*) FROM lessons l WHERE l.subject_id = s.id) AS lessons FROM subjects s ORDER BY s.name'))[0];
async function addSubject(actor, name) {
  const slug = slugify(name);
  try { const [r] = await pool.query('INSERT INTO subjects (slug, name) VALUES (?,?)', [slug, name]); await audit(pool, actor, 'subject.created', 'subject', r.insertId, { name }); return { id: r.insertId, slug }; }
  catch (e) { if (e.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE', 'A subject with that name already exists.', { name: 'Already exists.' }); throw e; }
}
async function patchSubject(actor, id, d) {
  const set = {}; if (d.name !== undefined) set.name = d.name; if (d.is_active !== undefined) set.is_active = d.is_active ? 1 : 0;
  const [r] = await pool.query('UPDATE subjects SET ? WHERE id = ?', [set, id]); if (!r.affectedRows) throw nf();
  await audit(pool, actor, 'subject.updated', 'subject', id, d); return { id };
}
const categories = async () => (await pool.query('SELECT id, slug, name, kind, availability, is_accredited, sort_order FROM learning_categories ORDER BY kind, sort_order, name'))[0].map((c) => ({ ...c, is_accredited: !!c.is_accredited }));
async function addCategory(actor, d) {
  const [[m]] = await pool.query('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM learning_categories');
  try { const [r] = await pool.query('INSERT INTO learning_categories (slug, name, kind, availability, sort_order) VALUES (?,?,?,?,?)', [slugify(d.name), d.name, d.kind, d.availability, m.n]); await audit(pool, actor, 'category.created', 'category', r.insertId, { name: d.name }); return { id: r.insertId }; }
  catch (e) { if (e.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE', 'A category with that name already exists.', { name: 'Already exists.' }); throw e; }
}
async function patchCategory(actor, id, d) {
  if (d.is_accredited === true && !d.confirm_accreditation) throw new ApiError(400, 'VALIDATION_FAILED', 'Confirm that this course is genuinely accredited.', { confirm_accreditation: 'Required.' });
  const set = {}; for (const k of ['name', 'kind', 'availability', 'sort_order']) if (d[k] !== undefined) set[k] = d[k]; if (d.is_accredited !== undefined) set.is_accredited = d.is_accredited ? 1 : 0;
  const [r] = await pool.query('UPDATE learning_categories SET ? WHERE id = ?', [set, id]); if (!r.affectedRows) throw nf();
  await audit(pool, actor, d.is_accredited !== undefined ? (d.is_accredited ? 'category.accreditation_set' : 'category.accreditation_removed') : 'category.updated', 'category', id, set); return { id };
}
async function levels() {
  const [lv] = await pool.query('SELECT id, code, name FROM education_levels ORDER BY sort_order'); const [cl] = await pool.query('SELECT id, education_level_id, code, name FROM educational_classes ORDER BY sort_order');
  return lv.map((l) => ({ ...l, classes: cl.filter((c) => c.education_level_id === l.id).map(({ id, code, name }) => ({ id, code, name })) }));
}
async function renameLevel(actor, id, name) { const [r] = await pool.query('UPDATE education_levels SET name = ? WHERE id = ?', [name, id]); if (!r.affectedRows) throw nf(); await audit(pool, actor, 'level.renamed', 'education_level', id, { name }); return { id }; }
async function addClass(actor, levelId, d) {
  const [[l]] = await pool.query('SELECT id FROM education_levels WHERE id = ?', [levelId]); if (!l) throw nf();
  try { const [[m]] = await pool.query('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM educational_classes'); const [r] = await pool.query('INSERT INTO educational_classes (education_level_id, code, name, sort_order) VALUES (?,?,?,?)', [levelId, d.code, d.name, m.n]); await audit(pool, actor, 'class.created', 'educational_class', r.insertId, d); return { id: r.insertId }; }
  catch (e) { if (e.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'DUPLICATE', 'That class code already exists.', { code: 'Already exists.' }); throw e; }
}
async function renameClass(actor, id, name) { const [r] = await pool.query('UPDATE educational_classes SET name = ? WHERE id = ?', [name, id]); if (!r.affectedRows) throw nf(); await audit(pool, actor, 'class.renamed', 'educational_class', id, { name }); return { id }; }

// ---- content editing support ----
async function lessonForEdit(id) {
  const [[l]] = await pool.query('SELECT l.id, l.slug, l.title, l.topic, l.description, l.objectives, l.introduction, l.summary, l.duration_minutes, l.status, l.version, s.slug AS subject_slug, lv.code AS level, c.code AS class_code FROM lessons l JOIN subjects s ON s.id = l.subject_id JOIN education_levels lv ON lv.id = l.education_level_id LEFT JOIN educational_classes c ON c.id = l.educational_class_id WHERE l.id = ?', [id]);
  if (!l) throw nf();
  const [sections] = await pool.query('SELECT section_type, title, body FROM lesson_sections WHERE lesson_id = ? ORDER BY position', [id]);
  const [quizzes] = await pool.query('SELECT q.id, q.title, q.quiz_type, q.status, (SELECT COUNT(*) FROM questions x WHERE x.quiz_id = q.id) AS questions, (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS attempts FROM quizzes q WHERE q.lesson_id = ? ORDER BY q.id DESC', [id]);
  return { ...l, objectives: jparse(l.objectives, []), sections, quizzes };
}
async function quizForEdit(id) {
  const [[q]] = await pool.query('SELECT id, lesson_id, title, quiz_type, time_limit_seconds, pass_mark, max_attempts, status FROM quizzes WHERE id = ?', [id]); if (!q) throw nf();
  const [qs] = await pool.query('SELECT id, question_type, prompt, explanation, accepted_answers, marks FROM questions WHERE quiz_id = ? ORDER BY position', [id]);
  const [os] = qs.length ? await pool.query('SELECT question_id, option_text, is_correct FROM question_options WHERE question_id IN (?) ORDER BY position', [qs.map((x) => x.id)]) : [[]];
  return { ...q, questions: qs.map((x) => ({ ...x, accepted_answers: jparse(x.accepted_answers, []), options: os.filter((o) => o.question_id === x.id).map((o) => ({ option_text: o.option_text, is_correct: !!o.is_correct })) })) };
}

// ---- settings, announcements, logs ----
async function settings() {
  const [rows] = await pool.query('SELECT setting_key, setting_value, updated_at FROM platform_settings ORDER BY setting_key');
  return rows.map((r) => ({ key: r.setting_key, value: jparse(r.setting_value), updated_at: r.updated_at, editable: !!SETTINGS[r.setting_key], description: SETTINGS[r.setting_key]?.description || READONLY[r.setting_key] || '' }));
}
async function setSetting(actor, key, value) {
  const [[old]] = await pool.query('SELECT setting_value FROM platform_settings WHERE setting_key = ?', [key]);
  await pool.query('INSERT INTO platform_settings (setting_key, setting_value, updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)', [key, JSON.stringify(value), actor]);
  await audit(pool, actor, 'setting.changed', 'setting', null, { key, from: old ? jparse(old.setting_value) : null, to: value }); return { key, value };
}
async function announce(actor, d) {
  const join = d.audience === 'all' ? '' : 'JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.name = ?';
  const [r] = await pool.query(`INSERT INTO notifications (user_id, type, title, body) SELECT DISTINCT u.id, 'platform.announcement', ?, ? FROM users u ${join}
    WHERE u.status = 'active' AND NOT EXISTS (SELECT 1 FROM notification_preferences np WHERE np.user_id = u.id AND np.type = 'platform.announcement' AND np.in_app = 0)`, [d.title, d.body, ...(d.audience === 'all' ? [] : [d.audience])]);
  await audit(pool, actor, 'announcement.sent', 'announcement', null, { title: d.title, audience: d.audience, delivered: r.affectedRows }); return { delivered: r.affectedRows };
}
async function auditLogs(q) {
  const { limit, page, offset } = paging(q); const where = ['1=1']; const a = [];
  if (q.action) { where.push('a.action LIKE ?'); a.push(like(q.action)); } if (q.entity) { where.push('a.entity_type = ?'); a.push(String(q.entity)); } if (q.actor) { where.push('u.email LIKE ?'); a.push(like(q.actor)); }
  const from = `FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, a);
  const [rows] = await pool.query(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata, a.created_at, u.email AS actor ${from} ORDER BY a.id DESC LIMIT ? OFFSET ?`, [...a, limit, offset]);
  return { rows: rows.map((r) => ({ ...r, metadata: jparse(r.metadata) })), meta: { page, limit, total } };
}
async function accessLogs(q) {
  const { limit, page, offset } = paging(q); const where = ['1=1']; const a = [];
  if (q.action) { where.push('x.action LIKE ?'); a.push(like(q.action)); } if (q.learner) { where.push('l.platform_id = ?'); a.push(String(q.learner).toUpperCase()); } if (q.institution) { where.push('i.name LIKE ?'); a.push(like(q.institution)); }
  const from = `FROM access_audit_logs x LEFT JOIN institutions i ON i.id = x.institution_id LEFT JOIN learners l ON l.id = x.learner_id LEFT JOIN users u ON u.id = x.actor_user_id WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, a);
  const [rows] = await pool.query(`SELECT x.id, x.action, x.resource, x.metadata, x.created_at, i.name AS institution, l.platform_id AS learner, u.email AS actor ${from} ORDER BY x.id DESC LIMIT ? OFFSET ?`, [...a, limit, offset]);
  return { rows: rows.map((r) => ({ ...r, metadata: jparse(r.metadata) })), meta: { page, limit, total } };
}
module.exports = { analytics, listUsers, userDetail, createUser, updateUserProfile, requestPasswordReset, deleteUser, setUserStatus, roleOverview, setSuperAdmin, subjects, addSubject, patchSubject, categories, addCategory, patchCategory, levels, renameLevel, addClass, renameClass, lessonForEdit, quizForEdit, settings, setSetting, announce, auditLogs, accessLogs };
