import { api } from '../api.js'; import { el } from '../ui.js'; import { mountShell } from '../shell.js';
const u = await mountShell({ role: 'teacher', dashboard: true });
if (u) { document.getElementById('hello').textContent = `Welcome, ${u.first_name}`; const out = document.getElementById('out');
  try { const { data } = await api('/teacher/overview'); const stat = (v, l) => el('div', { class: 'card stat' }, el('b', { text: String(v) }), el('span', { text: l }));
    out.replaceChildren(el('div', { class: 'grid grid--stats' }, stat(data.totals.classes, 'Classes'), stat(data.totals.subjects, 'Class subjects'), stat(data.totals.learners, 'Learners')),
      el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Assigned classes and subjects' }),
        ...(data.assignments.length ? data.assignments.map((a) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: `${a.class_name} · ${a.subject}` }), el('br'), el('small', { text: `${a.institution} · ${a.session}` })), el('span', { class: 'tag', text: `${a.learners} learner${a.learners == 1 ? '' : 's'}` }), el('a', { class: 'btn-sm', href: `/teacher/class.html?id=${a.class_subject_id}`, text: 'Open' }))) : [el('p', { class: 'muted', text: 'You have not been assigned to any class yet. Your school administrator will assign you.' })]),
        el('p', { class: 'muted', text: 'Open a class to set assignments, build quizzes, grade work and see performance.' }))); }
  catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.message })); } }
