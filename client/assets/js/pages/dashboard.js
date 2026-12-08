import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const user = await mountShell({ role: 'learner', dashboard: true });
if (user) {
  const hr = new Date().getHours();
  document.getElementById('hello').textContent = `${hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'}, ${user.first_name}`;
  const idline = document.getElementById('idline');
  idline.append('Your learner ID ', el('span', { class: 'idcard', text: user.learner?.platform_id || '' }), user.learner?.class_name ? `  ·  ${user.learner.class_name}` : '');
  const box = document.getElementById('content');
  try {
    const { data: d } = await api('/learner/dashboard'); const s = d.stats;
    const stat = (v, label) => el('div', { class: 'card stat' }, el('b', { text: String(v) }), el('span', { text: label }));
    const list = (items, render, empty) => items.length ? items.map(render) : [el('p', { class: 'muted', text: empty })];
    const lessonRow = (l, tag) => el('div', { class: 'row' }, el('div', {}, el('b', { text: l.title }), el('br'), el('small', { text: `${l.subject} · ${l.duration_minutes} min` })),
      el('a', { class: 'start', href: `/learner/lesson-view.html?slug=${encodeURIComponent(l.slug)}`, text: tag }));
    const when = (t) => new Date(t.replace(' ', 'T') + 'Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
    const label = { lesson_completed: 'Completed', lesson_started: 'Started' };
    box.replaceChildren(
      el('div', { class: 'grid grid--stats' },
        stat(s.available_lessons, 'Lessons for your level'), stat(s.lessons_completed, 'Lessons completed'), stat(`${s.progress_percent}%`, 'Learning progress'),
        stat(s.streak_days, 'Day streak'), stat(s.minutes_learned, 'Minutes learned'), stat(s.quiz_average == null ? '–' : `${s.quiz_average}%`, `Quiz average (${s.quiz_attempts} attempts)`)),
      el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Continue learning' }), ...list(d.continue_learning, (l) => lessonRow(l, 'Resume'), 'Nothing in progress. Pick a lesson below.')),
      el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Recommended lessons' }), ...list(d.recommended, (l) => lessonRow(l, 'Start'), 'No new lessons for your level right now.')),
      el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Subject performance' }),
        ...list(d.subject_performance, (p) => el('div', { class: 'row' }, el('div', { style: 'flex:1' }, el('b', { text: p.subject }), el('small', { text: `  ${p.attempts} attempt${p.attempts === 1 ? '' : 's'}` }),
          el('div', { class: 'bar', role: 'img', 'aria-label': `${p.average}% average` }, Object.assign(el('i'), { style: `width:${Math.min(100, p.average)}%` }))), el('b', { text: `${p.average}%` })), 'Complete a quiz to see your results here.')),
      el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Recent activity' }),
        ...list(d.recent_activity, (a) => el('div', { class: 'row' }, el('div', {}, el('b', { text: a.title }), el('br'), el('small', { text: a.type === 'quiz_attempt' ? `Quiz: ${a.percentage}% (${a.passed ? 'passed' : 'not passed'})` : label[a.type] })), el('small', { text: when(a.at) })), 'No activity yet.')));
  } catch (e) { box.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline. Your dashboard will load when you reconnect.' : e.message })); }
}
