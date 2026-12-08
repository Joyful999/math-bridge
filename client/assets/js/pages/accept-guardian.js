import { api } from '../api.js';
import { restoreSession } from '../session.js';
import { el, selectField, formCard } from '../ui.js';
import { mountShell } from '../shell.js';
import { CONSENTS, DRAFT_NOTICE } from '../consent-text.js';

const user = await mountShell();
const out = document.getElementById('out'); const token = new URLSearchParams(location.search).get('token');
const msg = (t, cls = 'form-msg') => out.replaceChildren(el('p', { class: cls, role: 'status', text: t }));
if (!token) msg('This link is missing its token. Open the link from your email again.');
else if (!user) out.replaceChildren(el('section', { class: 'card stack' }, el('p', { text: 'To link to your child you need a MATHBRIDGE parent or guardian account that uses the same email address the invitation was sent to.' }),
  el('p', { text: 'Register with "Parent or guardian", log in, then open the invitation link again.' }), el('a', { class: 'btn-gold', href: '/index.html?login=1', text: 'Log in or register' })));
else if (!user.roles.includes('guardian')) msg('You are logged in with a learner or staff account. Log out, then register or log in as a parent or guardian.');
else try {
  const { data } = await api('/guardian/invitations/lookup', { method: 'POST', body: { token } });
  document.getElementById('h').textContent = `Link to ${data.child_first_name}`;
  const boxes = CONSENTS.map((c) => el('label', { class: 'switch' }, el('input', { type: 'checkbox', name: c.type, checked: !!c.required, disabled: !!c.required }), el('span', {}, el('b', { text: c.title }), el('br'), el('small', { text: c.text }))));
  out.replaceChildren(el('p', { class: 'notice', text: DRAFT_NOTICE }), el('section', { class: 'card stack' }, el('p', { text: `${data.child_first_name} registered on MATHBRIDGE and listed you as their parent or guardian. Review the consents below. You can change any of them later.` }),
    formCard(null, [selectField('Your relationship', 'relationship', [['mother', 'Mother'], ['father', 'Father'], ['guardian', 'Legal guardian'], ['other', 'Other']]), ...boxes], 'Confirm and link', async (d, f) => {
      const consents = Object.fromEntries(CONSENTS.map((c) => [c.type, c.required ? true : f.elements[c.type].checked]));
      await api('/guardian/invitations/accept', { method: 'POST', body: { token, relationship: d.relationship, consents } });
      out.replaceChildren(el('p', { class: 'form-msg ok', text: `You are now linked to ${data.child_first_name}.` }), el('a', { class: 'btn-gold', href: '/guardian/dashboard.html', text: 'Go to my children' }));
    })));
} catch (e) { msg(e.message); }
