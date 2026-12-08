'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { listRoutes } = require('../utils/route-list');

// Mimics the shape of Express 4's internal router stack (Layer objects).
const route = (path, ...methods) => ({ name: 'bound dispatch', route: { path, methods: Object.fromEntries(methods.map((m) => [m, true])) } });
const router = (regexp, stack, keys = []) => ({ name: 'router', regexp, keys, handle: { stack } });

test('walks nested routers and rebuilds full paths, including params', () => {
  const guardian = router(/^\/guardian\/?(?=\/|$)/i, [
    route('/children', 'get'),
    router(/^\/children\/(?:([^\/]+?))\/identity\/?(?=\/|$)/i, [route('/connections', 'get'), route('/transfers', 'post')], [{ name: 'id' }]),
  ]);
  const api = router(/^\/api\/v1\/?(?=\/|$)/i, [route('/health', 'get'), guardian]);
  const root = [{ name: 'helmet', regexp: { source: '^\\/?(?=\\/|$)', fast_slash: true } }, api, route('/', 'get')];
  const list = listRoutes(root).map((r) => `${r.method} ${r.path}`).sort();
  assert.deepStrictEqual(list, ['GET /', 'GET /api/v1/guardian/children', 'GET /api/v1/guardian/children/:id/identity/connections', 'GET /api/v1/health', 'POST /api/v1/guardian/children/:id/identity/transfers']);
});
test('parses Express path parameters mounted between literal path segments', () => {
  const nested = router(/^\/children(?:\/([^/]+?))\/identity\/?(?=\/|$)/i, [route('/connections', 'get')], [{ name: 'id' }]);
  assert.deepStrictEqual(listRoutes([nested]).map((r) => `${r.method} ${r.path}`), ['GET /children/:id/identity/connections']);
});
test('one route with several methods lists each; middleware-only layers are ignored', () => {
  assert.deepStrictEqual(listRoutes([route('/x', 'get', 'post'), { name: 'cors', regexp: /^\/?(?=\/|$)/i }]).map((r) => r.method).sort(), ['GET', 'POST']);
});
