'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { summarise } = require('../utils/report');

const A = [{ id: 1, max_score: 20 }, { id: 2, max_score: 100 }, { id: 3, max_score: 100 }]; // 3 is a quiz assignment
const L = [{ learner_id: 1, name: 'Ada' }, { learner_id: 2, name: 'Bola' }, { learner_id: 3, name: 'Chidi' }];
test('averages graded work and quiz bests; completion counts submitted or attempted', () => {
  const r = summarise(A, L, [{ assignment_id: 1, learner_id: 1, score: 15 }, { assignment_id: 2, learner_id: 1, score: 60 }, { assignment_id: 1, learner_id: 2, score: null }], [{ assignment_id: 3, learner_id: 1, percentage: 90 }]);
  const ada = r.rows[0]; assert.strictEqual(ada.completed, 3); assert.strictEqual(ada.graded, 2); assert.strictEqual(ada.average_percent, 75); // (75 + 60 + 90) / 3
  const bola = r.rows[1]; assert.strictEqual(bola.completed, 1); assert.strictEqual(bola.average_percent, null, 'ungraded work gives no average');
  assert.strictEqual(r.rows[2].completed, 0); assert.strictEqual(r.class_average, 75);
  assert.strictEqual(r.average_completion, Math.round((100 + 33 + 0) / 3));
});
test('empty class and no assignments are safe', () => {
  assert.deepStrictEqual(summarise([], [], [], []), { assignments_total: 0, learners: 0, class_average: null, average_completion: 0, rows: [] });
  assert.strictEqual(summarise([], L, [], []).rows[0].completion_percent, 0);
});
test('submissions for assignments outside the class are ignored', () => {
  const r = summarise(A, [L[0]], [{ assignment_id: 99, learner_id: 1, score: 100 }], []);
  assert.strictEqual(r.rows[0].completed, 0);
});
