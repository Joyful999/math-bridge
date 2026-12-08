'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { effectiveConsent, TYPES } = require('../utils/consent');
const T = require('../utils/notification-types');

const row = (id, g, type, status) => ({ id, guardian_id: g, consent_type: type, status });
test('no rows means nothing is granted', () => assert.deepStrictEqual(effectiveConsent([]), { account: false, school_link: false, data_sharing: false, transfer: false }));
test('latest row per guardian wins (append-only history)', () => {
  assert.strictEqual(effectiveConsent([row(1, 1, 'school_link', 'granted'), row(2, 1, 'school_link', 'revoked')]).school_link, false);
  assert.strictEqual(effectiveConsent([row(2, 1, 'school_link', 'revoked'), row(5, 1, 'school_link', 'granted')]).school_link, true, 'order of input does not matter');
});
test('any guardian withdrawing cancels the consent', () => {
  assert.strictEqual(effectiveConsent([row(1, 1, 'transfer', 'granted'), row(2, 2, 'transfer', 'revoked')]).transfer, false);
});
test('a guardian with no opinion does not cancel another guardian\'s consent', () => {
  assert.strictEqual(effectiveConsent([row(1, 1, 'account', 'granted')]).account, true);
  assert.strictEqual(effectiveConsent([row(1, 1, 'account', 'granted'), row(2, 2, 'data_sharing', 'granted')]).account, true);
});
test('consent types are independent', () => {
  const e = effectiveConsent([row(1, 1, 'account', 'granted'), row(2, 1, 'school_link', 'revoked'), row(3, 1, 'data_sharing', 'granted')]);
  assert.deepStrictEqual(e, { account: true, school_link: false, data_sharing: true, transfer: false });
});
test('security-critical notifications cannot be switched off', () => {
  assert.ok(T['consent.changed'].required && T['guardian.linked'].required);
  assert.ok(!T['assignment.new'].required); assert.strictEqual(TYPES.length, 4);
});
