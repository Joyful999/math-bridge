'use strict';
// Content administration. Super admin only for now; teachers/schools get scoped versions in Stage 5.
const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const svc = require('../services/content.service');
const v = require('../utils/content.validators');
const inst = require('../services/institution.service');
const sv = require('../utils/school.validators');
const path = require('path');
const { safeResolve } = require('../utils/files');
const AD = require('../services/admin.service');
const adv = require('../utils/admin.validators');
const { ok, ApiError } = require('../utils/response');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const id = (req) => Math.max(0, parseInt(req.params.id, 10) || 0);
router.use(authenticate, authorize('super_admin'));

router.get('/lessons', wrap(async (req, res) => ok(res, await svc.listLessons())));
router.post('/lessons', validate(v.lesson), wrap(async (req, res) => ok(res, await svc.createLesson(req.user.id, req.body), undefined, 201)));
router.put('/lessons/:id', validate(v.lesson), wrap(async (req, res) => ok(res, await svc.updateLesson(req.user.id, id(req), req.body))));
router.post('/lessons/:id/publish', wrap(async (req, res) => ok(res, await svc.setLessonStatus(req.user.id, id(req), 'published'))));
router.post('/lessons/:id/unpublish', wrap(async (req, res) => ok(res, await svc.setLessonStatus(req.user.id, id(req), 'unpublished'))));
router.post('/quizzes', validate(v.quiz), wrap(async (req, res) => ok(res, await svc.createQuiz(req.user.id, req.body), undefined, 201)));
router.post('/quizzes/:id/publish', wrap(async (req, res) => ok(res, await svc.setQuizStatus(req.user.id, id(req), 'published'))));
router.post('/quizzes/:id/archive', wrap(async (req, res) => ok(res, await svc.setQuizStatus(req.user.id, id(req), 'archived'))));

