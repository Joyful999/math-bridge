import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'super_admin', dashboard: true }); const out = document.getElementById('out');
const stat = (v, l) => el('div', { class: 'card stat' }, el('b', { text: String(v) }), el('span', { text: l }));
const section = (t, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: t }), ...k.filter(Boolean));
const chart = (title, series) => { const max = Math.max(1, ...series.map((d) => d.n)); const total = series.reduce((a, d) => a + d.n, 0);
  return section(title, el('p', { class: 'muted', text: `${total} in the last ${series.length} days` }), el('div', { class: 'chart', role: 'img', 'aria-label': `${title}: ${total} in ${series.length} days, peak ${max}` }, ...series.map((d) => Object.assign(el('i', { class: d.n ? '' : 'zero', title: `${d.day}: ${d.n}` }), { style: `height:${Math.max(2, Math.round((d.n / max) * 100))}%` }))), el('div', { class: 'chart-axis' }, el('span', { text: series[0].day }), el('span', { text: series.at(-1).day }))); };
const list = (rows, f, empty) => rows.length ? rows.map(f) : [el('p', { class: 'muted', text: empty })];
async function render(days) {
  try {
    const { data: a } = await api(`/admin/analytics?days=${days}`); const t = a.totals;
    const sel = el('select', { 'aria-label': 'Time window' }, ...[7, 30, 90].map((d) => el('option', { value: d, text: `Last ${d} days`, selected: d === a.window_days }))); sel.addEventListener('change', () => render(Number(sel.value)));
    out.replaceChildren(el('div', { class: 'filters-row' }, el('label', {}, 'Window', sel)),
      el('div', { class: 'grid grid--stats' }, stat(t.users, 'Registered users'), stat(t.learners, 'Learners'), stat(t.teachers, 'Teachers'), stat(t.guardians, 'Guardians'), stat(t.institutions, 'Institutions'), stat(t.pending_institutions, 'Awaiting approval'),
        stat(t.active_users_7d, 'Active users (7 days)'), stat(t.active_users_30d, 'Active users (30 days)'), stat(t.active_links, 'Active school links'), stat(t.published_lessons, 'Published lessons'), stat(t.completed_lessons, 'Lessons completed'), stat(t.quiz_attempts, 'Quiz attempts')),
      el('div', { class: 'two' }, chart('New registrations', a.series.registrations), chart('Lessons completed', a.series.lesson_completions)), chart('Quiz attempts', a.series.quiz_attempts),
      el('div', { class: 'two' },
        section('Most completed lessons', ...list(a.top_lessons, (l) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: l.title }), el('small', { text: `  ${l.subject}` })), el('b', { text: String(l.completions) })), 'No completed lessons yet.')),
        section('Content usage by subject', ...list(a.subjects, (s) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: s.subject }), el('small', { text: `  ${s.lessons} lesson(s)` })), el('b', { text: `${s.completions} completions` })), 'No published lessons yet.'))),
      el('div', { class: 'two' },
        section('Users by role', ...a.users_by_role.map((r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: r.role.replace('_', ' ') }), el('b', { text: String(r.n) }))), el('small', { class: 'muted', text: 'A person with several roles is counted once per role.' })),
        section('Institutions', ...list(a.institutions_by_status, (r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: r.status }), el('b', { text: String(r.n) })), 'None yet.'), ...(a.institutions_by_month.length ? [el('h3', { text: 'Registered per month' }), ...a.institutions_by_month.map((m) => el('div', { class: 'row' }, el('span', { class: 'grow', text: m.month }), el('b', { text: String(m.n) })))] : []))),
      section('Recent administrative activity', ...list(a.recent_activity, (r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: `${r.action.replace(/[._]/g, ' ')}${r.entity_type ? ' · ' + r.entity_type : ''}` }), el('small', { text: `${r.actor || 'system'} · ${new Date(String(r.created_at).replace(' ', 'T') + 'Z').toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` })), 'Nothing yet.')));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })); }
}
if (u) render(30);
