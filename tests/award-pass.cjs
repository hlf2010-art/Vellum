#!/usr/bin/env node
/* The award pass (30 Nov 2026): lane titles sit just above their cards; the walkthrough's snap step points at a real
 * snapped pair in the sample (gliding to it when it is off screen); the ⌘K hint steps back once learned; the sample's
 * link card embeds no live page; the Chinese Decisions subtitle leaves no lone 字 on its last line.
 *   node tests/award-pass.cjs            (from the repo root) */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const serve = () => new Promise(res => { const s = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r) }); s.listen(0, '127.0.0.1', () => res(s)); });
async function open(browser, url, { theme = 'light', lang = 'en' } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
  await c.route(/59631|wikipedia|gdcvault/, r => r.abort());
  if (lang === 'zh') await c.addInitScript(() => { try { localStorage.setItem('vellum-lumen.v1.lang', '"zh"') } catch {} });
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(url); await p.waitForTimeout(1800); return p;
}
(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/Vellum-Lumen.html`;
  const browser = await chromium.launch();
  try {
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const tag = `${theme} ${lang}`, p = await open(browser, base, { theme, lang });
      const gap = await p.evaluate(() => { const h = document.querySelector('.bay-0 .bay-head') || document.querySelector('.bay-head'); const hb = h.getBoundingClientRect().bottom;
        const tops = board.nodes.filter(n => bayOf(n) === 0).map(n => nodeEl(n.id)?.getBoundingClientRect().top).filter(Number.isFinite); return (Math.min(...tops) - hb) / cam.s; });
      check(`[${tag}] the first lane's title sits just above its cards (no empty band)`, gap > 20 && gap < 90, String(gap));
      const pair = await p.evaluate(() => board.edges.filter(e => isRelEdge(e) && isBonded(e)).length);
      check(`[${tag}] the sample has a snapped pair to show`, pair >= 1, String(pair));
      const lnk = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'link'); return !!nodeEl(n.id)?.querySelector('iframe') });
      check(`[${tag}] the sample's link card embeds no live page`, !lnk);
      await p.evaluate(() => { store.set('.tourDone', false); startTour({ force: true }); tourNext(); tourNext() }); await p.waitForTimeout(1800);
      const t = await p.evaluate(() => { const e = board.edges.find(e => isRelEdge(e) && isBonded(e)), h = document.querySelector('.tour-hole').getBoundingClientRect(), op = getComputedStyle(document.querySelector('.tour-hole')).opacity;
        const rs = [nodeEl(e.a), nodeEl(e.b)].map(x => x.getBoundingClientRect()), card = document.querySelector('.tour-card').getBoundingClientRect();
        const inside = rs.every(r => r.left >= h.left - 1 && r.right <= h.right + 1 && r.top >= h.top - 1 && r.bottom <= h.bottom + 1);
        const cover = !(card.right < h.left || card.left > h.right || card.bottom < h.top || card.top > h.bottom);
        return { k: TOUR_STEPS[tourAt]?.k, op, inside, cover } });
      check(`[${tag}] the snap step spotlights the whole snapped pair, its card beside it`, t.k === 'snap' && t.op === '1' && t.inside && !t.cover, JSON.stringify(t));
      await p.evaluate(() => endTour());
      if (lang === 'zh') {
        await p.evaluate(() => openDecisions()); await p.waitForTimeout(500);
        const lines = await p.evaluate(() => { const s = document.querySelector('.dv-t small'); const r = document.createRange(); r.selectNodeContents(s); const rects = [...r.getClientRects()]; const ys = [...new Set(rects.map(x => Math.round(x.top)))]; const last = rects.filter(x => Math.round(x.top) === ys[ys.length - 1]).reduce((w, x) => w + x.width, 0); return { n: ys.length, last } });
        check('[zh] the Decisions subtitle ends on more than a lone 字', lines.n === 1 || lines.last > 40, JSON.stringify(lines));
      }
      check(`[${tag}] no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    const p = await open(browser, base);
    const hintOp = () => p.evaluate(() => getComputedStyle(document.querySelector('.pal-hint')).opacity);
    check('the ⌘K hint shows to begin with', (await hintOp()) === '1');
    for (let i = 0; i < 3; i++) { await p.evaluate(() => openPalette()); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150) }
    await p.mouse.move(300, 300); await p.waitForTimeout(400);
    check('after three opens the hint steps back', (await hintOp()) === '0');
    await p.reload(); await p.waitForTimeout(1500);
    check('and stays back after a reload', (await hintOp()) === '0');
    check('no page errors', !p.errors.length, p.errors.join(' | '));
    await p.context().close();
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
