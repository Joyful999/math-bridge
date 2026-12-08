import { api } from '../api.js';
import { el, field, renderText } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'teacher' });
const out = document.getElementById('out'); const id = Number(new URLSearchParams(location.search).get('id')) || 0;
const when = (t) => new Date(t.replace(' ', 'T') + 'Z').toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const tag = (s, bad) => el('span', { class: 'tag' + (bad ? ' tag--bad' : s === 'draft' ? ' tag--pending' : ''), text: s.replace('_', ' ') });

async function render() {
  try {
    const { data } = await api('/teacher/assignments/' + id); const a = data.assignment;
    document.getElementById('h').textContent = a.title;
    const act = (path, text) => { const b = el('button', { class: 'btn-gold', type: 'button', text }); b.addEventListener('click', async () => { try { await api(`/teacher/assignments/${id}/${path}`, { method: 'POST' }); await render(); } catch (e) { alert(e.message); } }); return b; };
    const rows = data.roster.map((r) => {
      if (a.quiz_id) return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id}` })), el('span', { text: r.best_percentage == null ? 'Not taken' : `Best ${r.best_percentage}% · ${r.attempts} attempt(s)` }));
      if (r.status === 'not_submitted') return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id}` })), tag('not submitted', true));
      const form = el('form', { novalidate: true, class: 'stack' }); const msg = el('p', { class: 'form-msg', role: 'status', hidden: true });
      form.append(el('div', { class: 'row2' }, field(`Score (max ${a.max_score})`, 'score', { type: 'number', min: 0, max: a.max_score, step: '0.5', value: r.score ?? '' }), field('Feedback to learner', 'feedback', { maxLength: 2000 })), msg, el('button', { class: 'btn-sm', type: 'submit', text: r.status === 'graded' ? 'Update grade' : 'Save grade' }));
      form.addEventListener('submit', async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(form)); msg.hidden = true;
        try { await api(`/teacher/submissions/${r.submission_id}/grade`, { method: 'POST', body: { score: Number(d.score), ...(d.feedback ? { feedback: d.feedback } : {}) } }); await render(); } catch (err) { msg.textContent = err.details ? Object.values(err.details)[0] : err.message; msg.className = 'form-msg'; msg.hidden = false; } });
      return el('div', { class: 'card stack', style: 'margin-top:.75rem' }, el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id} · submitted ${when(r.submitted_at)}` })), tag(r.status), r.late ? tag('late', true) : null), renderText(r.body || ''), form, r.feedback ? el('small', { text: `Feedback so far: ${r.feedback}` }) : null);
    });
    out.replaceChildren(el('section', { class: 'card stack' }, el('p', {}, tag(a.status), `  ${a.class_name} · ${a.subject} · due ${when(a.due_at)}${a.quiz_id ? ' · quiz assignment (auto-graded)' : ` · max ${a.max_score}`}`), renderText(a.instructions || ''),
      a.status === 'draft' ? act('publish', 'Publish to class') : null, a.status === 'published' ? act('close', 'Close assignment') : null),
      el('section', { class: 'card' }, el('h2', { class: 'h-light', text: a.quiz_id ? 'Quiz results' : 'Submissions' }), ...(rows.length ? rows : [el('p', { class: 'muted', text: 'No learners enrolled in this class yet.' })])));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.status === 404 ? 'Assignment not found.' : e.message })); }
}
if (u) render();
