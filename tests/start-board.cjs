#!/usr/bin/env node
/* Starting a board never asks what you are making: New board (and the welcome's Start a board) opens a blank board
 * at once. Templates are optional, behind "New from a template…" in the boards menu: a title and a close button,
 * four template tiles (name + icon, the blurb only as a tooltip), the product type when it applies, one brief box,
 * Constraints folded behind one quiet button, and one primary button. /template keeps its one warning line, shows
 * constraints open, and offers Blank (no template).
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
    focus: document.activeElement?.id || '', over, tiles: tiles.map(t => t.dataset.tpl), title: dlg.querySelector('.sh-id h2')?.textContent || ''
  };
});

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [theme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'zh'], ['dark', 'zh']]) {
      const tag = `${theme} ${lang}`;
      const p = await open(browser, base, { theme, lang });
      const before = await p.evaluate(() => board.id);
      await p.click('#projectBtn'); await p.waitForTimeout(300);
      if (SHOTS) await p.screenshot({ path: SHOTS ? path.join(SHOTS, `${theme}-${lang}-0-menu.png`) : undefined, clip: await p.evaluate(() => { const b = document.getElementById('boardsPop').getBoundingClientRect(); return { x: b.x - 16, y: b.y - 16, width: b.width + 32, height: b.height + 32 }; }) }).catch(() => {});
      const menu = await p.evaluate(() => { const pop = document.getElementById('boardsPop'), r = e => e && e.getBoundingClientRect(); const a = pop.querySelector('[data-new]'), t = pop.querySelector('[data-new-tpl]'); return { both: !!a && !!t, after: !!a && !!t && r(t).top > r(a).top, over: [...pop.querySelectorAll('.bp-act span')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent) }; });
      check(`[${tag}] the boards menu has New board, then New from a template…`, menu.both && menu.after && !menu.over.length, JSON.stringify(menu));
      await p.click('#boardsPop [data-new]'); await p.waitForTimeout(700);
      const nb = await p.evaluate(id => ({ fresh: board.id !== id, tpl: board.template || null, nodes: board.nodes.length, dlg: dlg.open, title: board.title, pop: !document.getElementById('boardsPop').hidden }), before);
      check(`[${tag}] New board opens a blank board right away: no dialog, no template, no cards`, nb.fresh && !nb.tpl && !nb.nodes && !nb.dlg && !nb.title && !nb.pop, JSON.stringify(nb));
      const ff = await p.evaluate(() => ({ lanes: !$('bays').hidden && document.querySelectorAll('.bay-head').length > 0, starts: [...document.querySelectorAll('.bay-start')].filter(e => e.getClientRects().length).length, invite: !$('blankInvite').hidden ? $('blankInvite').textContent : '' }));
      check(`[${tag}] a new blank board shows no lanes and no start tiles, only one quiet line`, !ff.lanes && !ff.starts && /mind|在想什么/.test(ff.invite), JSON.stringify(ff));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-0-blank-board.png`) });
      await p.mouse.dblclick(520, 420); await p.waitForTimeout(400); await p.keyboard.type('half a thought'); await p.mouse.click(1100, 700); await p.waitForTimeout(400);
      const st1 = await p.evaluate(() => ({ lanes: !$('bays').hidden, invite: !$('blankInvite').hidden, n: board.nodes.length }));
      check(`[${tag}] a sticky hides the line and keeps the board open (no lanes yet)`, st1.n === 1 && !st1.lanes && !st1.invite, JSON.stringify(st1));
      await p.evaluate(() => pinCard('idea', 'A stool that folds flat', { kind: 'Claim' })); await p.waitForTimeout(500);
      const st2 = await p.evaluate(() => ({ lanes: !$('bays').hidden && document.querySelectorAll('.bay-head').length === 4, ff: !!board.freeform }));
      check(`[${tag}] the first claim brings the lanes in`, st2.lanes && !st2.ff, JSON.stringify(st2));
      await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'idea'); n.tombstone = true; n.status = 'gone'; renderAll(); }); await p.waitForTimeout(300);
      check(`[${tag}] lanes stay once they have arrived`, await p.evaluate(() => !$('bays').hidden));
      await p.click('#projectBtn'); await p.waitForTimeout(300); await p.click('#boardsPop [data-new-tpl]'); await p.waitForTimeout(400);
      let s = await state(p);
      check(`[${tag}] the dialog opens on Product design with the brief focused`, s.open && s.brief && s.focus === 'tplBrief', JSON.stringify(s));
      check(`[${tag}] no header badge, no subtitle, titled for templates`, !s.badge && !s.sub && /template|模板/.test(s.title), JSON.stringify(s));
      check(`[${tag}] one way to close (×) and one button in the footer, on the right`, s.close && s.footBtns === 1 && s.goRight, JSON.stringify(s));
      check(`[${tag}] template tiles carry a name only, the blurb is a tooltip`, !s.blurbs && s.titles, JSON.stringify(s));
      check(`[${tag}] the template tiles sit in one row, and Blank is not one of them (New board already is)`, s.rows === 1 && s.tiles.join() === 'product,video,aiproduct,decision', JSON.stringify(s));
      check(`[${tag}] no helper lines beside fields`, !s.helper, JSON.stringify(s));
      check(`[${tag}] constraints are folded behind one button`, s.more && !s.cons, JSON.stringify(s));
      check(`[${tag}] nothing overflows`, !s.over.length, JSON.stringify(s.over));
      await shot(p, `${theme}-${lang}-1-start`);
      await p.click('[data-tpl-more]'); await p.waitForTimeout(150); s = await state(p);
      check(`[${tag}] + Constraints opens the field and puts the cursor in it`, !s.more && s.cons && s.focus === 'tplCons', JSON.stringify(s));
      await p.click('[data-tpl="aiproduct"]'); await p.waitForTimeout(150);
      await shot(p, `${theme}-${lang}-2-constraints-open`);
      if (theme === 'light' && lang === 'en') {
        await p.click('[data-tpl="product"]'); await p.fill('#tplBrief', 'A foldable stool'); await p.fill('#tplCons', 'Under 2 kg');
        await p.click('[data-tpl-go]'); await p.waitForTimeout(700);
        const b = await p.evaluate(() => ({ t: board.template?.id, c: board.constraints, open: dlg.open }));
        check('Create board makes the board with the brief and constraints', !b.open && b.t === 'product' && b.c === 'Under 2 kg', JSON.stringify(b));
        await p.evaluate(() => newBoardDialog({ apply: true })); await p.waitForTimeout(300); s = await state(p);
        check('/template keeps its one warning line, no brief, constraints open', /cards stay as they are/i.test(s.sub) && !s.brief && s.cons && !s.more, JSON.stringify(s));
        check('/template still offers Blank, to drop the template', s.tiles.includes('blank'), JSON.stringify(s.tiles));
        await p.fill('#tplCons', ''); await p.click('[data-tpl="blank"]'); await p.waitForTimeout(100); s = await state(p);
        check('Blank hides constraints while they are empty', !s.more && !s.cons, JSON.stringify(s));
        await p.click('[data-tpl="product"]'); await p.waitForTimeout(100);
        await shot(p, `${theme}-${lang}-3-template`);
        await p.keyboard.press('Escape'); await p.waitForTimeout(200);
        check('Esc closes it', !(await p.evaluate(() => dlg.open)));
        const w = await open(browser, base, { theme, lang });
        await w.evaluate(() => { history.replaceState(null, '', '?welcome=1'); }); await w.reload(); await w.waitForTimeout(2000);
        const wb = await w.evaluate(() => board.id);
        const hasWelcome = await w.evaluate(() => { if (dlg.open) dlg.close(); showWelcome(); return !!document.querySelector('[data-welcome="start"]'); });
        if (hasWelcome) { await w.click('[data-welcome="start"]'); await w.waitForTimeout(800); }
        const ws = await w.evaluate(id => ({ fresh: board.id !== id, tpl: board.template || null, nodes: board.nodes.length, picker: dlg.open && !!dlg.querySelector('[data-tpl]') }), wb);
        check('the welcome\'s Start a board opens a blank board, no picker', hasWelcome && ws.fresh && !ws.tpl && !ws.nodes && !ws.picker, JSON.stringify({ hasWelcome, ...ws }));
        check('no page errors on the welcome path', !w.errors.length, w.errors.join(' | '));
        await w.context().close();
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
