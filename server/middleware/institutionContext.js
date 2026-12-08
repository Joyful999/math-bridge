'use strict';
const { pool } = require('../config/database');
const { ApiError } = require('../utils/response');

// Resolves which institution the caller acts for. Every school/teacher query is then scoped by req.inst.id,
// so a school can never read or change another school's records, whatever IDs are sent.
const institutionContext = (memberRole) => async (req, res, next) => {
  try {
    const [[m]] = await pool.query(
      `SELECT m.id AS membership_id, m.institution_id AS id, m.member_role, i.status, i.name, i.type
       FROM institution_memberships m JOIN institutions i ON i.id = m.institution_id
       WHERE m.user_id = ? AND m.status = 'active' AND m.member_role = ? ORDER BY m.id LIMIT 1`, [req.user.id, memberRole]);
    if (!m) throw new ApiError(403, 'FORBIDDEN', 'No active institution membership for this account.');
    req.inst = m; next();
  } catch (e) { next(e); }
};
const requireApproved = (req, res, next) =>
  req.inst.status === 'approved' ? next() : next(new ApiError(403, 'INSTITUTION_NOT_APPROVED', 'Your institution must be approved before you can do this.'));
module.exports = { institutionContext, requireApproved };
