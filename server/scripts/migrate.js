'use strict';
// Idempotent upgrades for databases created by an earlier stage (CREATE TABLE IF NOT EXISTS cannot add columns).
// Portable across MySQL and MariaDB (no "ADD COLUMN IF NOT EXISTS").
const mysql = require('mysql2/promise');
const env = require('../config/environment');

const MIGRATIONS = [
  { name: 'transfer_requests.scopes', table: 'transfer_requests', column: 'scopes', ddl: 'ALTER TABLE transfer_requests ADD COLUMN scopes JSON NULL AFTER linking_code_id' },
  { name: 'lessons.audience', table: 'lessons', column: 'audience', ddl: "ALTER TABLE lessons ADD COLUMN audience ENUM('platform','class') NOT NULL DEFAULT 'platform' AFTER created_by" },
  { name: 'lessons.class_subject_id', table: 'lessons', column: 'class_subject_id', ddl: 'ALTER TABLE lessons ADD COLUMN class_subject_id BIGINT UNSIGNED NULL AFTER audience' },
  { name: 'lessons.class_subject_scope', table: 'lessons', column: 'class_subject_id', constraint: 'fk_lessons_class_subject', ddl: 'ALTER TABLE lessons ADD INDEX idx_lessons_class_subject (class_subject_id, audience, status), ADD CONSTRAINT fk_lessons_class_subject FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id) ON DELETE SET NULL' },
];
async function migrate(conn) {
  const applied = [];
  for (const m of MIGRATIONS) {
    if (m.constraint) {
      const [r] = await conn.query('SELECT 1 FROM information_schema.key_column_usage WHERE table_schema = ? AND table_name = ? AND constraint_name = ?', [env.db.database, m.table, m.constraint]);
      if (!r.length) { await conn.query(m.ddl); applied.push(m.name); }
      continue;
    }
    const [r] = await conn.query('SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?', [env.db.database, m.table, m.column]);
    if (!r.length) { await conn.query(m.ddl); applied.push(m.name); }
  }
  return applied;
}
module.exports = { migrate };
if (require.main === module) {
  (async () => {
    const conn = await mysql.createConnection({ ...env.db, user: process.env.DB_ADMIN_USER || env.db.user, password: process.env.DB_ADMIN_USER ? (process.env.DB_ADMIN_PASSWORD ?? '') : env.db.password, multipleStatements: false });
    try { const a = await migrate(conn); console.log(a.length ? `Applied: ${a.join(', ')}` : 'Database is up to date.'); } finally { await conn.end(); }
  })().catch((e) => { console.error('migrate failed:', e.message); process.exit(1); });
}
