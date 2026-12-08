'use strict';
// End-to-end wiring check against a RUNNING server:   npm run dev   (one terminal)   then   npm run smoke   (another)
// Optional address:  npm run smoke -- http://localhost:3000
// It checks the real HTTP connection between the pages and the API. It does not log in or change any data.
const fs = require('fs');
const path = require('path');

const BASE = (process.argv.find((a) => /^https?:\/\//.test(a)) || 'http://localhost:3000').replace(/\/$/, '');
const CLIENT = path.join(__dirname, '..', '..', 'client');
let pass = 0, fail = 0, warn = 0;
const ok = (m) => { pass++; console.log(`  ok    ${m}`); }; const bad = (m, hint) => { fail++; console.log(`  FAIL  ${m}${hint ? `\n          -> ${hint}` : ''}`); }; const note = (m) => { warn++; console.log(`  warn  ${m}`); };
const get = async (p, opts = {}) => { try { const r = await fetch(BASE + p, { redirect: 'manual', ...opts }); const t = await r.text(); return { r, t, status: r.status, type: r.headers.get('content-type') || '' }; } catch (e) { return { err: e }; } };
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
const walk = (d, acc = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); e.isDirectory() ? walk(f, acc) : acc.push(f); } return acc; };

(async () => {
  console.log(`MATHBRIDGE smoke test against ${BASE}\n`);
  console.log('Server and database');
  const h = await get('/api/v1/health');
  if (h.err) { bad('server is not reachable', `Start it with "npm run dev" in the server folder. (${h.err.cause?.code || h.err.message})`); return finish(); }
  const hj = json(h.t);
  if (h.status === 200 && hj?.success) ok('API answers and the database is connected'); else if (h.status === 503) bad('API is up but the database is not reachable', 'Start MySQL, check DB_* in server/.env, run: npm run db:init'); else bad(`/api/v1/health answered HTTP ${h.status}`, 'Is this the MATHBRIDGE server?');
  const lessons = await get('/api/v1/lessons?limit=1'); const lj = json(lessons.t);
  if (lessons.status === 200 && lj?.success) { ok(`schema installed (${lj.meta.total} published lesson(s))`); if (!lj.meta.total) note('no lessons yet: run "npm run seed:lessons" for the starter lessons'); } else bad('catalogue query failed', 'Run: npm run db:init');
  for (const p of ['/api/v1/levels', '/api/v1/subjects', '/api/v1/categories']) { const x = await get(p); const j = json(x.t); x.status === 200 && Array.isArray(j?.data) && j.data.length ? ok(`${p} returns reference data`) : bad(`${p} returned nothing`, 'Reference data is loaded by: npm run db:init'); }
  const anon = await get('/api/v1/learner/dashboard'); anon.status === 401 && json(anon.t)?.error?.code === 'UNAUTHENTICATED' ? ok('protected endpoints refuse anonymous callers (401)') : bad(`anonymous /learner/dashboard gave HTTP ${anon.status}, expected 401`);
  const nope = await get('/api/v1/does-not-exist'); nope.status === 404 && json(nope.t)?.error ? ok('unknown API paths return a JSON 404') : bad('unknown API path did not return a JSON 404');

  console.log('\nPages and the files they load');
  const pages = walk(CLIENT).filter((f) => f.endsWith('.html')).map((f) => '/' + path.relative(CLIENT, f).split(path.sep).join('/'));
  const seen = new Set(); let pageFails = 0;
  const mime = (p, t) => (p.endsWith('.js') ? /javascript/.test(t) : p.endsWith('.css') ? /text\/css/.test(t) : p.endsWith('.png') ? /image\/png/.test(t) : p.endsWith('.json') ? /json/.test(t) : true);
  const fetchAsset = async (p, from) => { if (seen.has(p)) return; seen.add(p); const a = await get(p); if (a.err || a.status !== 200) { pageFails++; bad(`${p} -> ${a.err ? 'unreachable' : 'HTTP ' + a.status}`, `referenced by ${from}`); return; } if (!mime(p, a.type)) { pageFails++; bad(`${p} has the wrong content type "${a.type}"`, 'browsers refuse module scripts that are not served as JavaScript'); return; } if (p.endsWith('.js')) for (const m of a.t.matchAll(/^import\s+(?:[\s\S]*?\s+from\s+)?'([^']+)'/gm)) if (m[1].startsWith('.') || m[1].startsWith('/')) await fetchAsset(path.posix.normalize(m[1].startsWith('/') ? m[1] : path.posix.join(path.posix.dirname(p), m[1])), p); };
  for (const p of pages) {
    const pg = await get(p); if (pg.err || pg.status !== 200 || !/text\/html/.test(pg.type)) { pageFails++; bad(`${p} -> ${pg.err ? 'unreachable' : 'HTTP ' + pg.status}`); continue; }
    for (const m of pg.t.matchAll(/\b(?:src|href)="(\/[^"#?]+)/g)) await fetchAsset(m[1], p);
  }
  if (!pageFails) ok(`${pages.length} pages and ${seen.size} scripts, styles, icons and modules all load with the right content type`);

  console.log('\nOffline support');
  const sw = await get('/service-worker.js'); sw.status === 200 && /javascript/.test(sw.type) ? ok('service worker is served') : bad('service worker is missing');
  /no-cache|no-store|max-age=0/.test(sw.r?.headers.get('cache-control') || '') ? ok('service worker is never cached by the browser (updates arrive)') : bad('service worker has no no-cache header', 'users could be stuck on an old version');
  const mf = await get('/manifest.json'); mf.status === 200 && json(mf.t)?.icons?.length ? ok('web app manifest is valid JSON with icons') : bad('manifest is missing or invalid');
  if (mf.status === 200 && !/manifest\+json|json/.test(mf.type)) note(`manifest content type is "${mf.type}"`);

  console.log('\nBrowser access (CORS) and security headers');
  const pre = await get('/api/v1/health', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5500', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,x-mb-client,content-type' } });
  pre.r?.headers.get('access-control-allow-origin') === 'http://localhost:5500' && pre.r.headers.get('access-control-allow-credentials') === 'true' ? ok('a page on another local address (e.g. Live Server :5500) may call the API') : note('a page on another local address would be blocked (fine in production; in development add it to CLIENT_ORIGIN)');
  const evil = await get('/api/v1/health', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
  evil.r && !evil.r.headers.get('access-control-allow-origin') ? ok('an unknown website is not allowed to call the API') : bad('an unknown origin received CORS permission', 'CLIENT_ORIGIN is too permissive');
  const idx = await get('/index.html'); const hd = (k) => idx.r?.headers.get(k);
  hd('content-security-policy') && hd('x-content-type-options') === 'nosniff' && !hd('x-powered-by') ? ok('security headers are set (CSP, nosniff, no X-Powered-By)') : bad('security headers are missing');
  for (const p of ['/.env', '/server/.env', '/database/schema.sql', '/package.json']) { const s = await get(p); s.status === 200 && !/<html/i.test(s.t) ? bad(`${p} is publicly readable`) : ok(`${p} is not exposed`); }
  finish();
})();
function finish() { console.log(`\n${pass} passed, ${fail} failed, ${warn} warning(s)`); console.log(fail ? '\nNOT CONNECTED PROPERLY: fix the FAIL lines above (the hint under each says how).' : '\nFrontend and backend are connected.'); process.exit(fail ? 1 : 0); }
