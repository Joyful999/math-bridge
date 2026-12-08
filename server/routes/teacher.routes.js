'use strict';
const router = require('express').Router();
const multer = require('multer');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { institutionContext, requireApproved } = require('../middleware/institutionContext');
const S = require('../services/school.service');
const A = require('../services/assessment.service');
const C = require('../services/content.service');
const v = require('../utils/assessment.validators');
const cv = require('../utils/content.validators');
const { ok, ApiError } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const n = (x) => parseInt(x, 10) || 0;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file');
router.use(authenticate, authorize('teacher'));
router.get('/overview', wrap(async (req, res) => ok(res, await S.teacherOverview(req.user.id))));

// Everything below also requires an active teacher membership in an approved institution.
router.use(institutionContext('teacher'), requireApproved);
router.get('/class-subjects/:id/assignments', wrap(async (req, res) => ok(res, await A.listAssignments(req.user.id, n(req.params.id)))));
router.get('/class-subjects/:id/report', wrap(async (req, res) => ok(res, await A.classReport(req.user.id, n(req.params.id)))));
router.get('/class-subjects/:id/lessons', wrap(async (req, res) => ok(res, await C.listTeacherLessons(req.user.id, req.inst.id, n(req.params.id)))));
router.post('/class-subjects/:id/lessons', validate(cv.teacherLesson), wrap(async (req, res) => ok(res, await C.createTeacherLesson(req.user.id, req.inst.id, n(req.params.id), req.body), undefined, 201)));
router.put('/class-subjects/:id/lessons/:lessonId', validate(cv.teacherLesson), wrap(async (req, res) => ok(res, await C.updateTeacherLesson(req.user.id, req.inst.id, n(req.params.id), n(req.params.lessonId), req.body))));
router.post('/class-subjects/:id/lessons/:lessonId/publish', wrap(async (req, res) => ok(res, await C.setTeacherLessonStatus(req.user.id, req.inst.id, n(req.params.id), n(req.params.lessonId), 'published'))));
router.post('/class-subjects/:id/lessons/:lessonId/resources', (req, res, next) => upload(req, res, (e) => (e ? next(new ApiError(400, 'UPLOAD_FAILED', e.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 5 MB.' : 'Upload failed.')) : next())),
  wrap(async (req, res) => {
    const title = String(req.body.title || '').trim();
    if (!title || title.length > 190 || !req.file) throw new ApiError(400, 'VALIDATION_FAILED', 'Provide a resource title and file.');
    ok(res, await C.addTeacherResource(req.user.id, req.inst.id, n(req.params.id), n(req.params.lessonId), title, req.file), undefined, 201);
  }));
router.post('/assignments', validate(v.assignment), wrap(async (req, res) => ok(res, await A.createAssignment(req.user.id, req.body), undefined, 201)));
router.get('/assignments/:id', wrap(async (req, res) => ok(res, await A.assignmentDetail(req.user.id, n(req.params.id)))));
router.post('/assignments/:id/publish', wrap(async (req, res) => ok(res, await A.setStatus(req.user.id, n(req.params.id), 'published'))));
router.post('/assignments/:id/close', wrap(async (req, res) => ok(res, await A.setStatus(req.user.id, n(req.params.id), 'closed'))));
router.post('/submissions/:id/grade', validate(v.grade), wrap(async (req, res) => ok(res, await A.grade(req.user.id, n(req.params.id), req.body))));
router.get('/quizzes', wrap(async (req, res) => ok(res, await C.listInstitutionQuizzes(req.inst.id, req.user.id))));
router.post('/quizzes', validate(v.teacherQuiz), wrap(async (req, res) => ok(res, await C.createQuiz(req.user.id, req.body, req.inst.id), undefined, 201)));
router.post('/quizzes/:id/publish', wrap(async (req, res) => ok(res, await C.setTeacherQuizStatus(req.user.id, req.inst.id, n(req.params.id), 'published'))));
module.exports = router;
