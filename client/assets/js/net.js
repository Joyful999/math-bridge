// Keeps the Online / Offline / Syncing indicator in sync with the browser and the sync queue.
export function bindStatus(pill, label) {
  let sync = { pending: 0, syncing: false };
  const paint = () => {
    const on = navigator.onLine; pill.classList.toggle('pill--online', on); pill.classList.toggle('pill--offline', !on);
    label.textContent = !on ? (sync.pending ? `Offline · ${sync.pending} waiting` : 'Offline') : sync.syncing ? 'Syncing…' : sync.pending ? `${sync.pending} to sync` : 'Online';
  };
  addEventListener('online', paint); addEventListener('offline', paint);
  addEventListener('mb-sync', (e) => { sync = e.detail; paint(); }); paint();
}
