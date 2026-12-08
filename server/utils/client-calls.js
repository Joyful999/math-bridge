'use strict';
// Finds every backend call made by the browser code: api('/path', { method }) and the local helpers that wrap it.
const fs = require('fs');
const path = require('path');
const CLIENT = path.join(__dirname, '..', '..', 'client');
const walk = (d, acc = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); e.isDirectory() ? walk(f, acc) : acc.push(f); } return acc; };

// Split the text of a call's arguments at top-level commas, respecting (), [], {}, strings and template literals.
function splitArgs(s) {
  const out = []; let depth = 0, cur = '', q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === '\\') { cur += s[++i] || ''; continue; } if (q === '`' && c === '$' && s[i + 1] === '{') { let d = 0; i++; for (; i < s.length; i++) { cur += s[i]; if (s[i] === '{') d++; if (s[i] === '}' && --d === 0) break; } continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++; if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur); return out;
}
// "'/a/' + id + '/b'" or "`/a/${id}`" -> "/a/:p/b" (null if it is not a path we can read)
function toPath(expr, bases) {
  let e = expr.trim(); const parts = []; let rest = e;
  const tok = /^\s*(?:`((?:[^`\\]|\\.)*)`|'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|([A-Za-z_$][\w$.]*(?:\([^)]*\))?))\s*(\+)?/;
  while (rest.trim()) { const m = tok.exec(rest); if (!m) return null; parts.push(m[1] !== undefined ? m[1].replace(/\$\{[^}]*\}/g, ':p') : m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : (m[4] === 'base' ? '{BASE}' : ':p')); rest = rest.slice(m[0].length); if (!m[5]) break; }
  let p = parts.join(''); if (rest.trim()) return null;
  p = p.replace(/\$\{base\}/g, '{BASE}'); const q = p.indexOf('?'); if (q >= 0) p = p.slice(0, q);
  return p.includes('{BASE}') ? bases.map((b) => p.replace('{BASE}', b)) : [p];
}
function clientCalls() {
  const calls = [];
  for (const f of walk(path.join(CLIENT, 'assets', 'js')).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(f, 'utf8'); const rel = path.relative(CLIENT, f);
    const bases = rel.endsWith('connections-ui.js') ? ['/learner/identity', '/guardian/children/:p/identity'] : [];
    // direct api(...) calls, plus the post(...) helper inside connections-ui.js (always POST)
    for (const m of src.matchAll(/(?<![\w.$])(api|post)\(/g)) {
      if (m[1] === 'post' && !rel.endsWith('connections-ui.js')) continue;
      if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue;
      const args = splitArgs(src.slice(m.index + m[0].length)); if (!args[0]) continue;
      if (args[0].trim() === 'base + p') continue; // the helper's own definition, not a call
      let paths = toPath(args[0], bases.length ? bases : ['']); if (!paths) continue;
      if (m[1] === 'post' && bases.length) paths = paths.flatMap((x) => bases.map((b) => b + x));
      if (m[1] === 'api' && rel.endsWith('connections-ui.js') && paths.every((x) => /^(\/learner|\/guardian)/.test(x) === false && x.startsWith('/') === false)) continue;
      const opts = args[1] || ''; const method = m[1] === 'post' ? 'POST' : ((/method:\s*(?:'(\w+)'|`(\w+)`|(bookmarked)\s*\?\s*'(\w+)')/.exec(opts)) ? null : 'GET');
      const methods = m[1] === 'post' ? ['POST'] : method === 'GET' ? ['GET'] : [...opts.matchAll(/'(GET|POST|PUT|PATCH|DELETE)'/g)].map((x) => x[1]);
      for (let p of paths) { if (m[1] === 'api' && bases.length && !p.startsWith('/learner') && !p.startsWith('/guardian')) { /* absolute api path inside the shared module */ } if (!p.startsWith('/')) continue; for (const meth of (methods.length ? methods : ['GET'])) calls.push({ file: rel, method: meth, path: p }); }
    }
  }
  return calls;
}
module.exports = { clientCalls, CLIENT, walk };
