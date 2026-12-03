#!/usr/bin/env node
/* Minifies the website's stylesheet and script in place, for the deploy only (the repo keeps the readable source).
 *   node tools/website/minify.mjs [dir]      dir defaults to website/
 * Whitespace and comments only: no target, so esbuild lowers no syntax and the page behaves exactly as the source.
 * Saves about a quarter of styles.css (render-blocking) and site.js after Cloudflare's own compression. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.resolve(process.argv[2] || path.join(ROOT, 'website'));
const br = b => zlib.brotliCompressSync(b).length;
for (const [file, loader] of [['styles.css', 'css'], ['site.js', 'js']]) {
  const p = path.join(DIR, file);
  const src = fs.readFileSync(p, 'utf8');
  const { code } = await esbuild.transform(src, { loader, minify: true, legalComments: 'none', charset: 'utf8' });
  fs.writeFileSync(p, code);
  console.log(`[website] ${file}: ${(br(src) / 1e3).toFixed(1)} kB → ${(br(code) / 1e3).toFixed(1)} kB brotli`);
}
