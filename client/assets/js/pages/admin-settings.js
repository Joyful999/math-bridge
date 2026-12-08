import { api } from '../api.js';
import { el, field, selectField, formCard } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'super_admin' }); const out = document.getElementById('out');
const section = (t, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: t }), ...k.filter(Boolean));
const LABEL = { linking_code_ttl_minutes: 'Linking code lifetime (minutes)', guardian_consent_policy_version: 'Guardian consent policy version', registration_open: 'New registrations open', minor_age_threshold: 'Age of majority' };
async function render() {
  try {
    const [{ data: st }, { data: roles }] = await Promise.all([api('/admin/settings'), api('/admin/roles')]);
    const save = async (key, value) => { try { await api(`/admin/settings/${key}`, { method: 'PUT', body: { value } }); await render(); } catch (e) { alert(e.details ? Object.values(e.details)[0] : e.message); await render(); } };
    const rows = st.map((s) => {
      const info = el('small', { class: 'muted', text: s.description });
      if (!s.editable) return el('div', { class: 'stack' }, el('b', { text: LABEL[s.key] || s.key }), el('span', { text: `${s.value}  (fixed)` }), info);
      if (typeof s.value === 'boolean') { const cb = el('input', { type: 'checkbox', checked: s.value }); cb.addEventListener('change', () => { if (!cb.checked && !confirm('Pause all new sign-ups?')) { cb.checked = true; return; } save(s.key, cb.checked); }); return el('div', { class: 'stack' }, el('label', { class: 'switch' }, cb, el('b', { text: LABEL[s.key] || s.key })), info); }
      const inp = el('input', { value: s.value, type: typeof s.value === 'number' ? 'number' : 'text', 'aria-label': LABEL[s.key] || s.key }); const b = el('button', { class: 'btn-sm', type: 'button', text: 'Save' }); b.addEventListener('click', () => save(s.key, typeof s.value === 'number' ? Number(inp.value) : inp.value));
      return el('div', { class: 'stack' }, el('b', { text: LABEL[s.key] || s.key }), el('div', { class: 'row' }, inp, b), info);
    });
    out.replaceChildren(section('Platform settings', ...rows, el('p', { class: 'muted', text: 'Every change is recorded in the audit log with the old and new value.' })),
      section('Send an announcement', el('p', { class: 'muted', text: 'Appears in the notification inbox of every active user in the audience, except those who switched announcements off.' }),
        formCard(null, [selectField('Audience', 'audience', [['all', 'Everyone'], ['learner', 'Learners'], ['teacher', 'Teachers'], ['guardian', 'Parents and guardians'], ['school_admin', 'School administrators']]), field('Title', 'title', { required: true, maxLength: 120 }), el('label', {}, 'Message', el('textarea', { name: 'body', rows: 4, maxLength: 1000, required: true }))], 'Send announcement',
          async (d, f) => { if (!confirm('Send this announcement now? It cannot be recalled.')) return; const { data } = await api('/admin/announcements', { method: 'POST', body: d }); f.reset(); alert(`Delivered to ${data.delivered} user(s).`); })),
      section('Roles and permissions (reference)', el('p', { class: 'muted', text: 'Access is decided by role. This table documents what each role can do. It is not an editor, because changing it would not change what the system allows. Staff roles are created through registration and invitation; super administrators are managed on the Users page.' }),
        el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Role', 'Users', 'Can'].map((h) => el('th', { text: h })))), el('tbody', {}, ...roles.map((r) => el('tr', {}, el('td', { text: r.name.replace('_', ' ') }), el('td', { text: String(r.users) }), el('td', { text: r.permissions.map((p) => p.description).join('; ') || 'No documented permissions' }))))))));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.message })); }
}
if (u) render();
