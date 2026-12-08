import { el } from '../ui.js';
import { mountShell } from '../shell.js';
import { getApiBase, setApiBase } from '../api.js';

await mountShell();
const $ = (id) => document.getElementById(id); const out = $('out');
const row = (ok, title, detail) => el('div', { class: 'row' }, el('span', { class: 'tag' + (ok === true ? '' : ok === false ? ' tag--bad' : ' tag--pending'), text: ok === true ? 'OK' : ok === false ? 'Problem' : 'Info' }), el('div', { class: 'grow' }, el('b', { text: title }), detail ? el('div', {}, el('small', { class: 'muted', text: detail })) : null));
const get = async (path) => { const res = await fetch(getApiBase() + path, { credentials: 'include', headers: { 'X-MB-Client': 'web' } }); let json = null; try { json = await res.json(); } catch { /* not JSON */ } return { res, json }; };

async function check() {
  const base = getApiBase(); $('base').value = base === '/api/v1' ? '' : base; const rows = [];
  rows.push(row(null, 'This page is served from', location.origin), row(null, 'API address in use', base === '/api/v1' ? `${location.origin}/api/v1 (same server)` : base));
  let api = null;
  try {
    const { res, json } = await get('/health');
    if (res.status === 200 && json?.success) { api = true; rows.push(row(true, 'Server reachable', 'The MATHBRIDGE API answered.'), row(true, 'Database connected', `Time on server: ${json.data.time}`)); }
    else if (res.status === 503) { api = true; rows.push(row(true, 'Server reachable', 'The MATHBRIDGE API answered.'), row(false, 'Database not reachable', 'Start MySQL (XAMPP Control Panel), check DB_* in server/.env, then run: npm run db:init')); }
    else rows.push(row(false, 'This address is not the MATHBRIDGE API', `It answered with HTTP ${res.status}. The address should end in /api/v1.`));
  } catch { rows.push(row(false, 'Cannot reach the server', location.protocol === 'file:' ? 'Do not open the pages as files. Run "npm run dev" in the server folder and open http://localhost:3000.' : `Is "npm run dev" running? If this page is on a different address from the API, add this page's address (${location.origin}) to CLIENT_ORIGIN in server/.env and restart the server.`)); }
  if (api) {
    try { const { res, json } = await get('/lessons?limit=1'); rows.push(res.ok && json?.success ? row(true, 'Database has the MATHBRIDGE tables', `${json.meta.total} published lesson(s). ${json.meta.total ? '' : 'Run "npm run seed:lessons" to add the starter lessons.'}`) : row(false, 'Tables are missing or the query failed', 'Run: npm run db:init (in the server folder).')); } catch { /* covered above */ }
    try { const { res, json } = await get('/auth/me'); rows.push(res.status === 401 ? row(null, 'Signed in', 'No. Log in from the home page.') : res.ok ? row(true, 'Signed in', `${json.data.first_name} ${json.data.last_name} (${json.data.roles.join(', ')})`) : row(null, 'Signed in', `HTTP ${res.status}`)); } catch { /* ignore */ }
  }
  if ('serviceWorker' in navigator) { const reg = await navigator.serviceWorker.getRegistration(); rows.push(row(reg ? true : null, 'Offline support (service worker)', reg ? `Active for ${reg.scope}` : (location.protocol === 'https:' || location.hostname === 'localhost') ? 'Not registered yet. Reload once.' : 'Needs HTTPS (or localhost).')); }
  else rows.push(row(false, 'Offline support', 'This browser does not support service workers.'));
  out.replaceChildren(el('section', { class: 'card stack' }, ...rows, el('button', { class: 'btn-soft', type: 'button', id: 'again', text: 'Check again' })));
  $('again').addEventListener('click', check);
}
$('f').addEventListener('submit', async (e) => { e.preventDefault(); const m = $('msg'); try { setApiBase($('base').value); m.hidden = true; location.reload(); } catch (err) { m.textContent = err.message; m.className = 'form-msg'; m.hidden = false; } });
$('reset').addEventListener('click', () => { setApiBase(''); location.reload(); });
check();
