// Quiz builder shared by teachers (class quizzes) and administrators (lesson quizzes). Supports multiple choice, true/false and short answer.
import { el, field, selectField, formCard } from './ui.js';

// ---- quiz builder: MCQ, true/false and short answer ----
export function quizBuilder({ onSubmit, onDone, title = 'Create a quiz' }) {
  const qs = el('div', { class: 'stack' });
  const addQ = (kind) => {
    const fs = el('fieldset', { class: 'q', 'data-kind': kind }, el('legend', { text: { multiple_choice: 'Multiple choice', true_false: 'True or false', short_answer: 'Short answer' }[kind] }),
      field('Question', 'prompt', { maxLength: 2000 }));
    if (kind === 'multiple_choice') { const g = 'c' + Math.random().toString(36).slice(2); for (let i = 0; i < 4; i++) fs.append(el('label', { class: 'opt' }, el('input', { type: 'radio', name: g, value: i, checked: i === 0 }), el('input', { name: 'opt', placeholder: `Option ${i + 1}${i === 0 ? ' (tick the correct one)' : ''}`, maxLength: 500 }))); }
    if (kind === 'true_false') fs.append(selectField('Correct answer', 'tf', [['true', 'True'], ['false', 'False']]));
    if (kind === 'short_answer') fs.append(field('Accepted answers (comma separated)', 'accepted', { maxLength: 400 }));
    fs.append(field('Explanation (shown after the quiz)', 'explanation', { maxLength: 2000 }), field('Marks', 'marks', { type: 'number', value: 1, min: 1, max: 100 }));
    const rm = el('button', { class: 'btn-sm danger', type: 'button', text: 'Remove question' }); rm.addEventListener('click', () => fs.remove()); fs.append(rm); qs.append(fs);
  };
  const collect = () => [...qs.children].map((fs) => {
    const kind = fs.dataset.kind, q = { question_type: kind, prompt: fs.querySelector('[name=prompt]').value.trim(), marks: Number(fs.querySelector('[name=marks]').value) || 1 };
    const ex = fs.querySelector('[name=explanation]').value.trim(); if (ex) q.explanation = ex;
    if (kind === 'multiple_choice') { const checked = fs.querySelector('input[type=radio]:checked'); const opts = [...fs.querySelectorAll('[name=opt]')].map((o, i) => ({ option_text: o.value.trim(), is_correct: String(i) === checked?.value })).filter((o) => o.option_text); q.options = opts; }
    if (kind === 'true_false') q.true_false_answer = fs.querySelector('[name=tf]').value === 'true';
    if (kind === 'short_answer') q.accepted_answers = fs.querySelector('[name=accepted]').value.split(',').map((x) => x.trim()).filter(Boolean);
    return q;
  });
  const add = el('div', { class: 'nav-row' }, ...[['multiple_choice', '+ Multiple choice'], ['true_false', '+ True / false'], ['short_answer', '+ Short answer']].map(([k, t]) => { const b = el('button', { class: 'btn-soft', type: 'button', text: t }); b.addEventListener('click', () => addQ(k)); return b; }));
  addQ('multiple_choice');
  const form = formCard(title, [field('Quiz title', 'title', { required: true, maxLength: 190 }), el('div', { class: 'row2' }, field('Pass mark (%)', 'pass_mark', { type: 'number', value: 50, min: 1, max: 100 }), field('Time limit (minutes, optional)', 'minutes', { type: 'number', min: 1, max: 240 })),
    selectField('Type', 'quiz_type', [['graded', 'Graded (answers shown after the last attempt)'], ['practice', 'Practice (answers shown immediately)']]), field('Max attempts (optional)', 'max_attempts', { type: 'number', min: 1, max: 20 }), qs, add,
    el('label', { class: 'opt' }, el('input', { type: 'checkbox', name: 'publish', checked: true }), 'Publish so it can be assigned')], 'Save quiz', async (d) => {
    const body = { title: d.title, quiz_type: d.quiz_type, pass_mark: Number(d.pass_mark) || 50, questions: collect() };
    if (d.minutes) body.time_limit_seconds = Number(d.minutes) * 60; if (d.max_attempts) body.max_attempts = Number(d.max_attempts);
    await onSubmit(body, !!d.publish); await onDone();
  });
  return form;
}

