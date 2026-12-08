import { api } from '../api.js';
import { el } from '../ui.js';
import { mountShell } from '../shell.js';
import { runQuiz } from '../quiz.js';

const u = await mountShell({ role: 'learner' });
if (u) {
  const out = document.getElementById('out'); const id = Number(new URLSearchParams(location.search).get('id')) || 0;
  try {
    const { data: z } = await api(`/learner/quizzes/${id}`); document.getElementById('h').textContent = z.title;
    const holder = el('section', { class: 'card' }); out.replaceChildren(holder);
    if (z.max_attempts && z.attempts_used >= z.max_attempts) holder.append(el('p', { class: 'form-msg', text: 'You have used all attempts for this quiz.' }));
    else { const b = el('button', { class: 'btn-gold', type: 'button', text: 'Start quiz' }); b.addEventListener('click', () => runQuiz(holder, z));
      holder.append(el('p', { text: `${z.questions.length} questions · pass mark ${z.pass_mark}%${z.time_limit_seconds ? ` · ${Math.round(z.time_limit_seconds / 60)} min limit` : ''}` }), b); }
  } catch (e) { out.replaceChildren(el('div', { class: 'empty', text: e.status === 404 ? 'This quiz is not available to you.' : e.message })); }
}
