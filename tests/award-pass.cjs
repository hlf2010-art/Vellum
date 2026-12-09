#!/usr/bin/env node
/* The award pass (30 Nov 2026): lane titles sit just above their cards; the walkthrough's snap step points at a real
 * snapped pair in the sample (gliding to it when it is off screen); the ⌘K hint steps back once learned; the sample's
 * link card embeds no live page; the Decisions panel has no subtitle under its title (Mars, 30 Nov: no non-essential subtitles); the first view cuts
 * no card at its right edge; the sample is in sentence case, and in Chinese when the interface is; far out, every card
 * keeps its shape (words greeked into bars, name on top), and a card too narrow for its name keeps only its shape.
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
  await p.goto(url); await p.waitForTimeout(1800); await p.waitForFunction(() => !camAnim, null, { timeout: 10000 }); return p; // the opening shot has landed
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
      const cutR = await p.evaluate(() => { const v = viewRect(), R = v.w - v.right; return [...document.querySelectorAll('#nodes .card')].map(e => e.getBoundingClientRect()).filter(r => r.left < R - 4 && r.right > R + 4 && r.bottom > 0 && r.top < innerHeight).length });
      check(`[${tag}] the first view cuts no card at its right edge`, cutR === 0, String(cutR));
      const sc = await p.evaluate(() => { const bad = []; for (const n of board.nodes) { const t = [n.title, n.text].filter(Boolean).join(' '); if (/[A-Z][a-z]+ [A-Z][a-z]+ [A-Z][a-z]+/.test(n.title || '') && !/^cost\.py$/.test(n.title)) bad.push(n.title) } return { bad, zh: uiLang() === 'zh' ? board.nodes.filter(n => n.title && !/[\u4e00-\u9fff]/.test(n.title) && !/\.(py|md|html)$/.test(n.title) && !['print', 'proof', 'frame'].includes(n.type)).map(n => n.title) : [] } });
      check(`[${tag}] sample titles are in sentence case, and in Chinese when the interface is`, !sc.bad.length && !sc.zh.length, JSON.stringify(sc));
      const pair = await p.evaluate(() => board.edges.filter(e => isRelEdge(e) && isBonded(e)).length);
      check(`[${tag}] the sample has a snapped pair to show`, pair >= 1, String(pair));
      const lnk = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'link'); return !!(n && nodeEl(n.id)?.querySelector('iframe')) });
      check(`[${tag}] the sample's link card embeds no live page`, !lnk);
      await p.evaluate(() => { store.set('.tourDone', false); startTour({ force: true }); tourNext() }); await p.waitForTimeout(1800);
      const t = await p.evaluate(() => { const e = board.edges.find(e => isRelEdge(e) && isBonded(e)), h = document.querySelector('.tour-hole').getBoundingClientRect(), op = getComputedStyle(document.querySelector('.tour-hole')).opacity;
        const rs = [nodeEl(e.a), nodeEl(e.b)].map(x => x.getBoundingClientRect()), card = document.querySelector('.tour-card').getBoundingClientRect();
        const inside = rs.every(r => r.left >= h.left - 1 && r.right <= h.right + 1 && r.top >= h.top - 1 && r.bottom <= h.bottom + 1);
        const cover = !(card.right < h.left || card.left > h.right || card.bottom < h.top || card.top > h.bottom);
        return { k: TOUR_STEPS[tourAt]?.k, op, inside, cover } });
      check(`[${tag}] the snap step spotlights the whole snapped pair, its card beside it`, t.k === 'snap' && t.op === '1' && t.inside && !t.cover, JSON.stringify(t));
      await p.evaluate(() => endTour());
      if (lang === 'zh') {
        await p.evaluate(() => openDecisions()); await p.waitForTimeout(500);
        const dv = await p.evaluate(() => ({ title: document.querySelector('.dv-t b')?.textContent, sub: !!document.querySelector('.dv-t small') }));
        check('[zh] the Decisions panel is its title alone, no subtitle', dv.title === '决定' && !dv.sub, JSON.stringify(dv));
      }
      // far zoom (Mars, 1 Dec: "zoomed out this far, the table disappears"): every card keeps its shape, words become quiet bars
      await p.evaluate(() => { const g = board.nodes.find(n => n.type === 'note'); makeTableCard({ columns: [{ name: 'Plan' }, { name: 'Price' }, { name: 'Would pay' }], rows: [['Free', '0', '62%'], ['Solo', '8', '41%'], ['Pro', '12', '33%'], ['Team', '24', '18%']] }, { title: 'Pricing survey', source: { kind: 'csv', name: 'p.csv' }, at: { x: g.x - 200, y: g.y + 300 } }); renderAll() });
      const zoomTo = z => p.evaluate(z => { const ns = board.nodes.filter(n => n.type !== 'group'), mx = Math.min(...ns.map(n => n.x)), my = Math.min(...ns.map(n => n.y)); cam = { s: z, x: 120 - mx * z, y: 170 - my * z }; paintCam() }, z);
      await zoomTo(.6); await p.waitForTimeout(400); await zoomTo(.37); await p.waitForTimeout(700);
      const far = await p.evaluate(() => { const blank = [], greek = [], cs = e => getComputedStyle(e);
        for (const n of board.nodes) { if (['group', 'note', 'print'].includes(n.type)) continue; const el = nodeEl(n.id); if (!el) continue;
          const body = el.querySelector(':scope>.in'), shown = body && cs(body).opacity === '1' && [...body.children].some(c => !c.matches('.foot') && cs(c).opacity === '1' && c.getBoundingClientRect().height > 2);
          if (!shown) blank.push(n.type + ':' + n.id);
          const w = [...el.querySelectorAll('h4,p,td,li,.kb-item,.notepad-body')].find(e => e.textContent.trim() && !e.closest('.far-lbl'));
          if (w && !(/(\/ 0\)|, 0\))$/.test(cs(w).webkitTextFillColor) && cs(body).textDecorationLine === 'line-through')) greek.push(n.type + ':' + cs(w).webkitTextFillColor + '/' + cs(body).textDecorationLine) }
        const t = board.nodes.find(n => n.type === 'table'), te = nodeEl(t.id), lb = te.querySelector('.far-lbl'), foot = te.querySelector('.foot');
        const note = board.nodes.find(n => n.type === 'note'), nt = nodeEl(note.id).querySelector('h4[data-edit="text"]');
        return { blank, greek, far: world.classList.contains('far'), table: { rows: te.querySelectorAll('.tbl tbody tr').length, wrap: cs(te.querySelector('.tbl-wrap')).opacity, name: lb?.textContent, nameOp: lb && cs(lb).opacity, foot: foot && cs(foot).opacity },
          note: nt && !/(\/ 0\)|, 0\))$/.test(cs(nt).webkitTextFillColor) } });
      check(`[${tag}] far out, no card is a blank box: each keeps its shape under its name`, far.far && !far.blank.length, JSON.stringify(far.blank));
      check(`[${tag}] far out, a card's words become quiet bars (greeked), not tiny unreadable text`, !far.greek.length, JSON.stringify(far.greek));
      check(`[${tag}] far out, a table still shows its rows with its name on top; the byline steps back`, far.table.rows === 4 && far.table.wrap === '1' && /Pricing survey/.test(far.table.name || '') && +far.table.nameOp > .95 && far.table.foot === '0', JSON.stringify(far.table));
      check(`[${tag}] a sticky keeps its own words far out (they are its name)`, far.note, JSON.stringify(far.note));
      await zoomTo(.15); await p.waitForTimeout(700);
      const tiny = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'source'), lb = nodeEl(n.id).querySelector('.far-lbl'); return { w: nodeW(n) * cam.s, off: lb.classList.contains('off'), op: getComputedStyle(lb).opacity } });
      check(`[${tag}] a card too narrow on screen for its name keeps only its shape (the label steps away)`, tiny.w < 80 && tiny.off && tiny.op === '0', JSON.stringify(tiny));
      await zoomTo(.6); await p.waitForTimeout(700);
      const back = await p.evaluate(() => { const t = board.nodes.find(n => n.type === 'table'), el = nodeEl(t.id), c = getComputedStyle(el.querySelector('.tbl tbody td')); return { far: world.classList.contains('far'), fill: c.webkitTextFillColor, deco: getComputedStyle(el.querySelector(':scope>.in')).textDecorationLine } });
      check(`[${tag}] zooming back in, the words return (no bars left behind)`, !back.far && !/(\/ 0\)|, 0\))$/.test(back.fill) && back.deco === 'none', JSON.stringify(back));
      check(`[${tag}] no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    const p = await open(browser, base);
    /* look at empty board: the hint also steps aside while a card sits under it (review 12-06 L) */
    const clear = () => p.evaluate(async () => { cam.x += 2000; paintCam(); await new Promise(r => setTimeout(r, 120)); });
    const hintOp = () => p.evaluate(() => getComputedStyle(document.querySelector('.pal-hint')).opacity);
    /* put a card right under the hint (where one sits depends on the sample's layout) */
    await p.evaluate(async () => { const h = document.querySelector('.pal-hint').getBoundingClientRect(), n = board.nodes.find(n => n.type === 'synthesis'), r = nodeEl(n.id).getBoundingClientRect();
      cam.x += (h.left + h.width / 2) - (r.left + r.width / 2); cam.y += (h.top + h.height / 2) - (r.top + r.height / 2); paintCam(); await new Promise(r => setTimeout(r, 120)); }); await p.waitForTimeout(400);
    check('a card under the ⌘K hint makes it step aside', await p.evaluate(() => $('line').classList.contains('pal-covered')) && (await hintOp()) === '0');
    await clear(); await p.waitForTimeout(400);
    check('the ⌘K hint shows to begin with, over empty board', (await hintOp()) === '1');
    for (let i = 0; i < 3; i++) { await p.evaluate(() => openPalette()); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150) }
    await p.mouse.move(300, 300); await p.waitForTimeout(400);
    check('after three opens the hint steps back', (await hintOp()) === '0');
    await p.reload(); await p.waitForTimeout(1500); await clear(); await p.waitForTimeout(400);
    check('and stays back after a reload', (await hintOp()) === '0');
    check('no page errors', !p.errors.length, p.errors.join(' | '));
    await p.context().close();
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
