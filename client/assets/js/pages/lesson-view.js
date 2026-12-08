import { api, download } from '../api.js';
import { el, renderText } from '../ui.js';
import { runQuiz } from '../quiz.js';
import { mountShell } from '../shell.js';
import { db } from '../offline-db.js';
import { saveProgress } from '../sync.js';
import { downloadLesson, removeLesson, getDownloaded, getQuizOffline, persist } from '../offline-content.js';

const user = await mountShell();
const root = document.getElementById('lesson');
const slug = new URLSearchParams(location.search).get('slug');
const isLearner = !!user?.roles.includes('learner');
const fail = (m) => root.replaceChildren(el('div', { class: 'empty', text: m }));
// Online: fetch it (and keep a downloaded copy current). Offline: open the downloaded copy if there is one.
async function loadLesson() {
  try {
    const { data } = await api('/lessons/' + encodeURIComponent(slug)); const stored = await getDownloaded(slug, user?.id).catch(() => null);
    if (stored && stored.version !== data.version) await downloadLesson(data, { learner: isLearner, userId: user?.id }).catch(() => {});
    return { L: data, offline: false, stored: !!stored };
  } catch (e) {
    if (!e.offline) throw e;
    const stored = await getDownloaded(slug, user?.id).catch(() => null);
    if (!stored) throw Object.assign(new Error('You are offline and this lesson is not downloaded. Open it once while online and tap "Download for offline".'), { offlineMissing: true });
    return { L: stored, offline: true, stored: true };
  }
}
if (!slug) fail('No lesson selected.');
else try {
  const { L, offline, stored: wasStored } = await loadLesson(); let isStored = wasStored, noteText = '';
  document.title = `${L.title} — MATHBRIDGE`;
  // steps: overview, each section, summary
  const steps = [{ kind: 'Overview', title: L.title, render: () => [el('p', { class: 'lead', text: `${L.subject} · ${L.class_name || L.level} · ${L.duration_minutes} min` }), renderText(L.introduction || ''),
      L.objectives.length ? el('div', {}, el('h3', { text: 'By the end you will be able to' }), el('ul', {}, ...L.objectives.map((o) => el('li', { text: o })))) : null,
      L.resources.length ? el('div', { class: 'stack' }, el('h3', { text: 'Lesson resources' }), ...L.resources.map((r) => { const b = el('button', { class: 'btn-soft', type: 'button', text: `${r.title} (${Math.ceil(r.size_bytes / 1024)} KB)` }); b.addEventListener('click', () => download(r.url, r.title).catch((e) => alert(e.message))); return b; })) : null] },
    ...L.sections.map((s) => ({ kind: s.section_type === 'example' ? 'Example' : 'Learn', title: s.title || '', render: () => [renderText(s.body)] })),
    { kind: 'Summary', title: 'Summary', render: () => [renderText(L.summary || 'Well done for reaching the end of this lesson.')] }];
  let i = 0, completed = false, bookmarked = false, pending = 0, last = Date.now();
  const tick = () => { if (document.visibilityState === 'visible') pending += Math.min(60, Math.round((Date.now() - last) / 1000)); last = Date.now(); };
  addEventListener('visibilitychange', tick); setInterval(tick, 5000);
  const save = async (done = false) => {
    if (!isLearner) return; tick(); const delta = Math.min(3600, pending); pending -= delta;
    const r = await saveProgress(slug, { last_section_position: i, time_spent_delta: delta, completed: done || undefined, client_updated_at: new Date().toISOString() }).catch(() => ({}));
    noteText = r.queued ? 'Saved on this device. It will sync when you are back online.' : ''; if (r.queued) draw();
  };
  if (isLearner) { try { const { data } = await api(`/learner/lessons/${encodeURIComponent(slug)}/state`); bookmarked = data.bookmarked; completed = data.progress?.status === 'completed';
    if (data.progress && !completed) i = Math.min(steps.length - 1, data.progress.last_section_position); }
    catch (e) { if (e.offline) { const lp = await db.get('progress', slug).catch(() => null); completed = !!lp?.completed; if (lp && !lp.completed) i = Math.min(steps.length - 1, lp.last_section_position); } } }

  const draw = () => {
    const st = steps[i]; const last = i === steps.length - 1;
    const bm = el('button', { class: 'btn-soft', type: 'button', 'aria-pressed': String(bookmarked), text: bookmarked ? 'Bookmarked' : 'Bookmark' });
    bm.addEventListener('click', async () => { try { await api(`/learner/bookmarks/${encodeURIComponent(slug)}`, { method: bookmarked ? 'DELETE' : 'PUT' }); bookmarked = !bookmarked; draw(); } catch (e) { alert(e.offline ? 'You are offline. Bookmarks need a connection.' : e.message); } });
    const dl = el('button', { class: 'btn-soft', type: 'button', text: isStored ? 'Downloaded ✓ (remove)' : 'Download for offline' });
    dl.addEventListener('click', async () => { dl.disabled = true; try { if (isStored) { await removeLesson(slug); isStored = false; } else { if (offline) throw new Error('Connect to the internet to download this lesson.'); await downloadLesson(L, { learner: isLearner, userId: user?.id }); isStored = true; persist(); } } catch (e) { alert(e.message); } draw(); });
    const prev = el('button', { class: 'btn-soft', type: 'button', text: '‹ Back', disabled: i === 0 }); prev.addEventListener('click', () => { i--; save(); draw(); scrollTo(0, 0); });
    const next = el('button', { class: 'btn-gold', type: 'button', text: last ? (completed ? 'Completed ✓' : 'Mark lesson complete') : 'Next ›', disabled: last && completed });
    next.addEventListener('click', async () => { if (!last) { i++; save(); draw(); scrollTo(0, 0); } else { await save(true); completed = isLearner ? true : completed; draw(); } });
    root.replaceChildren(
      offline ? el('p', { class: 'banner', role: 'status', text: 'You are offline: reading your downloaded copy. Progress is saved on this device.' }) : null,
      noteText ? el('p', { class: 'banner', role: 'status', text: noteText }) : null,
      !isLearner ? el('p', { class: 'banner' }, 'You are reading as a guest. ', el('a', { href: '/index.html?login=1', text: 'Log in as a learner' }), ' to save progress, bookmark lessons and take quizzes.') : null,
      el('div', { class: 'card lesson-body' }, el('span', { class: 'kind', text: st.kind }), el('h1', { style: 'font-size:1.6rem', text: st.title }),
        el('div', { class: 'stepper', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': steps.length, 'aria-valuenow': i + 1, 'aria-label': 'Lesson progress' }, ...steps.map((_, k) => el('i', { class: k <= i ? 'on' : '' }))),
        ...st.render(), el('div', { class: 'nav-row' }, prev, isLearner ? bm : null, dl, next)),
      last && L.quiz ? quizCard(L.quiz) : null);
  };

  function quizCard(q) {
    const holder = el('section', { class: 'card', style: 'margin-top:1rem' });
    const start = el('button', { class: 'btn-gold', type: 'button', text: 'Start quiz' });
    holder.append(el('h2', { class: 'h-light', text: q.title }), el('p', { text: `${q.question_count} questions · pass mark ${q.pass_mark}%${q.time_limit_seconds ? ` · ${Math.round(q.time_limit_seconds / 60)} min limit` : ''}${q.max_attempts ? ` · ${q.max_attempts} attempts` : ''}` }),
      isLearner ? start : el('p', { class: 'muted', text: 'Log in as a learner to take this quiz.' }));
    start.addEventListener('click', async () => {
      try { let z; try { z = (await api(`/learner/quizzes/${q.id}`)).data; } catch (e) { if (!e.offline) throw e; z = await getQuizOffline(q.id); if (!z) throw new Error('This quiz was not downloaded. Connect to the internet to take it.'); } if (z.max_attempts && z.attempts_used >= z.max_attempts) return holder.append(el('p', { class: 'form-msg', text: 'You have used all attempts for this quiz.' })); runQuiz(holder, z); }
      catch (e) { holder.append(el('p', { class: 'form-msg', text: e.message })); }
    });
    return holder;
  }

  draw();
} catch (e) { fail(e.status === 404 ? 'This lesson is not available.' : e.message); }
