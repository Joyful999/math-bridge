'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { fillDays } = require('../utils/series');

test('fillDays gives a gap-free, oldest-first series with zeros for quiet days', () => {
  const s = fillDays([{ day: '2026-11-15', n: '3' }, { day: new Date('2026-11-13T00:00:00Z').toISOString().slice(0, 10), n: 1 }], 5, new Date('2026-11-17T09:00:00Z'));
  assert.deepStrictEqual(s, [{ day: '2026-11-13', n: 1 }, { day: '2026-11-14', n: 0 }, { day: '2026-11-15', n: 3 }, { day: '2026-11-16', n: 0 }, { day: '2026-11-17', n: 0 }]);
});
test('fillDays ignores rows outside the window and handles an empty result', () => {
  assert.strictEqual(fillDays([{ day: '2020-01-01', n: 9 }], 3, new Date('2026-11-17T00:00:00Z')).reduce((a, d) => a + d.n, 0), 0);
  assert.strictEqual(fillDays([], 30).length, 30);
});
test('fillDays crosses month and year boundaries', () => {
  const s = fillDays([], 3, new Date('2027-01-01T12:00:00Z')); assert.deepStrictEqual(s.map((d) => d.day), ['2026-12-30', '2026-12-31', '2027-01-01']);
});
