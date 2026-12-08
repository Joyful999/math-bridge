'use strict';
// Every endpoint must either be on the explicit PUBLIC list or refuse an anonymous caller with 401.
// A new route that is accidentally left open fails here, which forces a deliberate decision. Needs no database.
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const app = require('../app');
const { listRoutes } = require('../utils/route-list');

const PUBLIC = new Set([
  'GET /api/v1/health', 'GET /api/v1/categories', 'GET /api/v1/lessons', 'GET /api/v1/lessons/:slug', 'GET /api/v1/lessons/:slug/resources/:id', 'GET /api/v1/levels', 'GET /api/v1/subjects',
  'POST /api/v1/auth/register', 'POST /api/v1/auth/login', 'POST /api/v1/auth/refresh', 'POST /api/v1/auth/logout', 'POST /api/v1/auth/verify-email', 'POST /api/v1/auth/resend-verification',
  'POST /api/v1/auth/forgot-password', 'POST /api/v1/auth/reset-password', 'POST /api/v1/institutions/register', 'POST /api/v1/invitations/accept',
]);
let server, base, routes;
test.before(async () => {
  const stack = (app._router || (app.router && app.router)).stack; routes = listRoutes(stack).filter((r) => r.path.startsWith('/api/v1'));
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
});
test.after(() => { server.close(); require('../config/database').pool.end(); });

test('route discovery works (guards against this audit silently checking nothing)', () => {
  assert.ok(routes.length > 100, `expected 100+ routes, found ${routes.length}`);
  for (const p of ['GET /api/v1/learner/dashboard', 'POST /api/v1/school/linking-requests', 'GET /api/v1/guardian/children/:id/identity/connections', 'GET /api/v1/admin/analytics']) assert.ok(routes.some((r) => `${r.method} ${r.path}` === p), `missing ${p}`);
});
test('the public list contains only routes that exist (it cannot go stale)', () => {
  for (const p of PUBLIC) assert.ok(routes.some((r) => `${r.method} ${r.path}` === p), `PUBLIC lists a route that does not exist: ${p}`);
});
test('every non-public endpoint rejects an anonymous caller with 401', async () => {
  const open = [];
  for (const r of routes) {
    if (PUBLIC.has(`${r.method} ${r.path}`)) continue;
    const res = await fetch(base + r.path.replace(/:[A-Za-z]+/g, '1'), { method: r.method, headers: { 'content-type': 'application/json' }, body: r.method === 'GET' ? undefined : '{}' });
    if (res.status !== 401) open.push(`${r.method} ${r.path} -> ${res.status}`);
  }
  assert.deepStrictEqual(open, [], `endpoints not protected by authentication:\n${open.join('\n')}`);
});
test('a forged or malformed token is rejected everywhere it is accepted', async () => {
  for (const p of ['/api/v1/learner/dashboard', '/api/v1/admin/analytics', '/api/v1/me/export', '/api/v1/notifications']) {
    for (const h of ['Bearer abc', 'Bearer a.b.c', 'Basic Zm9v']) assert.strictEqual((await fetch(base + p, { headers: { authorization: h } })).status, 401, `${p} ${h}`);
  }
});
test('security headers are present on API and static responses', async () => {
  for (const p of ['/api/v1/health', '/index.html']) {
    const res = await fetch(base + p); const h = (k) => res.headers.get(k);
    assert.ok(h('content-security-policy')); assert.strictEqual(h('x-content-type-options'), 'nosniff'); assert.strictEqual(h('x-powered-by'), null); assert.ok(h('referrer-policy'));
  }
  assert.match((await fetch(base + '/service-worker.js')).headers.get('cache-control'), /no-cache/);
});
test('sensitive files are not served', async () => {
  for (const p of ['/.env', '/../server/.env', '/server/.env', '/uploads/institutions', '/package.json', '/database/schema.sql']) { const r = await fetch(base + p); assert.notStrictEqual(r.status, 200, p); assert.ok(!(await r.text()).includes('DB_PASSWORD'), p); }
});
test('CORS: a local development origin is allowed, an unknown website is not', async () => {
  const pre = (origin) => fetch(base + '/api/v1/health', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,x-mb-client' } });
  const ok = await pre('http://localhost:5500'); assert.strictEqual(ok.headers.get('access-control-allow-origin'), 'http://localhost:5500'); assert.strictEqual(ok.headers.get('access-control-allow-credentials'), 'true');
  assert.strictEqual((await pre('https://evil.example')).headers.get('access-control-allow-origin'), null);
});
