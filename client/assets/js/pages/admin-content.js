import { api } from '../api.js';
import { el, field, selectField } from '../ui.js';
import { mountShell } from '../shell.js';
import { quizBuilder } from '../quiz-builder.js';

const u = await mountShell({ role: 'super_admin' }); const out = document.getElementById('out');
const tag = (s) => el('span', { class: 'tag' + (s === 'draft' ? ' tag--pending' : s === 'unpublished' || s === 'archived' ? ' tag--bad' : ''), text: s });
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', async () => { b.disabled = true; try { await fn(); } catch (e) { alert(e.details ? Object.values(e.details)[0] : e.message); } b.disabled = false; }); return b; };
const listBox = el('section', { class: 'card stack' }); const editor = el('div', { class: 'stack' });
const TYPES = [['content', 'Content'], ['example', 'Example'], ['explanation', 'Explanation'], ['practice', 'Practice'], ['diagram', 'Diagram']];

async function loadList() {
  const { data } = await api('/admin/lessons');
  listBox.replaceChildren(el('div', { class: 'row' }, el('h2', { class: 'h-light', text: 'Lessons' }), btn('New lesson', () => edit(null), 'btn-gold')),
    ...(data.length ? data.map((l) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: l.title }), el('br'), el('small', { text: `${l.subject} · ${l.level} · v${l.version}` })), tag(l.status), btn('Edit', () => edit(l.id)))) : [el('p', { class: 'muted', text: 'No lessons yet.' })]));
}

