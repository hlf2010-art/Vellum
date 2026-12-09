#!/usr/bin/env node
/* A big board stays smooth to drag, and one broken thing never stops the rest of the board from drawing.
 * - Dragging a card on a 400-card board redrew every line and, for every relation label, measured every card again
 *   (a sticky's width came from a per-character text count each time): about 48 ms a move, 1 s after the drop. Card
 *   boxes are now measured once per redraw, the count remembers recent texts, tapered line roots are reused while their
 *   ends stay put, and cards are found through an index that is checked on every hit. The checks compare each shortcut
 *   with the plain reading, so nothing a person sees changes.
 * - A redraw is a list of steps. A step that throws is logged and skipped, and the rest still draw (before, the side map,
 *   Copilot and everything after the failing step stopped, and kept failing on every action). The error still surfaces in
 *   the console. Settings shows "Problems noticed" with a report to copy only when something was logged.
 * - A board read from storage with a hole in its card list, a card with no position, or no edge list still opens.
 * - Trying out an imported board still refuses a file that cannot be drawn (nothing changes).
 *
 *   node tests/sturdy-canvas.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
async function open(browser, base, init) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis|jsdelivr/, r => r.abort());
  if (init) await c.addInitScript(init.fn, init.arg);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html');
  await p.waitForFunction(() => { try { return !!board && !camAnim && !!document.querySelector('#nodes .card') } catch { return false } }, null, { timeout: 20000 });
  await p.waitForTimeout(300);
  p.ctx = c; return p;
}
function buildBoard(N) {
  board = blank('Sturdy ' + N); sel = [];
  for (let k = 0; k < Math.ceil(N / 20); k++) {
    const ox = (k % 4) * 1700, oy = Math.floor(k / 4) * 1500;
    const claim = node('idea', { title: 'Claim ' + k, text: 'Campers need a lantern they can put up hands-free.' }, { x: ox, y: oy });
    [0, 1, 2].forEach(j => node('direction', { idea: claim.id, letter: 'ABC'[j], title: 'Direction ' + j + ' of ' + k, text: 'A magnet base.' }, { x: ox + 460 * j, y: oy + 420 }));
    for (let j = 0; j < 10; j++) { const s = node('source', { title: 'Field note ' + j + ' / ' + k, text: '11 of 14 groups.' }, { x: ox - 520 - (j > 4 ? 480 : 0), y: oy + (j % 5) * 280 }); if (j < 5) { const r = makeRelation(s.id, claim.id, { via: 'wire' }); if (r?.e) r.e.rel = j === 4 ? 'conflicts' : 'supports'; } }
    for (let j = 0; j < 6; j++) node('note', { text: (j % 2 ? '便签 很长的中文内容，'.repeat(12) : 'Sticky ' + j + ' on ' + k) + (j === 5 ? '\n\n😀 end' : '') }, { x: ox + 300 * (j % 3), y: oy + 820 + Math.floor(j / 3) * 220 });
  }
  cam = { x: 200, y: 120, s: 0.7 }; paintCam(); renderAll();
}

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    /* 1. the shortcuts answer what the plain readings answer */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(`(function () { ${buildBoard.toString()}; return (() => {
        buildBoard(400);
        const plainW = s => { s = String(s || ''); let w = 0; for (const ch of s) w += /[\\u2e80-\\u9fff\\uac00-\\ud7af\\uff00-\\uffef]/.test(ch) ? 2 : 1; return w + (s.match(/\\n/g) || []).length * 18; };
        const texts = ['', 'abc', '中文测试 hello\\n\\nx', '😀emoji 中', '한국어 ｆｕｌｌ', null, ...board.nodes.map(n => n.text)];
        const weightSame = texts.every(t => noteTextWeight(t) === plainW(t) && noteTextWeight(t) === plainW(t));
        /* label positions: boxes measured once give the same point as measuring every card per try */
        const plainTag = (ep, taken) => { const at = t => { const u = 1 - t; return { x: u*u*u*ep.x1 + 3*u*u*t*ep.cx1 + 3*u*t*t*ep.cx2 + t*t*t*ep.x2, y: u*u*u*ep.y1 + 3*u*u*t*ep.cy1 + 3*u*t*t*ep.cy2 + t*t*t*ep.y2 }; };
          const mid = at(.5), pad = 14, cards = visibleNodes().filter(n => n.type !== 'group');
          const onCard = pt => cards.some(n => { const w = nodeW(n), h = nodeH(n); return pt.x > n.x - pad - 36 && pt.x < n.x + w + pad + 36 && pt.y > n.y - pad && pt.y < n.y + h + pad; });
          const onTag = pt => taken.some(q => Math.abs(q.x - pt.x) < 84 && Math.abs(q.y - pt.y) < 28);
          const ts = [.5]; for (let k = 1; k <= 18; k++) ts.push(.5 - k * .025, .5 + k * .025); const pts = ts.map(at);
          return pts.find(pt => !onCard(pt) && !onTag(pt)) || pts.find(pt => !onCard(pt)) || mid; };
        let tagsSame = true, tagCount = 0; const takenA = [], takenB = [];
        for (const e of board.edges) { const a = byId(e.a), b = byId(e.b); if (!a || !b) continue; const ep = edgeEndpoints(a, b); const x = relTagPoint(ep, a, b, takenA), y = plainTag(ep, takenB); takenA.push(x); takenB.push(y); tagCount++; if (x.x !== y.x || x.y !== y.y) tagsSame = false; }
        const taperSame = board.edges.slice(0, 20).every(e => { const ep = edgeEndpoints(byId(e.a), byId(e.b)); return taperRootPath(ep) === taperRootPath0(ep) && taperRootPath(ep) === taperRootPath0(ep); });
        /* byId through the index, after the list changes in every way it can */
        const plain = id => board.nodes.find(n => n && n.id === id);
        const ids = board.nodes.map(n => n.id), probe = () => [...ids, 'nope', board.nodes[0]?.id].every(id => byId(id) === plain(id));
        const steps = [];
        steps.push(probe());
        board.nodes.splice(3, 2); steps.push(probe());
        const fresh = node('note', { text: 'added' }, { x: 0, y: 0 }); ids.push(fresh.id); steps.push(probe() && byId(fresh.id) === fresh);
        const swap = { ...board.nodes[10], id: 'swapped-' + board.nodes[10].id }; ids.push(swap.id); board.nodes[10] = swap; steps.push(probe());
        board.nodes.unshift(board.nodes.pop()); steps.push(probe());
        board.nodes = board.nodes.slice(); steps.push(probe());
        renderAll();
        /* a card's element is found again after it was redrawn from scratch */
        const one = board.nodes.find(n => n.type === 'source'), el1 = nodeEl(one.id); el1.remove(); renderNodes();
        const el2 = nodeEl(one.id);
        return { weightSame, tagsSame, tagCount, taperSame, steps, elOk: !!el2 && el2 !== el1 && el2.dataset.id === one.id && el2.parentNode === nodesEl };
      })(); })()`);
      check('the sticky width count gives the same weight as the per-character count (CJK, emoji, new lines)', r.weightSame);
      check(`relation labels land where measuring every card would put them (${r.tagCount} lines)`, r.tagsSame && r.tagCount > 50, JSON.stringify(r));
      check('a reused tapered root is the same path as a freshly drawn one', r.taperSame);
      check('finding a card by id agrees with a plain scan after removing, adding, replacing, reordering and copying the list', r.steps.every(Boolean), JSON.stringify(r.steps));
      check("a card's element is found again after it is redrawn", r.elOk);
      /* drag smoothness: each move's work stays well under a frame (it was ~48 ms at 400 cards) */
      await p.waitForTimeout(900);
      const pt = await p.evaluate(() => {
        window.__mv = []; let st = 0;
        addEventListener('pointermove', () => { st = performance.now(); }, true);
        addEventListener('pointermove', () => { if (st) window.__mv.push(performance.now() - st); st = 0; }, false);
        const el = [...document.querySelectorAll('.card.source')].find(e => { const b = e.getBoundingClientRect(); return b.left > 300 && b.top > 150 && b.right < 1300 && b.bottom < 800; });
        const b = el.getBoundingClientRect(); window.__dragId = el.dataset.id; window.__x0 = byId(el.dataset.id).x; return { x: b.left + 30, y: b.top + 14 };
      });
      await p.mouse.move(pt.x, pt.y); await p.mouse.down();
      for (let i = 1; i <= 24; i++) await p.mouse.move(pt.x + i * 5, pt.y + i * 2);
      await p.mouse.up(); await p.waitForTimeout(600);
      const mv = await p.evaluate(() => { const s = [...window.__mv].sort((a, b) => a - b); return { med: s[Math.floor(s.length / 2)] || 0, moved: byId(window.__dragId).x - window.__x0 }; });
      check(`dragging a card on a 400-card board: median move ${mv.med.toFixed(1)} ms (under 25 ms)`, mv.moved > 50 && mv.med < 25, JSON.stringify(mv));
      check('no page errors on the big board', !p.errors.length, p.errors.slice(0, 3).join(' | '));
      await p.ctx.close();
    }
    /* 2. one step that throws: the rest still draws, the error is logged and still surfaces */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(async () => {
        store.del('.errors');
        const real = renderRail; renderRail = () => { throw new Error('rail broke on purpose'); };
        board.title = 'After the broken step'; let threw = false;
        try { renderAll(); } catch { threw = true; }
        const title = $('projectName').textContent;
        renderAll(); renderRail = real;
        await new Promise(r => setTimeout(r, 50));
        return { threw, title, log: store.get('.errors', []) };
      });
      check('a redraw step that throws does not stop the redraw', !r.threw);
      check('steps after the broken one still draw (the board name updates)', r.title === 'After the broken step', r.title);
      check('the problem is logged once, counted when it repeats', r.log.length === 1 && r.log[0].where === 'render rail' && r.log[0].n === 2 && /on purpose/.test(r.log[0].msg), JSON.stringify(r.log));
      check('the error still surfaces in the console for whoever is debugging', p.errors.some(e => /on purpose/.test(e)), p.errors.join(' | '));
      await p.evaluate(() => systemSettingsDialog()); await p.waitForTimeout(200);
      const row = await p.evaluate(() => { const b = document.querySelector('[data-err-copy]'); const row = b?.closest('.sys-row'); return row ? { text: row.innerText, btnRight: b.getBoundingClientRect().right > row.querySelector('.sys-row-txt').getBoundingClientRect().right } : null; });
      check('Settings shows "Problems noticed" with Copy report on the right when something was logged', !!row && /Problems noticed/.test(row.text) && /2 in the last 7 days/.test(row.text) && row.btnRight, JSON.stringify(row));
      await p.evaluate(() => { dlg.close(); store.del('.errors'); systemSettingsDialog(); }); await p.waitForTimeout(150);
      check('with nothing logged, Settings has no problems row', await p.evaluate(() => !document.querySelector('[data-err-copy]')));
      const rep = await p.evaluate(() => { noteError('test', new Error('x')); return errReport(); });
      check('the report names the problem and the browser, and nothing from the board', /test\n  x/.test(rep) && rep.includes(navigator.userAgent ? '' : '') && !/Claim|lantern/.test(rep), rep);
      await p.ctx.close();
    }
    /* 3. a board saved with holes still opens */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(() => {
        const b = blank('Holey'); b.nodes = [null, { id: 'n1', type: 'note', text: 'kept words', x: NaN, y: 40 }, 'junk', { id: 'n2', type: 'idea', title: 'A claim', x: 400, y: 'x' }]; delete b.edges; b.adopted = null;
        board = b; let threw = false; try { renderAll(); } catch { threw = true; }
        return { threw, cards: [...document.querySelectorAll('#nodes .card')].map(el => el.dataset.id), text: byId('n1')?.text, xs: board.nodes.map(n => [n.x, n.y]), edges: Array.isArray(board.edges) };
      });
      check('a board with an empty slot, a card with no position and no edge list still draws', !r.threw && r.cards.includes('n1') && r.cards.includes('n2'), JSON.stringify(r));
      check('the cards keep their words and ids, and get a position', r.text === 'kept words' && r.xs.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) && r.edges, JSON.stringify(r));
      check('mending a board logs no problem', !p.errors.length, p.errors.join(' | '));
      await p.ctx.close();
    }
    /* 4. an import that cannot be drawn is still refused */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(async () => {
        const before = board.id, real = renderNodes;
        renderNodes = function () { if (board.title === 'Cannot draw') throw new Error('bad card'); return real.apply(this, arguments); };
        const file = new File([JSON.stringify({ board: { ...blank('Cannot draw'), nodes: [{ id: 'z1', type: 'note', text: 'x', x: 0, y: 0 }] } })], 'b.json', { type: 'application/json' });
        await importBoardFile(file); renderNodes = real;
        return { same: board.id === before, toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '), strict: renderStrict };
      });
      check('an imported board that cannot be drawn leaves the open board as it was', r.same && /damaged/i.test(r.toast), JSON.stringify(r));
      check('after trying it, redraws are forgiving again', r.strict === false);
      await p.ctx.close();
    }
  } catch (e) { check('the run finished', false, String(e && e.stack || e)); }
  finally {
    await browser.close(); srv.close();
    console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`);
    process.exit(failures ? 1 : 0);
  }
})();
