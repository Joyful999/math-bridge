'use strict';
const { verifyAccess } = require('../utils/tokens');
const { pool } = require('../config/database');
const { ApiError } = require('../utils/response');

// Verifies the Bearer token, then re-checks the account in the DB so suspension takes effect immediately.
module.exports = async (req, res, next) => {
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in.');
    let claims;
    try { claims = verifyAccess(m[1]); }
    catch (e) { throw new ApiError(401, e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED', 'Please log in again.'); }
    const [rows] = await pool.query('SELECT status FROM users WHERE id = ?', [claims.sub]);
    if (!rows.length || rows[0].status !== 'active') throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in again.');
    // Roles come from the DB, not the token, so revoked roles stop working immediately.
    const [roles] = await pool.query('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', [claims.sub]);
    req.user = { id: Number(claims.sub), roles: roles.map((r) => r.name) };
    next();
  } catch (e) { next(e); }
};
