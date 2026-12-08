import { api } from '../api.js';
import { el, field, selectField, formCard } from '../ui.js';
import { mountShell } from '../shell.js';
import { quizBuilder } from '../quiz-builder.js';

const u = await mountShell({ role: 'teacher' });
const out = document.getElementById('out'); const cs = Number(new URLSearchParams(location.search).get('id')) || 0;
const when = (t) => new Date(t.replace(' ', 'T') + 'Z').toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const section = (title, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: title }), ...k);
const tag = (s) => el('span', { class: 'tag' + (s === 'draft' ? ' tag--pending' : s === 'closed' ? ' tag--bad' : ''), text: s });

async function render() {
  try {
    const [{ data: list }, { data: quizzes }, { data: rep }, { data: lessons }] = await Promise.all([api(`/teacher/class-subjects/${cs}/assignments`), api('/teacher/quizzes'), api(`/teacher/class-subjects/${cs}/report`), api(`/teacher/class-subjects/${cs}/lessons`)]);
    document.getElementById('h').textContent = `${rep.class_name} · ${rep.subject}`;
    const bar = (p) => el('div', { class: 'bar', role: 'img', 'aria-label': `${p ?? 0}%` }, Object.assign(el('i'), { style: `width:${Math.min(100, p ?? 0)}%` }));
    const lessonRows = lessons.length ? lessons.map((l) => {
      const publish = l.status === 'draft' ? el('button', { class: 'btn-sm', type: 'button', text: 'Publish' }) : null;
      if (publish) publish.addEventListener('click', async () => { try { await api(`/teacher/class-subjects/${cs}/lessons/${l.id}/publish`, { method: 'POST' }); await render(); } catch (e) { alert(e.message); } });
      return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: l.title }), el('br'), el('small', { text: `${l.topic} · ${l.resources} resource(s)` })), tag(l.status), publish);
    }) : [el('p', { class: 'muted', text: 'No class lessons yet.' })];
    out.replaceChildren(
      section('Assignments', ...(list.length ? list.map((a) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: a.title }), el('br'), el('small', { text: `Due ${when(a.due_at)} · ${a.quiz_id ? 'quiz' : `${a.submissions} submitted, ${a.graded} graded`}` })), tag(a.status), el('a', { class: 'btn-sm', href: `/teacher/assignment.html?id=${a.id}`, text: 'Open' }))) : [el('p', { class: 'muted', text: 'No assignments yet.' })])),
      el('div', { class: 'two' },
        section('New assignment', formCard(null, [field('Title', 'title', { required: true, maxLength: 190 }), el('label', {}, 'Instructions', el('textarea', { name: 'instructions', rows: 4, maxLength: 10000 })),
          field('Deadline', 'due_at', { type: 'datetime-local', required: true }), field('Maximum score (written work)', 'max_score', { type: 'number', value: 100, min: 1, max: 1000 }),
          selectField('Quiz (optional; makes this an auto-graded quiz assignment)', 'quiz_id', [['', 'No quiz: learners submit written work'], ...quizzes.filter((q) => q.status === 'published').map((q) => [q.id, q.title])]),
          el('label', { class: 'opt' }, el('input', { type: 'checkbox', name: 'publish' }), 'Publish now (notifies the class)')], 'Create assignment', async (d) => {
          if (!d.due_at) throw new Error('Choose a deadline.');
          const body = { class_subject_id: cs, title: d.title, due_at: new Date(d.due_at).toISOString(), max_score: Number(d.max_score) || 100, publish: d.publish === 'on' };
          if (d.instructions) body.instructions = d.instructions; if (d.quiz_id) body.quiz_id = Number(d.quiz_id);
          await api('/teacher/assignments', { method: 'POST', body }); await render(); })),
        section('Quizzes', ...(quizzes.length ? quizzes.map((q) => el('div', { class: 'row' }, el('span', { class: 'grow', text: q.title }), tag(q.status))) : [el('p', { class: 'muted', text: 'No quizzes yet.' })]), quizBuilder({ onDone: render, onSubmit: async (body, publish) => { const { data } = await api('/teacher/quizzes', { method: 'POST', body }); if (publish) await api(`/teacher/quizzes/${data.id}/publish`, { method: 'POST' }); } }))),
      section('Lessons and resources',
        ...lessonRows,
        formCard('Create a class lesson', [
          field('Title', 'title', { required: true, maxLength: 190 }),
          field('Topic', 'topic', { required: true, maxLength: 120 }),
          el('label', {}, 'Short description', el('textarea', { name: 'description', rows: 2, maxLength: 500 })),
          el('label', {}, 'Introduction', el('textarea', { name: 'introduction', rows: 3, maxLength: 10000 })),
          el('label', {}, 'Lesson section', el('textarea', { name: 'section_body', rows: 6, maxLength: 20000, required: true })),
          el('label', {}, 'Summary', el('textarea', { name: 'summary', rows: 3, maxLength: 10000 })),
          field('Duration (minutes)', 'duration_minutes', { type: 'number', value: 10, min: 1, max: 240 }),
          field('Optional PDF or image resource', 'file', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' }),
          field('Resource title', 'resource_title', { maxLength: 190 }),
          el('label', { class: 'opt' }, el('input', { type: 'checkbox', name: 'publish' }), 'Publish after saving')], 'Create lesson', async (d, form) => {
          const body = { title: d.title, topic: d.topic, duration_minutes: Number(d.duration_minutes) || 10,
            sections: [{ section_type: 'content', body: d.section_body }] };
          if (d.description.trim()) body.description = d.description.trim();
          if (d.introduction.trim()) body.introduction = d.introduction;
          if (d.summary.trim()) body.summary = d.summary;
          const { data } = await api(`/teacher/class-subjects/${cs}/lessons`, { method: 'POST', body });
          const file = form.elements.file.files[0];
          if (file) {
            const resource = new FormData(); resource.append('title', d.resource_title.trim() || file.name); resource.append('file', file);
            await api(`/teacher/class-subjects/${cs}/lessons/${data.id}/resources`, { method: 'POST', body: resource });
          }
          if (d.publish === 'on') await api(`/teacher/class-subjects/${cs}/lessons/${data.id}/publish`, { method: 'POST' });
          await render();
        })),
      section('Class performance', el('p', { text: `${rep.learners} learners · ${rep.assignments_total} assignments · class average ${rep.class_average ?? '–'}${rep.class_average != null ? '%' : ''} · average completion ${rep.average_completion}%` }),
        ...(rep.rows.length ? rep.rows.map((r) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id} · ${r.completed}/${r.assignments_total} done` }), bar(r.average_percent)), el('b', { text: r.average_percent == null ? '–' : `${r.average_percent}%` }))) : [el('p', { class: 'muted', text: 'No learners are enrolled in this class yet. Learners appear after they link to your school and your administrator places them in the class.' })])));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.status === 404 ? 'You are not assigned to this class.' : e.offline ? 'You are offline.' : e.message })); }
}
if (u) render();
