import { api } from '../api.js'; import { restoreSession } from '../session.js'; import { el, field, formCard } from '../ui.js';
const token = new URLSearchParams(location.search).get('token'); history.replaceState(null, '', location.pathname);
const card = document.getElementById('card'); await restoreSession();
if (!token) card.append(el('p', { text: 'This link is missing its token. Open the link from your email again.' }));
else card.append(el('p', { class: 'lead', text: 'If you already have a MATHBRIDGE account with this email, log in first, then reopen this link. Otherwise choose a password to create your account.' }),
  formCard(null, [field('Password (8+ characters, letters and numbers)', 'password', { type: 'password', autocomplete: 'new-password' })], 'Accept invitation', async (d) => {
    try { const { data } = await api('/invitations/accept', { method: 'POST', body: { token, ...(d.password ? { password: d.password } : {}) } });
      card.replaceChildren(el('p', { class: 'form-msg ok', text: `You have joined ${data.institution}.` }), el('a', { class: 'btn-gold', href: '/index.html?login=1', text: 'Log in' })); }
    catch (e) { if (e.code === 'LOGIN_REQUIRED') { e.message = e.message + ' (Use the Login button on the home page.)'; } throw e; }
  }));
