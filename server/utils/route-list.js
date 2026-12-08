'use strict';
// Lists every route registered on an Express 4 app, with the full path, by walking the router stack.
// Used by the route-audit test so that no endpoint can be added without being deliberately classified.
const unslash = (s) => s.replace(/\\\//g, '/');
function mountPath(layer) {
  let src = layer.regexp && layer.regexp.source; if (!src) return '';
  if (layer.regexp.fast_slash) return '';                                  // app.use(fn) with no path
  src = src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '');       // ^...\/?(?=\/|$)
  let i = 0;
  const param = () => ':' + (((layer.keys || [])[i++] || {}).name || 'param');
  src = src.replace(/\(\?:\\?\/\(\[\^\\?\/\]\+\?\)\)/g, () => '/' + param());
  src = src.replace(/\(\?:\(\[\^\\\/\]\+\?\)\)/g, param);
  return unslash(src);
}
function listRoutes(stack, prefix = '') {
  const out = [];
  for (const layer of stack) {
    if (layer.route) for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: clean(prefix + layer.route.path) });
    else if (layer.name === 'router' && layer.handle && layer.handle.stack) out.push(...listRoutes(layer.handle.stack, prefix + mountPath(layer)));
  }
  return out;
}
const clean = (p) => { const x = p.replace(/\/{2,}/g, '/'); return x.length > 1 ? x.replace(/\/$/, '') : x; };
module.exports = { listRoutes, mountPath };
