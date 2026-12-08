import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'super_admin' }); const out = document.getElementById('out');
const when = (t) => new Date(String(t).replace(' ', 'T') + 'Z').toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
let tab = 'audit-logs', page = 1; const f = {};
const TABS = { 'audit-logs': { label: 'Administrative actions', filters: [['action', 'Action contains'], ['actor', 'Actor email'], ['entity', 'Entity type']], cols: ['When', 'Actor', 'Action', 'Item', 'Details'] },
  'access-logs': { label: 'Learner record access', filters: [['action', 'Action contains'], ['learner', 'Learner ID'], ['institution', 'Institution']], cols: ['When', 'Actor', 'Action', 'Learner', 'Institution', 'Details'] } };
const meta = (m) => (m ? JSON.stringify(m) : '');
async function render() {
  const t = TABS[tab]; const p = new URLSearchParams({ page, limit: 25 }); for (const [k] of t.filters) if (f[tab + k]) p.set(k, f[tab + k]);
  const inputs = t.filters.map(([k, l]) => { const i = el('input', { value: f[tab + k] || '', 'aria-label': l, placeholder: l }); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { for (const [kk] of t.filters) f[tab + kk] = i.closest('.filters-row').querySelector(`[data-k=${kk}]`).value.trim(); page = 1; render(); } }); i.dataset.k = k; return el('label', {}, l, i); });
  let body;
  try {
    const { data, meta: m } = await api(`/admin/${tab}?${p}`); const pages = Math.max(1, Math.ceil(m.total / m.limit));
    const prev = el('button', { class: 'btn-soft', type: 'button', text: '‹ Newer', disabled: m.page <= 1 }); prev.addEventListener('click', () => { page--; render(); });
    const next = el('button', { class: 'btn-soft', type: 'button', text: 'Older ›', disabled: m.page >= pages }); next.addEventListener('click', () => { page++; render(); });
    body = [el('p', { class: 'muted', text: `${m.total} entr${m.total === 1 ? 'y' : 'ies'}. Logs are append-only and cannot be edited here. Press Enter in a filter to search.` }),
      el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, ...t.cols.map((h) => el('th', { text: h })))), el('tbody', {}, ...data.map((r) => el('tr', {}, el('td', { text: when(r.created_at) }), el('td', { text: r.actor || 'system' }), el('td', { text: r.action }),
        ...(tab === 'audit-logs' ? [el('td', { text: r.entity_type ? `${r.entity_type}${r.entity_id ? ' #' + r.entity_id : ''}` : '' })] : [el('td', { text: r.learner || '' }), el('td', { text: r.institution || '' })]), el('td', { class: 'meta', title: meta(r.metadata), text: meta(r.metadata) })))))),
      el('div', { class: 'nav-row' }, prev, el('span', { class: 'muted', text: `Page ${m.page} of ${pages}` }), next)];
  } catch (e) { body = [el('div', { class: 'empty', text: e.message })]; }
  const tabs = el('div', { class: 'nav-row' }, ...Object.entries(TABS).map(([k, v]) => { const b = el('button', { class: k === tab ? 'btn-gold' : 'btn-soft', type: 'button', text: v.label }); b.addEventListener('click', () => { tab = k; page = 1; render(); }); return b; }));
  out.replaceChildren(tabs, el('section', { class: 'card stack' }, el('div', { class: 'filters-row' }, ...inputs), ...body));
}
if (u) render();
