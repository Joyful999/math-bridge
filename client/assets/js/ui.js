// Safe DOM builder: text always goes in via textContent, never innerHTML.
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
    else if (k.startsWith('aria') || k.startsWith('data-') || k === 'href' || k === 'role') n.setAttribute(k.replace(/^aria([A-Z])/, (_, c) => 'aria-' + c.toLowerCase()), v);
    else n[k] = v;
  }
  for (const kid of kids.flat()) if (kid != null) n.append(kid);
  return n;
}
const BOOK = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2z"/><path d="M12 6.5v13"/></svg>';
export const bookIcon = (tint) => { const s = el('span', { class: tint }); s.innerHTML = BOOK; return s; }; // static trusted markup only
const TINTS = ['tint-green', 'tint-blue', 'tint-sand', 'tint-lilac'];
export const tintFor = (str) => TINTS[[...str].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];

// Plain-text lesson bodies: blank line = new paragraph; lines starting "- " = bullet list. Never parsed as HTML.
export function renderText(body = '') {
  const frag = document.createDocumentFragment();
  for (const block of body.split(/\n{2,}/)) {
    const lines = block.split('\n').filter(Boolean); if (!lines.length) continue;
    if (lines.every((l) => l.startsWith('- '))) frag.append(el('ul', {}, ...lines.map((l) => el('li', { text: l.slice(2) }))));
    else { const p = el('p'); lines.forEach((l, i) => { if (i) p.append(document.createElement('br')); p.append(l); }); frag.append(p); }
  }
  return frag;
}
export function lessonCard(l, status = 'Not started') {
  const tint = tintFor(l.subject + l.topic);
  return el('article', { class: 'lesson' },
    el('div', { class: `lesson__side ${tint}` }, bookIcon(''), el('span', { text: l.topic })),
    el('div', { class: 'lesson__body' },
      el('div', { class: 'lesson__meta' }, el('span', { text: l.class_name || l.level }), el('span', { text: `${l.duration_minutes} min` })),
      el('h3', { text: l.title }), el('p', { text: l.description || '' }),
      el('div', { class: 'lesson__foot' }, el('span', { class: 'status', text: status }),
        el('a', { class: 'start', href: `/learner/lesson-view.html?slug=${encodeURIComponent(l.slug)}` }, 'Start lesson ', el('span', { 'aria-hidden': 'true', text: '›' })))));
}

// Small form helpers shared by the management pages.
export const field = (label, name, attrs = {}) => el('label', {}, label, el('input', { name, ...attrs }));
export const selectField = (label, name, options, attrs = {}) => el('label', {}, label, el('select', { name, ...attrs }, ...options.map(([v, t]) => el('option', { value: v, text: t }))));
export function formCard(title, fields, submitText, onSubmit) {
  const msg = el('p', { class: 'form-msg', role: 'alert', hidden: true });
  const f = el('form', { novalidate: true }, ...fields, msg, el('button', { class: 'btn-gold', type: 'submit', text: submitText }));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); msg.hidden = true; const btn = f.querySelector('button'); btn.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(f)), f); }
    catch (err) { msg.textContent = err.details ? Object.values(err.details)[0] : (err.offline ? 'You are offline. Try again when connected.' : err.message); msg.className = 'form-msg'; msg.hidden = false; }
    finally { btn.disabled = false; }
  });
  return el('div', {}, title ? el('h3', { text: title }) : null, f);
}
