import { api } from '../api.js';
import { el, lessonCard } from '../ui.js';
import { mountShell } from '../shell.js';
import { listDownloaded } from '../offline-content.js';

await mountShell();
const $ = (id) => document.getElementById(id);
let page = 1;
const [lv, sj] = await Promise.all([api('/levels'), api('/subjects')]).catch(() => [{ data: [] }, { data: [] }]);
for (const l of lv.data) $('f-level').append(el('option', { value: l.code, text: l.name }));
for (const s of sj.data) $('f-subject').append(el('option', { value: s.slug, text: s.name }));

async function load(reset) {
  if (reset) { page = 1; $('list').replaceChildren(el('p', { class: 'muted', text: 'Loading…' })); }
  const q = new URLSearchParams({ page, limit: 10 }); if ($('f-level').value) q.set('level', $('f-level').value); if ($('f-subject').value) q.set('subject', $('f-subject').value);
  try {
    const { data, meta } = await api('/lessons?' + q);
    if (reset) $('list').replaceChildren();
    if (!data.length && reset) $('list').append(el('div', { class: 'empty', text: 'No lessons match these filters yet.' }));
    data.forEach((l) => $('list').append(lessonCard(l)));
    $('more').hidden = page * meta.limit >= meta.total;
  } catch (e) {
    if (!e.offline) return $('list').replaceChildren(el('div', { class: 'empty', text: e.message }));
    const mine = await listDownloaded().catch(() => []); $('more').hidden = true;
    $('list').replaceChildren(el('p', { class: 'banner', role: 'status', text: 'You are offline. Showing the lessons you downloaded.' }), ...(mine.length ? mine.map((l) => lessonCard(l)) : [el('div', { class: 'empty', text: 'No downloaded lessons yet. Open a lesson while online and tap "Download for offline".' })]));
  }
}
$('f-level').addEventListener('change', () => load(true)); $('f-subject').addEventListener('change', () => load(true));
$('more').addEventListener('click', () => { page++; load(false); });
load(true);
