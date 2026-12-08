'use strict';
// Applies database/schema.sql. Safe to re-run (CREATE IF NOT EXISTS / INSERT IGNORE).
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/environment');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');
  const conn = await mysql.createConnection({
    host: env.db.host, user: process.env.DB_ADMIN_USER || env.db.user, password: process.env.DB_ADMIN_USER ? (process.env.DB_ADMIN_PASSWORD ?? '') : env.db.password, port: env.db.port, multipleStatements: true,
  });
  try {
    await conn.query(sql);
    await conn.query(`USE \`${env.db.database}\``);
    const applied = await require('./migrate').migrate(conn);
    if (applied.length) console.log(`Migrations applied: ${applied.join(', ')}`);
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?', [env.db.database]);
    console.log(`Schema applied. ${rows[0].n} tables in "${env.db.database}".`);
  } finally { await conn.end(); }
})().catch((e) => { console.error('db:init failed:', e.message); process.exit(1); });
