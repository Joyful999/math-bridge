'use strict';
// Reads the backend route files (no running server, no database) and returns every endpoint with its method and path.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ROUTE = /\b(?:router|r)\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
// Several routes can share one source line, so each route's "line" text runs only up to the next route on that line.
function routesIn(file) {
  const src = read(file); const ms = [...src.matchAll(ROUTE)];
  return ms.map((m, i) => { const eol = src.indexOf('\n', m.index); const end = Math.min(eol < 0 ? src.length : eol, ms[i + 1] && ms[i + 1].index > m.index && ms[i + 1].index < (eol < 0 ? src.length : eol) ? ms[i + 1].index : Infinity);
    return { method: m[1].toUpperCase(), path: m[2], line: src.slice(m.index + m[0].length, end) }; });
}

const norm = (p) => (p.length > 1 ? p.replace(/\/$/, '') : p);
function staticRoutes() {
  const mounts = [...read('app.js').matchAll(/api\.use\('([^']+)',\s*require\('\.\/routes\/([\w.]+)'\)\)/g)].map((m) => ({ prefix: m[1] === '/' ? '' : m[1], file: `routes/${m[2]}.js` }));
  const rows = []; const shared = routesIn('routes/identity.shared.js');
  for (const m of mounts) for (const r of routesIn(m.file)) { if (/^\/children\/:id\/identity$/.test(r.path)) continue; rows.push({ method: r.method, path: norm(m.prefix + r.path), file: m.file, line: r.line }); }
  for (const base of ['/learner/identity', '/guardian/children/:id/identity']) for (const r of shared) rows.push({ method: r.method, path: norm(base + r.path), file: 'routes/identity.shared.js', line: r.line });
  return rows;
}
// Does a concrete/normalised client path fit a route pattern? Client ':p' (an interpolated value) fits any segment; route ':x' fits any segment.
function matches(routePath, clientPath) {
  const a = routePath.split('/'), b = clientPath.split('/'); if (a.length !== b.length) return false;
  return a.every((seg, i) => seg.startsWith(':') || b[i] === ':p' || seg === b[i]);
}
module.exports = { staticRoutes, routesIn, matches };
