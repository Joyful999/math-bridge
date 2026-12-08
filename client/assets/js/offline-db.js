// IndexedDB wrapper. Holds downloaded lessons, offline quizzes (questions only, never answers), local progress,
// the queue of work waiting to sync, and synced results. It never stores passwords or tokens.
const NAME = 'mathbridge-offline', VERSION = 1;
let opening;
function open() {
  opening ||= new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) return reject(new Error('Offline storage is not supported in this browser.'));
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('lessons', { keyPath: 'slug' });
      d.createObjectStore('quizzes', { keyPath: 'id' });
      d.createObjectStore('progress', { keyPath: 'slug' });
      const q = d.createObjectStore('queue', { keyPath: 'id' }); q.createIndex('status', 'status'); q.createIndex('user_id', 'user_id');
      d.createObjectStore('results', { keyPath: 'id' });
      d.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('Close other MATHBRIDGE tabs to finish updating offline storage.'));
  });
  return opening;
}
async function run(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode); const out = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Storage failed (is the device full?).'));
  });
}
export const db = {
  get: (s, k) => run(s, 'readonly', (st) => st.get(k)),
  put: (s, v) => run(s, 'readwrite', (st) => st.put(v)),
  del: (s, k) => run(s, 'readwrite', (st) => st.delete(k)),
  all: (s) => run(s, 'readonly', (st) => st.getAll()),
  clear: (s) => run(s, 'readwrite', (st) => st.clear()),
  count: (s) => run(s, 'readonly', (st) => st.count()),
};
export async function keepPrivateLessonsFor(userId) {
  for (const lesson of await db.all('lessons')) {
    const ownedClassLesson = lesson.audience === 'class' && userId && lesson.owner_user_id === userId;
    if (lesson.audience !== 'platform' && !ownedClassLesson) {
      await db.del('lessons', lesson.slug);
      if (lesson.quiz) await db.del('quizzes', lesson.quiz.id);
    }
  }
}
export async function wipeLearnerData() {
  for (const s of ['quizzes', 'progress', 'results']) await db.clear(s);
  await keepPrivateLessonsFor(null);
  await db.del('meta', 'user');
}
