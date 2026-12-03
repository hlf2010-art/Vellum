#!/usr/bin/env node
/* The Start a board dialog, cut to what starting needs: a title and a close button, four template tiles (name + icon,
 * the blurb only as a tooltip), the product type when it applies, one brief box, Constraints folded behind one quiet
 * button, and one primary button. /template keeps its one warning line and shows constraints open.
 *   node tests/start-board.cjs            (from the repo root)
 *   SHOTS=dir node tests/start-board.cjs  (also saves light/dark, en/zh screenshots) */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.method === 'GET' && req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
async function open(browser, base, { theme = 'light', lang = 'en', width = 1440 } = {}) {
  const c = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort());
  await c.route(/wikipedia\.org/, r => r.abort());
  const p = await c.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2000);
  if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(2000); }
  return p;
}
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const r = await p.evaluate(() => { const b = dlg.getBoundingClientRect(); return { x: b.x - 24, y: b.y - 24, width: b.width + 48, height: b.height + 48 }; }); await p.screenshot({ path: path.join(SHOTS, name + '.png'), clip: r }); };
const state = p => p.evaluate(() => {
  const vis = el => !!el && !el.closest('[hidden]') && el.getClientRects().length > 0;
  const tiles = [...dlg.querySelectorAll('[data-tpl]')];
  const tops = new Set(tiles.map(t => Math.round(t.getBoundingClientRect().top)));
  const over = [...dlg.querySelectorAll('.tpl-card b, .tpl-more, [data-tpl-go], .sh-id h2, .sh-id small')].filter(e => vis(e) && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent);
  const go = dlg.querySelector('[data-tpl-go]'), foot = go.parentElement.getBoundingClientRect();
  return {
    open: dlg.open, badge: !!dlg.querySelector('.sh-head .mem-badge'), sub: vis(dlg.querySelector('.sh-id small')) ? dlg.querySelector('.sh-id small').textContent : '',
    close: vis(dlg.querySelector('.sh-x')), footBtns: [...go.parentElement.querySelectorAll('button')].filter(vis).length,
    goRight: Math.abs(foot.right - go.getBoundingClientRect().right) < 40, blurbs: dlg.querySelectorAll('.tpl-card small').length,
    titles: tiles.every(t => t.title.length > 10), rows: tops.size, helper: [...dlg.querySelectorAll('.mem-scope')].filter(vis).length,
    more: vis(dlg.querySelector('[data-tpl-more]')), cons: vis(dlg.querySelector('#tplCons')), brief: vis(dlg.querySelector('#tplBrief')),
    focus: document.activeElement?.id || '', over
  };
});

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [theme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'zh'], ['dark', 'zh']]) {
      const tag = `${theme} ${lang}`;
      const p = await open(browser, base, { theme, lang });
      await p.evaluate(() => newBoardDialog()); await p.waitForTimeout(400);
      let s = await state(p);
      check(`[${tag}] the dialog opens on Product design with the brief focused`, s.open && s.brief && s.focus === 'tplBrief', JSON.stringify(s));
      check(`[${tag}] no header badge, no subtitle`, !s.badge && !s.sub, JSON.stringify(s));
      check(`[${tag}] one way to close (×) and one button in the footer, on the right`, s.close && s.footBtns === 1 && s.goRight, JSON.stringify(s));
      check(`[${tag}] template tiles carry a name only, the blurb is a tooltip`, !s.blurbs && s.titles, JSON.stringify(s));
      check(`[${tag}] the template tiles sit in one row`, s.rows === 1, JSON.stringify(s));
      check(`[${tag}] no helper lines beside fields`, !s.helper, JSON.stringify(s));
      check(`[${tag}] constraints are folded behind one button`, s.more && !s.cons, JSON.stringify(s));
      check(`[${tag}] nothing overflows`, !s.over.length, JSON.stringify(s.over));
      await shot(p, `${theme}-${lang}-1-start`);
      await p.click('[data-tpl-more]'); await p.waitForTimeout(150); s = await state(p);
      check(`[${tag}] + Constraints opens the field and puts the cursor in it`, !s.more && s.cons && s.focus === 'tplCons', JSON.stringify(s));
      await p.click('[data-tpl="aiproduct"]'); await p.waitForTimeout(150);
      await shot(p, `${theme}-${lang}-2-constraints-open`);
      await p.click('[data-tpl="blank"]'); await p.waitForTimeout(100); s = await state(p);
      check(`[${tag}] Blank hides constraints while they are empty`, !s.more && !s.cons, JSON.stringify(s));
      if (theme === 'light' && lang === 'en') {
        await p.click('[data-tpl="product"]'); await p.fill('#tplBrief', 'A foldable stool'); await p.fill('#tplCons', 'Under 2 kg');
        await p.click('[data-tpl-go]'); await p.waitForTimeout(700);
        const b = await p.evaluate(() => ({ t: board.template?.id, c: board.constraints, open: dlg.open }));
        check('Create board makes the board with the brief and constraints', !b.open && b.t === 'product' && b.c === 'Under 2 kg', JSON.stringify(b));
        await p.evaluate(() => newBoardDialog({ apply: true })); await p.waitForTimeout(300); s = await state(p);
        check('/template keeps its one warning line, no brief, constraints open', /cards stay as they are/i.test(s.sub) && !s.brief && s.cons && !s.more, JSON.stringify(s));
        await shot(p, `${theme}-${lang}-3-template`);
        await p.keyboard.press('Escape'); await p.waitForTimeout(200);
        check('Esc closes it', !(await p.evaluate(() => dlg.open)));
        const m = await open(browser, base, { theme, lang, width: 420 });
        await m.evaluate(() => newBoardDialog()); await m.waitForTimeout(300); s = await state(m);
        check('on a phone the tiles fold into two rows and nothing overflows', s.rows === 2 && !s.over.length, JSON.stringify(s));
        await m.context().close();
      }
      check(`[${tag}] no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
