'use strict';
const router = require('express').Router();
const { pool } = require('../config/database');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const L = require('../services/learning.service');
const Q = require('../services/quiz.service');
const v = require('../utils/content.validators');
const A = require('../services/assessment.service');
const G = require('../services/guardian.service');
const gv = require('../utils/guardian.validators');
const { perUser } = require('../middleware/rateLimiter');
const av = require('../utils/assessment.validators');
const { ok, ApiError } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
// Every learner route acts on the caller's own learner record, never on an ID from the URL.
const loadLearner = async (req, res, next) => {
  try {
    const [[l]] = await pool.query('SELECT id, education_level_id FROM learners WHERE user_id = ?', [req.user.id]);
    if (!l) throw new ApiError(403, 'FORBIDDEN', 'No learner profile for this account.');
    req.learner = l; next();
  } catch (e) { next(e); }
};
router.use(authenticate, authorize('learner'), loadLearner);

router.get('/profile', wrap(async (req, res) => ok(res, await L.profile(req.user.id))));
router.patch('/profile', validate(v.profile), wrap(async (req, res) => ok(res, await L.updateProfile(req.user.id, req.learner, req.body))));
router.get('/dashboard', wrap(async (req, res) => ok(res, await L.dashboard(req.user.id, req.learner))));
router.get('/lessons/:slug/state', wrap(async (req, res) => ok(res, await L.lessonState(req.learner.id, req.params.slug))));
router.post('/lessons/:slug/progress', validate(v.progress), wrap(async (req, res) => ok(res, await L.saveProgress(req.learner.id, req.user.id, req.params.slug, req.body))));
router.get('/bookmarks', wrap(async (req, res) => ok(res, await L.bookmarks(req.learner.id))));
router.put('/bookmarks/:slug', wrap(async (req, res) => ok(res, await L.setBookmark(req.learner.id, req.params.slug, true))));
router.delete('/bookmarks/:slug', wrap(async (req, res) => ok(res, await L.setBookmark(req.learner.id, req.params.slug, false))));
router.get('/quizzes/:id', wrap(async (req, res) => ok(res, await Q.getForLearner(req.learner.id, +req.params.id || 0))));
router.post('/quizzes/:id/attempts', validate(v.attempt), wrap(async (req, res) => {
  const r = await Q.submit(req.learner.id, +req.params.id || 0, req.body); ok(res, r, undefined, r.duplicate ? 200 : 201);
}));
router.get('/quizzes/:id/attempts', wrap(async (req, res) => ok(res, await Q.myAttempts(req.learner.id, +req.params.id || 0))));
router.get('/assignments', wrap(async (req, res) => ok(res, await A.learnerAssignments(req.learner.id))));
router.get('/assignments/:id', wrap(async (req, res) => ok(res, await A.learnerAssignment(req.learner.id, +req.params.id || 0))));
router.post('/assignments/:id/submit', validate(av.submit), wrap(async (req, res) => { const r = await A.submit(req.learner.id, +req.params.id || 0, req.body); ok(res, r, undefined, r.duplicate || r.resubmitted ? 200 : 201); }));
router.get('/guardians', wrap(async (req, res) => ok(res, await G.learnerView(req.learner.id))));
router.post('/guardians/invite', perUser, validate(gv.invite), wrap(async (req, res) => ok(res, await G.invite(req.learner.id, req.user.id, req.body.email), undefined, 201)));
router.delete('/guardians/invitations/:id', wrap(async (req, res) => ok(res, await G.cancelInvitation(req.learner.id, +req.params.id || 0))));
router.use('/identity', require('./identity.shared')((req) => ({ learnerId: req.learner.id, actorUserId: req.user.id, actorType: 'learner' })));
router.post('/sync', validate(require('../utils/sync.validators').batch), wrap(async (req, res) => ok(res, { results: await require('../services/sync.service').processBatch(req.learner, req.user.id, req.body.items) })));
module.exports = router;
