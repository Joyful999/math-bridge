'use strict';
// Public, read-only catalogue. Only published lessons are ever exposed.
const router = require('express').Router();
const { pool } = require('../config/database');
const { ok, ApiError } = require('../utils/response');
const optionalAuthenticate = require('../middleware/optionalAuthenticate');
const learning = require('../services/learning.service');
const path = require('path');
const { safeResolve } = require('../utils/files');

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

router.get('/categories', wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT slug, name, kind, availability, is_accredited FROM learning_categories ORDER BY kind, sort_order`);
  ok(res, rows);
}));

async function learnerId(req) {
  if (!req.user?.roles.includes('learner')) return null;
  const [[l]] = await pool.query('SELECT id FROM learners WHERE user_id = ?', [req.user.id]);
  return l?.id || null;
}

router.get('/lessons', optionalAuthenticate, wrap(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 12));
  const result = await learning.listLessons({ page, limit, subject: req.query.subject, level: req.query.level }, await learnerId(req));
  ok(res, result.rows, result.meta);
}));

router.get('/levels', wrap(async (req, res) => {
  const [lv] = await pool.query('SELECT id, code, name FROM education_levels ORDER BY sort_order');
  const [cl] = await pool.query('SELECT education_level_id, code, name FROM educational_classes ORDER BY sort_order');
  ok(res, lv.map((l) => ({ code: l.code, name: l.name, classes: cl.filter((c) => c.education_level_id === l.id).map(({ code, name }) => ({ code, name })) })));
}));
router.get('/subjects', wrap(async (req, res) => ok(res, (await pool.query('SELECT slug, name FROM subjects WHERE is_active = 1 ORDER BY name'))[0])));
router.get('/lessons/:slug', optionalAuthenticate, wrap(async (req, res) => ok(res, await learning.lessonBySlug(req.params.slug, await learnerId(req)))));
router.get('/lessons/:slug/resources/:id', optionalAuthenticate, wrap(async (req, res) => {
  const resource = await learning.resourceFile(req.params.slug, parseInt(req.params.id, 10) || 0, await learnerId(req));
  const full = safeResolve(learning.UPLOAD_ROOT, resource.file_path);
  if (!full) throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  res.type(resource.mime_type).set('Content-Disposition', 'attachment; filename="resource' + path.extname(full) + '"').set('X-Content-Type-Options', 'nosniff').sendFile(full);
}));

module.exports = router;
