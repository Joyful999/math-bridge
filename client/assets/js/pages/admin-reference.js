import { api } from '../api.js';
import { el, field, selectField, formCard } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'super_admin' }); const out = document.getElementById('out');
const section = (t, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: t }), ...k.filter(Boolean));
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', async () => { try { await fn(); } catch (e) { alert(e.details ? Object.values(e.details)[0] : e.message); } }); return b; };
const tag = (t, bad) => el('span', { class: 'tag' + (bad ? ' tag--pending' : ''), text: t });
async function render() {
  try {
    const [{ data: subs }, { data: cats }, { data: lv }] = await Promise.all([api('/admin/subjects'), api('/admin/categories'), api('/admin/levels')]);
    out.replaceChildren(
      section('Subjects', el('p', { class: 'muted', text: 'Subjects cannot be deleted once lessons use them. Switch one off to hide it from new lessons and the public list.' }),
        ...subs.map((s) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: s.name }), el('small', { text: `  ${s.lessons} lesson(s)` })), s.is_active ? tag('active') : tag('hidden', true),
          btn('Rename', async () => { const n = prompt('New name', s.name); if (n && n.trim()) { await api(`/admin/subjects/${s.id}`, { method: 'PATCH', body: { name: n.trim() } }); await render(); } }), btn(s.is_active ? 'Hide' : 'Show', async () => { await api(`/admin/subjects/${s.id}`, { method: 'PATCH', body: { is_active: !s.is_active } }); await render(); }))),
        formCard('Add a subject', [field('Name', 'name', { required: true, maxLength: 120 })], 'Add subject', async (d) => { await api('/admin/subjects', { method: 'POST', body: { name: d.name } }); await render(); })),
      section('Learning categories', el('p', { class: 'notice', text: 'Mark a category "accredited" only when a recognised body has actually accredited the course. The public pages show planned pathways as not accredited.' }),
        ...cats.map((c) => { const av = el('select', { 'aria-label': `Availability of ${c.name}` }, ...['planned', 'available'].map((x) => el('option', { value: x, text: x, selected: x === c.availability })));
          av.addEventListener('change', async () => { try { await api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { availability: av.value } }); } catch (e) { alert(e.message); } await render(); });
          return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: c.name }), el('small', { text: `  ${c.kind}` })), av, c.is_accredited ? tag('accredited') : tag('not accredited', true),
            btn(c.is_accredited ? 'Remove accreditation' : 'Mark accredited', async () => { if (c.is_accredited) await api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { is_accredited: false } }); else if (confirm(`Confirm that "${c.name}" is genuinely accredited by a recognised body?`)) await api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { is_accredited: true, confirm_accreditation: true } }); await render(); })); }),
        formCard('Add a category', [field('Name', 'name', { required: true, maxLength: 120 }), selectField('Kind', 'kind', [['technical', 'Technical or vocational'], ['academic', 'Academic']])], 'Add category', async (d) => { await api('/admin/categories', { method: 'POST', body: d }); await render(); })),
      section('Education levels and classes', ...lv.map((l) => el('div', { class: 'card stack' }, el('div', { class: 'row' }, el('b', { class: 'grow', text: `${l.name} (${l.code})` }), btn('Rename level', async () => { const n = prompt('New name', l.name); if (n && n.trim()) { await api(`/admin/levels/${l.id}`, { method: 'PATCH', body: { name: n.trim() } }); await render(); } })),
        ...l.classes.map((c) => el('div', { class: 'row' }, el('span', { class: 'grow', text: `${c.name}  ·  ${c.code}` }), btn('Rename', async () => { const n = prompt('New name', c.name); if (n && n.trim()) { await api(`/admin/classes/${c.id}`, { method: 'PATCH', body: { name: n.trim() } }); await render(); } }))),
        formCard(null, [el('div', { class: 'row2' }, field('Class code (e.g. SSS4)', 'code', { required: true, maxLength: 20 }), field('Class name', 'name', { required: true, maxLength: 80 }))], `Add a class to ${l.name}`, async (d) => { await api(`/admin/levels/${l.id}/classes`, { method: 'POST', body: d }); await render(); }))),
        el('p', { class: 'muted', text: 'Level codes and class codes are permanent identifiers and cannot be changed.' })));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.message })); }
}
if (u) render();
