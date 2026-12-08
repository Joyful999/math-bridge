import { api } from '../api.js';
import { el, field, selectField, formCard } from '../ui.js';
import { mountShell } from '../shell.js';

const user = await mountShell({ role: 'school_admin', dashboard: true });
const out = document.getElementById('out');
const tag = (s) => el('span', { class: 'tag' + (s === 'pending' ? ' tag--pending' : s === 'rejected' || s === 'suspended' ? ' tag--bad' : ''), text: s });
const section = (title, ...kids) => el('section', { class: 'card' }, el('h2', { class: 'h-light', text: title }), ...kids);
const stat = (v, l) => el('div', { class: 'card stat' }, el('b', { text: String(v) }), el('span', { text: l }));
const empty = (t) => el('p', { class: 'muted', text: t });
const HIGHER = ['university', 'polytechnic', 'college_of_education', 'other_higher'];

async function act(fn) { try { await fn(); await render(); } catch (e) { alert(e.message); } }
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', fn); return b; };

async function pendingView(o) {
  const { data: docs } = await api('/school/documents');
  const f = el('form', { novalidate: true }); const msg = el('p', { class: 'form-msg', role: 'alert', hidden: true });
  f.append(field('Document type', 'doc_type', { value: 'Registration certificate', maxLength: 60 }), el('label', {}, 'File (PDF, PNG or JPEG, up to 5 MB)', el('input', { type: 'file', name: 'file', accept: '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg' })), msg, el('button', { class: 'btn-gold', type: 'submit', text: 'Upload document' }));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); msg.hidden = true;
    if (!f.file.files[0]) { msg.textContent = 'Choose a file first.'; msg.hidden = false; return; }
    try { await api('/school/documents', { method: 'POST', body: new FormData(f) }); await render(); }
    catch (err) { msg.textContent = err.offline ? 'You are offline. Try again when connected.' : err.message; msg.hidden = false; }
  });
  const s = o.institution.status;
  return [el('section', { class: 'card' }, el('h2', { class: 'h-light', text: 'Verification' }), tag(s),
    el('p', { text: s === 'pending' ? 'Your institution is awaiting verification. Upload your supporting documents so MATHBRIDGE can review them. Management tools unlock once you are approved.' : s === 'rejected' ? `Verification was not successful. Reason: ${o.institution.rejection_reason || 'not given'}. Upload corrected documents and contact support.` : 'Your institution is suspended. Contact MATHBRIDGE support.' }),
    el('h3', { text: 'Uploaded documents' }), ...(docs.length ? docs.map((d) => el('div', { class: 'row' }, el('span', { text: d.doc_type }), el('small', { text: `${Math.round(d.size_bytes / 1024)} KB` }))) : [empty('No documents yet.')]),
    s !== 'suspended' ? f : null)];
}