// Institution verification
router.get('/institutions', wrap(async (req, res) => ok(res, await inst.listForAdmin(['pending', 'approved', 'rejected', 'suspended'].includes(req.query.status) ? req.query.status : null))));
router.get('/institutions/:id', wrap(async (req, res) => ok(res, await inst.detailForAdmin(id(req)))));
router.put('/institutions/:id/profile', validate(adv.institutionProfile), wrap(async (req, res) => ok(res, await inst.updateProfileAdmin(req.user.id, id(req), req.body))));
router.post('/institutions/:id/members', validate(adv.institutionMember), wrap(async (req, res) => ok(res, await inst.addMember(req.user.id, id(req), req.body), undefined, 201)));
router.delete('/institutions/:id/members/:userId', wrap(async (req, res) => ok(res, await inst.removeMember(req.user.id, id(req), Math.max(0, parseInt(req.params.userId, 10) || 0)))));
router.post('/institutions/:id/approve', wrap(async (req, res) => ok(res, await inst.decide(req.user.id, id(req), 'approve'))));
router.post('/institutions/:id/reject', validate(sv.reason), wrap(async (req, res) => ok(res, await inst.decide(req.user.id, id(req), 'reject', req.body.reason))));
router.post('/institutions/:id/suspend', validate(sv.reason), wrap(async (req, res) => ok(res, await inst.decide(req.user.id, id(req), 'suspend', req.body.reason))));
router.get('/institutions/:id/documents/:docId', wrap(async (req, res) => {
  const d = await inst.documentFile(id(req), parseInt(req.params.docId, 10) || 0);
  const full = safeResolve(inst.UPLOAD_ROOT, d.file_path); if (!full) throw new ApiError(404, 'NOT_FOUND', 'Document not found.');
  res.type(d.mime_type).set('Content-Disposition', 'attachment; filename="document' + path.extname(full) + '"').set('X-Content-Type-Options', 'nosniff').sendFile(full);
}));
// Analytics and platform reports
router.get('/analytics', wrap(async (req, res) => ok(res, await AD.analytics(parseInt(req.query.days, 10)))));
// Users and roles
router.get('/users', wrap(async (req, res) => { const r = await AD.listUsers(req.query); ok(res, r.rows, r.meta); }));
router.post('/users', validate(adv.userCreate), wrap(async (req, res) => ok(res, await AD.createUser(req.user.id, req.body), undefined, 201)));
router.put('/users/:id/profile', validate(adv.userProfile), wrap(async (req, res) => ok(res, await AD.updateUserProfile(req.user.id, id(req), req.body))));
router.post('/users/:id/password-reset', wrap(async (req, res) => ok(res, await AD.requestPasswordReset(req.user.id, id(req)))));
router.delete('/users/:id', validate(adv.reason), wrap(async (req, res) => ok(res, await AD.deleteUser(req.user.id, id(req), req.body.reason))));
router.get('/users/:id', wrap(async (req, res) => ok(res, await AD.userDetail(id(req)))));
router.post('/users/:id/suspend', validate(adv.reason), wrap(async (req, res) => ok(res, await AD.setUserStatus(req.user.id, id(req), true, req.body.reason))));
router.post('/users/:id/reactivate', wrap(async (req, res) => ok(res, await AD.setUserStatus(req.user.id, id(req), false, null))));
router.post('/users/:id/super-admin', wrap(async (req, res) => ok(res, await AD.setSuperAdmin(req.user.id, id(req), true))));
router.delete('/users/:id/super-admin', wrap(async (req, res) => ok(res, await AD.setSuperAdmin(req.user.id, id(req), false))));
router.get('/roles', wrap(async (req, res) => ok(res, await AD.roleOverview())));
// Reference data
router.get('/subjects', wrap(async (req, res) => ok(res, await AD.subjects())));
router.post('/subjects', validate(adv.subject), wrap(async (req, res) => ok(res, await AD.addSubject(req.user.id, req.body.name), undefined, 201)));
router.patch('/subjects/:id', validate(adv.subjectPatch), wrap(async (req, res) => ok(res, await AD.patchSubject(req.user.id, id(req), req.body))));
router.get('/categories', wrap(async (req, res) => ok(res, await AD.categories())));
router.post('/categories', validate(adv.category), wrap(async (req, res) => ok(res, await AD.addCategory(req.user.id, req.body), undefined, 201)));
router.patch('/categories/:id', validate(adv.categoryPatch), wrap(async (req, res) => ok(res, await AD.patchCategory(req.user.id, id(req), req.body))));
router.get('/levels', wrap(async (req, res) => ok(res, await AD.levels())));
router.patch('/levels/:id', validate(adv.levelPatch), wrap(async (req, res) => ok(res, await AD.renameLevel(req.user.id, id(req), req.body.name))));
router.post('/levels/:id/classes', validate(adv.classCreate), wrap(async (req, res) => ok(res, await AD.addClass(req.user.id, id(req), req.body), undefined, 201)));
router.patch('/classes/:id', validate(adv.classPatch), wrap(async (req, res) => ok(res, await AD.renameClass(req.user.id, id(req), req.body.name))));
// Content editing support (list/create/update/publish already above)
router.get('/lessons/:id', wrap(async (req, res) => ok(res, await AD.lessonForEdit(id(req)))));
router.get('/quizzes/:id', wrap(async (req, res) => ok(res, await AD.quizForEdit(id(req)))));
// Settings, announcements, logs
router.get('/settings', wrap(async (req, res) => ok(res, await AD.settings())));
router.put('/settings/:key', wrap(async (req, res) => {
  const key = req.params.key; if (!adv.SETTINGS[key]) throw new ApiError(404, 'NOT_FOUND', 'This setting does not exist or cannot be changed.');
  const r = adv.setting(key).safeParse(req.body); if (!r.success) throw new ApiError(400, 'VALIDATION_FAILED', r.error.issues[0].message, { value: r.error.issues[0].message });
  ok(res, await AD.setSetting(req.user.id, key, r.data.value));
}));
router.post('/announcements', validate(adv.announcement), wrap(async (req, res) => ok(res, await AD.announce(req.user.id, req.body), undefined, 201)));
router.get('/audit-logs', wrap(async (req, res) => { const r = await AD.auditLogs(req.query); ok(res, r.rows, r.meta); }));
router.get('/access-logs', wrap(async (req, res) => { const r = await AD.accessLogs(req.query); ok(res, r.rows, r.meta); }));
module.exports = router;
