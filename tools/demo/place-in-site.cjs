#!/usr/bin/env node
/* Puts the built demo (dist/demo) inside the website's publish folder at /demo/, so it is served from the site's own
 * domain. Pages reads only the root _headers, so the demo's rules move there, scoped to /demo/*: its strict CSP
 * (connect-src 'self', "nothing leaves your browser") applies to the demo only, never to the rest of the site.
 * Headers the site already sets on /* (nosniff) are left out so they aren't sent twice.
 *   node tools/demo/place-in-site.cjs <site publish folder>      (after node tools/demo/build.mjs --release) */
const fs = require('fs'), path = require('path');
const out = process.argv[2];
if (!out || !fs.existsSync(out)) { console.error('usage: place-in-site.cjs <site publish folder>'); process.exit(1); }
const SRC = path.resolve(__dirname, '..', '..', 'dist', 'demo'), DEST = path.join(out, 'demo');
if (!fs.existsSync(path.join(SRC, 'index.html'))) { console.error('no dist/demo/index.html: build the demo first'); process.exit(1); }
fs.rmSync(DEST, { recursive: true, force: true });
fs.cpSync(SRC, DEST, { recursive: true });
for (const f of ['_headers', '_redirects', 'robots.txt']) fs.rmSync(path.join(DEST, f), { force: true });
const siteHeaders = fs.existsSync(path.join(out, '_headers')) ? fs.readFileSync(path.join(out, '_headers'), 'utf8') : '';
const already = new Set([...siteHeaders.matchAll(/^\/\*\s*\n((?:[ \t]+.*\n?)*)/gm)].flatMap(m => m[1].split('\n').map(l => l.split(':')[0].trim().toLowerCase()).filter(Boolean)));
const lines = ['', '# The in-browser demo at /demo/ (from demo/site/_headers, written by tools/demo/place-in-site.cjs)'];
for (const line of fs.readFileSync(path.join(SRC, '_headers'), 'utf8').split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  if (!/^\s/.test(line)) { lines.push('', '/demo' + line.trim()); continue; }
  if (already.has(line.split(':')[0].trim().toLowerCase())) continue;
  lines.push(line);
}
fs.writeFileSync(path.join(out, '_headers'), siteHeaders.replace(/\s*$/, '\n') + lines.join('\n') + '\n');
console.log(`[demo] placed dist/demo at ${path.relative(process.cwd(), DEST) || DEST}/ with its headers scoped to /demo/*`);
