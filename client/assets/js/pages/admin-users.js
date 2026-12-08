import { api } from '../api.js';
import { el, field, formCard, selectField } from '../ui.js';
import { mountShell } from '../shell.js';

const me = await mountShell({ role: 'super_admin' }); const out = document.getElementById('out');
const day = (t) => t ? new Date(String(t).replace(' ', 'T') + 'Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'never';
const tag = (s) => el('span', { class: 'tag' + (s === 'suspended' ? ' tag--bad' : s === 'pending' ? ' tag--pending' : ''), text: s });
const state = { q: '', role: '', status: '', page: 1 }; const detail = el('section', { class: 'card stack' }, el('p', { class: 'muted', text: 'Select a user to see details.' })); const table = el('section', { class: 'card' });
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', async () => { try { await fn(); } catch (e) { alert(e.message); } }); return b; };
const createRole = selectField('Account type', 'role', [['learner', 'Learner'], ['guardian', 'Parent / guardian'], ['teacher', 'Teacher'], ['school_admin', 'School administrator']]);
const createForm = el('div', { class: 'card stack' });
let createRenderId = 0;
async function renderCreateForm() {
  const renderId = ++createRenderId; const role = createRole.value;
  const isLearner = role === 'learner';
  const isStaff = ['teacher', 'school_admin'].includes(role);
  const fields = [field('First name', 'first_name', { required: true, maxLength: 80 }), field('Last name', 'last_name', { required: true, maxLength: 80 }),
    field('Email', 'email', { type: 'email', required: true, maxLength: 190 })];
  if (isLearner) fields.push(
    field('Date of birth', 'date_of_birth', { type: 'date', required: true }),
    selectField('Education level', 'level', [['primary', 'Primary'], ['secondary', 'Secondary'], ['tertiary', 'Tertiary']]),
    field('Class code (optional)', 'class_code', { maxLength: 20 }),
    field('Parent / guardian email (required under 18)', 'guardian_email', { type: 'email', maxLength: 190 }),
    field('Country', 'country', { value: 'Nigeria', maxLength: 80 }), field('State', 'state', { maxLength: 80 }),
  );
  else {
    fields.push(field('Phone (optional)', 'phone', { type: 'tel', maxLength: 30 }));
    if (isStaff) {
      try {
        const { data } = await api('/admin/institutions?status=approved');
        if (renderId !== createRenderId) return;
        if (!data.length) {
          createForm.replaceChildren(el('div', { class: 'row' }, el('h2', { class: 'h-light', text: 'Create account' }), createRole),
            el('p', { class: 'muted', text: 'Approve an institution before creating staff accounts.' }));
          return;
        }
        fields.push(selectField('Approved institution', 'institution_id', data.map((i) => [String(i.id), i.name]), { required: true }));
      } catch (e) {
        if (renderId === createRenderId) createForm.replaceChildren(el('div', { class: 'row' }, el('h2', { class: 'h-light', text: 'Create account' }), createRole), el('p', { class: 'empty', text: e.message }));
        return;
      }
    }
  }
  createForm.replaceChildren(el('div', { class: 'row' }, el('h2', { class: 'h-light', text: 'Create account' }), createRole), formCard('', fields, 'Create and send welcome email', async (values) => {
    const { data } = await api('/admin/users', { method: 'POST', body: { ...values, role } });
    await load(); await show(data.id); alert('Account created. A welcome email and password-recovery link have been sent.');
  }), el('small', { class: 'muted', text: 'Staff accounts are created only for approved institutions. New users receive a welcome email and a secure link to set their password. Super administrator access must be granted separately.' }));
}
createRole.addEventListener('change', renderCreateForm);
renderCreateForm();

async function show(id) {
  const { data: d } = await api('/admin/users/' + id); const isAdmin = d.roles.includes('super_admin'); const self = d.public_id === me.id;
  const editable = d.status !== 'deleted';
  detail.replaceChildren(el('h2', { class: 'h-light', text: `${d.first_name} ${d.last_name}` }), el('p', {}, tag(d.status), `  ${d.roles.join(', ') || 'no role'}`),
    el('p', { text: d.email }), el('small', { class: 'muted', text: `Joined ${day(d.created_at)} · last sign-in ${day(d.last_login_at)} · ${d.active_sessions} active session(s)${d.platform_id ? ' · learner ID ' + d.platform_id : ''}` }),
    ...d.memberships.map((m) => el('p', { text: `${m.member_role} at ${m.institution} (${m.status})` })),
    editable ? formCard('Edit basic profile', [
      field('First name', 'first_name', { required: true, maxLength: 80, value: d.first_name }),
      field('Last name', 'last_name', { required: true, maxLength: 80, value: d.last_name }),
      field('Phone', 'phone', { maxLength: 30, value: d.phone || '' }),
      field('Country', 'country', { maxLength: 80, value: d.country || '' }),
      field('State', 'state', { maxLength: 80, value: d.state || '' }),
    ], 'Save profile', async (values) => { await api(`/admin/users/${id}/profile`, { method: 'PUT', body: values }); await refresh(id); }) : null,
    d.status === 'suspended' ? btn('Reactivate account', async () => { await api(`/admin/users/${id}/reactivate`, { method: 'POST' }); await refresh(id); }, 'btn-gold')
      : !editable ? el('small', { class: 'muted', text: 'This account has been deactivated.' })
        : self ? el('small', { class: 'muted', text: 'This is you.' }) : formCard('Suspend this account', [field('Reason (kept in the audit log)', 'reason', { required: true, maxLength: 500 })], 'Suspend and sign out everywhere', async (f) => { if (confirm('Suspend this user? They are signed out immediately.')) { await api(`/admin/users/${id}/suspend`, { method: 'POST', body: { reason: f.reason } }); await refresh(id); } }),
    editable && ['active', 'pending'].includes(d.status) ? btn('Send password recovery link', async () => { await api(`/admin/users/${id}/password-reset`, { method: 'POST' }); alert('Password recovery link sent.'); }, 'btn-soft') : null,
    editable && !self ? formCard('Deactivate account', [field('Reason (kept in the audit log)', 'reason', { required: true, maxLength: 500 })], 'Deactivate and sign out everywhere', async (f) => { if (confirm('Deactivate this account? Access will be disabled, but academic and audit records will be retained.')) { await api(`/admin/users/${id}`, { method: 'DELETE', body: { reason: f.reason } }); await load(); await show(id); } }) : null,
    el('h3', { text: 'Super administrator access' }),
    isAdmin ? (self ? el('small', { class: 'muted', text: 'You cannot remove your own access.' }) : btn('Remove super administrator access', async () => { if (confirm('Remove super administrator access?')) { await api(`/admin/users/${id}/super-admin`, { method: 'DELETE' }); await refresh(id); } }, 'btn-sm danger'))
      : d.status === 'active' ? btn('Make super administrator', async () => { if (confirm(`Give ${d.email} full control of the platform?`)) { await api(`/admin/users/${id}/super-admin`, { method: 'POST' }); await refresh(id); } }, 'btn-sm danger') : el('small', { class: 'muted', text: 'Only active accounts can be promoted.' }));
  if (d.recent_activity.length) detail.append(el('h3', { text: 'Recent account activity' }), ...d.recent_activity.map((a) => el('p', { class: 'muted', text: `${a.action} · ${day(a.created_at)}` })));
}
const refresh = async (id) => { await load(); await show(id); };
async function load() {
  const p = new URLSearchParams({ page: state.page, limit: 15 }); for (const k of ['q', 'role', 'status']) if (state[k]) p.set(k, state[k]);
  try {
    const { data, meta } = await api('/admin/users?' + p);
    const pages = Math.max(1, Math.ceil(meta.total / meta.limit));
    table.replaceChildren(el('p', { class: 'muted', text: `${meta.total} user(s)` }), el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Name', 'Email', 'Roles', 'Status', 'Joined', ''].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...data.map((u) => el('tr', {}, el('td', { text: `${u.first_name} ${u.last_name}` }), el('td', { text: u.email }), el('td', { text: u.roles.join(', ') }), el('td', {}, tag(u.status)), el('td', { text: day(u.created_at) }), el('td', {}, btn('Open', () => show(u.id)))))))),
      el('div', { class: 'nav-row' }, btn('‹ Previous', async () => { state.page--; await load(); }, 'btn-soft'), el('span', { class: 'muted', text: `Page ${meta.page} of ${pages}` }), btn('Next ›', async () => { state.page++; await load(); }, 'btn-soft')));
    table.querySelectorAll('.nav-row button')[0].disabled = meta.page <= 1; table.querySelectorAll('.nav-row button')[1].disabled = meta.page >= pages;
  } catch (e) { table.replaceChildren(el('div', { class: 'empty', text: e.message })); }
}
const roleSel = el('select', { name: 'role' }, el('option', { value: '', text: 'Any role' }), ...['learner', 'teacher', 'school_admin', 'guardian', 'super_admin'].map((r) => el('option', { value: r, text: r.replace('_', ' ') })));
const statusSel = el('select', { name: 'status' }, el('option', { value: '', text: 'Any status' }), ...['active', 'pending', 'suspended'].map((r) => el('option', { value: r, text: r })));
const q = el('input', { type: 'search', placeholder: 'Name or email', 'aria-label': 'Search users' });
const go = () => { state.q = q.value.trim(); state.role = roleSel.value; state.status = statusSel.value; state.page = 1; load(); };
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); roleSel.addEventListener('change', go); statusSel.addEventListener('change', go);
out.replaceChildren(createForm, el('div', { class: 'filters-row' }, el('label', {}, 'Search', q), el('label', {}, 'Role', roleSel), el('label', {}, 'Status', statusSel), btn('Search', go, 'btn-gold')), el('div', { class: 'two' }, table, detail));
if (me) load();
