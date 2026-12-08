import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const user = await mountShell({ role: 'learner' });
if (user) {
  const card = document.getElementById('card');
  try {
    const [{ data: p }, { data: levels }] = await Promise.all([api('/learner/profile'), api('/levels')]);
    const classes = (levels.find((l) => l.code === p.level) || { classes: [] }).classes;
    const f = (label, name, val, attrs = {}) => el('label', {}, label, el('input', { name, value: val ?? '', ...attrs }));
    const form = el('form', { novalidate: true },
      el('p', {}, 'Learner ID ', el('span', { class: 'idcard', text: p.platform_id })),
      el('p', { class: 'muted', text: `${p.email} · ${p.level_name}${p.is_minor ? ' · Under 18: a parent or guardian is linked to your account' : ''}` }),
      el('div', { class: 'row2' }, f('First name', 'first_name', p.first_name, { required: true }), f('Last name', 'last_name', p.last_name, { required: true })),
      f('Phone', 'phone', p.phone, { type: 'tel', autocomplete: 'tel' }), f('State', 'state', p.state), f('Country', 'country', p.country),
      el('label', {}, 'Class', el('select', { name: 'class_code' }, el('option', { value: '', text: 'Not set' }), ...classes.map((c) => el('option', { value: c.code, text: c.name, selected: c.code === p.class_code })))),
      f('Interests (comma separated)', 'interests', p.interests.join(', ')), f('Daily goal (minutes)', 'daily_goal_minutes', p.daily_goal_minutes, { type: 'number', min: 5, max: 240 }),
      el('label', {}, 'About you', el('textarea', { name: 'bio', rows: 3, maxLength: 500, value: p.bio || '' })),
      el('p', { class: 'form-msg', role: 'status', hidden: true, id: 'msg' }), el('button', { class: 'btn-gold', type: 'submit', text: 'Save changes' }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); const d = Object.fromEntries(new FormData(form)); const msg = form.querySelector('#msg');
      const body = { first_name: d.first_name, last_name: d.last_name, phone: d.phone || null, state: d.state || null, country: d.country || undefined,
        class_code: d.class_code || null, bio: d.bio || null, interests: d.interests.split(',').map((x) => x.trim()).filter(Boolean), daily_goal_minutes: Number(d.daily_goal_minutes) || undefined };
      try { await api('/learner/profile', { method: 'PATCH', body }); msg.textContent = 'Saved.'; msg.className = 'form-msg ok'; }
      catch (err) { msg.textContent = err.details ? Object.values(err.details)[0] : (err.offline ? 'You are offline. Try again when connected.' : err.message); msg.className = 'form-msg'; }
      msg.hidden = false;
    });
    card.replaceChildren(form);
  } catch (e) { card.replaceChildren(el('div', { class: 'empty', text: e.message })); }
}
