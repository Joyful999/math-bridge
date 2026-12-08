'use strict';
process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert');
const { gradeAttempt, norm } = require('../services/grading');
const { computeStreak } = require('../utils/streak');

const qs = [
  { id: 1, question_type: 'multiple_choice', marks: 2, accepted_answers: [], options: [{ id: 10, is_correct: 1 }, { id: 11, is_correct: 0 }] },
  { id: 2, question_type: 'true_false', marks: 1, accepted_answers: [], options: [{ id: 20, is_correct: 0 }, { id: 21, is_correct: 1 }] },
  { id: 3, question_type: 'short_answer', marks: 2, accepted_answers: ['3/4', 'x=4'], options: [] },
];
test('all correct scores full marks and passes', () => {
  const g = gradeAttempt(qs, [{ question_id: 1, option_id: 10 }, { question_id: 2, option_id: 21 }, { question_id: 3, answer_text: ' 3 / 4 ' }], 50);
  assert.strictEqual(g.score, 5); assert.strictEqual(g.max_score, 5); assert.strictEqual(g.percentage, 100); assert.ok(g.passed);
});
test('wrong, missing and unknown answers earn nothing', () => {
  const g = gradeAttempt(qs, [{ question_id: 1, option_id: 11 }, { question_id: 99, option_id: 10 }], 50);
  assert.strictEqual(g.score, 0); assert.ok(!g.passed); assert.strictEqual(g.items.length, 3);
});
test('an option from a different question cannot be credited', () => {
  assert.strictEqual(gradeAttempt(qs, [{ question_id: 1, option_id: 21 }], 50).score, 0);
});
test('duplicate answers: first one wins (no double counting)', () => {
  const g = gradeAttempt(qs, [{ question_id: 1, option_id: 11 }, { question_id: 1, option_id: 10 }], 50);
  assert.strictEqual(g.score, 0);
});
test('partial score and pass mark boundary', () => {
  const g = gradeAttempt(qs, [{ question_id: 1, option_id: 10 }, { question_id: 2, option_id: 21 }], 60);
  assert.strictEqual(g.percentage, 60); assert.ok(g.passed);
  assert.ok(!gradeAttempt(qs, [{ question_id: 1, option_id: 10 }, { question_id: 2, option_id: 21 }], 61).passed);
});
test('empty short answer never matches', () => {
  assert.strictEqual(gradeAttempt([{ ...qs[2], accepted_answers: [''] }], [{ question_id: 3, answer_text: '' }], 50).score, 0);
  assert.strictEqual(norm(' X = 4 '), 'x=4');
});
test('streak counts consecutive Lagos days; yesterday keeps it alive; a gap resets', () => {
  const now = new Date('2026-11-15T10:00:00Z');
  assert.strictEqual(computeStreak(['2026-11-15', '2026-11-14', '2026-11-13'], now), 3);
  assert.strictEqual(computeStreak(['2026-11-14', '2026-11-13'], now), 2);
  assert.strictEqual(computeStreak(['2026-11-12'], now), 0);
  assert.strictEqual(computeStreak(['2026-11-15', '2026-11-13'], now), 1);
  assert.strictEqual(computeStreak([], now), 0);
});
