'use strict';
// Checks that the browser code and the backend actually fit together, without running either:
//  - every API call the frontend makes exists on the backend with that method and path
//  - every import resolves, and every imported name is exported
//  - every script/stylesheet/link/page reference points to a file that exists
//  - every element id a page script looks up exists in that page
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { clientCalls, CLIENT, walk } = require('../utils/client-calls');
const { staticRoutes, matches } = require('../utils/static-routes');

const read = (f) => fs.readFileSync(f, 'utf8');
const jsFiles = walk(path.join(CLIENT, 'assets', 'js')).filter((f) => f.endsWith('.js'));
const htmlFiles = walk(CLIENT).filter((f) => f.endsWith('.html'));
const rel = (f) => path.relative(CLIENT, f).split(path.sep).join('/');

test('every frontend API call matches a backend route (method and path)', () => {
  const routes = staticRoutes(); const calls = clientCalls();
  assert.ok(routes.length > 100 && calls.length > 100, `found ${routes.length} routes and ${calls.length} calls: the scanners are not seeing the code`);
  const bad = [...new Set(calls.filter((c) => !routes.some((r) => r.method === c.method && matches(r.path, c.path))).map((c) => `${c.method} ${c.path}  (${c.file})`))];
  assert.deepStrictEqual(bad, [], `the frontend calls endpoints the backend does not have:\n${bad.join('\n')}`);
});
test('the frontend does not bypass the api() wrapper with hard-coded fetch calls to the API', () => {
  for (const f of jsFiles.filter((x) => !x.endsWith('/api.js'))) assert.ok(!/fetch\(\s*['"`]\/?api\//.test(read(f)), `${rel(f)} calls fetch on the API directly (no token refresh, no offline handling)`);
});

const exportsOf = (src) => { const set = new Set(); for (const m of src.matchAll(/export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) set.add(m[1]); for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) m[1].split(',').forEach((x) => set.add(x.trim().split(/\s+as\s+/).pop())); return set; };
test('every import resolves to a file and every imported name is exported by it', () => {
  const problems = [];
  for (const f of jsFiles) {
    const src = read(f);
    for (const m of src.matchAll(/^import\s+(?:([\s\S]*?)\s+from\s+)?'([^']+)';?/gm)) {
      const spec = m[2]; if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
      const target = spec.startsWith('/') ? path.join(CLIENT, spec) : path.resolve(path.dirname(f), spec);
      if (!fs.existsSync(target)) { problems.push(`${rel(f)} imports missing file ${spec}`); continue; }
      const named = /\{([^}]*)\}/.exec(m[1] || ''); if (!named) continue;
      const ex = exportsOf(read(target));
      for (const n of named[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (!ex.has(n)) problems.push(`${rel(f)} imports { ${n} } but ${spec} does not export it`);
    }
  }
  assert.deepStrictEqual(problems, []);
});
test('every file referenced by a page (script, stylesheet, icon, manifest) exists', () => {
  const problems = [];
  for (const f of htmlFiles) for (const m of read(f).matchAll(/\b(?:src|href)="([^"#?]+)[^"]*"/g)) {
    const u = m[1]; if (/^(https?:|mailto:|data:)/.test(u)) continue;
    const target = u.startsWith('/') ? path.join(CLIENT, u) : path.resolve(path.dirname(f), u); if (!fs.existsSync(target)) problems.push(`${rel(f)} references missing ${u}`);
  }
  assert.deepStrictEqual(problems, []);
});
test('every page link written in JavaScript points to an existing page', () => {
  const problems = [];
  for (const f of [...jsFiles, ...htmlFiles]) for (const m of read(f).matchAll(/['"`](\/(?:[\w-]+\/)*[\w-]+\.html)(?:[?#][^'"`]*)?['"`]/g)) if (!fs.existsSync(path.join(CLIENT, m[1]))) problems.push(`${rel(f)} links to missing page ${m[1]}`);
  assert.deepStrictEqual(problems, []);
});
test('every element a page script looks up by id exists in that page', () => {
  const problems = [];
  for (const html of htmlFiles) {
    const h = read(html); const sm = /<script type="module" src="([^"]+)"/.exec(h); if (!sm) continue;
    const jsPath = path.join(CLIENT, sm[1]); const js = read(jsPath); const ids = new Set([...h.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const m of js.matchAll(/\bid:\s*'([^']+)'/g)) ids.add(m[1]);                       // created by the script itself
    const wanted = new Set([...js.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]));
    for (const m of js.matchAll(/(?:\$|querySelector)\('#([\w-]+)'\)/g)) wanted.add(m[1]);
    if (/mountShell\(/.test(js)) wanted.add('shell');                                      // shell.js writes into #shell
    for (const id of wanted) if (!ids.has(id)) problems.push(`${rel(html)} script ${sm[1]} needs #${id}, which the page does not have`);
  }
  assert.deepStrictEqual(problems, []);
});
test('every page that loads the shared shell registers the service worker and offline status', () => {
  const shell = read(path.join(CLIENT, 'assets/js/shell.js')); assert.match(shell, /import '\.\/pwa\.js'/); assert.match(shell, /bindStatus\(/);
  const app = read(path.join(CLIENT, 'assets/js/app.js')); assert.match(app, /pwa\.js/); assert.match(app, /bindStatus\(/);
});
