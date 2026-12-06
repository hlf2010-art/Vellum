#!/usr/bin/env node
/* Minifies the website's stylesheet and script in place, then stamps every asset link with that file's own hash.
 * For the deploy only (the repo keeps the readable source).
 *   node tools/website/minify.mjs [dir]      dir defaults to website/
 * Whitespace and comments only: no target, so esbuild lowers no syntax and the page behaves exactly as the source.
 * Saves about a quarter of styles.css (render-blocking) and site.js after Cloudflare's own compression.
 * Stamping: the sympoai.com zone hands out site.js and styles.css with a 4-hour browser cache whatever _headers says,
 * so a browser kept the old script beside a new page and the animations died (2026-12-04, again 2026-12-06).
 * Every `site.js?v=`, `styles.css?v=` and `fonts/*.woff2?v=` in the pages and stylesheet now carries a hash of the
 * file actually shipped, so a changed file always gets a new URL and nobody has to remember to bump it. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.resolve(process.argv[2] || path.join(ROOT, 'website'));
const br = b => zlib.brotliCompressSync(b).length;
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 10);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pages = fs.readdirSync(DIR).filter(f => f.endsWith('.html')).map(f => path.join(DIR, f));
const stamp = (files, name, v) => {
  const re = new RegExp(`(${esc(name)})\\?v=[^"')\\s]*`, 'g');
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    const t = s.replace(re, `$1?v=${v}`);
    if (t !== s) fs.writeFileSync(f, t);
  }
};

// Fonts first: their links live in styles.css (and a preload in the pages), which is hashed after.
const fontDir = path.join(DIR, 'fonts');
for (const font of fs.existsSync(fontDir) ? fs.readdirSync(fontDir).filter(f => f.endsWith('.woff2')) : []) {
  stamp([path.join(DIR, 'styles.css'), ...pages], `fonts/${font}`, hash(path.join(fontDir, font)));
}

for (const [file, loader] of [['styles.css', 'css'], ['site.js', 'js']]) {
  const p = path.join(DIR, file);
  const src = fs.readFileSync(p, 'utf8');
  const { code } = await esbuild.transform(src, { loader, minify: true, legalComments: 'none', charset: 'utf8' });
  fs.writeFileSync(p, code);
  const v = hash(p);
  stamp(pages, file, v);
  console.log(`[website] ${file}: ${(br(src) / 1e3).toFixed(1)} kB → ${(br(code) / 1e3).toFixed(1)} kB brotli, ?v=${v}`);
}
