'use strict';
const { pool, withTransaction } = require('../config/database');
const { ApiError } = require('../utils/response');
const { jparse } = require('../utils/json');
const { gradeAttempt } = require('./grading');
const { notifyGuardians } = require('../utils/notify');

async function loadQuiz(quizId) {
  const [[quiz]] = await pool.query("SELECT id, lesson_id, institution_id, title, quiz_type, time_limit_seconds, pass_mark, max_attempts FROM quizzes WHERE id = ? AND status = 'published'", [quizId]);
  if (!quiz) throw new ApiError(404, 'NOT_FOUND', 'Quiz not found.');
  const [qs] = await pool.query('SELECT id, question_type, prompt, explanation, accepted_answers, marks FROM questions WHERE quiz_id = ? ORDER BY position', [quizId]);
  const [os] = qs.length ? await pool.query('SELECT id, question_id, option_text, is_correct FROM question_options WHERE question_id IN (?) ORDER BY position', [qs.map((q) => q.id)]) : [[]];
  quiz.questions = qs.map((q) => ({ ...q, accepted_answers: jparse(q.accepted_answers, []), options: os.filter((o) => o.question_id === q.id) }));
  return quiz;
}
const usedAttempts = async (learnerId, quizId) => (await pool.query("SELECT COUNT(*) AS n FROM quiz_attempts WHERE learner_id = ? AND quiz_id = ? AND status = 'submitted'", [learnerId, quizId]))[0][0].n;

// School-owned quizzes are visible only to learners enrolled (active) in a class that has a published assignment using the quiz.
async function assertAccess(learnerId, quiz) {
  if (quiz.institution_id == null) return;
  const [r] = await pool.query(
    `SELECT 1 FROM assignments a JOIN class_subjects cs ON cs.id = a.class_subject_id
     JOIN learner_school_relationships r ON r.class_id = cs.class_id AND r.status = 'active' AND r.learner_id = ? AND r.institution_id = ?
     WHERE a.quiz_id = ? AND a.status IN ('published','closed') LIMIT 1`, [learnerId, quiz.institution_id, quiz.id]);
  if (!r.length) throw new ApiError(404, 'NOT_FOUND', 'Quiz not found.');
}

// What a learner may see before answering: no correct flags, no accepted answers, no explanations.
async function getForLearner(learnerId, quizId) {
  const quiz = await loadQuiz(quizId); await assertAccess(learnerId, quiz);
  return {
    id: quiz.id, title: quiz.title, quiz_type: quiz.quiz_type, time_limit_seconds: quiz.time_limit_seconds, pass_mark: quiz.pass_mark,
    max_attempts: quiz.max_attempts, attempts_used: await usedAttempts(learnerId, quizId),
    questions: quiz.questions.map((q) => ({ id: q.id, question_type: q.question_type, prompt: q.prompt, marks: q.marks, options: q.options.map((o) => ({ id: o.id, option_text: o.option_text })) })),
  };
}

function buildResult(quiz, attempt, items, revealAnswers) {
  const by = new Map(items.map((i) => [i.question_id, i]));
  return {
    attempt_id: attempt.id, quiz_id: quiz.id, score: Number(attempt.score), max_score: Number(attempt.max_score),
    percentage: Number(attempt.percentage), passed: !!attempt.passed, pass_mark: quiz.pass_mark, submitted_at: attempt.submitted_at,
    review: quiz.questions.map((q) => {
      const i = by.get(q.id) || {};
      return { question_id: q.id, prompt: q.prompt, marks: q.marks, is_correct: !!i.is_correct, marks_awarded: Number(i.marks_awarded || 0),
        your_answer: i.answer_text ?? q.options.find((o) => o.id === i.option_id)?.option_text ?? null,
        ...(revealAnswers ? { correct_answer: q.question_type === 'short_answer' ? q.accepted_answers.join(' or ') : q.options.filter((o) => o.is_correct).map((o) => o.option_text).join(', '), explanation: q.explanation } : {}) };
    }),
  };
}

async function submit(learnerId, quizId, { client_uuid, answers }) {
  const quiz = await loadQuiz(quizId); await assertAccess(learnerId, quiz);
  const [[prior]] = await pool.query('SELECT * FROM quiz_attempts WHERE client_uuid = ?', [client_uuid]);
  const used = await usedAttempts(learnerId, quizId);
  const reveal = (n) => quiz.quiz_type === 'practice' || (quiz.max_attempts != null && n >= quiz.max_attempts);
  if (prior) { // idempotent: a retry or offline re-sync returns the original result, never a second attempt
    if (prior.learner_id !== learnerId || prior.quiz_id !== quizId) throw new ApiError(409, 'CONFLICT', 'This submission ID is already in use.');
    const [items] = await pool.query('SELECT question_id, option_id, answer_text, is_correct, marks_awarded FROM quiz_answers WHERE attempt_id = ?', [prior.id]);
    return { duplicate: true, ...buildResult(quiz, prior, items, reveal(used)) };
  }
  if (quiz.max_attempts != null && used >= quiz.max_attempts) throw new ApiError(403, 'MAX_ATTEMPTS', 'You have used all attempts for this quiz.');
  const g = gradeAttempt(quiz.questions, answers, quiz.pass_mark);
  const attemptId = await withTransaction(async (c) => {
    const [a] = await c.query("INSERT INTO quiz_attempts (learner_id, quiz_id, client_uuid, status, submitted_at, score, max_score, percentage, passed) VALUES (?,?,?,'submitted',UTC_TIMESTAMP(),?,?,?,?)",
      [learnerId, quizId, client_uuid, g.score, g.max_score, g.percentage, g.passed ? 1 : 0]);
    for (const i of g.items) await c.query('INSERT INTO quiz_answers (attempt_id, question_id, option_id, answer_text, is_correct, marks_awarded) VALUES (?,?,?,?,?,?)',
      [a.insertId, i.question_id, i.option_id, i.answer_text, i.is_correct, i.marks_awarded]);
    return a.insertId;
  });
  const [[row]] = await pool.query('SELECT * FROM quiz_attempts WHERE id = ?', [attemptId]);
  await notifyGuardians(learnerId, 'guardian.child_quiz', '{name} completed a quiz', `${quiz.title}: ${Number(row.percentage)}% (${row.passed ? 'passed' : 'not passed'})`, { quiz_id: quizId });
  return { duplicate: false, ...buildResult(quiz, row, g.items, reveal(used + 1)) };
}

const myAttempts = async (learnerId, quizId) => (await pool.query(
  "SELECT id, score, max_score, percentage, passed, submitted_at FROM quiz_attempts WHERE learner_id = ? AND quiz_id = ? AND status = 'submitted' ORDER BY id DESC LIMIT 50", [learnerId, quizId]))[0];

module.exports = { getForLearner, submit, myAttempts };
