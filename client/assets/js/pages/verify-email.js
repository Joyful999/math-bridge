import { api } from '../api.js';
const out = document.getElementById('out'); const token = new URLSearchParams(location.search).get('token');
history.replaceState(null, '', location.pathname); // keep the token out of history
if (!token) out.textContent = 'This link is missing its token. Open the link from your email again.';
else api('/auth/verify-email', { method: 'POST', body: { token } }).then((r) => { out.textContent = r.data.message; }).catch((e) => { out.textContent = e.message; });
