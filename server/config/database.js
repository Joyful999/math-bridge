'use strict';
const mysql = require('mysql2/promise');
const env = require('./environment');

// Pooled connections; always use parameterised queries (? placeholders).
const pool = mysql.createPool({
  ...env.db,
  waitForConnections: true,
  queueLimit: 0,
  charset: 'utf8mb4',
  timezone: 'Z',
  dateStrings: true,
});

// Every connection runs in UTC, so CURRENT_TIMESTAMP defaults and UTC_TIMESTAMP() comparisons always agree,
// whatever time zone the MySQL/XAMPP server itself is set to (Lagos is UTC+1).
pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

async function ping() {
  const [rows] = await pool.query('SELECT 1 AS ok');
  return rows[0].ok === 1;
}

// Run several statements atomically. Used for linking, transfers, grading, consent.
async function withTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, ping, withTransaction };
