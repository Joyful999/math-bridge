'use strict';
// Pure class-performance maths (no DB) so it can be unit tested.
// assignments: [{id, max_score}] published/closed ones; learners: [{learner_id, name, platform_id}]
// subs: [{assignment_id, learner_id, score|null}] (score set when graded); quizBest: [{assignment_id, learner_id, percentage}]
function summarise(assignments, learners, subs, quizBest) {
  const total = assignments.length; const max = new Map(assignments.map((a) => [a.id, a.max_score]));
  const rows = learners.map((l) => {
    const done = new Set(); const pcts = []; let graded = 0;
    for (const s of subs) if (s.learner_id === l.learner_id && max.has(s.assignment_id)) {
      done.add(s.assignment_id);
      if (s.score != null) { graded++; pcts.push((Number(s.score) / max.get(s.assignment_id)) * 100); }
    }
    for (const q of quizBest) if (q.learner_id === l.learner_id && max.has(q.assignment_id)) { done.add(q.assignment_id); pcts.push(Number(q.percentage)); }
    const avg = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null;
    return { ...l, assignments_total: total, completed: done.size, graded, average_percent: avg, completion_percent: total ? Math.round((done.size / total) * 100) : 0 };
  });
  const scored = rows.filter((r) => r.average_percent != null);
  return { assignments_total: total, learners: rows.length,
    class_average: scored.length ? Math.round((scored.reduce((a, r) => a + r.average_percent, 0) / scored.length) * 10) / 10 : null,
    average_completion: rows.length ? Math.round(rows.reduce((a, r) => a + r.completion_percent, 0) / rows.length) : 0, rows };
}
module.exports = { summarise };
