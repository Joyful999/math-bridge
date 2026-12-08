'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const { schemas, pickRegister, ageOn } = require('../utils/validators');
const { newPlatformId, newToken, sha256, signAccess, verifyAccess } = require('../utils/tokens');
const authorize = require('../middleware/authorize');
const authenticate = require('../middleware/authenticate');

const adult = { role: 'learner', first_name: 'Ada', last_name: 'Obi', email: 'Ada@Example.com', password: 'Passw0rdOK', date_of_birth: '2000-01-01', level: 'tertiary' };

test('learner schema normalises email and accepts valid adult', () => {
  const r = pickRegister(adult).safeParse(adult);
  assert.ok(r.success); assert.strictEqual(r.data.email, 'ada@example.com');
});
test('weak passwords are rejected', () => {
  for (const pw of ['short1', 'allletters', '12345678']) assert.ok(!pickRegister(adult).safeParse({ ...adult, password: pw }).success, pw);
});
test('minor requires guardian email', () => {
  const y = new Date().getUTCFullYear() - 10;
  assert.ok(!pickRegister(adult).safeParse({ ...adult, date_of_birth: `${y}-06-01` }).success);
  assert.ok(pickRegister(adult).safeParse({ ...adult, date_of_birth: `${y}-06-01`, guardian_email: 'p@example.com' }).success);
});
test('cannot self-register as admin or teacher', () => {
  for (const role of ['super_admin', 'teacher', 'school_admin']) assert.ok(!pickRegister({ role }).safeParse({ ...adult, role }).success);
});
test('ageOn handles birthdays', () => { assert.strictEqual(ageOn('2000-06-15', new Date('2018-06-14T00:00:00Z')), 17); assert.strictEqual(ageOn('2000-06-15', new Date('2018-06-15T00:00:00Z')), 18); });
test('platform IDs are formatted and unambiguous', () => { for (let i = 0; i < 50; i++) assert.match(newPlatformId(), /^MB-[A-HJKMNP-Z2-9]{8}$/); });
test('opaque tokens are stored hashed', () => { const t = newToken(); assert.strictEqual(t.hash, sha256(t.raw)); assert.notStrictEqual(t.raw, t.hash); });
test('access token round-trip and tamper detection', () => {
  const t = signAccess({ id: 7, roles: ['learner'] }); assert.strictEqual(verifyAccess(t).sub, '7');
  assert.throws(() => verifyAccess(t.slice(0, -2) + 'xx'));
});
test('authorize allows matching role and blocks others', () => {
  const run = (roles) => { let out; authorize('teacher')({ user: { roles } }, {}, (e) => { out = e; }); return out; };
  assert.strictEqual(run(['teacher']), undefined);
  assert.strictEqual(run(['learner']).status, 403);
  let e; authorize('x')({}, {}, (x) => { e = x; }); assert.strictEqual(e.status, 401);
});
test('authenticate rejects missing and forged tokens without touching the DB', async () => {
  for (const h of [undefined, 'Bearer nope', 'Basic abc']) {
    let e; await authenticate({ headers: { authorization: h } }, {}, (x) => { e = x; }); assert.strictEqual(e.status, 401);
  }
});
test('login schema has no role field', () => assert.ok(!('role' in schemas.login.shape)));
