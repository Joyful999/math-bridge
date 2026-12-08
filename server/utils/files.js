'use strict';
const path = require('path');
// Identify the real file type from its first bytes; never trust the client-supplied name or MIME type.
function detectType(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf.slice(0, 4).toString('latin1') === '%PDF') return { mime: 'application/pdf', ext: '.pdf' };
  if (buf[0] === 0x89 && buf.slice(1, 4).toString('latin1') === 'PNG') return { mime: 'image/png', ext: '.png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  return null;
}
// Resolve a stored relative path and refuse anything that escapes the uploads directory.
function safeResolve(root, rel) {
  const full = path.resolve(root, rel);
  return full.startsWith(path.resolve(root) + path.sep) ? full : null;
}
module.exports = { detectType, safeResolve };
