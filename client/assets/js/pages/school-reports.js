import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'school_admin' });
const out = document.getElementById('out');
if (u) try {
  const { data: d } = await api('/school/reports/overview');
  const stat = (v, l) => el('div', { class: 'card stat' }, el('b', { text: String(v) }), el('span', { text: l }));
  out.replaceChildren(el('div', { class: 'grid grid--stats' }, stat(d.participation.enrolled, 'Enrolled learners'), stat(d.participation.submitted_at_least_once, 'Have submitted work')),
    el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Classes' }), ...(d.classes.length ? d.classes.map((c) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: c.name }), el('br'), el('small', { text: `${c.learners} learners · ${c.assignments} assignments` })), el('b', { text: c.average_percent == null ? 'No grades yet' : `${c.average_percent}% avg` }))) : [el('p', { class: 'muted', text: 'No classes yet.' })])),
    el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Teacher activity' }), ...(d.teachers.length ? d.teachers.map((t) => el('div', { class: 'row' }, el('b', { class: 'grow', text: t.name }), el('small', { text: `${t.assignments_created} assignments · ${t.submissions_graded} graded` }))) : [el('p', { class: 'muted', text: 'No teachers yet.' })])));
} catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.code === 'INSTITUTION_NOT_APPROVED' ? 'Reports are available once your institution is approved.' : e.message })); }
