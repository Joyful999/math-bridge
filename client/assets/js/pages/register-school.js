import { api } from '../api.js'; import { el, field, selectField, formCard } from '../ui.js'; import { mountShell } from '../shell.js';
await mountShell();
const T = [['', 'Choose type'], ['primary_school', 'Primary school'], ['secondary_school', 'Secondary school'], ['university', 'University'], ['polytechnic', 'Polytechnic'], ['college_of_education', 'College of education'], ['other_higher', 'Other higher institution']];
const card = document.getElementById('card');
card.append(formCard(null, [
  field('Official institution name', 'name', { required: true }), selectField('Institution type', 'type', T), field('Institution email', 'email', { type: 'email', required: true }),
  field('Contact number', 'phone', { type: 'tel' }), el('div', { class: 'row2' }, field('State', 'state', { required: true }), field('Local government area', 'lga')),
  field('Address', 'address'), field('Website (optional)', 'website', { type: 'url', placeholder: 'https://' }),
  el('h3', { text: 'Administrator' }), el('div', { class: 'row2' }, field('First name', 'first_name', { required: true }), field('Last name', 'last_name', { required: true })),
  field('Administrator email', 'admin_email', { type: 'email', required: true }), field('Password (8+ characters, letters and numbers)', 'password', { type: 'password', autocomplete: 'new-password', required: true }),
], 'Register institution', async (d) => {
  const b = { name: d.name, type: d.type, email: d.email, state: d.state, phone: d.phone || undefined, lga: d.lga || undefined, address: d.address || undefined, website: d.website || undefined,
    admin: { first_name: d.first_name, last_name: d.last_name, email: d.admin_email, password: d.password } };
  if (!b.type) throw Object.assign(new Error('Choose your institution type.'));
  const { data } = await api('/institutions/register', { method: 'POST', body: b });
  card.replaceChildren(el('p', { class: 'form-msg ok', role: 'status', text: data.message }));
}));
