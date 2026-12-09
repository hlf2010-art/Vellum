#!/usr/bin/env node
/* Home-screen icons for the web app, drawn from the one icon source (studio/macos-app/brand/sympo-icon.svg).
 * iOS and Android cut their own corners, so the tile here is a full-bleed square: no rounded clip, no hairline edge.
 * The mark already sits inside the maskable safe circle (radius 40 of 100), so one drawing serves every size.
 *   node tools/app/render-icons.cjs       (needs Playwright's Chromium; writes tools/app/icons/*.png, commit them)
 */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(path.join(ROOT, 'studio/macos-app/brand/sympo-icon.svg'), 'utf8');
function fullBleed(svg) {
  const out = svg
    .replace(/<rect width="100" height="100" rx="[\d.]+"\/>/, '<rect width="100" height="100"/>')   // tile clip: square
    .replace(/<rect x="\.4" y="\.4"[^>]*\/>/, '');                                                   // drop the hairline edge
  if (out === svg || /rx="22/.test(out)) throw new Error('sympo-icon.svg changed shape; update render-icons.cjs');
  return out;
}
const SIZES = { 'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512 };
(async () => {
  const svg = fullBleed(src);
  fs.writeFileSync(path.join(__dirname, 'icons/icon.svg'), svg + '\n');
  const b = await chromium.launch();
  for (const [name, px] of Object.entries(SIZES)) {
    const p = await b.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
    await p.setContent(`<html><body style="margin:0;background:#101114">${svg.replace('<svg ', `<svg width="${px}" height="${px}" `)}</body></html>`);
    await p.screenshot({ path: path.join(__dirname, 'icons', name), clip: { x: 0, y: 0, width: px, height: px } });
    await p.close();
  }
  await b.close();
  console.log('icons written:', Object.keys(SIZES).join(', '));
})();