async function approvedView(o) {
  const g = (p) => api(p).then((r) => r.data);
  const [sessions, depts, progs, classes, teachers, invites] = await Promise.all(['/school/sessions', '/school/departments', '/school/programmes', '/school/classes', '/school/teachers', '/school/teacher-invitations'].map(g));
  const subjects = await api('/subjects').then((r) => r.data); const levels = await api('/levels').then((r) => r.data);
  const c = o.counts; const higher = HIGHER.includes(o.institution.type);
  const subjectOpts = [['', 'Choose subject'], ...subjects.map((s) => [s.slug, s.name])];
  const classOpts = [['', 'Choose class'], ...classes.map((x) => [x.id, `${x.name} (${x.session})`])];
  const nums = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v]).filter(([, v]) => v !== '' && v !== undefined));

  return [
    el('div', { class: 'grid grid--stats' }, stat(c.enrolled_learners, 'Enrolled learners'), stat(c.active_teachers, 'Active teachers'), stat(c.classes, 'Classes'), stat(c.pending_linking_requests, 'Pending linking requests'), stat(o.current_session ? o.current_session.name : 'None', 'Current session')),
    el('div', { class: 'two' },
      section('Academic sessions', ...(sessions.length ? sessions.map((s) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: s.name }), el('br'), el('small', { text: `${s.starts_on} to ${s.ends_on}` })), s.is_current ? tag('current') : btn('Make current', () => act(() => api(`/school/sessions/${s.id}/current`, { method: 'POST' }))))) : [empty('Add your first session to create classes.')]),
        formCard('Add session', [field('Name', 'name', { placeholder: '2026/2027', required: true }), el('div', { class: 'row2' }, field('Starts', 'starts_on', { type: 'date' }), field('Ends', 'ends_on', { type: 'date' }))], 'Add session', async (d) => { await api('/school/sessions', { method: 'POST', body: d }); await render(); })),
      section('Departments', ...(depts.length ? depts.map((d) => el('div', { class: 'row' }, el('span', { text: d.name }))) : [empty('No departments yet.')]),
        formCard('Add department', [field('Name', 'name', { required: true })], 'Add department', async (d) => { await api('/school/departments', { method: 'POST', body: d }); await render(); }))),
    higher ? section('Programmes', ...(progs.length ? progs.map((p) => el('div', { class: 'row' }, el('span', { text: p.name }), el('small', { text: p.department || '' }))) : [empty('No programmes yet.')]),
      formCard('Add programme', [field('Name', 'name', { required: true }), selectField('Department', 'department_id', [['', 'None'], ...depts.map((d) => [d.id, d.name])])], 'Add programme', async (d) => { await api('/school/programmes', { method: 'POST', body: nums(d) }); await render(); })) : null,
    section('Classes', ...(classes.length ? classes.map((x) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: x.name }), el('br'), el('small', { text: `${x.session} · ${x.subjects} subject(s) · ${x.learners} learner(s)` })))) : [empty('No classes yet.')]),
      el('div', { class: 'two' },
        formCard('Add class', [field('Class name', 'name', { placeholder: 'JSS 1A', required: true }), selectField('Session', 'academic_session_id', [['', 'Choose session'], ...sessions.map((s) => [s.id, s.name])]),
          selectField('Level (optional)', 'class_code', [['', 'Not set'], ...levels.flatMap((l) => l.classes.map((k) => [k.code, k.name]))]),
          ...(higher ? [selectField('Department', 'department_id', [['', 'None'], ...depts.map((d) => [d.id, d.name])]), selectField('Programme', 'programme_id', [['', 'None'], ...progs.map((p) => [p.id, p.name])])] : [])],
          'Add class', async (d) => { await api('/school/classes', { method: 'POST', body: nums(d) }); await render(); }),
        formCard('Add subject to a class', [selectField('Class', 'class_id', classOpts), selectField('Subject', 'subject_slug', subjectOpts)], 'Add subject', async (d) => { await api(`/school/classes/${d.class_id}/subjects`, { method: 'POST', body: { subject_slug: d.subject_slug } }); await render(); }))),
    section('Teachers', ...(teachers.length ? teachers.map((t) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: `${t.first_name} ${t.last_name}` }), el('br'), el('small', { text: t.email }),
        ...t.assignments.map((a) => el('div', {}, el('small', { text: `${a.class_name} · ${a.subject} ` }), btn('Unassign', () => act(() => api(`/school/teacher-assignments/${a.id}`, { method: 'DELETE' })))))), btn('Remove', () => confirm(`Remove ${t.first_name}?`) && act(() => api(`/school/teachers/${t.membership_id}`, { method: 'DELETE' })), 'btn-sm danger'))) : [empty('No teachers yet. Invite one below.')]),
      ...(invites.length ? [el('h3', { text: 'Pending invitations' }), ...invites.map((i) => el('div', { class: 'row' }, el('span', { class: 'grow', text: `${i.first_name} ${i.last_name} · ${i.email}` }), btn('Revoke', () => act(() => api(`/school/teacher-invitations/${i.id}`, { method: 'DELETE' })))))] : []),
      el('div', { class: 'two' },
        formCard('Invite a teacher', [el('div', { class: 'row2' }, field('First name', 'first_name', { required: true }), field('Last name', 'last_name', { required: true })), field('Email', 'email', { type: 'email', required: true })], 'Send invitation', async (d) => { await api('/school/teachers/invite', { method: 'POST', body: d }); await render(); }),
        formCard('Assign a teacher', [selectField('Teacher', 'membership_id', [['', 'Choose teacher'], ...teachers.map((t) => [t.membership_id, `${t.first_name} ${t.last_name}`])]), selectField('Class', 'class_id', classOpts), selectField('Subject', 'subject_slug', subjectOpts)],
          'Assign', async (d) => { await api('/school/teacher-assignments', { method: 'POST', body: { membership_id: Number(d.membership_id), class_id: Number(d.class_id), subject_slug: d.subject_slug } }); await render(); }))),
  ];
}

async function render() {
  try {
    const { data: o } = await api('/school/overview');
    document.getElementById('title').textContent = o.institution.name;
    out.replaceChildren(el('p', {}, tag(o.institution.status), `  ${o.institution.type.replace(/_/g, ' ')} · ${o.institution.state}`), ...(o.institution.status === 'approved' ? await approvedView(o) : await pendingView(o)).filter(Boolean));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })); }
}
if (user) render();
