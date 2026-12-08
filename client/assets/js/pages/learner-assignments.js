import { api } from '../api.js';
import { el, renderText, formCard } from '../ui.js';
import { mountShell } from '../shell.js';
import { enqueue } from '../sync.js';

const u = await mountShell({ role: 'learner' });
const out = document.getElementById('out');
const when = (t) => new Date(t.replace(' ', 'T') + 'Z').toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const overdue = (t) => Date.now() > Date.parse(t.replace(' ', 'T') + 'Z');
const status = (a) => a.quiz_id ? (a.quiz_best != null ? `Quiz best ${a.quiz_best}%` : 'Quiz not taken') : a.submission_status === 'graded' ? `Graded ${Number(a.score)}/${a.max_score}` : a.submission_status === 'submitted' ? 'Submitted' : overdue(a.due_at) ? 'Overdue' : 'To do';

async function list() {
  try {
    const { data } = await api('/learner/assignments');
    if (!data.length) return out.replaceChildren(el('div', { class: 'empty', text: 'No assignments yet. They appear here once a school you are linked to sets work for your class.' }));
    out.replaceChildren(...data.map((a) => { const b = el('button', { class: 'btn-sm', type: 'button', text: 'Open' }); b.addEventListener('click', () => open(a.id));
      return el('div', { class: 'card row' }, el('div', { class: 'grow' }, el('b', { text: a.title }), el('br'), el('small', { text: `${a.subject} · ${a.class_name} · ${a.institution} · due ${when(a.due_at)}` })), el('span', { class: 'tag' + (status(a) === 'Overdue' ? ' tag--bad' : '') , text: status(a) }), b); }));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })); }
}
async function open(id) {
  const { data: a } = await api('/learner/assignments/' + id);
  const back = el('button', { class: 'btn-soft', type: 'button', text: '‹ All assignments' }); back.addEventListener('click', list);
  const body = [el('h2', { class: 'h-light', text: a.title }), el('p', { class: 'lead', text: `${a.subject} · ${a.class_name} · due ${when(a.due_at)}${overdue(a.due_at) ? ' (deadline passed)' : ''}` }), renderText(a.instructions || '')];
  if (a.quiz_id) body.push(el('a', { class: 'btn-gold', href: `/learner/quiz.html?id=${a.quiz_id}`, text: 'Take the quiz' }));
  else if (a.status === 'closed') body.push(el('p', { class: 'form-msg', text: 'This assignment is closed.' }));
  else if (a.submission_status === 'graded') body.push(el('p', { class: 'score', text: `${Number(a.score)} / ${a.max_score}` }), ...a.feedback.map((f) => el('div', { class: 'rev good' }, el('p', { text: f.comment }))), el('h3', { text: 'Your answer' }), renderText(a.body || ''));
  else body.push(formCard(a.submission_status ? 'Update your submission' : 'Your answer', [el('label', {}, 'Answer', el('textarea', { name: 'body', rows: 8, maxLength: 20000, value: a.body || '' }))], a.submission_status ? 'Resubmit' : 'Submit',
    async (d) => { if (!d.body.trim()) throw new Error('Write your answer first.'); const uuid = crypto.randomUUID();
      try { await api(`/learner/assignments/${id}/submit`, { method: 'POST', body: { client_uuid: uuid, body: d.body } }); }
      catch (e) { if (!e.offline) throw e; await enqueue('assignment', { assignment_id: id, body: d.body }, { id: uuid, label: a.title }); out.replaceChildren(el('p', { class: 'form-msg ok', role: 'status', text: 'Saved on this device. It will be sent when you are back online.' }), back); return; }
      await open(id); }),
    a.submission_status ? el('p', { class: 'form-msg ok', text: `Submitted ${when(a.submitted_at)}. You can update it until your teacher grades it.` }) : null);
  out.replaceChildren(back, el('section', { class: 'card stack' }, ...body.filter(Boolean)));
}
if (u) { const id = Number(new URLSearchParams(location.search).get('id')); id ? open(id).catch((e) => out.replaceChildren(el('div', { class: 'empty', text: e.message }))) : list(); }
