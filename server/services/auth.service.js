'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/environment');
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { sha256, newToken, newPlatformId, signAccess } = require('../utils/tokens');
const { ageOn } = require('../utils/validators');
const mailer = require('./mailer');

const COST = 12;
let dummyHash; // for constant-ish time when the email is unknown
const fakeCompare = (pw) => bcrypt.compare(pw, (dummyHash ||= bcrypt.hashSync('not-a-real-password', COST)));
const inMinutes = (m) => new Date(Date.now() + m * 60000);
const inDays = (d) => new Date(Date.now() + d * 86400000);
const sqlDate = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

async function rolesOf(conn, userId) {
  const [r] = await conn.query('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', [userId]);
  return r.map((x) => x.name);
}

async function register(input, createdByAdmin = null) {
  const email = input.email;
  const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.length) {
    if (createdByAdmin) throw new ApiError(409, 'DUPLICATE_EMAIL', 'An account with that email already exists.');
    await mailer.alreadyRegistered(email); return; // same response either way: no email enumeration
  }
  const hash = await bcrypt.hash(input.password, COST);
  let gToken = null; let createdId = null;
  try {
    await withTransaction(async (c) => {
      const [u] = await c.query('INSERT INTO users (public_id, email, password_hash, status) VALUES (?,?,?,?)',
        [crypto.randomUUID(), email, hash, 'active']);
      const uid = u.insertId;
      createdId = uid;
      await c.query('INSERT INTO user_profiles (user_id, first_name, last_name, phone, date_of_birth, country, state) VALUES (?,?,?,?,?,?,?)',
        [uid, input.first_name, input.last_name, input.phone || null, input.date_of_birth || null, input.country || null, input.state || null]);
      await c.query('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?', [uid, input.role]);
      if (input.role === 'learner') {
        const [[lv]] = await c.query('SELECT id FROM education_levels WHERE code = ?', [input.level]);
        let classId = null;
        if (input.class_code) {
          const [cl] = await c.query('SELECT id FROM educational_classes WHERE code = ? AND education_level_id = ?', [input.class_code, lv.id]);
          if (!cl.length) throw new ApiError(400, 'VALIDATION_FAILED', 'Please check the highlighted details.', { class_code: 'Unknown class for that level.' });
          classId = cl[0].id;
        }
        const isMinor = ageOn(input.date_of_birth) < 18 ? 1 : 0;
        let lid;
        for (let i = 0; i < 5 && !lid; i++) { // retry on the rare platform-ID collision
          try { [{ insertId: lid }] = [await c.query('INSERT INTO learners (user_id, platform_id, education_level_id, educational_class_id, is_minor) VALUES (?,?,?,?,?)',
            [uid, newPlatformId(), lv.id, classId, isMinor]).then(([r]) => r)]; }
          catch (e) { if (e.code !== 'ER_DUP_ENTRY' || /user_id/.test(e.sqlMessage)) throw e; }
        }
        if (!lid) throw new Error('Could not allocate a learner ID.');
        await c.query('INSERT INTO learner_profiles (learner_id, interests) VALUES (?,?)', [lid, JSON.stringify(input.interests || [])]);
        await c.query('INSERT INTO learner_preferences (learner_id) VALUES (?)', [lid]);
        if (isMinor) {
          gToken = newToken();
          await c.query('INSERT INTO guardian_invitations (learner_id, guardian_email, token_hash, expires_at) VALUES (?,?,?,?)',
            [lid, input.guardian_email, gToken.hash, sqlDate(inDays(14))]);
        }
      } else if (input.role === 'guardian') {
        await c.query('INSERT INTO guardians (user_id) VALUES (?)', [uid]);
      } else if (createdByAdmin && ['teacher', 'school_admin'].includes(input.role)) {
        const [[institution]] = await c.query('SELECT id, status FROM institutions WHERE id = ? FOR UPDATE', [input.institution_id]);
        if (!institution) throw new ApiError(404, 'NOT_FOUND', 'Institution not found.');
        if (institution.status !== 'approved') throw new ApiError(409, 'INVALID_STATE', 'Approve the institution before creating staff accounts.');
        const memberRole = input.role === 'teacher' ? 'teacher' : 'admin';
        await c.query("INSERT INTO institution_memberships (institution_id, user_id, member_role, status, invited_by) VALUES (?,?,?,'active',?)",
          [institution.id, uid, memberRole, createdByAdmin]);
      } else {
        throw new ApiError(400, 'VALIDATION_FAILED', 'This account type cannot be registered through this workflow.');
      }
      if (createdByAdmin) {
        await c.query("INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id) VALUES (?, 'user.created_by_admin', 'user', ?)", [createdByAdmin, uid]);
      }
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY' && /email/.test(e.sqlMessage || '')) {
      if (createdByAdmin) throw new ApiError(409, 'DUPLICATE_EMAIL', 'An account with that email already exists.');
      await mailer.alreadyRegistered(email); return;
    }
    throw e;
  }
  await mailer.welcome(email, input.first_name);
  if (gToken) await mailer.guardianInvite(input.guardian_email, input.first_name, gToken.raw);
  return createdId ? { id: createdId } : undefined;
}

