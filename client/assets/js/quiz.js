// Shared quiz runner (lesson quizzes and class quizzes). Grading happens on the server only.
import { api } from './api.js';
import { el } from './ui.js';
import { enqueue } from './sync.js';

export function runQuiz(holder, z) {
  const uuid = crypto.randomUUID(); let timer = null, left = z.time_limit_seconds, submitting = false;
  const form = el('form', { novalidate: true });
  z.questions.forEach((q, n) => {
    const fs = el('fieldset', { class: 'q' }, el('legend', { text: `${n + 1}. ${q.prompt}` }));
    if (q.question_type === 'short_answer') fs.append(el('input', { name: `q${q.id}`, 'aria-label': `Answer to question ${n + 1}`, autocomplete: 'off', maxLength: 500 }));
    else q.options.forEach((o) => fs.append(el('label', { class: 'opt' }, el('input', { type: 'radio', name: `q${q.id}`, value: o.id }), o.option_text)));
    form.append(fs);
  });
  const msg = el('p', { class: 'form-msg', role: 'alert', hidden: true }); const btn = el('button', { class: 'btn-gold', type: 'submit', text: 'Submit answers' });
  form.append(msg, btn);
  const clock = el('div', { class: 'timer', role: 'timer', hidden: !z.time_limit_seconds });
  const paintClock = () => { clock.textContent = `Time left ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; };
  async function submit() {
    if (submitting) return; submitting = true; btn.disabled = true; clearInterval(timer);
    const fd = new FormData(form);
    const answers = z.questions.map((q) => { const v = fd.get(`q${q.id}`); if (v == null || v === '') return null; return q.question_type === 'short_answer' ? { question_id: q.id, answer_text: String(v) } : { question_id: q.id, option_id: Number(v) }; }).filter(Boolean);
    try { const { data } = await api(`/learner/quizzes/${z.id}/attempts`, { method: 'POST', body: { client_uuid: uuid, answers } }); showResult(holder, data); }
    catch (e) { submitting = false; btn.disabled = false; msg.textContent = e.offline ? 'You are offline. Your answers are still here: reconnect and submit again.' : e.message; msg.hidden = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  if (z.time_limit_seconds) { paintClock(); timer = setInterval(() => { left--; paintClock(); if (left <= 0) submit(); }, 1000); } // client timer; the server does not yet enforce the limit
  holder.replaceChildren(el('h2', { class: 'h-light', text: z.title }), clock, form);
}

function showResult(holder, r) {
  holder.replaceChildren(el('h2', { class: 'h-light', text: r.passed ? 'Well done!' : 'Keep practising' }),
    el('div', { class: 'score', text: `${r.score} / ${r.max_score}  (${r.percentage}%)` }), el('p', { text: r.passed ? `You passed (pass mark ${r.pass_mark}%).` : `Pass mark is ${r.pass_mark}%. Review the lesson and try again.` }),
    ...r.review.map((x) => el('div', { class: `rev ${x.is_correct ? 'good' : 'bad'}` }, el('p', {}, el('b', { text: x.prompt })),
      el('p', { text: `Your answer: ${x.your_answer ?? 'no answer'} — ${x.is_correct ? 'correct' : 'not correct'}` }),
      x.correct_answer ? el('p', { text: `Correct answer: ${x.correct_answer}` }) : null, x.explanation ? el('p', { text: x.explanation }) : null)));
}
