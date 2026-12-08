'use strict';
const env = require('../config/environment');
const { fail, ApiError } = require('../utils/response');

const notFound = (req, res) => fail(res, 404, 'NOT_FOUND', `No route for ${req.method} ${req.originalUrl}`);

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof ApiError) return fail(res, err.status, err.code, err.message, err.details);
  if (err.type === 'entity.parse.failed') return fail(res, 400, 'BAD_JSON', 'Request body is not valid JSON.');
  if (err.type === 'entity.too.large') return fail(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  console.error('[error]', err);
  // Never leak stack traces or SQL errors to clients.
  return fail(res, 500, 'INTERNAL_ERROR', 'Something went wrong on our side.', env.isProduction ? undefined : { hint: err.message });
};

module.exports = { notFound, errorHandler };
