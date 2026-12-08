'use strict';
const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const N = require('../services/notification.service');
const v = require('../utils/guardian.validators');
const { ok } = require('../utils/response');
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
router.use(authenticate); // every signed-in role; each query is scoped to req.user.id
router.get('/', wrap(async (req, res) => ok(res, await N.list(req.user.id, req.query.unread === '1'))));
router.get('/unread-count', wrap(async (req, res) => ok(res, { count: await N.unreadCount(req.user.id) })));
router.post('/read-all', wrap(async (req, res) => ok(res, await N.markAllRead(req.user.id))));
router.get('/preferences', wrap(async (req, res) => ok(res, await N.preferences(req.user.id))));
router.put('/preferences', validate(v.prefs), wrap(async (req, res) => ok(res, await N.setPreferences(req.user.id, req.body.preferences))));
router.post('/:id/read', wrap(async (req, res) => ok(res, await N.markRead(req.user.id, parseInt(req.params.id, 10) || 0))));
module.exports = router;
