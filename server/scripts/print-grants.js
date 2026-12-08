'use strict';
// Prints the SQL for a restricted production database account, built from database/schema.sql:
//   node scripts/print-grants.js mathbridge_app localhost mathbridge   (then review it and run it as a MySQL administrator)
// The app account can read and write normal tables but can only ADD to the audit tables, so even a compromised app cannot rewrite history.
const fs = require('fs'); const path = require('path');
const [user = 'mathbridge_app', host = 'localhost', db = 'mathbridge'] = process.argv.slice(2);
const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');
const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
const APPEND_ONLY = new Set(['audit_logs', 'access_audit_logs', 'guardian_consents']);
const out = [`-- Review, replace the password, then run as a MySQL administrator.`, `CREATE USER IF NOT EXISTS '${user}'@'${host}' IDENTIFIED BY 'CHANGE-THIS-TO-A-LONG-RANDOM-PASSWORD';`];
for (const t of tables) out.push(`GRANT ${APPEND_ONLY.has(t) ? 'SELECT, INSERT' : 'SELECT, INSERT, UPDATE, DELETE'} ON \`${db}\`.\`${t}\` TO '${user}'@'${host}';`);
out.push('FLUSH PRIVILEGES;', `-- ${tables.length} tables. Append-only for the app: ${[...APPEND_ONLY].join(', ')}.`, '-- db:init / db:migrate need CREATE and ALTER: run those with a separate admin account (DB_ADMIN_USER), not this one.');
console.log(out.join('\n'));
