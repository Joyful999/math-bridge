import { el } from '../ui.js';
import { mountShell } from '../shell.js';
import { renderConnections } from '../connections-ui.js';
const u = await mountShell({ role: 'learner' }); const out = document.getElementById('out');
if (u) renderConnections(out, '/learner/identity', { actor: 'learner' }).catch((e) => out.replaceChildren(el('div', { class: 'empty', text: e.offline ? 'You are offline.' : e.message })));
