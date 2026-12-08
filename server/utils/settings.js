'use strict';
const { pool } = require('../config/database');
const { jparse } = require('./json');
exports.getSetting = async (key, fallback) => { const [[r]] = await pool.query('SELECT setting_value AS v FROM platform_settings WHERE setting_key = ?', [key]); return r ? jparse(r.v, fallback) : fallback; };
