import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';

const u = await mountShell({ role: 'school_admin' });
const out = document.getElementById('out');
async function render() {
  try {
    const [{ data: rows }, { data: classes }] = await Promise.all([api('/school/enrolments'), api('/school/classes')]);
    if (!rows.length) return out.replaceChildren(el('div', { class: 'empty', text: 'No learners are linked to your institution yet. Learners connect with a code they generate in their own account (coming in the next release).' }));
    out.replaceChildren(el('section', { class: 'card' }, el('p', { class: 'muted', text: 'You only see learners who have an active, approved link to your institution.' }),
      ...rows.map((r) => { const sel = el('select', { 'aria-label': `Class for ${r.name}` }, el('option', { value: '', text: 'No class' }), ...classes.map((c) => el('option', { value: c.id, text: `${c.name} (${c.session})`, selected: c.id === r.class_id })));
        sel.addEventListener('change', async () => { try { await api(`/school/enrolments/${r.id}/class`, { method: 'PATCH', body: { class_id: sel.value ? Number(sel.value) : null } }); } catch (e) { alert(e.message); await render(); } });
        return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: `  ${r.platform_id}` })), sel); })));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.code === 'INSTITUTION_NOT_APPROVED' ? 'Available once your institution is approved.' : e.message })); }
}
if (u) render();
