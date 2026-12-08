'use strict';
const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const { perUser } = require('../middleware/rateLimiter');
const { exportMyData } = require('../services/export.service');
const { ok } = require('../utils/response');
router.use(authenticate); // any signed-in role; the query is always scoped to req.user.id
router.get('/export', perUser, (req, res, next) => exportMyData(req.user.id).then((d) => ok(res, d)).catch(next));
module.exports = router;
