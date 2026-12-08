import { api, setToken, refreshSession } from './api.js';
import { db, keepPrivateLessonsFor, wipeLearnerData } from './offline-db.js';
export const session = { user: null };
// A minimal copy of who was signed in lets the app work offline. It holds no password or token: it only decides what to show,
// and the server re-checks everything when queued work is sent.
export async function restoreSession() {
  try { session.user = await refreshSession(); db.put('meta', { key: 'user', value: { id: session.user.id, first_name: session.user.first_name, last_name: session.user.last_name, roles: session.user.roles } }).catch(() => {}); }
  catch (e) {
    session.user = null;
    if (e.offline) { const c = await db.get('meta', 'user').catch(() => null); if (c?.value) session.user = { ...c.value, offline: true }; }
  }
  await keepPrivateLessonsFor(session.user?.id || null).catch(() => {});
  return session.user;
}
export async function logIn(email, password) { const { data } = await api('/auth/login', { method: 'POST', body: { email, password } }); setToken(data.access_token); session.user = data.user; await keepPrivateLessonsFor(session.user.id).catch(() => {}); return data.user; }
export async function logOut() { try { await api('/auth/logout', { method: 'POST' }); } finally { setToken(null); session.user = null; await wipeLearnerData().catch(() => {}); } }
// Page guard for protected pages. The server still enforces access; this only chooses what to show.
export async function requireRole(...roles) {
  const u = session.user || await restoreSession();
  if (!u || !u.roles.some((r) => roles.includes(r))) { location.replace('/index.html?login=1'); return null; }
  return u;
}
