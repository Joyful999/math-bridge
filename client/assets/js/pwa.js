// Registers the service worker, offers the install prompt, and announces new versions.
let deferred = null; const listeners = new Set();
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((f) => f(true)); });
addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f(false)); });
export const canInstall = () => !!deferred;
export const onInstallChange = (f) => { listeners.add(f); f(!!deferred); };
export async function promptInstall() { if (!deferred) return false; deferred.prompt(); const r = await deferred.userChoice; deferred = null; listeners.forEach((f) => f(false)); return r.outcome === 'accepted'; }
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

if ('serviceWorker' in navigator) {
  addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/service-worker.js');
      const offer = (w) => { if (document.getElementById('mb-update')) return; const b = document.createElement('div'); b.id = 'mb-update'; b.className = 'banner'; b.setAttribute('role', 'status'); b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:60;display:flex;gap:12px;align-items:center;justify-content:space-between';
        const t = document.createElement('span'); t.textContent = 'A new version of MATHBRIDGE is ready.'; const r = document.createElement('button'); r.className = 'btn-sm'; r.type = 'button'; r.textContent = 'Update'; r.addEventListener('click', () => w.postMessage('SKIP_WAITING')); b.append(t, r); document.body.append(b); };
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
      let reloaded = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
    } catch { /* the app still works online without a worker */ }
  });
}
