import { api } from '../api.js';
const token = new URLSearchParams(location.search).get('token'); history.replaceState(null, '', location.pathname);
const f = document.getElementById('f'), msg = document.getElementById('msg');
const say = (t, ok) => { msg.textContent = t; msg.className = 'form-msg' + (ok ? ' ok' : ''); msg.hidden = false; };
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!token) return say('This link is missing its token. Open the link from your email again.');
  try { const r = await api('/auth/reset-password', { method: 'POST', body: { token, password: f.password.value } }); say(r.data.message + ' Redirecting…', true); setTimeout(() => location.replace('index.html?login=1'), 1500); }
  catch (err) { say(err.details ? Object.values(err.details)[0] : err.message); }
});
