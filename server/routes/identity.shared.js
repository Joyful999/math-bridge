'use strict';
// Actions on one learner's school connections. Mounted twice: for the learner themselves, and for a linked guardian
// acting for a child. `ctx(req)` supplies who is acting; the service decides what that actor may do.
const express = require('express');
const validate = require('../middleware/validate');
const { perUser } = require('../middleware/rateLimiter');
const I = require('../services/identity.service');
const v = require('../utils/identity.validators');
const { ok } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const n = (x) => parseInt(x, 10) || 0;
module.exports = (ctx) => {
  const r = express.Router({ mergeParams: true });
  r.get('/connections', wrap(async (req, res) => ok(res, await I.connections(ctx(req).learnerId))));
  r.get('/access-log', wrap(async (req, res) => ok(res, await I.accessLog(ctx(req).learnerId))));
  r.post('/linking-codes', perUser, wrap(async (req, res) => { const c = ctx(req); ok(res, await I.generateCode(c.learnerId, c.actorUserId, req.ip), undefined, 201); }));
  r.delete('/linking-codes', wrap(async (req, res) => { const c = ctx(req); ok(res, await I.revokeCodes(c.learnerId, c.actorUserId)); }));
  const decide = (approve) => wrap(async (req, res) => { const c = ctx(req); ok(res, await I.decideLink({ ...c, requestId: n(req.params.id), approve, scopes: req.body.scopes })); });
  r.post('/linking-requests/:id/approve', validate(v.decide), decide(true));
  r.post('/linking-requests/:id/reject', validate(v.decide), decide(false));
  r.post('/connections/:relId/permissions', validate(v.permission), wrap(async (req, res) => { const c = ctx(req); ok(res, await I.setPermission({ ...c, relId: n(req.params.relId), scope: req.body.scope, enabled: req.body.enabled })); }));
  r.post('/connections/:relId/leave', wrap(async (req, res) => { const c = ctx(req); ok(res, await I.endRelationship({ relId: n(req.params.relId), learnerId: c.learnerId, actorUserId: c.actorUserId, reason: 'departure' })); }));
  r.post('/transfers', perUser, validate(v.transfer), wrap(async (req, res) => { const c = ctx(req); ok(res, await I.startTransfer({ ...c, fromRelId: req.body.from_relationship_id, scopes: req.body.scopes, ip: req.ip }), undefined, 201); }));
  const tdecide = (approve) => wrap(async (req, res) => { const c = ctx(req); ok(res, await I.decideTransfer({ ...c, transferId: n(req.params.id), approve })); });
  r.post('/transfers/:id/approve', tdecide(true)); r.post('/transfers/:id/reject', tdecide(false));
  r.delete('/transfers/:id', wrap(async (req, res) => { const c = ctx(req); ok(res, await I.cancelTransfer(c.learnerId, n(req.params.id), c.actorUserId)); }));
  return r;
};
