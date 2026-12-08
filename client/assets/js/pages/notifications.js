import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell(); const out = document.getElementById('out');
const when = (t) => new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
async function render() {
  try {
    const [{ data: list }, { data: prefs }] = await Promise.all([api('/notifications'), api('/notifications/preferences')]);
    const all = el('button', { class: 'btn-soft', type: 'button', text: 'Mark all as read' }); all.addEventListener('click', async () => { await api('/notifications/read-all', { method: 'POST' }); await render(); });
    out.replaceChildren(el('section', { class: 'card stack' }, el('div', { class: 'row' }, el('h2', { class: 'h-light', text: 'Inbox' }), list.some((n) => !n.read_at) ? all : null),
      ...(list.length ? list.map((n) => { const row = el('div', { class: 'row' + (n.read_at ? '' : ' unread') }, el('div', { class: 'grow' }, el('b', { text: n.title }), n.body ? el('p', { text: n.body }) : null, el('small', { text: when(n.created_at) })), n.read_at ? null : el('button', { class: 'btn-sm', type: 'button', text: 'Mark read' }));
        row.querySelector('button')?.addEventListener('click', async () => { await api(`/notifications/${n.id}/read`, { method: 'POST' }); await render(); }); return row; }) : [el('p', { class: 'muted', text: 'Nothing yet.' })])),
      el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: 'Your data' }), el('p', { class: 'muted', text: 'Download a copy of the personal information MATHBRIDGE holds about you (a JSON file).' }),
        (() => { const b = el('button', { class: 'btn-soft', type: 'button', text: 'Download my data' }); b.addEventListener('click', async () => { b.disabled = true; try { const { data } = await api('/me/export'); const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); const a = Object.assign(document.createElement('a'), { href: url, download: 'my-mathbridge-data.json' }); a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); } catch (e) { alert(e.offline ? 'You are offline.' : e.message); } b.disabled = false; }); return b; })()),
      el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: 'What you get notified about' }), ...prefs.map((p) => { const cb = el('input', { type: 'checkbox', checked: p.in_app, disabled: p.required });
        cb.addEventListener('change', async () => { try { await api('/notifications/preferences', { method: 'PUT', body: { preferences: [{ type: p.type, in_app: cb.checked }] } }); } catch (e) { alert(e.message); await render(); } });
        return el('label', { class: 'switch' }, cb, el('span', { text: p.label + (p.required ? ' (always on)' : '') })); })));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })); }
}
if (u) render();
