import { api } from './api.js';
import { db } from './offline-db.js';

// Class lessons are private to the learner account that downloads them.
export async function downloadLesson(lesson, { learner, userId }) {
  if (lesson.audience === 'class' && (!learner || !userId)) throw new Error('Log in as an enrolled learner to download this class lesson.');
  let quiz = null;
  if (learner && lesson.quiz) { try { quiz = (await api(`/learner/quizzes/${lesson.quiz.id}`)).data; } catch { /* quiz stays online-only */ } }
  if (quiz) await db.put('quizzes', quiz);
  await db.put('lessons', { ...lesson, owner_user_id: lesson.audience === 'class' ? userId : null, downloaded_at: new Date().toISOString() });
}
export const removeLesson = async (slug) => { const l = await db.get('lessons', slug); await db.del('lessons', slug); if (l?.quiz) await db.del('quizzes', l.quiz.id); };
export const getDownloaded = async (slug, userId) => { const lesson = await db.get('lessons', slug); return lesson?.audience === 'platform' || (lesson?.audience === 'class' && lesson.owner_user_id === userId) ? lesson : null; };
export const listDownloaded = async (userId) => (await db.all('lessons')).filter((l) => l.audience === 'platform' || (l.audience === 'class' && l.owner_user_id === userId)).sort((a, b) => (a.downloaded_at < b.downloaded_at ? 1 : -1));
export const getQuizOffline = (id) => db.get('quizzes', id);
export async function storageEstimate() { try { const e = await navigator.storage.estimate(); return { used: e.usage, quota: e.quota }; } catch { return null; } }
export async function persist() { try { return await navigator.storage.persist(); } catch { return false; } }
