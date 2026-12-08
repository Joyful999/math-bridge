import { api } from '../api.js';
import { el, field, formCard } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'school_admin' }); const out = document.getElementById('out');
const day = (t) => t ? new Date(String(t).replace(' ', 'T') + 'Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const section = (t, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: t }), ...k.filter(Boolean));
const tag = (s) => el('span', { class: 'tag' + (s === 'pending' || s === 'pending_approval' || s === 'awaiting_school' ? ' tag--pending' : s === 'rejected' ? ' tag--bad' : ''), text: s.replace('_', ' ') });
const panel = el('div', { class: 'stack' });
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', async () => { try { await fn(); } catch (e) { alert(e.message); } }); return b; };

async function viewRecord(relId) {
  const { data: p } = await api(`/school/enrolments/${relId}/progress`);
  panel.replaceChildren(el('section', { class: 'card stack' }, el('h3', { text: `${p.learner.name} (${p.learner.platform_id})` }), el('p', { class: 'muted', text: p.read_only ? `Read-only record of your period: ${day(p.relationship.started_at)} to ${day(p.relationship.ended_at)}.` : `Shared with you: ${p.shared.join(', ')}.` }),
    p.progress ? el('p', { text: `Lessons completed ${p.progress.lessons_completed} · quiz attempts ${p.progress.quiz_attempts} · quiz average ${p.progress.quiz_average ?? '–'}${p.progress.quiz_average != null ? '%' : ''}` }) : el('p', { class: 'muted', text: 'The learner has not shared progress with you.' }),
    p.assessment_results ? el('div', {}, el('h4', { text: 'Quiz results' }), ...p.assessment_results.map((r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: r.title }), el('b', { text: `${r.percentage}%` })))) : null,
    p.lesson_history ? el('div', {}, el('h4', { text: 'Completed lessons' }), ...p.lesson_history.map((r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: r.title }), el('small', { text: day(r.completed_at) })))) : null,
    el('p', { text: `Your school's own work records: ${p.school_work.submitted} submitted, ${p.school_work.graded} graded${p.school_work.average_percent != null ? `, average ${p.school_work.average_percent}%` : ''}.` })));
  panel.scrollIntoView({ behavior: 'smooth' });
}
async function viewSummary(relId) {
  const { data: s } = await api(`/school/enrolments/${relId}/transfer-summary`);
  panel.replaceChildren(el('section', { class: 'card stack' }, el('h3', { text: `Transfer summary: ${s.learner.name}` }), el('p', { text: `Previous school: ${s.previous_school.name} (${day(s.previous_school.from)} to ${day(s.previous_school.to)}).` }),
    el('p', { text: `Graded assignments there: ${s.previous_school.graded_assignments}${s.previous_school.average_percent != null ? `, average ${s.previous_school.average_percent}%` : ''}.` }), el('p', { text: `On MATHBRIDGE: ${s.platform_learning.lessons_completed} lessons completed${s.platform_learning.quiz_average != null ? `, quiz average ${s.platform_learning.quiz_average}%` : ''}.` }),
    el('p', { class: 'muted', text: 'This is a summary only. Individual assignments and teacher feedback from the previous school are never shared.' })));
}
async function render() {
  try {
    const [{ data: reqs }, { data: trs }, { data: enr }, { data: former }] = await Promise.all([api('/school/linking-requests'), api('/school/transfer-requests'), api('/school/enrolments'), api('/school/former-learners')]);
    const done = (t) => async (d, f) => { await api(t, { method: 'POST', body: { code: d.code } }); f.reset(); await render(); };
    out.replaceChildren(
      el('div', { class: 'two' },
        section('Connect a learner', el('p', { class: 'muted', text: 'Ask the learner (or their parent) for the one-time code from their MATHBRIDGE account. Codes expire quickly and work once.' }), formCard(null, [field('Learner code', 'code', { placeholder: 'ABCD-EFGH', required: true, autocomplete: 'off' })], 'Send request', done('/school/linking-requests')),
          ...reqs.slice(0, 10).map((r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: r.name ? `${r.name} (${r.platform_id})` : 'Learner (identity shown once approved)' }), tag(r.status), el('small', { text: day(r.created_at) })))),
        section('Receive a transfer', el('p', { class: 'muted', text: 'A learner moving to you gives you a transfer code. You receive only what they approve.' }), formCard(null, [field('Transfer code', 'code', { placeholder: 'ABCD-EFGH', required: true, autocomplete: 'off' })], 'Submit transfer code', done('/school/transfer-requests')),
          ...trs.slice(0, 10).map((r) => el('div', { class: 'row' }, el('span', { class: 'grow', text: r.platform_id || 'Learner (identity shown once approved)' }), tag(r.status))))),
      section('Connected learners', ...(enr.length ? enr.map((r) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id}${r.class_name ? ' · ' + r.class_name : ''}` })),
        btn('Shared record', () => viewRecord(r.id)), btn('Transfer summary', () => viewSummary(r.id).catch((e) => { panel.replaceChildren(el('p', { class: 'form-msg', text: e.message })); })), btn('End connection', async () => { if (confirm(`End your connection with ${r.name}? You keep only your records from this period.`)) { await api(`/school/enrolments/${r.id}/end`, { method: 'POST' }); await render(); } }, 'btn-sm danger'))) : [el('p', { class: 'muted', text: 'No connected learners yet.' })])),
      panel,
      section('Former learners', el('p', { class: 'muted', text: 'You keep only the records from the period each learner was connected to you.' }), ...(former.length ? former.map((r) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id} · ${day(r.started_at)} to ${day(r.ended_at)}` })), btn('Record of our period', () => viewRecord(r.id)))) : [el('p', { class: 'muted', text: 'None.' })])));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.code === 'INSTITUTION_NOT_APPROVED' ? 'Available once your institution is approved.' : e.offline ? 'You are offline.' : e.message })); }
}
if (u) render();
