// Fetch wrapper for /api/v1. The access token lives only in memory (never localStorage);
// the refresh token is an httpOnly cookie the page cannot read.
// Where the API lives. By default the same server that served this page ('/api/v1'). If the pages are served by something else
// (Live Server, XAMPP Apache), set the address once on /connect.html; it is remembered in this browser.
const KEY = 'mb_api_base', DEFAULT_BASE = '/api/v1';
const valid = (v) => typeof v === 'string' && /^(\/[\w./-]*|https?:\/\/[\w.-]+(:\d{1,5})?(\/[\w./-]*)?)$/.test(v);
export function getApiBase() { try { const v = localStorage.getItem(KEY); return valid(v) ? v.replace(/\/$/, '') : DEFAULT_BASE; } catch { return DEFAULT_BASE; } }
export function setApiBase(v) { const t = String(v || '').trim().replace(/\/$/, ''); if (!t || t === DEFAULT_BASE) { try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } return DEFAULT_BASE; } if (!valid(t)) throw new Error('Enter a full address such as http://localhost:3000/api/v1'); try { localStorage.setItem(KEY, t); } catch { /* storage blocked */ } return t; }
const BASE = getApiBase();
let token = null, refreshing = null;
export const setToken = (t) => { token = t; };

async function raw(path, { method = 'GET', body } = {}) {
  const headers = { 'X-MB-Client': 'web' };
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try { res = await fetch(BASE + path, { method, credentials: 'include', headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined }); }
  catch { const e = new Error(navigator.onLine ? 'Cannot reach the MATHBRIDGE server. Check your connection and try again.' : 'You appear to be offline.'); e.offline = true; e.unreachable = navigator.onLine; throw e; }
  let json = null; try { json = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok || !json?.success) {
    const e = new Error(json?.error?.message || `Request failed (${res.status}).`);
    e.status = res.status; e.code = json?.error?.code; e.details = json?.error?.details; throw e;
  }
  return json;
}

export async function refreshSession() {
  refreshing ||= raw('/auth/refresh', { method: 'POST' }).then((j) => { token = j.data.access_token; return j.data.user; }).finally(() => { refreshing = null; });
  return refreshing;
}

export async function api(path, opts) {
  try { return await raw(path, opts); }
  catch (e) {
    if (e.status === 401 && e.code === 'TOKEN_EXPIRED' && !path.startsWith('/auth/')) { await refreshSession(); return raw(path, opts); }
    throw e;
  }
}

// Authenticated file download (a plain link cannot send the Bearer token).
export async function download(path, filename) {
  const res = await fetch(BASE + path, { credentials: 'include', headers: { 'X-MB-Client': 'web', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new Error('Download failed.');
  const url = URL.createObjectURL(await res.blob()); const a = Object.assign(document.createElement('a'), { href: url, download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
