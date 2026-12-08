'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const app = require('../app');

let server, base;
test.before(() => new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); require('../config/database').pool.end(); });

test('unknown API route returns JSON error envelope', async () => {
  const res = await fetch(`${base}/api/v1/nope`);
  const body = await res.json();
  assert.strictEqual(res.status, 404);
  assert.strictEqual(body.success, false);
  assert.strictEqual(body.error.code, 'NOT_FOUND');
});

test('security headers are set and x-powered-by is hidden', async () => {
  const res = await fetch(`${base}/api/v1/nope`);
  assert.ok(res.headers.get('x-content-type-options'));
  assert.strictEqual(res.headers.get('x-powered-by'), null);
});

test('health endpoint uses the envelope (200 if DB up, 503 if down)', async () => {
  const res = await fetch(`${base}/api/v1/health`);
  const body = await res.json();
  assert.ok([200, 503].includes(res.status));
  assert.strictEqual(typeof body.success, 'boolean');
  if (res.status === 200) assert.strictEqual(body.data.database, 'connected');
  else assert.strictEqual(body.error.code, 'DB_UNAVAILABLE');
});

test('malformed JSON is rejected cleanly', async () => {
  const res = await fetch(`${base}/api/v1/health`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.strictEqual(res.status, 400);
});
