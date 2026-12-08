import { api } from './api.js';
import { db } from './offline-db.js';
import { session } from './session.js';
import { chunk, classify, describeConflict, mergeLocalProgress, summarise, toBatchItem } from './sync-core.js';

let syncing = false, timer = null;
const uid = () => session.user?.id || null;
const mine = async () => (await db.all('queue')).filter((q) => q.user_id === uid()).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));

export async function status() { const items = await mine(); return { ...summarise(items), syncing, items, last_sync: (await db.get('meta', 'last_sync'))?.value || null }; }
async function emit() { try { dispatchEvent(new CustomEvent('mb-sync', { detail: await status() })); } catch { /* storage unavailable */ } }

// Put work on the queue. `id` is the idempotency key the server uses to ignore repeats.
export async function enqueue(kind, payload, { id = crypto.randomUUID(), label = '' } = {}) {
  if (!uid()) throw new Error('Log in first so your work can be saved to your account.');
  await db.put('queue', { id, kind, payload, label, user_id: uid(), created_at: new Date().toISOString(), status: 'pending', attempts: 0 });
  await emit(); syncSoon(); return id;
}

// Keep a copy of lesson position on the device so a learner can resume offline.
export async function rememberProgress(slug, p) { await db.put('progress', { slug, ...mergeLocalProgress(await db.get('progress', slug), p) }); }

// Try the server first; if there is no connection, save it for later. Either way it is never lost.
export async function saveProgress(slug, payload) {
  const id = crypto.randomUUID();
  await rememberProgress(slug, payload).catch(() => {});
  try { await api(`/learner/lessons/${encodeURIComponent(slug)}/progress`, { method: 'POST', body: { ...payload, client_uuid: id } }); return { queued: false }; }
  catch (e) { if (e.offline || e.status >= 500) { await enqueue('progress', { slug, ...payload }, { id, label: 'Lesson progress' }); return { queued: true }; } throw e; }
}

export async function syncNow() {
  if (syncing || !navigator.onLine || !uid()) return;
  const run = async () => {
    syncing = true; await emit();
    try {
      const pending = (await mine()).filter((q) => q.status === 'pending');
      for (const part of chunk(pending)) {
        let res;
        try { res = await api('/learner/sync', { method: 'POST', body: { items: part.map(toBatchItem) } }); }
        catch (e) { if (e.status === 401) break; for (const q of part) await db.put('queue', { ...q, attempts: q.attempts + 1 }); break; } // network/server trouble: leave them queued
        const by = new Map(res.data.results.map((r) => [r.client_uuid, r]));
        for (const q of part) {
          const r = by.get(q.id); const c = classify(r);
          if (c === 'done') {
            await db.del('queue', q.id);
            if (q.kind === 'quiz_attempt' && r.result) await db.put('results', { id: q.id, label: q.label, result: { score: r.result.score, max_score: r.result.max_score, percentage: r.result.percentage, passed: r.result.passed }, synced_at: new Date().toISOString() });
            if (q.kind === 'progress' && q.payload.completed) await db.del('progress', q.payload.slug).catch(() => {});
          } else if (c === 'conflict') await db.put('queue', { ...q, status: 'conflict', error: describeConflict(r.error) });
          else await db.put('queue', { ...q, attempts: q.attempts + 1 });
        }
      }
      await db.put('meta', { key: 'last_sync', value: new Date().toISOString() });
    } finally { syncing = false; await emit(); }
  };
  if (navigator.locks) await navigator.locks.request('mb-sync', { ifAvailable: true }, (lock) => (lock ? run() : null)); // one tab syncs at a time; the server also ignores repeats
  else await run();
}
let soon; export function syncSoon() { clearTimeout(soon); soon = setTimeout(() => syncNow().catch(() => {}), 400); }
export async function discard(id) { await db.del('queue', id); await emit(); }
export async function discardAll() { for (const q of await mine()) await db.del('queue', q.id); await emit(); }

// Sync when the connection returns, when the tab is shown again, and every minute while work is waiting.
export function startAutoSync() {
  if (timer) return; addEventListener('online', syncSoon); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(); });
  timer = setInterval(async () => { if ((await status()).pending) syncNow().catch(() => {}); }, 60000); syncSoon(); emit();
}
