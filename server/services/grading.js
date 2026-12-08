'use strict';
// Pure grading logic. The server is the only place scores are computed.
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');

// questions: [{id, question_type, marks, accepted_answers[], options:[{id,is_correct}]}]
// answers:   [{question_id, option_id?, answer_text?}]  (unknown question ids and duplicates are ignored)
function gradeAttempt(questions, answers, passMark) {
  const byQ = new Map();
  for (const a of answers) if (!byQ.has(a.question_id)) byQ.set(a.question_id, a);
  let score = 0, max = 0; const items = [];
  for (const q of questions) {
    max += q.marks;
    const a = byQ.get(q.id) || {};
    let correct = false;
    if (q.question_type === 'short_answer') {
      correct = a.answer_text != null && (q.accepted_answers || []).some((x) => norm(x) === norm(a.answer_text) && norm(x) !== '');
    } else {
      const opt = q.options.find((o) => o.id === a.option_id);
      correct = !!opt && !!opt.is_correct;
    }
    const awarded = correct ? q.marks : 0; score += awarded;
    items.push({ question_id: q.id, option_id: a.option_id ?? null, answer_text: a.answer_text ?? null, is_correct: correct ? 1 : 0, marks_awarded: awarded });
  }
  const percentage = max ? Math.round((score / max) * 10000) / 100 : 0;
  return { score, max_score: max, percentage, passed: percentage >= passMark, items };
}
module.exports = { gradeAttempt, norm };
