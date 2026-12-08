// School connections UI shared by the learner page and the guardian's child page.
// `base` is '/learner/identity' or `/guardian/children/:id/identity`; the server decides what each actor may do.
import { api } from './api.js';
import { el } from './ui.js';

const SCOPE = { progress: 'Learning progress summary', assessment_results: 'Quiz results', lesson_history: 'Completed lessons', transfer_summary: 'Summary for a new school' };
const day = (t) => t ? new Date(String(t).replace(' ', 'T') + 'Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const time = (t) => new Date(String(t).replace(' ', 'T') + 'Z').toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
const section = (title, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: title }), ...k.filter(Boolean));
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', async () => { b.disabled = true; try { await fn(); } catch (e) { alert(e.message); } finally { b.disabled = false; } }); return b; };
const scopeBoxes = (checked = ['progress', 'assessment_results']) => { const w = el('div', { class: 'stack' }); for (const [k, t] of Object.entries(SCOPE)) w.append(el('label', { class: 'switch' }, el('input', { type: 'checkbox', name: k, checked: checked.includes(k) }), t)); return w; };
const picked = (w) => [...w.querySelectorAll('input:checked')].map((i) => i.name);

export async function renderConnections(root, base, { actor }) {
  const rerender = () => renderConnections(root, base, { actor });
  const post = (p, body) => api(base + p, { method: 'POST', body: body || {} });
  const { data: d } = await api(base + '/connections');
  const mustBeGuardian = d.minor && actor !== 'guardian'; const parts = [];

  if (d.minor) parts.push(el('p', { class: 'notice', text: actor === 'guardian' ? 'This child is under 18: you approve school connections, transfers and extra sharing.' : 'You are under 18, so a parent or guardian approves school connections for you. You can still decline a request or leave a school.' }));

  const codeBox = el('div', { class: 'stack' });
  if (d.active_code) codeBox.append(el('p', { text: `A code is active until ${time(d.active_code.expires_at)}. For safety it is only shown when you create it.` }));
  codeBox.append(el('div', { class: 'nav-row' }, btn('Generate a new code', async () => { const { data: c } = await post('/linking-codes'); codeBox.replaceChildren(el('p', { class: 'lead', text: 'Give this code to your school. It works once and expires at ' + time(c.expires_at) + '.' }), el('div', { class: 'score idcard', text: c.code }), btn('Cancel this code', async () => { await api(base + '/linking-codes', { method: 'DELETE' }); await rerender(); }, 'btn-sm danger')); }, 'btn-gold'),
    d.active_code ? btn('Cancel active code', async () => { await api(base + '/linking-codes', { method: 'DELETE' }); await rerender(); }, 'btn-sm danger') : null));
  parts.push(section('Connect to a school', el('p', { class: 'muted', text: 'The school enters your code and sends a request. Nothing is shared until it is approved.' }), codeBox));

  if (d.pending_requests.length) parts.push(section('Requests waiting for a decision', ...d.pending_requests.map((r) => { const w = scopeBoxes();
    return el('div', { class: 'card stack' }, el('b', { text: `${r.institution} (${r.type.replace(/_/g, ' ')})` }), el('small', { text: `Requested ${day(r.created_at)}. A connection always shares name, learner ID and class. Choose what else:` }), w,
      el('div', { class: 'nav-row' }, mustBeGuardian ? null : btn('Approve', async () => { await post(`/linking-requests/${r.id}/approve`, { scopes: picked(w) }); await rerender(); }, 'btn-gold'), btn('Decline', async () => { await post(`/linking-requests/${r.id}/reject`); await rerender(); }, 'btn-sm danger')), mustBeGuardian ? el('small', { text: 'Waiting for your parent or guardian to approve.' }) : null); })));

  const rows = d.connections.map((c) => {
    const left = c.status === 'ended';
    const toggles = left ? [el('small', { text: `Ended ${day(c.ended_at)}${c.end_reason === 'school_removed' ? ' by the school' : ''}. The school keeps only records from ${day(c.started_at)} to ${day(c.ended_at)}.` })]
      : Object.entries(SCOPE).filter(([k]) => k !== 'transfer_summary' || true).map(([k, t]) => { const cb = el('input', { type: 'checkbox', checked: c.shared.includes(k) });
        cb.addEventListener('change', async () => { try { await post(`/connections/${c.id}/permissions`, { scope: k, enabled: cb.checked }); } catch (e) { alert(e.message); await rerender(); } }); return el('label', { class: 'switch' }, cb, t); });
    const tf = left && ['departure', 'school_removed'].includes(c.end_reason) ? (() => { const w = scopeBoxes(['transfer_summary', 'progress']); const out = el('div', { class: 'stack' });
      return el('details', {}, el('summary', { text: 'Move to a new school' }), el('div', { class: 'stack' }, el('p', { class: 'muted', text: 'Create a one-time transfer code for your new school. They only receive what you tick, and never your old school\'s classroom activity.' }), w,
        btn('Create transfer code', async () => { const { data: t } = await post('/transfers', { from_relationship_id: c.id, scopes: picked(w) }); out.replaceChildren(el('p', { text: 'Give this code to the new school (valid until ' + time(t.expires_at) + '):' }), el('div', { class: 'score idcard', text: t.code })); }, 'btn-gold'), out)); })() : null;
    return el('div', { class: 'card stack' }, el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: c.institution }), el('br'), el('small', { text: `${c.type.replace(/_/g, ' ')}${c.class_name ? ' · ' + c.class_name : ''} · since ${day(c.started_at)}` })), el('span', { class: 'tag' + (left ? ' tag--pending' : ''), text: left ? 'ended' : 'connected' })),
      ...toggles, left ? null : el('small', { text: 'Name, learner ID and class are always shared while connected.' }), left ? null : btn('Leave this school', async () => { if (confirm(`Disconnect from ${c.institution}? They will stop seeing new information.`)) { await post(`/connections/${c.id}/leave`); await rerender(); } }, 'btn-sm danger'), tf);
  });
  parts.push(section('My schools', ...(rows.length ? rows : [el('p', { class: 'muted', text: 'Not connected to any school.' })])));

  if (d.transfers.length) parts.push(section('Transfers in progress', ...d.transfers.map((t) => el('div', { class: 'card stack' }, el('b', { text: t.status === 'awaiting_school' ? 'Waiting for the new school to enter your code' : `${t.to_institution} wants to receive your transfer` }), el('small', { text: `Will share: profile${t.scopes.length ? ', ' + t.scopes.map((s) => SCOPE[s]).join(', ') : ''}` }),
    el('div', { class: 'nav-row' }, t.status === 'pending_approval' && !mustBeGuardian ? btn('Approve transfer', async () => { await post(`/transfers/${t.id}/approve`); await rerender(); }, 'btn-gold') : null, t.status === 'pending_approval' ? btn('Decline', async () => { await post(`/transfers/${t.id}/reject`); await rerender(); }, 'btn-sm danger') : null, btn('Cancel', async () => { await api(`${base}/transfers/${t.id}`, { method: 'DELETE' }); await rerender(); }, 'btn-sm danger'))))));

  const { data: log } = await api(base + '/access-log');
  parts.push(section('Who accessed records', ...(log.length ? log.slice(0, 30).map((x) => el('div', { class: 'row' }, el('span', { class: 'grow', text: `${x.action.replace(/[._]/g, ' ')}${x.institution ? ' · ' + x.institution : ''}` }), el('small', { text: day(x.created_at) }))) : [el('p', { class: 'muted', text: 'No activity yet.' })])));
  root.replaceChildren(...parts);
}
