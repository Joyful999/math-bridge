import { api } from '../api.js';
import { el, field, formCard } from '../ui.js';
import { mountShell } from '../shell.js';
import { CONSENTS } from '../consent-text.js';

const u = await mountShell({ role: 'learner' }); const out = document.getElementById('out');
const day = (t) => new Date(String(t).replace(' ', 'T') + 'Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
async function render() {
  try {
    const { data: d } = await api('/learner/guardians');
    if (!d.minor) return out.replaceChildren(el('div', { class: 'card' }, el('p', { text: 'You are 18 or older, so you manage your own account, consents and school connections. No guardian link is needed.' })));
    out.replaceChildren(
      el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: 'Linked parents and guardians' }), ...(d.guardians.length ? d.guardians.map((g) => el('div', { class: 'row' }, el('b', { text: `${g.first_name} ${g.last_name}` }), el('small', { text: g.relationship }))) : [el('p', { class: 'muted', text: 'No guardian has confirmed yet. Until one does, you cannot connect to a school.' })]),
        ...(d.pending_invitations.length ? [el('h3', { text: 'Waiting for a reply' }), ...d.pending_invitations.map((i) => { const b = el('button', { class: 'btn-sm danger', type: 'button', text: 'Cancel' }); b.addEventListener('click', async () => { await api(`/learner/guardians/invitations/${i.id}`, { method: 'DELETE' }); await render(); }); return el('div', { class: 'row' }, el('span', { class: 'grow', text: `${i.guardian_email} (expires ${day(i.expires_at)})` }), b); })] : [])),
      el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: 'What your guardian has allowed' }), ...CONSENTS.map((c) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: c.title })), el('span', { class: 'tag' + (d.consents[c.type] ? '' : ' tag--pending'), text: d.consents[c.type] ? 'Allowed' : 'Not allowed' }))), el('p', { class: 'muted', text: 'Your guardian controls these settings.' })),
      el('section', { class: 'card' }, formCard('Invite a parent or guardian', [field('Their email address', 'email', { type: 'email', required: true })], 'Send invitation', async (x, f) => { await api('/learner/guardians/invite', { method: 'POST', body: { email: x.email } }); await render(); })));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })); }
}
if (u) render();
