'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { newCode, normalise, display, hashCode } = require('../utils/linkcode');

test('codes are 8 unambiguous characters and not repeated in a large sample', () => {
  const seen = new Set();
  for (let i = 0; i < 5000; i++) { const c = newCode(); assert.match(c, /^[A-HJKMNP-Z2-9]{8}$/); seen.add(c); }
  assert.ok(seen.size > 4990);
});
test('display and normalise round-trip; typing style does not matter', () => {
  const c = newCode(); assert.strictEqual(normalise(display(c).toLowerCase()), c); assert.strictEqual(normalise(` ${display(c)} `), c);
  assert.strictEqual(hashCode(display(c).toLowerCase()), hashCode(c));
});
test('only a hash is storable: 64 hex chars and not the code', () => {
  const c = newCode(); const h = hashCode(c); assert.match(h, /^[0-9a-f]{64}$/); assert.ok(!h.includes(c.toLowerCase()));
  assert.notStrictEqual(hashCode(newCode()), h);
});