async function edit(id) {
  const [{ data: subs }, { data: levels }] = await Promise.all([api('/admin/subjects'), api('/levels')]);
  const L = id ? (await api('/admin/lessons/' + id)).data : { title: '', subject_slug: 'mathematics', level: 'secondary', class_code: '', topic: '', description: '', objectives: [], introduction: '', summary: '', duration_minutes: 10, sections: [{ section_type: 'content', title: '', body: '' }], quizzes: [], status: 'draft', version: 0 };
  const secBox = el('div', { class: 'stack' });
  const addSection = (s) => {
    const body = el('textarea', { name: 'sbody', rows: 6, maxLength: 20000, value: s.body || '' });
    const row = el('fieldset', { class: 'q' }, el('legend', { text: 'Section' }), selectField('Type', 'stype', TYPES), field('Title (optional)', 'stitle', { value: s.title || '', maxLength: 190 }), el('label', {}, 'Text (blank line = new paragraph; start lines with "- " for bullets)', body));
    row.querySelector('[name=stype]').value = s.section_type || 'content';
    const bar = el('div', { class: 'nav-row' }, btn('Move up', () => { if (row.previousElementSibling) secBox.insertBefore(row, row.previousElementSibling); }), btn('Move down', () => { if (row.nextElementSibling) secBox.insertBefore(row.nextElementSibling, row); }), btn('Remove', () => { if (secBox.children.length > 1) row.remove(); }, 'btn-sm danger'));
    row.append(bar); secBox.append(row);
  };
  L.sections.forEach(addSection);
  const f = el('form', { novalidate: true, class: 'stack' }); const msg = el('p', { class: 'form-msg', role: 'alert', hidden: true });
  const fl = (label, name, val, attrs = {}) => field(label, name, { value: val ?? '', ...attrs });
  const area = (label, name, val, rows = 3) => el('label', {}, label, el('textarea', { name, rows, value: val || '' }));
  f.append(fl('Title', 'title', L.title, { required: true, maxLength: 190 }),
    el('div', { class: 'row2' }, selectField('Subject', 'subject_slug', subs.filter((s) => s.is_active || s.slug === L.subject_slug).map((s) => [s.slug, s.name])), selectField('Level', 'level', levels.map((l) => [l.code, l.name]))),
    selectField('Class (optional)', 'class_code', [['', 'Any class'], ...levels.flatMap((l) => l.classes.map((c) => [c.code, `${l.name}: ${c.name}`]))]), el('div', { class: 'row2' }, fl('Topic', 'topic', L.topic, { required: true, maxLength: 120 }), fl('Duration (minutes)', 'duration_minutes', L.duration_minutes, { type: 'number', min: 1, max: 240 })),
    fl('Short description', 'description', L.description, { maxLength: 500 }), area('Learning objectives (one per line)', 'objectives', L.objectives.join('\n')), area('Introduction', 'introduction', L.introduction, 4), el('h3', { text: 'Sections' }), secBox,
    btn('Add a section', () => addSection({}), 'btn-soft'), area('Summary', 'summary', L.summary, 3), msg, el('button', { class: 'btn-gold', type: 'submit', text: id ? 'Save changes' : 'Create lesson' }));
  f.querySelector('[name=subject_slug]').value = L.subject_slug; f.querySelector('[name=level]').value = L.level; f.querySelector('[name=class_code]').value = L.class_code || '';
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); msg.hidden = true; const d = Object.fromEntries(new FormData(f));
    const body = { title: d.title, subject_slug: d.subject_slug, level: d.level, topic: d.topic, duration_minutes: Number(d.duration_minutes) || 10, objectives: d.objectives.split('\n').map((x) => x.trim()).filter(Boolean),
      sections: [...secBox.children].map((r) => ({ section_type: r.querySelector('[name=stype]').value, ...(r.querySelector('[name=stitle]').value.trim() ? { title: r.querySelector('[name=stitle]').value.trim() } : {}), body: r.querySelector('[name=sbody]').value.trim() })).filter((s) => s.body) };
    if (d.class_code) body.class_code = d.class_code; if (d.description.trim()) body.description = d.description.trim(); if (d.introduction.trim()) body.introduction = d.introduction; if (d.summary.trim()) body.summary = d.summary;
    try { const { data } = id ? await api('/admin/lessons/' + id, { method: 'PUT', body }) : await api('/admin/lessons', { method: 'POST', body }); await loadList(); await edit(data.id); }
    catch (err) { msg.textContent = err.details ? Object.entries(err.details).map(([k, v]) => `${k}: ${v}`).join('; ') : err.message; msg.hidden = false; }
  });
  const parts = [el('section', { class: 'card stack' }, el('div', { class: 'row' }, el('h2', { class: 'h-light', text: id ? `Edit: ${L.title}` : 'New lesson' }), id ? tag(L.status) : null),
    id ? el('p', { class: L.status === 'published' ? 'notice' : 'muted', text: L.status === 'published' ? 'This lesson is live. Saving changes updates it for learners immediately, and downloaded copies refresh the next time they are online.' : `Version ${L.version}. Learners cannot see it until it is published.` }) : null,
    id ? el('div', { class: 'nav-row' }, L.status === 'published' ? btn('Unpublish', async () => { await api(`/admin/lessons/${id}/unpublish`, { method: 'POST' }); await loadList(); await edit(id); }, 'btn-sm danger') : btn('Publish', async () => { await api(`/admin/lessons/${id}/publish`, { method: 'POST' }); await loadList(); await edit(id); }, 'btn-gold')) : null, f)];
  if (id) {
    const preview = el('div', { class: 'stack' });
    parts.push(el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: 'Quizzes for this lesson' }), el('p', { class: 'muted', text: 'Quizzes cannot be edited once learners may have taken them, so grading history stays accurate. To change one, add a new quiz and archive the old one.' }),
      ...(L.quizzes.length ? L.quizzes.map((q) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: q.title }), el('br'), el('small', { text: `${q.quiz_type} · ${q.questions} question(s) · ${q.attempts} attempt(s)` })), tag(q.status),
        btn('View answers', async () => { const { data } = await api('/admin/quizzes/' + q.id); preview.replaceChildren(el('h3', { text: data.title }), ...data.questions.map((x, i) => el('div', { class: 'rev good' }, el('p', {}, el('b', { text: `${i + 1}. ${x.prompt}` })), el('p', { text: x.question_type === 'short_answer' ? `Accepted: ${x.accepted_answers.join(', ')}` : x.options.map((o) => (o.is_correct ? '✓ ' : '· ') + o.option_text).join('  ') }), x.explanation ? el('p', { text: x.explanation }) : null))); }),
        q.status === 'draft' ? btn('Publish', async () => { await api(`/admin/quizzes/${q.id}/publish`, { method: 'POST' }); await edit(id); }) : null, q.status !== 'archived' ? btn('Archive', async () => { if (confirm('Archive this quiz? Learners will no longer see it.')) { await api(`/admin/quizzes/${q.id}/archive`, { method: 'POST' }); await edit(id); } }, 'btn-sm danger') : null)) : [el('p', { class: 'muted', text: 'No quizzes yet.' })]),
      preview, quizBuilder({ title: 'Add a quiz', onDone: () => edit(id), onSubmit: async (body, publish) => { const { data } = await api('/admin/quizzes', { method: 'POST', body: { ...body, lesson_id: id } }); if (publish) await api(`/admin/quizzes/${data.id}/publish`, { method: 'POST' }); } })));
  }
  editor.replaceChildren(...parts.filter(Boolean)); editor.scrollIntoView({ behavior: 'smooth' });
}
out.replaceChildren(el('div', { class: 'two' }, listBox, editor));
if (u) loadList().catch((e) => listBox.replaceChildren(el('div', { class: 'empty', text: e.message })));
