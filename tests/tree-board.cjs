#!/usr/bin/env node
/* A board shaped like an issue tree: a core claim, sub-claims stacked under it, directions beside it.
 * - A relation's label never sits on a card: a line that runs behind stacked cards slides its label clear.
 * - A notepad brief is not a claim until a direction is built on it, so it does not move the board to Explore.
 * - A direction's foot with an action and a counter keeps the counter's words whole.
 *   node tests/tree-board.cjs   (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
(async () => {
  const srv = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); } r.writeHead(404); r.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort()); await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
    const ids = await p.evaluate(() => { persistNow(); board = blank('Tree'); sel = [];
      const brief = node('notepad', { title: 'Brief', text: 'Which wedge first?', weight: 'proposed' }, { x: 60, y: 100 });
      const st = boardStage().stage;
      const gov = node('idea', { text: 'Controllers will pay for a close agent.' }, { x: BAY + 60, y: 100 });
      const h1 = node('idea', { text: 'Bank rec is the biggest block of close time.' }, { x: BAY + 60, y: 380 });
      const h2 = node('idea', { text: 'Controllers can sign without the CFO.' }, { x: BAY + 60, y: 640 });
      const e2 = node('note', { title: 'Procurement', text: 'GL tools need the CFO.', weight: 'reported' }, { x: 60, y: 640 });
      makeRelation(h1.id, gov.id, { rel: 'supports' }); makeRelation(h2.id, gov.id, { rel: 'supports' }); makeRelation(e2.id, h2.id, { rel: 'conflicts' });
      const dB = node('direction', { idea: gov.id, letter: 'B', title: 'Partner with mid-tier audit firms', text: 'Resell.', test: 'Fails if neither firm co-sells.' }, { x: BAY + 560, y: 100 });
      edge(gov.id, dB.id); select([dB.id]); adopt(dB); renderAll();
      return { st, brief: brief.id, h1: h1.id, h2: h2.id, gov: gov.id, dB: dB.id }; });
    check('a notepad brief alone leaves the board in Gather', ids.st === 'gather', ids.st);
    check('a notepad with a direction on it counts as a claim', await p.evaluate(i => { const d = node('direction', { idea: i.brief, letter: 'A', title: 'x', text: 'x', test: 'x', status: 'ink' }, { x: 0, y: 0 }); const ok = boardStage().claims.some(n => n.id === i.brief); board.nodes = board.nodes.filter(n => n !== d); return ok; }, ids));
    await p.evaluate(i => { focusNodes([byId(i.gov), byId(i.h2)], 1, 0); renderAll(); }, ids); await p.waitForTimeout(700);
    const over = await p.evaluate(() => { const cards = [...document.querySelectorAll('.card')].map(e => e.getBoundingClientRect());
      return [...document.querySelectorAll('.rel-tag')].map(t => { const r = t.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2; return { t: t.textContent, hit: cards.some(c => cx > c.left && cx < c.right && cy > c.top && cy < c.bottom) }; }); });
    check('no relation label sits on a card, including the line that runs behind the stacked sub-claim', over.length >= 2 && over.every(o => !o.hit), JSON.stringify(over));
    await p.evaluate(i => { focusNodes([byId(i.dB)], 1, 0); renderAll(); }, ids); await p.waitForTimeout(700);
    const ft = await p.evaluate(i => { const el = nodeEl(i.dB), c = el.querySelector('.foot .ev-ctr'); return { txt: c?.textContent, whole: c ? c.scrollWidth <= c.parentElement.clientWidth + 1 && c.getBoundingClientRect().right <= c.parentElement.getBoundingClientRect().right + 1 : false, btn: !!el.querySelector('.foot-branch') }; }, ids);
    check('an adopted direction with a counter keeps "1 counter" whole beside its Prototype button', ft.btn && ft.txt === '1 counter' && ft.whole, JSON.stringify(ft));
    /* the decision as a memo */
    await p.evaluate(i => { byId(i.dB).whyYes = 'Audit firms already sit at the close table.'; renderAll(); }, ids);
    await p.keyboard.press('d'); await p.waitForTimeout(500);
    const memo = await p.evaluate(() => ({ btn: !!document.querySelector('[data-dv-memo]'), md: decisionMemo() }));
    const parts = memo.md.split('**Counters**');
    check('the decision view offers Copy as a memo beside Close', memo.btn, '');
    check('the memo leads with the choice, then why and what it rests on', /^# Tree/.test(memo.md) && /## B · Partner with mid-tier audit firms/.test(memo.md) && /\*\*Why\*\*: Audit firms already sit/.test(memo.md) && /\*\*Rests on\*\*:/.test(memo.md), memo.md);
    check('counters are listed apart from the sources, with their label', parts.length === 2 && !/Procurement/.test(parts[0].split('**Rests on**')[1] || '') && /Procurement \(Reported\)/.test(parts[1]), memo.md);
    await p.click('[data-dv-memo]'); await p.waitForTimeout(400);
    check('Copy as a memo says it copied', await p.evaluate(() => /Copied as a memo/.test(document.body.innerText)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    check('no page errors', !errs.length, errs.join(' | '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
