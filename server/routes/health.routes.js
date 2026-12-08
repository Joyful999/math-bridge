'use strict';
const router = require('express').Router();
const { ping } = require('../config/database');
const { ok, fail } = require('../utils/response');

router.get('/', async (req, res) => {
  try {
    await ping();
    return ok(res, { status: 'ok', database: 'connected', time: new Date().toISOString() });
  } catch (err) {
    return fail(res, 503, 'DB_UNAVAILABLE', 'The database is not reachable. Is MySQL running in XAMPP?');
  }
});

module.exports = router;
