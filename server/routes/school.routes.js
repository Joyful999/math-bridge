'use strict';
const router = require('express').Router();
const multer = require('multer');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { institutionContext, requireApproved } = require('../middleware/institutionContext');
const inst = require('../services/institution.service');
const S = require('../services/school.service');
const v = require('../utils/school.validators');
const A = require('../services/assessment.service');
const av = require('../utils/assessment.validators');
const I = require('../services/identity.service');
const iv = require('../utils/identity.validators');
const { codeSubmit } = require('../middleware/rateLimiter');
const { ok, ApiError } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const n = (x) => parseInt(x, 10) || 0;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file');
router.use(authenticate, authorize('school_admin'), institutionContext('admin'));

// Available while the institution is still pending: see status, edit profile, upload verification documents.
router.get('/overview', wrap(async (req, res) => ok(res, await inst.overview(req.inst))));
router.patch('/profile', validate(v.updateInstitution), wrap(async (req, res) => ok(res, await inst.updateProfile(req.inst, req.user.id, req.body))));
router.get('/documents', wrap(async (req, res) => ok(res, await inst.documents(req.inst.id))));
router.post('/documents', (req, res, next) => upload(req, res, (e) => (e ? next(new ApiError(400, 'UPLOAD_FAILED', e.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 5 MB.' : 'Upload failed.')) : next())),
  wrap(async (req, res) => ok(res, await inst.addDocument(req.inst.id, req.user.id, String(req.body.doc_type || 'verification').trim() || 'verification', req.file), undefined, 201)));

// Everything below needs an approved institution.
router.use(requireApproved);
router.get('/sessions', wrap(async (req, res) => ok(res, await S.sessions(req.inst))));
router.post('/sessions', validate(v.session), wrap(async (req, res) => ok(res, await S.addSession(req.inst, req.user.id, req.body), undefined, 201)));
router.post('/sessions/:id/current', wrap(async (req, res) => ok(res, await S.setCurrentSession(req.inst, req.user.id, n(req.params.id)))));
router.get('/departments', wrap(async (req, res) => ok(res, await S.departments(req.inst))));
router.post('/departments', validate(v.department), wrap(async (req, res) => ok(res, await S.addDepartment(req.inst, req.user.id, req.body), undefined, 201)));
router.get('/programmes', wrap(async (req, res) => ok(res, await S.programmes(req.inst))));
router.post('/programmes', validate(v.programme), wrap(async (req, res) => ok(res, await S.addProgramme(req.inst, req.user.id, req.body), undefined, 201)));
router.get('/classes', wrap(async (req, res) => ok(res, await S.classes(req.inst))));
router.post('/classes', validate(v.klass), wrap(async (req, res) => ok(res, await S.addClass(req.inst, req.user.id, req.body), undefined, 201)));
router.get('/classes/:id', wrap(async (req, res) => ok(res, await S.classDetail(req.inst, n(req.params.id)))));
router.post('/classes/:id/subjects', validate(v.classSubject), wrap(async (req, res) => ok(res, await S.addClassSubject(req.inst, req.user.id, n(req.params.id), req.body.subject_slug), undefined, 201)));
router.delete('/class-subjects/:id', wrap(async (req, res) => ok(res, await S.removeClassSubject(req.inst, n(req.params.id)))));
router.get('/teachers', wrap(async (req, res) => ok(res, await S.teachers(req.inst))));
router.post('/teachers/invite', validate(v.invite), wrap(async (req, res) => ok(res, await S.inviteTeacher(req.inst, req.user.id, req.body), undefined, 201)));
router.get('/teacher-invitations', wrap(async (req, res) => ok(res, await S.invitations(req.inst))));
router.delete('/teacher-invitations/:id', wrap(async (req, res) => ok(res, await S.revokeInvitation(req.inst, req.user.id, n(req.params.id)))));
router.delete('/teachers/:id', wrap(async (req, res) => ok(res, await S.removeTeacher(req.inst, req.user.id, n(req.params.id)))));
router.post('/teacher-assignments', validate(v.assignment), wrap(async (req, res) => ok(res, await S.assignTeacher(req.inst, req.user.id, req.body), undefined, 201)));
router.delete('/teacher-assignments/:id', wrap(async (req, res) => ok(res, await S.unassignTeacher(req.inst, req.user.id, n(req.params.id)))));
router.get('/enrolments', wrap(async (req, res) => ok(res, await A.enrolments(req.inst, req.user.id))));
router.patch('/enrolments/:id/class', validate(av.enrolmentClass), wrap(async (req, res) => ok(res, await A.setEnrolmentClass(req.inst, req.user.id, n(req.params.id), req.body.class_id))));
router.get('/reports/overview', wrap(async (req, res) => ok(res, await A.schoolReport(req.inst, req.user.id))));
// Portable identity: the school submits codes; it only ever sees what the learner (or guardian) has approved.
router.post('/linking-requests', codeSubmit, validate(iv.code), wrap(async (req, res) => ok(res, await I.submitLinkCode(req.inst, req.user.id, req.ip, req.body.code), undefined, 201)));
router.get('/linking-requests', wrap(async (req, res) => ok(res, await I.schoolLinkRequests(req.inst))));
router.post('/transfer-requests', codeSubmit, validate(iv.code), wrap(async (req, res) => ok(res, await I.submitTransferCode(req.inst, req.user.id, req.ip, req.body.code), undefined, 201)));
router.get('/transfer-requests', wrap(async (req, res) => ok(res, await I.schoolTransfers(req.inst))));
router.get('/enrolments/:id/progress', wrap(async (req, res) => ok(res, await I.schoolProgress(req.inst, req.user.id, n(req.params.id)))));
router.get('/enrolments/:id/transfer-summary', wrap(async (req, res) => ok(res, await I.transferSummary(req.inst, req.user.id, n(req.params.id)))));
router.post('/enrolments/:id/end', wrap(async (req, res) => ok(res, await I.endRelationship({ relId: n(req.params.id), instId: req.inst.id, actorUserId: req.user.id, reason: 'school_removed' }))));
router.get('/former-learners', wrap(async (req, res) => ok(res, await I.formerLearners(req.inst))));
module.exports = router;
