'use strict';
// Public entry points for institutions: registration and teacher-invitation acceptance.
const router = require('express').Router();
const validate = require('../middleware/validate');
const { strict } = require('../middleware/rateLimiter');
const { verifyAccess } = require('../utils/tokens');
const inst = require('../services/institution.service');
const S = require('../services/school.service');
const v = require('../utils/school.validators');
const { ok } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
router.post('/institutions/register', strict, require('../middleware/registrationOpen'), validate(v.registerInstitution), wrap(async (req, res) => {
  await inst.register(req.body);
  ok(res, { message: 'Registration received. If the administrator email is new, a welcome email will be sent and you can log in after registration. Your institution stays pending until MATHBRIDGE approves it.' }, undefined, 201);
}));
router.post('/invitations/accept', strict, validate(v.accept), wrap(async (req, res) => {
  let uid = null; const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (m) { try { uid = Number(verifyAccess(m[1]).sub); } catch { /* treated as logged out */ } }
  ok(res, await S.acceptInvitation(req.body.token, req.body.password, uid));
}));
module.exports = router;
