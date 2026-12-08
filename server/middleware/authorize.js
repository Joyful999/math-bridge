'use strict';
const { ApiError } = require('../utils/response');

// authorize('super_admin') or authorize('teacher','school_admin'): must run after authenticate.
module.exports = (...allowed) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Please log in.'));
  if (!req.user.roles.some((r) => allowed.includes(r))) return next(new ApiError(403, 'FORBIDDEN', 'You do not have access to this.'));
  next();
};
