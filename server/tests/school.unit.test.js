'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { detectType, safeResolve } = require('../utils/files');

test('file type comes from content, not name', () => {
  assert.strictEqual(detectType(Buffer.from('%PDF-1.7 ...')).ext, '.pdf');
  assert.strictEqual(detectType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])).mime, 'image/png');
  assert.strictEqual(detectType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg');
  assert.strictEqual(detectType(Buffer.from('<script>alert(1)</script>')), null);
  assert.strictEqual(detectType(Buffer.from('MZ\x90\x00exe')), null);
  assert.strictEqual(detectType(Buffer.alloc(2)), null);
});
test('safeResolve blocks path traversal', () => {
  const root = path.resolve('/srv/uploads');
  assert.ok(safeResolve(root, 'institutions/1/a.pdf'));
  assert.strictEqual(safeResolve(root, '../etc/passwd'), null);
  assert.strictEqual(safeResolve(root, 'institutions/../../secret'), null);
  assert.strictEqual(safeResolve(root, '/etc/passwd'), null);
});
