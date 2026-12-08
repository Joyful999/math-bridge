'use strict';
// One command that runs everything and says plainly what ran and what did not:   npm run test:all
// Flags:  --require-db   fail (exit 1) if the integration tests could not run because MySQL is unavailable
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const requireDb = process.argv.includes('--require-db');
const results = []; let failed = false;
const line = (s = '') => console.log(s);

const run = (name, cmd, args) => { const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' }); const out = (r.stdout || '') + (r.stderr || ''); results.push({ name, ok: r.status === 0, out }); if (r.status !== 0) failed = true; return { r, out }; };
const walk = (d, acc = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules') continue; const f = path.join(d, e.name); e.isDirectory() ? walk(f, acc) : f.endsWith('.js') && acc.push(f); } return acc; };

line('MATHBRIDGE test run\n');
// 1. Syntax of every JavaScript file, server and client.
const files = [...walk(ROOT), ...walk(path.join(ROOT, '..', 'client'))]; let bad = 0;
for (const f of files) { const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' }); if (r.status !== 0) { bad++; console.error(r.stderr); } }
results.push({ name: `syntax check (${files.length} files)`, ok: bad === 0 }); if (bad) failed = true;
// 2. Service worker file list is current.
const sw = run('service worker is up to date', process.execPath, ['scripts/build-sw.js', '--check']);
// 3. Node tests, grouped.
const tap = (out) => { const g = (k) => Number((new RegExp(`^# ${k} (\\d+)`, 'm').exec(out) || [])[1] || 0); return { tests: g('tests'), pass: g('pass'), fail: g('fail'), skipped: g('skipped') }; };
const group = (name, files) => { const r = run(name, process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...files.map((f) => path.join('tests', f))]); const t = tap(r.out); Object.assign(results.at(-1), t); results.at(-1).ok = r.r.status === 0; if (!results.at(-1).ok) { const lines = r.out.split('\n').filter((l) => /^not ok|^\s+(error|message|Error)|Cannot find module/.test(l)).slice(0, 12); console.error(lines.join('\n')); } };
const all = fs.readdirSync(path.join(ROOT, 'tests'));
group('unit tests', all.filter((f) => f.endsWith('.unit.test.js')));
group('route audit (no database needed)', all.filter((f) => f === 'routes.audit.test.js'));

// 4. Integration tests need MySQL with the schema.
(async () => {
  let dbState = 'ok';
  try {
    const { pool, ping } = require('../config/database'); await ping();
    const [[t]] = await pool.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('users','learners','teacher_invitations','guardian_invitations')");
    if (t.n < 4) dbState = 'no-schema'; await pool.end();
  } catch { dbState = 'no-db'; }
  const integ = all.filter((f) => f.endsWith('.integration.test.js'));
  if (dbState === 'ok') group('integration tests (MySQL)', integ);
  else { results.push({ name: 'integration tests (MySQL)', ok: !requireDb, skippedAll: true, reason: dbState === 'no-db' ? 'MySQL is not reachable. Start it (XAMPP) and check server/.env.' : 'The schema is not installed. Run: npm run db:init' }); if (requireDb) failed = true; }

  line('\nResult'.padEnd(46) + 'status   pass  fail  skipped'); line('-'.repeat(70));
  for (const r of results) line(`${r.name.padEnd(45)}${(r.skippedAll ? 'SKIPPED' : r.ok ? 'ok' : 'FAILED').padEnd(9)}${String(r.pass ?? '').padStart(4)}${String(r.fail ?? '').padStart(6)}${String(r.skipped ?? '').padStart(9)}`);
  for (const r of results.filter((x) => x.skippedAll)) line(`\n!! ${r.name} did NOT run: ${r.reason}\n   Nothing that touches the database has been verified. ${requireDb ? '' : 'Re-run with --require-db to make this a failure.'}`);
  const integ2 = results.find((r) => r.name.startsWith('integration') && !r.skippedAll); if (integ2 && integ2.skipped) line(`\n!! ${integ2.skipped} integration test(s) were skipped.`);
  line(failed ? '\nFAILED' : '\nAll checks that ran passed.'); process.exit(failed ? 1 : 0);
})();
