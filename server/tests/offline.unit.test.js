'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const CLIENT = path.join(__dirname, '..', '..', 'client');
// The browser module is ES-module syntax with no imports, so load it here by dropping `export`.
const core = new Function(fs.readFileSync(path.join(CLIENT, 'assets/js/sync-core.js'), 'utf8').replace(/^export /gm, '') + '\nreturn { chunk, classify, describeConflict, mergeLocalProgress, toBatchItem, summarise, MAX_BATCH };')();

test('chunk splits a queue into batches the server accepts', () => {
  assert.deepStrictEqual(core.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepStrictEqual(core.chunk([], 2), []);
  assert.ok(core.MAX_BATCH <= 50, 'server limit is 50 items per batch');
});
test('classify: applied and duplicate leave the queue; permanent rejections are kept for the user; transient ones retry', () => {
  assert.strictEqual(core.classify({ status: 'applied' }), 'done');
  assert.strictEqual(core.classify({ status: 'duplicate' }), 'done', 'a repeat is success, not an error');
  assert.strictEqual(core.classify({ status: 'rejected', error: { code: 'MAX_ATTEMPTS' } }), 'conflict');
  assert.strictEqual(core.classify({ status: 'rejected', error: { code: 'ASSIGNMENT_CLOSED' } }), 'conflict');
  assert.strictEqual(core.classify({ status: 'rejected', error: { code: 'INTERNAL_ERROR' } }), 'retry');
  assert.strictEqual(core.classify({ status: 'rejected', error: { code: 'RATE_LIMITED' } }), 'retry');
  assert.strictEqual(core.classify(undefined), 'retry', 'a missing result is never treated as success');
});
test('conflict messages are readable', () => {
  assert.match(core.describeConflict({ code: 'MAX_ATTEMPTS' }), /attempts/);
  assert.strictEqual(core.describeConflict({ code: 'X', message: 'Custom.' }), 'Custom.');
});
test('local progress merges like the server: time adds, completion sticks, newest position wins', () => {
  let p = core.mergeLocalProgress(null, { last_section_position: 2, time_spent_delta: 30, client_updated_at: '2026-11-15T10:00:00.000Z' });
  p = core.mergeLocalProgress(p, { last_section_position: 1, time_spent_delta: 10, client_updated_at: '2026-11-15T09:00:00.000Z' });
  assert.strictEqual(p.last_section_position, 2, 'an older action cannot move the position back'); assert.strictEqual(p.time_pending, 40);
  p = core.mergeLocalProgress(p, { last_section_position: 3, time_spent_delta: 0, completed: true, client_updated_at: '2026-11-15T11:00:00.000Z' });
  p = core.mergeLocalProgress(p, { last_section_position: 0, time_spent_delta: 0, completed: false, client_updated_at: '2026-11-15T12:00:00.000Z' });
  assert.strictEqual(p.completed, true, 'completion never reverts');
});
test('batch items carry the queue id as the idempotency key', () => {
  const it = core.toBatchItem({ id: 'abc', kind: 'progress', payload: { slug: 's', last_section_position: 1 }, status: 'pending', user_id: 'u' });
  assert.deepStrictEqual(it, { client_uuid: 'abc', kind: 'progress', slug: 's', last_section_position: 1 });
  assert.ok(!('user_id' in it) && !('status' in it), 'no local bookkeeping is sent to the server');
});
test('summarise counts waiting and unsent items', () => assert.deepStrictEqual(core.summarise([{ status: 'pending' }, { status: 'pending' }, { status: 'conflict' }]), { pending: 2, conflicts: 1 }));

test('service worker: every cached file exists, the shell and offline page are cached, and the API never is', () => {
  const sw = fs.readFileSync(path.join(CLIENT, 'service-worker.js'), 'utf8');
  const list = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1]);
  assert.match(sw, /const VERSION = '[0-9a-f]{10}'/, 'run `npm run build:sw`');
  for (const u of ['/', '/index.html', '/offline.html', '/manifest.json', '/learner/lesson-view.html', '/learner/downloads.html', '/assets/js/sync.js', '/assets/js/offline-db.js', '/assets/css/app.css']) assert.ok(list.includes(u), `missing ${u}`);
  for (const u of list) assert.ok(fs.existsSync(path.join(CLIENT, u === '/' ? 'index.html' : u)), `cached file does not exist: ${u}`);
  assert.ok(!list.some((u) => u.startsWith('/api/')), 'authenticated API responses must never be cached');
  assert.match(sw, /pathname\.startsWith\('\/api\/'\)\)\s*return/, 'fetch handler must pass API calls straight through');
  assert.match(sw, /req\.method !== 'GET'/, 'non-GET requests are never intercepted');
});
test('manifest is installable: name, start URL inside scope, 192 and 512 PNG icons that exist, a maskable icon', () => {
  const m = JSON.parse(fs.readFileSync(path.join(CLIENT, 'manifest.json'), 'utf8'));
  assert.ok(m.name && m.short_name && m.display === 'standalone'); assert.ok(m.start_url.startsWith(m.scope));
  for (const size of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.sizes === size && i.type === 'image/png'), size);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) { const f = path.join(CLIENT, i.src); assert.ok(fs.existsSync(f), i.src); assert.strictEqual(fs.readFileSync(f).slice(1, 4).toString(), 'PNG'); }
});
test('every HTML page links the manifest, and none contains inline scripts (blocked by the security policy)', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(CLIENT).filter((x) => x.endsWith('.html'))) {
    const s = fs.readFileSync(f, 'utf8'); assert.ok(s.includes('rel="manifest"'), `${path.relative(CLIENT, f)} lacks the manifest link`);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i.test(s), `${path.relative(CLIENT, f)} has an inline script`);
  }
});
