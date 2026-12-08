import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'guardian', dashboard: true }); const out = document.getElementById('out');
if (u) try {
  const { data } = await api('/guardian/children');
  if (!data.length) out.replaceChildren(el('div', { class: 'empty', text: 'No children linked yet. When your child lists your email at sign-up, you will receive an invitation link to approve.' }));
  else out.replaceChildren(...data.map((c) => el('section', { class: 'card row' }, el('div', { class: 'grow' }, el('b', { text: `${c.first_name} ${c.last_name}` }), el('br'), el('small', { text: `${c.level_name || ''}${c.class_name ? ' · ' + c.class_name : ''} · ${c.platform_id} · ${c.relationship}` }),
    el('br'), el('small', { text: `Consents: ${['account', 'school_link', 'data_sharing', 'transfer'].filter((t) => c.consents[t]).map((t) => t.replace('_', ' ')).join(', ') || 'none'}` })), el('a', { class: 'btn-gold', href: `/guardian/child.html?id=${c.learner_id}`, text: 'Open' }))));
} catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })); }
