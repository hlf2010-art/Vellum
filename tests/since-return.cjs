#!/usr/bin/env node
/* Since you were last here: one line when a board opens, only when something that arrived while you were away bears
 * on a decision. Nothing on a board never opened before, nothing when the new cards came before you left, nothing for
 * new cards that touch no decision. Its button opens the Decisions panel. Leaving a board (switching away, hiding the
 * window) marks it seen.
 *   node tests/since-return.cjs   (from the repo root)      SHOTS=dir also saves screenshots (light/dark, en/zh)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.out) span')].map(s => s.textContent));
    const reset = () => p.evaluate(() => { board = sampleShowcase(); sel = []; renderAll(); document.querySelectorAll('#toasts .toast').forEach(t => t.remove()); apiCfg = { enabled: false, baseUrl: '', model: '', key: '' }; aiPref = 'local'; store.del(seenKey(board.id)); });

    await reset();
    check('a board never opened before says nothing', await p.evaluate(() => greetReturn()) === null);

    /* seen an hour ago, then a counter arrives "while away" */
    const away = await p.evaluate(() => {
      store.set(seenKey(board.id), NOW() - 3600000);
      const d = decisionsNow()[0];
      const e = node('source', { title: 'Playtest 4: the pager cue read as a battery light', text: '5 of 8 thought it meant low battery.', weight: 'observed' }, { x: 120, y: 1600 });
      makeRelation(e.id, d.dir.id, { via: 'wire' }).e.rel = 'conflicts'; renderAll();
      return greetReturn();
    });
    const t1 = await toasts();
    check('a counter that arrived while away gets one line', away && away.cards === 1 && away.decisions === 1 && away.ctr, JSON.stringify(away));
    check('the line says it pushes back on a decision', t1.some(t => /Since you were last here: 1 new card pushes back on 1 decision/.test(t)), JSON.stringify(t1));
    await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].find(t => /Since you were last here/.test(t.textContent))?.querySelector('button')?.click());
    await p.waitForTimeout(400);
    check('its button opens the Decisions panel', await p.evaluate(() => decOpen && !$('decPanel').hidden));
    await p.evaluate(() => openDecisions(false));

    /* the same card, but you left after it came: nothing */
    await p.evaluate(() => { document.querySelectorAll('#toasts .toast').forEach(t => t.remove()); store.set(seenKey(board.id), NOW() + 1000); });
    check('cards that came before you left say nothing', await p.evaluate(() => greetReturn()) === null);

    /* a new card that touches no decision: nothing */
    await reset();
    const loose = await p.evaluate(() => { store.set(seenKey(board.id), NOW() - 3600000); node('note', { text: 'Lunch order for Friday' }, { x: 6000, y: 6000 }); renderAll(); return greetReturn(); });
    check('a new card that touches no decision says nothing', loose === null, JSON.stringify(loose));

    /* leaving marks the board seen */
    const left = await p.evaluate(() => { store.del(seenKey(board.id)); markBoardSeen(); return +store.get(seenKey(board.id), 0) > NOW() - 5000; });
    check('leaving a board marks it seen', left);

    /* Chinese */
    await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(2200);
    await reset();
    await p.evaluate(() => { store.set(seenKey(board.id), NOW() - 3600000); const d = decisionsNow()[0]; const e = node('source', { title: '第 4 次试玩', text: '8 人里 5 人以为是低电量。', weight: 'observed' }, { x: 120, y: 1600 }); makeRelation(e.id, d.dir.id, { via: 'wire' }).e.rel = 'supports'; renderAll(); greetReturn(); });
    const t2 = await toasts();
    check('Chinese line reads naturally', t2.some(t => /上次之后：1 张新卡片关系到 1 个决定。/.test(t)), JSON.stringify(t2));

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
        await p.evaluate(l => store.set('.lang', l), lang); await p.reload(); await p.waitForTimeout(2200);
        await reset();
        await p.evaluate(theme => { document.documentElement.dataset.theme = theme; store.set(seenKey(board.id), NOW() - 3600000); const d = decisionsNow()[0]; const e = node('source', { title: uiLang() === 'zh' ? '第 4 次试玩：提示被当成电量灯' : 'Playtest 4: the pager cue read as a battery light', text: '5/8', weight: 'observed' }, { x: 120, y: 1600 }); makeRelation(e.id, d.dir.id, { via: 'wire' }).e.rel = 'conflicts'; renderAll(); document.querySelectorAll('#toasts .toast').forEach(t => t.remove()); greetReturn(); }, theme);
        await p.waitForTimeout(500);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-since-return.png`) });
      }
    }
    check('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
