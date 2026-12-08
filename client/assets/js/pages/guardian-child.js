import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';
import { CONSENTS, DRAFT_NOTICE } from '../consent-text.js';
import { renderConnections } from '../connections-ui.js';

const u = await mountShell({ role: 'guardian' }); const out = document.getElementById('out'); const id = Number(new URLSearchParams(location.search).get('id')) || 0;
const day = (t) => t ? new Date(String(t).replace(' ', 'T') + 'Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const section = (t, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: t }), ...k);
const stat = (v, l) => el('div', { class: 'card stat' }, el('b', { text: String(v) }), el('span', { text: l }));
const none = (t) => el('p', { class: 'muted', text: t });
async function render() {
  try {
    const [{ data: p }, { data: r }, { data: kids }] = await Promise.all([api(`/guardian/children/${id}/progress`), api(`/guardian/children/${id}/results`), api('/guardian/children')]);
    const me = kids.find((k) => k.learner_id === id); const s = p.stats; document.getElementById('h').textContent = p.child.name;
    const print = el('button', { class: 'btn-soft', type: 'button', text: 'Print or save report' }); print.addEventListener('click', () => print.ownerDocument.defaultView.print());
    const unlink = el('button', { class: 'btn-sm danger', type: 'button', text: 'Unlink from this child' }); unlink.addEventListener('click', async () => { if (confirm('Unlink yourself from this child? You will lose access to their progress.')) { try { await api(`/guardian/children/${id}`, { method: 'DELETE' }); location.href = '/guardian/dashboard.html'; } catch (e) { alert(e.message); } } });
    const consentRows = CONSENTS.map((c) => { const cb = el('input', { type: 'checkbox', checked: !!me.consents[c.type] }); cb.addEventListener('change', async () => { try { await api(`/guardian/children/${id}/consents/${c.type}`, { method: 'PUT', body: { granted: cb.checked } }); } catch (e) { alert(e.message); await render(); } });
      return el('label', { class: 'switch' }, cb, el('span', {}, el('b', { text: c.title }), el('br'), el('small', { text: c.text }))); });
    out.replaceChildren(
      el('p', { class: 'lead', text: `${p.child.level || ''}${p.child.class_name ? ' · ' + p.child.class_name : ''} · ${p.child.platform_id}` }), el('div', { class: 'nav-row' }, print, unlink),
      el('div', { class: 'grid grid--stats' }, stat(s.lessons_completed, 'Lessons completed'), stat(`${s.progress_percent}%`, 'Learning progress'), stat(s.minutes_learned, 'Minutes learned'), stat(s.streak_days, 'Day streak'), stat(s.quiz_average == null ? '–' : `${s.quiz_average}%`, 'Quiz average'), stat(s.quiz_attempts, 'Quiz attempts')),
      section('Subject performance', ...(p.subject_performance.length ? p.subject_performance.map((x) => el('div', { class: 'row' }, el('b', { text: x.subject }), el('b', { text: `${x.average}%` }))) : [none('No quiz results yet.')])),
      section('Quiz results', ...(r.quizzes.length ? r.quizzes.map((q) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: q.title }), el('br'), el('small', { text: day(q.submitted_at) })), el('span', { class: 'tag' + (q.passed ? '' : ' tag--bad'), text: `${q.percentage}% ${q.passed ? 'passed' : 'not passed'}` }))) : [none('No quizzes taken yet.')])),
      section('Completed lessons', ...(r.completed_lessons.length ? r.completed_lessons.map((l) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: l.title }), el('small', { text: `  ${l.subject}` })), el('small', { text: day(l.completed_at) }))) : [none('No lessons completed yet.')])),
      section('School work', ...(r.school_work.length ? r.school_work.map((w) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: w.title }), el('small', { text: `  ${w.institution}` }), w.feedback ? el('p', { text: `Teacher feedback: ${w.feedback}` }) : null), el('span', { class: 'tag', text: w.score == null ? w.status : `${w.score}/${w.max_score}` }))) : [none('No school work yet. It appears once your child is linked to a school.')])),
      section('Recent activity', ...(p.recent_activity.length ? p.recent_activity.map((a) => el('div', { class: 'row' }, el('span', { class: 'grow', text: `${{ lesson_completed: 'Completed', lesson_started: 'Started', quiz_attempt: 'Quiz' }[a.type]}: ${a.title}` }), el('small', { text: day(a.at) }))) : [none('No activity yet.')])),
      el('div', { id: 'schools', class: 'stack' }),
      section('Consents', el('p', { class: 'notice', text: DRAFT_NOTICE }), ...consentRows, el('p', { class: 'muted', text: 'Every change is recorded with the date and your account, and your child is told about it.' })));
    renderConnections(document.getElementById('schools'), `/guardian/children/${id}/identity`, { actor: 'guardian' }).catch(() => {});
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.status === 404 ? 'Child not found.' : e.offline ? 'You are offline.' : e.message })); }
}
if (u) render();
