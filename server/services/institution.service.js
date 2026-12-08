'use strict';
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { newToken } = require('../utils/tokens');
const { sqlDate } = require('../utils/json');
const { detectType } = require('../utils/files');
const { notify } = require('../utils/notify');
const mailer = require('./mailer');

const UPLOAD_ROOT = path.join(__dirname, '..', 'uploads');
const audit = (c, actor, action, id, meta) => c.query("INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES (?,?,'institution',?,?)", [actor, action, id, meta ? JSON.stringify(meta) : null]);

async function register(d) {
  const email = d.admin.email;
  const [ex] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  if (ex.length) { await mailer.alreadyRegistered(email); return; } // same response as success: no enumeration
  const hash = await bcrypt.hash(d.admin.password, 12);
  try {
    await withTransaction(async (c) => {
      const [u] = await c.query('INSERT INTO users (public_id, email, password_hash, status) VALUES (?,?,?,?)', [crypto.randomUUID(), email, hash, 'active']);
      await c.query('INSERT INTO user_profiles (user_id, first_name, last_name, phone) VALUES (?,?,?,?)', [u.insertId, d.admin.first_name, d.admin.last_name, d.admin.phone || null]);
      await c.query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'school_admin'", [u.insertId]);
      const [i] = await c.query('INSERT INTO institutions (public_id, name, type, email, phone, country, state, lga, address, website) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [crypto.randomUUID(), d.name, d.type, d.email, d.phone || null, d.country, d.state, d.lga || null, d.address || null, d.website || null]);
      await c.query("INSERT INTO institution_memberships (institution_id, user_id, member_role, status) VALUES (?,?,'admin','active')", [i.insertId, u.insertId]);
      await audit(c, u.insertId, 'institution.registered', i.insertId);
    });
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') { await mailer.alreadyRegistered(email); return; } throw e; }
  await mailer.welcome(email, d.admin.first_name);
}

// ---- super admin ----
const listForAdmin = async (status) => (await pool.query(
  `SELECT i.id, i.name, i.type, i.email, i.state, i.status, i.created_at, (SELECT COUNT(*) FROM institution_documents d WHERE d.institution_id = i.id) AS documents
   FROM institutions i ${status ? 'WHERE i.status = ?' : ''} ORDER BY i.created_at DESC LIMIT 200`, status ? [status] : []))[0];

async function detailForAdmin(id) {
  const [[i]] = await pool.query('SELECT * FROM institutions WHERE id = ?', [id]);
  if (!i) throw new ApiError(404, 'NOT_FOUND', 'Institution not found.');
  const [docs] = await pool.query('SELECT id, doc_type, mime_type, size_bytes, uploaded_at FROM institution_documents WHERE institution_id = ?', [id]);
  const [members] = await pool.query("SELECT u.id AS user_id, u.email, p.first_name, p.last_name, m.member_role, m.status FROM institution_memberships m JOIN users u ON u.id = m.user_id JOIN user_profiles p ON p.user_id = u.id WHERE m.institution_id = ? ORDER BY m.member_role, p.last_name", [id]);
  const [learners] = await pool.query("SELECT l.platform_id, p.first_name, p.last_name, r.status AS relationship_status, c.name AS class_name FROM learner_school_relationships r JOIN learners l ON l.id = r.learner_id JOIN user_profiles p ON p.user_id = l.user_id LEFT JOIN classes c ON c.id = r.class_id WHERE r.institution_id = ? ORDER BY p.last_name LIMIT 100", [id]);
  const [activity] = await pool.query("SELECT action, created_at, metadata FROM audit_logs WHERE entity_type = 'institution' AND entity_id = ? ORDER BY id DESC LIMIT 10", [id]);
  const admins = members.filter((m) => m.member_role === 'admin' && m.status === 'active');
  return { ...i, documents: docs, admins, members, learners, activity };
}

const FROM = { approve: ['pending', 'rejected', 'suspended'], reject: ['pending'], suspend: ['approved'] };
const TO = { approve: 'approved', reject: 'rejected', suspend: 'suspended' };
async function decide(actor, id, action, reason) {
  const out = await withTransaction(async (c) => {
    const [[i]] = await c.query('SELECT id, name, status FROM institutions WHERE id = ? FOR UPDATE', [id]);
    if (!i) throw new ApiError(404, 'NOT_FOUND', 'Institution not found.');
    if (!FROM[action].includes(i.status)) throw new ApiError(409, 'INVALID_STATE', `Cannot ${action} an institution that is ${i.status}.`);
    if (action === 'approve') {
      const [[n]] = await c.query('SELECT COUNT(*) AS n FROM institution_documents WHERE institution_id = ?', [id]);
      if (!n.n) throw new ApiError(422, 'NO_DOCUMENTS', 'No verification documents have been uploaded yet.');
    }
    await c.query('UPDATE institutions SET status = ?, verified_by = ?, verified_at = UTC_TIMESTAMP(), rejection_reason = ? WHERE id = ?', [TO[action], actor, action === 'approve' ? null : reason || null, id]);
    await audit(c, actor, `institution.${TO[action]}`, id, reason ? { reason } : null);
    const [admins] = await c.query("SELECT u.id, u.email FROM institution_memberships m JOIN users u ON u.id = m.user_id WHERE m.institution_id = ? AND m.member_role = 'admin' AND m.status = 'active'", [id]);
    for (const a of admins) await notify(c, a.id, `institution.${TO[action]}`, `${i.name} ${TO[action]}`, reason || null, { institution_id: id });
    return { id, status: TO[action], name: i.name, emails: admins.map((a) => a.email) };
  });
  if (action !== 'suspend') for (const e of out.emails) await mailer.institutionDecision(e, out.name, action === 'approve', reason);
  return { id: out.id, status: out.status };
}

async function updateProfileAdmin(actor, id, d) {
  return withTransaction(async (c) => {
    const [[i]] = await c.query('SELECT id FROM institutions WHERE id = ? FOR UPDATE', [id]);
    if (!i) throw new ApiError(404, 'NOT_FOUND', 'Institution not found.');
    const fields = {};
    for (const k of ['name', 'email', 'phone', 'country', 'state', 'lga', 'address', 'website']) {
      if (d[k] !== undefined) fields[k] = d[k] || null;
    }
    await c.query('UPDATE institutions SET ? WHERE id = ?', [fields, id]);
    await audit(c, actor, 'institution.profile_updated', id, { fields: Object.keys(fields) });
    return { id };
  });
}

async function addMember(actor, institutionId, d) {
  return withTransaction(async (c) => {
    const [[institution]] = await c.query('SELECT id, status FROM institutions WHERE id = ? FOR UPDATE', [institutionId]);
    if (!institution) throw new ApiError(404, 'NOT_FOUND', 'Institution not found.');
    if (institution.status !== 'approved') throw new ApiError(409, 'INVALID_STATE', 'Approve the institution before assigning staff.');
    const [[user]] = await c.query('SELECT id, status FROM users WHERE email = ? FOR UPDATE', [d.email]);
    if (!user || user.status !== 'active') throw new ApiError(404, 'USER_NOT_FOUND', 'An active user account with that email was not found.');
    const requiredRole = d.member_role === 'admin' ? 'school_admin' : 'teacher';
    const [roles] = await c.query('SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = ?', [user.id, requiredRole]);
    if (!roles.length) throw new ApiError(409, 'ROLE_REQUIRED', `This account must have the ${requiredRole.replace('_', ' ')} role before it can be assigned here.`);
    const [[existing]] = await c.query('SELECT id, status FROM institution_memberships WHERE institution_id = ? AND user_id = ? FOR UPDATE', [institutionId, user.id]);
    if (existing?.status === 'active') throw new ApiError(409, 'ALREADY_ASSIGNED', 'This user is already an active member of the institution.');
    if (existing) {
      await c.query("UPDATE institution_memberships SET member_role = ?, status = 'active', invited_by = ? WHERE id = ?", [d.member_role, actor, existing.id]);
    } else {
      await c.query("INSERT INTO institution_memberships (institution_id, user_id, member_role, status, invited_by) VALUES (?,?,?,'active',?)", [institutionId, user.id, d.member_role, actor]);
    }
    await audit(c, actor, 'institution.member_assigned', institutionId, { user_id: user.id, member_role: d.member_role });
    return { user_id: user.id, member_role: d.member_role, status: 'active' };
  });
}

async function removeMember(actor, institutionId, userId) {
  return withTransaction(async (c) => {
    const [[institution]] = await c.query('SELECT id FROM institutions WHERE id = ? FOR UPDATE', [institutionId]);
    if (!institution) throw new ApiError(404, 'NOT_FOUND', 'Institution not found.');
    const [[member]] = await c.query('SELECT id, member_role, status FROM institution_memberships WHERE institution_id = ? AND user_id = ? FOR UPDATE', [institutionId, userId]);
    if (!member || member.status !== 'active') throw new ApiError(404, 'NOT_FOUND', 'Active institution membership not found.');
    if (member.member_role === 'admin') {
      const [[count]] = await c.query("SELECT COUNT(*) AS n FROM institution_memberships WHERE institution_id = ? AND member_role = 'admin' AND status = 'active'", [institutionId]);
      if (count.n <= 1) throw new ApiError(409, 'NOT_ALLOWED', 'An institution must retain at least one active administrator.');
    }
    await c.query("UPDATE institution_memberships SET status = 'removed' WHERE id = ?", [member.id]);
    await audit(c, actor, 'institution.member_removed', institutionId, { user_id: userId, member_role: member.member_role });
    return { user_id: userId, status: 'removed' };
  });
}

async function documentFile(id, docId) {
  const [[d]] = await pool.query('SELECT file_path, mime_type, doc_type FROM institution_documents WHERE id = ? AND institution_id = ?', [docId, id]);
  if (!d) throw new ApiError(404, 'NOT_FOUND', 'Document not found.');
  return d;
}

// ---- school admin ----
async function addDocument(instId, userId, docType, file) {
  const t = detectType(file?.buffer);
  if (!t) throw new ApiError(400, 'UNSUPPORTED_FILE', 'Upload a PDF, PNG or JPEG file.');
  const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM institution_documents WHERE institution_id = ?', [instId]);
  if (n.n >= 10) throw new ApiError(422, 'LIMIT_REACHED', 'You can upload at most 10 documents.');
  const rel = path.join('institutions', String(instId), crypto.randomBytes(16).toString('hex') + t.ext);
  await fs.mkdir(path.dirname(path.join(UPLOAD_ROOT, rel)), { recursive: true });
  await fs.writeFile(path.join(UPLOAD_ROOT, rel), file.buffer, { flag: 'wx' });
  const [r] = await pool.query('INSERT INTO institution_documents (institution_id, doc_type, file_path, mime_type, size_bytes) VALUES (?,?,?,?,?)', [instId, docType.slice(0, 60), rel, t.mime, file.buffer.length]);
  await audit(pool, userId, 'institution.document_uploaded', instId, { doc_id: r.insertId });
  return { id: r.insertId, mime_type: t.mime, size_bytes: file.buffer.length };
}
const documents = async (instId) => (await pool.query('SELECT id, doc_type, mime_type, size_bytes, uploaded_at FROM institution_documents WHERE institution_id = ? ORDER BY id', [instId]))[0];

async function overview(inst) {
  const q = async (sql) => (await pool.query(sql, [inst.id]))[0][0].n;
  const [[full]] = await pool.query('SELECT name, type, email, phone, country, state, lga, address, website, status, rejection_reason FROM institutions WHERE id = ?', [inst.id]);
  const [[cur]] = await pool.query('SELECT id, name, starts_on, ends_on FROM academic_sessions WHERE institution_id = ? AND is_current = 1', [inst.id]);
  return { institution: full, current_session: cur || null, counts: {
    enrolled_learners: await q("SELECT COUNT(*) AS n FROM learner_school_relationships WHERE institution_id = ? AND status = 'active'"),
    active_teachers: await q("SELECT COUNT(*) AS n FROM institution_memberships WHERE institution_id = ? AND member_role = 'teacher' AND status = 'active'"),
    classes: await q('SELECT COUNT(*) AS n FROM classes WHERE institution_id = ?'),
    pending_linking_requests: await q("SELECT COUNT(*) AS n FROM linking_requests WHERE institution_id = ? AND status = 'pending'"),
    documents: await q('SELECT COUNT(*) AS n FROM institution_documents WHERE institution_id = ?') } };
}
async function updateProfile(inst, userId, d) {
  const set = {}; for (const k of ['name', 'phone', 'country', 'state', 'lga', 'address', 'website']) if (d[k] !== undefined) set[k] = d[k];
  await pool.query('UPDATE institutions SET ? WHERE id = ?', [set, inst.id]);
  await audit(pool, userId, 'institution.profile_updated', inst.id, { fields: Object.keys(set) });
  return overview(inst);
}

module.exports = { register, listForAdmin, detailForAdmin, decide, updateProfileAdmin, addMember, removeMember, documentFile, addDocument, documents, overview, updateProfile, UPLOAD_ROOT };
