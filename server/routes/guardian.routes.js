'use strict';
const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { perUser } = require('../middleware/rateLimiter');
const G = require('../services/guardian.service');
const v = require('../utils/guardian.validators');
const { ok, ApiError } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const lid = (req) => parseInt(req.params.id, 10) || 0;
router.use(authenticate, authorize('guardian'));
router.post('/invitations/lookup', perUser, validate(v.token), wrap(async (req, res) => ok(res, await G.lookupInvitation(req.user.id, req.body.token))));
router.post('/invitations/accept', perUser, validate(v.accept), wrap(async (req, res) => ok(res, await G.acceptInvitation(req.user.id, req.ip, req.body))));
router.get('/children', wrap(async (req, res) => ok(res, await G.children(req.user.id))));
router.get('/children/:id/progress', wrap(async (req, res) => ok(res, await G.progress(req.user.id, lid(req)))));
router.get('/children/:id/results', wrap(async (req, res) => ok(res, await G.results(req.user.id, lid(req)))));
router.put('/children/:id/consents/:type', validate(v.consent), wrap(async (req, res) => {
  const t = v.consentType.safeParse(req.params.type); if (!t.success) throw new ApiError(400, 'VALIDATION_FAILED', 'Unknown consent type.');
  ok(res, await G.setConsent(req.user.id, req.ip, lid(req), t.data, req.body.granted));
}));
router.delete('/children/:id', wrap(async (req, res) => ok(res, await G.unlink(req.user.id, lid(req)))));
// A guardian acts for a child only after the verified link is confirmed; otherwise the child is "not found".
router.use('/children/:id/identity', wrap(async (req, res, next) => { req.child = await G.childFor(req.user.id, lid(req)); next(); }),
  require('./identity.shared')((req) => ({ learnerId: req.child.id, actorUserId: req.user.id, actorType: 'guardian' })));
module.exports = router;
