import { el } from '../ui.js';
import { mountShell } from '../shell.js';
import { db } from '../offline-db.js';
import { status, syncNow, discard, discardAll } from '../sync.js';
import { listDownloaded, removeLesson, storageEstimate, persist } from '../offline-content.js';
import { canInstall, onInstallChange, promptInstall, isInstalled } from '../pwa.js';

const user = await mountShell(); const out = document.getElementById('out');
const mb = (n) => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;
const when = (t) => t ? new Date(t).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';
const section = (t, ...k) => el('section', { class: 'card stack' }, el('h2', { class: 'h-light', text: t }), ...k.filter(Boolean));
const btn = (text, fn, cls = 'btn-sm') => { const b = el('button', { class: cls, type: 'button', text }); b.addEventListener('click', async () => { b.disabled = true; try { await fn(); } catch (e) { alert(e.message); } b.disabled = false; }); return b; };
const KIND = { progress: 'Lesson progress', quiz_attempt: 'Quiz answers', assignment: 'Assignment' };

async function render() {
  try {
    const [lessons, st, results, est] = await Promise.all([listDownloaded(user?.id), user ? status() : { items: [], pending: 0, conflicts: 0, last_sync: null }, db.all('results'), storageEstimate()]);
    const install = el('div', {}); onInstallChange((can) => install.replaceChildren(...(can ? [btn('Install MATHBRIDGE on this device', async () => { await promptInstall(); }, 'btn-gold')] : [el('small', { class: 'muted', text: isInstalled() ? 'Installed on this device.' : 'To install, use your browser menu: "Add to Home screen" or "Install app".' })])));
    out.replaceChildren(
      section('This device', el('p', { text: navigator.onLine ? 'You are online.' : 'You are offline.' }), est ? el('p', { class: 'muted', text: `Storage used by MATHBRIDGE: ${mb(est.used)} of about ${mb(est.quota)} available.` }) : null,
        user ? el('p', { class: 'muted', text: `Last sync: ${when(st.last_sync)}. ${st.pending ? st.pending + ' item(s) waiting to send.' : 'Nothing is waiting to send.'}` }) : el('p', { class: 'banner', text: 'Log in to save your progress and sync.' }), install,
        user ? el('div', { class: 'nav-row' }, btn('Sync now', async () => { await syncNow(); await render(); }, 'btn-soft')) : null),
      user && st.items.length ? section('Waiting to sync', el('p', { class: 'muted', text: 'This work is saved on your device and is sent automatically when you are online. It is never lost if you close the app.' }),
        ...st.items.map((q) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: q.label || KIND[q.kind] }), el('br'), el('small', { text: `${KIND[q.kind]} · saved ${when(q.created_at)}${q.status === 'conflict' ? ' · ' + q.error : ''}` })),
          el('span', { class: 'tag' + (q.status === 'conflict' ? ' tag--bad' : ' tag--pending'), text: q.status === 'conflict' ? 'not sent' : 'waiting' }), q.status === 'conflict' ? btn('Dismiss', async () => { await discard(q.id); await render(); }) : null)),
        btn('Discard everything waiting', async () => { if (confirm('Delete all unsynced work on this device? It cannot be recovered.')) { await discardAll(); await render(); } }, 'btn-sm danger')) : null,
      results.length ? section('Quizzes graded after syncing', ...results.sort((a, b) => (a.synced_at < b.synced_at ? 1 : -1)).slice(0, 20).map((r) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: r.label }), el('br'), el('small', { text: `Graded ${when(r.synced_at)}` })), el('span', { class: 'tag' + (r.result.passed ? '' : ' tag--bad'), text: `${r.result.percentage}% ${r.result.passed ? 'passed' : 'not passed'}` }))),
        btn('Clear this list', async () => { await db.clear('results'); await render(); })) : null,
      section('Downloaded lessons', ...(lessons.length ? lessons.map((l) => el('div', { class: 'row' }, el('div', { class: 'grow' }, el('b', { text: l.title }), el('br'), el('small', { text: `${l.subject} · ${l.class_name || l.level} · ${l.duration_minutes} min${l.quiz ? ' · quiz included' : ''}` })),
          el('a', { class: 'btn-sm', href: `/learner/lesson-view.html?slug=${encodeURIComponent(l.slug)}`, text: 'Open' }), btn('Remove', async () => { await removeLesson(l.slug); await render(); }, 'btn-sm danger'))) : [el('p', { class: 'muted', text: 'Nothing downloaded yet. Open any lesson and tap "Download for offline".' })]),
        el('a', { class: 'btn-soft', href: '/learner/lessons.html', text: 'Browse lessons' }), btn('Keep my downloads safe', async () => { alert((await persist()) ? 'Done. Your browser will not clear your downloads to free space.' : 'Your browser decided not to guarantee this. Downloads may be cleared if the device runs low on space.'); }, 'btn-sm'),
        el('p', { class: 'muted', text: 'Downloaded quizzes contain the questions only. Answers are checked by MATHBRIDGE when you reconnect.' })));
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.message })); }
}
addEventListener('mb-sync', () => render()); addEventListener('online', render); addEventListener('offline', render);
render();
