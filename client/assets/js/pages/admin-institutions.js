import { api, download } from '../api.js'; import { el, field, formCard, selectField } from '../ui.js'; import { mountShell } from '../shell.js';
const u = await mountShell({ role: 'super_admin' });
if (u) {
  const $ = (id) => document.getElementById(id);
  const tag = (s) => el('span', { class: 'tag' + (s === 'pending' ? ' tag--pending' : s === 'rejected' || s === 'suspended' ? ' tag--bad' : ''), text: s });
  async function list() {
    try { const { data } = await api('/admin/institutions' + ($('status').value ? `?status=${$('status').value}` : ''));
      $('list').replaceChildren(...(data.length ? data.map((i) => { const b = el('button', { class: 'btn-sm', type: 'button', text: 'Review' }); b.addEventListener('click', () => show(i.id));
        return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: i.name }), el('br'), el('small', { text: `${i.type.replace(/_/g, ' ')} · ${i.state} · ${i.documents} document(s)` })), tag(i.status), b); }) : [el('p', { class: 'muted', text: 'Nothing here.' })]));
    } catch (e) { $('list').replaceChildren(el('div', { class: 'empty', text: e.message })); }
  }
  async function show(id) {
    const { data: d } = await api('/admin/institutions/' + id); const act = async (a, body) => { await api(`/admin/institutions/${id}/${a}`, { method: 'POST', body }); await list(); await show(id); };
    const docs = d.documents.map((x) => { const b = el('button', { class: 'btn-sm', type: 'button', text: 'Download' }); b.addEventListener('click', () => download(`/admin/institutions/${id}/documents/${x.id}`, `${x.doc_type}.${x.mime_type.split('/')[1].replace('jpeg', 'jpg')}`).catch((e) => alert(e.message)));
      return el('div', { class: 'row' }, el('div', { class: 'grow', text: `${x.doc_type} (${Math.round(x.size_bytes / 1024)} KB)` }), b); });
    const approve = el('button', { class: 'btn-gold', type: 'button', text: d.status === 'suspended' ? 'Reactivate' : d.status === 'approved' ? 'Approved' : 'Approve', disabled: d.status === 'approved' }); approve.addEventListener('click', () => act('approve').catch((e) => alert(e.message)));
    $('detail').replaceChildren(el('h2', { class: 'h-light', text: d.name }), tag(d.status), el('p', { text: `${d.type.replace(/_/g, ' ')} · ${d.email} · ${[d.lga, d.state, d.country].filter(Boolean).join(', ')}` }),
      d.address ? el('p', { text: d.address }) : null, d.website ? el('p', { text: d.website }) : null,
      formCard('Edit institution profile', [
        field('Institution name', 'name', { required: true, maxLength: 190, value: d.name }),
        field('Contact email', 'email', { type: 'email', required: true, maxLength: 190, value: d.email }),
        field('Phone', 'phone', { maxLength: 30, value: d.phone || '' }),
        field('Country', 'country', { required: true, maxLength: 80, value: d.country }),
        field('State', 'state', { required: true, maxLength: 80, value: d.state }),
        field('LGA', 'lga', { maxLength: 100, value: d.lga || '' }),
        field('Address', 'address', { maxLength: 255, value: d.address || '' }),
        field('Website', 'website', { maxLength: 255, value: d.website || '' }),
      ], 'Save institution profile', async (values) => { await api(`/admin/institutions/${id}/profile`, { method: 'PUT', body: values }); await list(); await show(id); }),
      el('h3', { text: 'Staff membership' }), ...d.members.map((m) => el('div', { class: 'row' },
        el('span', { class: 'grow', text: `${m.first_name} ${m.last_name} · ${m.email} · ${m.member_role} (${m.status})` }),
        m.status === 'active' ? (() => { const b = el('button', { class: 'btn-sm danger', type: 'button', text: 'Remove' }); b.addEventListener('click', async () => { if (confirm(`Remove ${m.email} from this institution?`)) { try { await api(`/admin/institutions/${id}/members/${m.user_id}`, { method: 'DELETE' }); await list(); await show(id); } catch (e) { alert(e.message); } } }); return b; })() : null)),
      d.status === 'approved' ? formCard('Assign existing staff account', [
        field('Staff account email', 'email', { type: 'email', required: true, maxLength: 190 }),
        selectField('Membership', 'member_role', [['admin', 'Institution administrator'], ['teacher', 'Teacher']]),
      ], 'Assign staff', async (values) => { await api(`/admin/institutions/${id}/members`, { method: 'POST', body: values }); await list(); await show(id); }) : null,
      el('h3', { text: `Learners (${d.learners.length}${d.learners.length === 100 ? '+' : ''})` }),
      ...(d.learners.length ? d.learners.map((l) => el('p', { text: `${l.first_name} ${l.last_name} · ${l.platform_id} · ${l.class_name || 'No class'} · ${l.relationship_status}` })) : [el('p', { class: 'muted', text: 'No linked learners.' })]),
      el('h3', { text: 'Documents' }), ...(docs.length ? docs : [el('p', { class: 'muted', text: 'No documents uploaded.' })]),
      el('h3', { text: 'Recent institution activity' }), ...(d.activity.length ? d.activity.map((a) => el('p', { class: 'muted', text: `${a.action} · ${new Date(String(a.created_at).replace(' ', 'T') + 'Z').toLocaleString()}` })) : [el('p', { class: 'muted', text: 'No recorded activity.' })]),
      el('div', { class: 'stack' }, approve,
        d.status === 'pending' ? formCard('Reject', [field('Reason (sent to the school)', 'reason', { required: true, maxLength: 500 })], 'Reject', (f) => act('reject', { reason: f.reason })) : null,
        d.status === 'approved' ? formCard('Suspend', [field('Reason', 'reason', { required: true, maxLength: 500 })], 'Suspend', (f) => act('suspend', { reason: f.reason })) : null));
  }
  $('status').addEventListener('change', list); list();
}