async function verifyEmail(raw) {
  await withTransaction(async (c) => {
    const [t] = await c.query('SELECT id, user_id FROM email_verification_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP() FOR UPDATE', [sha256(raw)]);
    if (!t.length) throw new ApiError(400, 'INVALID_TOKEN', 'This verification link is invalid or has expired.');
    await c.query('UPDATE email_verification_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ?', [t[0].id]);
    await c.query("UPDATE users SET status = 'active', email_verified_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'pending'", [t[0].user_id]);
  });
}

async function resendVerification(email) {
  const [u] = await pool.query("SELECT u.id, p.first_name FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.email = ? AND u.status = 'pending'", [email]);
  if (!u.length) return;
  const t = newToken();
  await pool.query('INSERT INTO email_verification_tokens (user_id, token_hash, expires_at) VALUES (?,?,?)', [u[0].id, t.hash, sqlDate(inMinutes(1440))]);
  await mailer.verifyEmail(email, u[0].first_name, t.raw);
}

async function startSession(conn, userId, ctx) {
  const rt = newToken();
  await conn.query('INSERT INTO sessions (user_id, refresh_token_hash, user_agent, ip_address, expires_at) VALUES (?,?,?,?,?)',
    [userId, rt.hash, (ctx.userAgent || '').slice(0, 255), ctx.ip || null, sqlDate(inDays(env.jwt.refreshDays))]);
  const roles = await rolesOf(conn, userId);
  return { refreshToken: rt.raw, accessToken: signAccess({ id: userId, roles }), roles };
}

async function me(userId) {
  const [r] = await pool.query(
    `SELECT u.public_id, u.email, p.first_name, p.last_name, l.platform_id, l.is_minor, lv.code AS level, ec.name AS class_name
     FROM users u JOIN user_profiles p ON p.user_id = u.id LEFT JOIN learners l ON l.user_id = u.id
     LEFT JOIN education_levels lv ON lv.id = l.education_level_id LEFT JOIN educational_classes ec ON ec.id = l.educational_class_id
     WHERE u.id = ?`, [userId]);
  if (!r.length) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in again.');
  const roles = await rolesOf(pool, userId);
  return { id: r[0].public_id, email: r[0].email, first_name: r[0].first_name, last_name: r[0].last_name, roles,
    learner: r[0].platform_id ? { platform_id: r[0].platform_id, is_minor: !!r[0].is_minor, level: r[0].level, class_name: r[0].class_name } : null };
}

async function login(email, password, ctx) {
  const [rows] = await pool.query('SELECT id, password_hash, status FROM users WHERE email = ?', [email]);
  if (!rows.length) { await fakeCompare(password); throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'); }
  if (!(await bcrypt.compare(password, rows[0].password_hash))) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  const { id, status } = rows[0];
  if (status === 'suspended' || status === 'deleted') throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'This account is not active. Contact support.');
  const s = await withTransaction(async (c) => {
    await c.query("UPDATE users SET status = CASE WHEN status = 'pending' THEN 'active' ELSE status END, last_login_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
    return startSession(c, id, ctx);
  });
  return { ...s, user: await me(id) };
}

// Rotating refresh token. Presenting an already-used token means theft: revoke every session of that user.
async function refresh(raw, ctx) {
  if (!raw) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in.');
  let reuse = false;
  const result = await withTransaction(async (c) => {
    const [s] = await c.query('SELECT id, user_id, revoked_at, expires_at > UTC_TIMESTAMP() AS live FROM sessions WHERE refresh_token_hash = ? FOR UPDATE', [sha256(raw)]);
    if (!s.length) return null;
    if (s[0].revoked_at) { reuse = true; return null; }
    if (!s[0].live) return null;
    const [u] = await c.query('SELECT status FROM users WHERE id = ?', [s[0].user_id]);
    if (!u.length || u[0].status !== 'active') return null;
    await c.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?', [s[0].id]);
    return { userId: s[0].user_id, ...(await startSession(c, s[0].user_id, ctx)) };
  });
  if (reuse) await pool.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = (SELECT user_id FROM (SELECT user_id FROM sessions WHERE refresh_token_hash = ?) x) AND revoked_at IS NULL', [sha256(raw)]);
  if (!result) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in again.');
  return { ...result, user: await me(result.userId) };
}

const logout = (raw) => raw ? pool.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE refresh_token_hash = ? AND revoked_at IS NULL', [sha256(raw)]) : null;

async function forgotPassword(email) {
  const [u] = await pool.query("SELECT id FROM users WHERE email = ? AND status IN ('active','pending')", [email]);
  if (!u.length) return;
  const t = newToken();
  await withTransaction(async (c) => {
    await c.query('UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL', [u[0].id]);
    await c.query('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?,?,?)', [u[0].id, t.hash, sqlDate(inMinutes(60))]);
  });
  await mailer.resetPassword(email, t.raw);
}

async function resetPassword(raw, password) {
  const hash = await bcrypt.hash(password, COST);
  await withTransaction(async (c) => {
    const [t] = await c.query('SELECT id, user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP() FOR UPDATE', [sha256(raw)]);
    if (!t.length) throw new ApiError(400, 'INVALID_TOKEN', 'This reset link is invalid or has expired.');
    await c.query('UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ?', [t[0].id]);
    await c.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, t[0].user_id]);
    await c.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [t[0].user_id]); // log out everywhere
  });
}

module.exports = { register, verifyEmail, resendVerification, login, refresh, logout, me, forgotPassword, resetPassword };
