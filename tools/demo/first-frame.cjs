#!/usr/bin/env node
/* Records the demo board's frame (lane bands and headers, board title, where the opening camera starts) so the build
 * can paint it before the app's code has downloaded. The app then draws the same frame on top and its cards fade in.
 *   LAZY=0 node tools/demo/build.mjs && node tools/demo/first-frame.cjs     (needs playwright; writes demo/first-frame.json)
 * Re-run after changing the demo board, lane copy or the opening shot. tests/demo-mode.cjs fails when the painted
 * frame and the app's first frame differ, so a stale file is caught instead of showing a jump. */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'demo', 'first-frame.json');

(async () => {
  if (/vlFrame/.test(fs.readFileSync(path.join(ROOT, 'dist/demo/index.html'), 'utf8'))) throw new Error('dist/demo already paints a frame: build with FRAME=0 first');
  const srv = await require('./serve.cjs').start(0), base = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch();
  const out = {};
  for (const lang of ['en', 'zh']) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto(`${base}?lang=${lang}`); await p.waitForTimeout(1500);
    /* the same expressions openingShot() uses for the demo board, read from the app itself */
    out[lang] = await p.evaluate(() => {
      const vis = visibleNodes(), all = bbox(vis), ex = vis.filter(n => n.type === 'idea' || n.type === 'direction'), eb = bbox(ex.length ? ex : vis);
      return {
        title: document.getElementById('projectName').textContent,
        bays: [...document.getElementById('bays').children].map(e => e.outerHTML).join(''),
        open: [all.x0 - 200, all.y0 - 300, all.x1 + 800, all.y1 + 200, 0.6],
        calm: [-20, -150, zoneX(4) - 20, 1200, 0.95],
        phone: [eb.x0 - 20, eb.y0 - 40, eb.x1 + 20, eb.y0 + 900, 0.9],
      };
    });
    await p.close();
  }
  await b.close(); srv.close();
  fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
  console.log(`wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1e3).toFixed(1)} kB)`);
})();
