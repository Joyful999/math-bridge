'use strict';
const { ApiError } = require('../utils/response');

// validate(schema | (req)=>schema): replaces req.body with the parsed, trimmed, typed data.
module.exports = (schemaOrFn) => (req, res, next) => {
  const schema = typeof schemaOrFn === 'function' ? schemaOrFn(req) : schemaOrFn;
  const r = schema.safeParse(req.body ?? {});
  if (!r.success) {
    const details = {};
    for (const i of r.error.issues) details[i.path.join('.') || '_'] = i.message;
    return next(new ApiError(400, 'VALIDATION_FAILED', 'Please check the highlighted details.', details));
  }
  req.body = r.data; next();
};
