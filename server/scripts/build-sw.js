'use strict';
// Rewrites the BUILD block in client/service-worker.js: the list of files to cache and a version derived from their contents.
// Run after changing any client file that should work offline:  npm run build:sw
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CLIENT = path.join(__dirname, '..', '..', 'client');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const web = (f) => '/' + path.relative(CLIENT, f).split(path.sep).join('/');

// Pages learners need offline. Other pages fall back to /offline.html.
const PAGES = ['index.html', 'offline.html', 'learner/lessons.html', 'learner/lesson-view.html', 'learner/downloads.html', 'learner/dashboard.html', 'learner/quiz.html', 'learner/assignments.html'];
const assets = walk(path.join(CLIENT, 'assets')).filter((f) => /\.(css|js|png)$/.test(f));
const files = ['/', ...PAGES.map((p) => '/' + p), '/manifest.json', ...assets.map(web)].filter((v, i, a) => a.indexOf(v) === i);
const fileOf = (u) => (u === '/' ? path.join(CLIENT, 'index.html') : path.join(CLIENT, u));

const h = crypto.createHash('sha256');
for (const u of files.slice().sort()) { if (fs.existsSync(fileOf(u))) { h.update(u); h.update(fs.readFileSync(fileOf(u))); } else console.warn('missing (skipped):', u); }
const version = h.digest('hex').slice(0, 10);
const present = files.filter((u) => fs.existsSync(fileOf(u)));

const sw = path.join(CLIENT, 'service-worker.js');
const src = fs.readFileSync(sw, 'utf8');
if (process.argv.includes('--check')) { // used by `npm run check`: fail if the cached-file list or version is out of date
  const cur = /const VERSION = '([^']+)'/.exec(src)?.[1];
  if (cur !== version) { console.error(`service-worker.js is stale (has ${cur}, files give ${version}). Run: npm run build:sw`); process.exit(1); }
  console.log(`service-worker.js is up to date (${version})`); process.exit(0);
}
const block = `/*BUILD:START*/\nconst VERSION = '${version}';\nconst PRECACHE = ${JSON.stringify(present, null, 1).replace(/\n\s*/g, ' ')};\n/*BUILD:END*/`;
fs.writeFileSync(sw, src.replace(/\/\*BUILD:START\*\/[\s\S]*?\/\*BUILD:END\*\//, block));
console.log(`service-worker.js: version ${version}, ${present.length} files cached`);
