#!/usr/bin/env node
/* The ring: on a tablet, press and hold opens up to eight actions round the finger. Places never move (up Ask
 * Copilot, left Details, down More, Delete on a diagonal); slide and lift does one, a still lift keeps the ring for a
 * tap, back to the middle lets it go, a flick made at once shows only where it heads. It stays on screen near an
 * edge, names follow the interface language, a tap elsewhere only closes it, Escape closes it, and a mouse
 * right-click still opens the list. Light and dark, English and Chinese.
 *
 *   node tests/touch-ring.cjs            (from the repo root; timing-sensitive, run alone)
 *   SHOTS=dir node tests/touch-ring.cjs  (also save screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
async function open(browser, base, { theme = 'light', lang = 'en', w = 1180, h = 820 } = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true, userAgent: IPAD_UA });
  await c.route(/^https?:\/\/(?!127\.0\.0\.1:\d+\/Vellum)/, r => r.abort());
  await c.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch { } }, lang);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2400); await p.waitForFunction(() => !camAnim, null, { timeout: 10000 }); // the opening shot has landed
  p.cdp = await c.newCDPSession(p);
  p.shot = async name => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  await p.evaluate(() => { const a = board.nodes.find(n => n.type === 'direction' && n.letter === 'A'); const r = wall.getBoundingClientRect(); cam.s = .9; cam.x = r.width * .45 - (a.x + nodeW(a) / 2) * cam.s; cam.y = r.height / 2 - (a.y + nodeH(a) / 2) * cam.s; paintCam(); select([]); });
  await p.waitForTimeout(250);
  return p;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const touch = (p, type, pts) => p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id: id ?? 0, radiusX: 4, radiusY: 4, force: 1 })) });
async function swipe(p, from, to, steps = 10) { await touch(p, 'touchStart', [[...from, 0]]); for (let i = 1; i <= steps; i++) await touch(p, 'touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps, 0]]); await touch(p, 'touchEnd', []); }
async function tap(p, xy) { await touch(p, 'touchStart', [[...xy, 0]]); await wait(40); await touch(p, 'touchEnd', []); }
const pen = (p, type, [x, y], force = .5) => p.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen', force });
async function penStroke(p, pts, { during } = {}) { await pen(p, 'mouseMoved', pts[0], 0); await pen(p, 'mousePressed', pts[0], .3); for (let i = 1; i < pts.length; i++) { await pen(p, 'mouseMoved', pts[i], .3 + .6 * Math.sin(Math.PI * i / pts.length)); if (during && i === (pts.length >> 1)) await during(); } await pen(p, 'mouseReleased', pts[pts.length - 1], 0); }
function loop(r, pad = 24, N = 56) { const cx = r.x + r.w / 2, cy = r.y + r.h / 2, rx = r.w / 2 + pad, ry = r.h / 2 + pad, out = []; for (let i = 0; i <= N + 6; i++) { const a = -2.2 + i / N * Math.PI * 2, co = Math.cos(a), si = Math.sin(a); out.push([cx + Math.sign(co) * Math.pow(Math.abs(co), .42) * rx, cy + Math.sign(si) * Math.pow(Math.abs(si), .42) * ry]); } return out; }
const cardRect = (p, sel) => p.evaluate(sel => { const n = board.nodes.find(eval(sel)); const r = nodeEl(n.id).getBoundingClientRect(); return { id: n.id, x: r.x, y: r.y, w: r.width, h: r.height, nx: n.x, ny: n.y }; }, sel);
const camOf = p => p.evaluate(() => ({ ...cam }));
/* an empty spot on the board near a point */
const emptyNear = (p, x, y) => p.evaluate(([x, y]) => { for (let r = 0; r < 400; r += 24) for (let a = 0; a < 6.28; a += .5) { const px = x + r * Math.cos(a), py = y + r * Math.sin(a); const clear = ([dx, dy]) => { const el = document.elementFromPoint(px + dx, py + dy); return el && (el === wall || el.id === 'nodes' || el.closest('#wall') && !el.closest('.card,button,.top-tools,.map,.line,.top,#selbar,.zone-head,.bay-head,[data-bay-go],.lane-empty')); }; /* clear all round, since a finger snaps to what is near it */ if (px > 90 && py > 90 && [[0, 0], [36, 0], [-36, 0], [0, 36], [0, -36]].every(clear)) return [px, py]; } return null; }, [x, y]);


const RING = p => p.evaluate(() => { const rg = document.getElementById('ring'); return { shown: !rg.hidden, cls: rg.className, open: RING.open, kind: RING.kind, hot: RING.hot, cx: RING.cx, cy: RING.cy,
  slots: RING.slots.map(s => s && s.k), labels: [...rg.querySelectorAll('.ring-lbl')].map(l => l.textContent),
  rects: [...rg.querySelectorAll('.ring-slot, .ring-lbl')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }) }; });
const slotAt = (st, i) => { const d = [[0, -1], [.7071, -.7071], [1, 0], [.7071, .7071], [0, 1], [-.7071, .7071], [-1, 0], [-.7071, -.7071]][i]; return [st.cx + d[0] * 84, st.cy + d[1] * 84]; };
async function hold(p, xy, ms = 560) { await touch(p, 'touchStart', [[...xy, 0]]); await wait(ms); }
async function slide(p, from, to, steps = 6, gap = 16) { for (let i = 1; i <= steps; i++) { await touch(p, 'touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps, 0]]); if (gap) await wait(gap); } }
const lift = p => touch(p, 'touchEnd', []);
const reset = p => p.evaluate(() => { ringClose(true); closeCardMenu(); if (focusId) closeFocus(); if (typeof copilotOpen !== 'undefined' && copilotOpen) openCopilot(false); select([]); });

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  try {
    for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
      const tag = `${theme} ${lang}`, full = theme === 'light' && lang === 'en';
      const p = await open(browser, base, { theme, lang });
      const A = await cardRect(p, "n=>n.type==='direction'&&n.letter==='A'");
      const onA = [A.x + A.w / 2, A.y + 40];

      /* hold on a card: a ring of fixed places opens round the finger and nothing moves */
      const c0 = await camOf(p);
      await hold(p, onA); await wait(260);
      let st = await RING(p);
      check(`${tag}: a hold on a card opens the card ring`, st.shown && st.open && st.kind === 'card' && /\bopen\b/.test(st.cls), JSON.stringify(st));
      check(`${tag}: up is Ask Copilot, left Details, down More, Delete on a diagonal`, st.slots[0] === 'copilot' && st.slots[6] === 'open' && st.slots[4] === 'more' && st.slots[5] === 'delete' && st.slots.filter(Boolean).length <= 8, JSON.stringify(st.slots));
      check(`${tag}: every place has a name in the interface language`, st.labels.length === st.slots.filter(Boolean).length && st.labels.every(l => lang === 'zh' ? /[一-鿿]/.test(l) || /Copilot/.test(l) : !/[一-鿿]/.test(l)), st.labels.join('|'));
      check(`${tag}: the whole ring stays on the screen`, st.rects.every(([l, t, r, b]) => l >= 0 && t >= 0 && r <= 1180 && b <= 820), JSON.stringify(st.rects));
      const bubbles = await p.evaluate(() => [...document.querySelectorAll('#ring .ring-slot')].map(b => b.getBoundingClientRect().width));
      check(`${tag}: places are at least 44 px for a finger`, bubbles.every(w => w >= 44), JSON.stringify(bubbles));
      await p.shot(`ring-card-${theme}-${lang}`);
      /* a still lift leaves it open; a tap on Details does it */
      await lift(p); await wait(200);
      st = await RING(p);
      const c1 = await camOf(p), an = await p.evaluate(id => ({ x: byId(id).x, y: byId(id).y, sel: sel.join() }), A.id);
      check(`${tag}: a still lift keeps the ring open and moves nothing`, st.open && an.x === A.nx && an.y === A.ny && an.sel === A.id && c1.x === c0.x && c1.y === c0.y, JSON.stringify({ st: st.open, an, c0, c1 }));
      await tap(p, slotAt(st, 6)); await wait(500);
      check(`${tag}: tapping Details opens the card`, await p.evaluate(id => focusId === id && !RING.open, A.id), await p.evaluate(() => JSON.stringify({ focusId, open: RING.open })));
      await reset(p); await wait(500);

      /* hold, slide down and lift: More opens the full list at the finger */
      await hold(p, onA); await wait(200); st = await RING(p);
      await slide(p, onA, [onA[0], onA[1] + 90]);
      const hot = await p.evaluate(() => RING.hot);
      await lift(p); await wait(250);
      const list = await p.evaluate(() => ({ menu: !document.getElementById('cardMenu').hidden, items: [...document.querySelectorAll('#cardMenu [data-cm]')].length, ring: RING.open }));
      check(`${tag}: slide down and lift opens the full list`, hot === 4 && list.menu && list.items > 5 && !list.ring, JSON.stringify({ hot, list }));
      if (full) await p.shot('ring-more-list-light-en');
      await reset(p); await wait(300);

      /* mark ahead: a flick right after the hold picks its place before the ring has shown */
      const dels0 = await p.evaluate(() => board.nodes.filter(n => !n.tombstone).length);
      await hold(p, onA, 500);
      await slide(p, onA, [onA[0] - 70, onA[1] + 70], 3, 0);
      await wait(120);
      const mark = await p.evaluate(() => ({ cls: document.getElementById('ring').className, hot: RING.hot, vis: [...document.querySelectorAll('#ring .ring-slot')].filter(b => getComputedStyle(b).opacity !== '0').length }));
      if (full) await p.shot('ring-mark-ahead-light-en');
      await lift(p); await wait(400);
      const dels1 = await p.evaluate(() => board.nodes.filter(n => !n.tombstone && !n.deleted).length);
      const gone = await p.evaluate(id => !byId(id) || !!byId(id).tombstone || !document.querySelector(`.card[data-id="${id}"]`), A.id);
      check(`${tag}: a flick made at once shows only the place it heads for`, /\bmark\b/.test(mark.cls) && mark.hot === 5 && mark.vis <= 1, JSON.stringify(mark));
      check(`${tag}: lifting on the diagonal deletes, and Undo brings it back`, gone, JSON.stringify({ dels0, dels1 }));
      await p.evaluate(() => undo()); await wait(300);
      check(`${tag}: undo restores the card`, await p.evaluate(id => !!document.querySelector(`.card[data-id="${id}"]`), A.id));
      await reset(p); await wait(300);

      /* slide out and back to the middle, then lift: nothing happens */
      const und0 = await p.evaluate(() => undoStack.length);
      await hold(p, onA); await slide(p, onA, [onA[0] + 80, onA[1]]); const aimed = await p.evaluate(() => RING.hot);
      await slide(p, [onA[0] + 80, onA[1]], [onA[0] + 4, onA[1] + 3]); await lift(p); await wait(300);
      const back = await p.evaluate(() => ({ open: RING.open, hot: RING.hot, und: undoStack.length, menu: !document.getElementById('cardMenu').hidden, focusId }));
      check(`${tag}: back to the middle and lift lets the ring go, doing nothing`, aimed === 2 && !back.open && back.und === und0 && !back.menu && !back.focusId, JSON.stringify({ aimed, back, und0 }));
      await reset(p); await wait(300);

      /* hold, slide up: Ask Copilot */
      await hold(p, onA); await slide(p, onA, [onA[0], onA[1] - 90]); await lift(p); await wait(500);
      check(`${tag}: slide up and lift asks Copilot about the card`, await p.evaluate(() => !!copilotOpen));
      await reset(p); await wait(400);

      /* the canvas ring: only what no gesture does, empty places stay empty; near an edge it moves in */
      const e1 = await emptyNear(p, 140, 420);
      await hold(p, e1); await wait(250); st = await RING(p);
      check(`${tag}: a hold on the board opens the canvas ring`, st.kind === 'canvas' && st.slots.join() === 'files,,fit,,,,all,', JSON.stringify(st.slots));
      if (full || lang === 'zh') await p.shot(`ring-canvas-${theme}-${lang}`);
      await lift(p); await wait(150);
      /* near an edge (a card hugging the left edge) the ring moves in so nothing is cut off */
      const edge = await p.evaluate(() => { const a = board.nodes.find(n => n.type === 'direction' && n.letter === 'A'); select([a.id]); ringOpenAt(nodeEl(a.id), 14, 806, -1); ringShow();
        return { cx: RING.cx, cy: RING.cy, r: [...document.querySelectorAll('#ring .ring-slot, #ring .ring-lbl')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }) }; });
      await wait(260);
      const edgeR = await p.evaluate(() => [...document.querySelectorAll('#ring .ring-slot, #ring .ring-lbl')].map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
      check(`${tag}: near the corner the ring moves in so nothing is cut off`, edgeR.every(([l, t, r, b]) => l >= 0 && t >= 0 && r <= 1180 && b <= 820) && edge.cx > 14 && edge.cy < 806, JSON.stringify({ edge, edgeR }));
      if (full || lang === 'zh') await p.shot(`ring-corner-${theme}-${lang}`);
      await p.evaluate(() => { ringClose(true); select([]); }); await wait(150);
      await hold(p, e1); await wait(250); st = await RING(p);
      /* the slide is read from the ring's middle, so heading for a place you see still works when it moved in */
      await slide(p, e1, [st.cx + 100, st.cy]); const fitHot = await p.evaluate(() => RING.hot); await lift(p); await wait(700);
      check(`${tag}: slide toward Fit to screen picks it`, fitHot === 2 && !(await p.evaluate(() => RING.open)), String(fitHot));
      await reset(p); await wait(300);
      /* Fit moved the camera: read the cards again from where they are now */
      const A2 = await cardRect(p, "n=>n.type==='direction'&&n.letter==='A'"), onA2 = [A2.x + A2.w / 2, A2.y + 40];

      /* a tap elsewhere only lets the ring go */
      await hold(p, onA2); await lift(p); await wait(150);
      const e2 = await emptyNear(p, 700, 600); const notes0 = await p.evaluate(() => board.nodes.filter(n => n.type === 'note').length);
      await tap(p, e2); await wait(120); await tap(p, e2); await wait(400);
      const after = await p.evaluate(() => ({ open: RING.open, notes: board.nodes.filter(n => n.type === 'note').length }));
      check(`${tag}: a tap outside closes the ring and does nothing else`, !after.open && after.notes === notes0, JSON.stringify({ after, notes0 }));
      await reset(p); await wait(300);

      /* several cards selected: the selection ring */
      const B = await cardRect(p, "n=>n.type==='direction'&&n.letter==='B'");
      await p.evaluate(ids => select(ids), [A2.id, B.id]); await wait(200);
      await hold(p, onA2); await wait(250); st = await RING(p);
      check(`${tag}: a hold on a selected card opens the selection ring`, st.kind === 'sel' && st.slots[2] === 'gather' && st.slots[5] === 'delete' && st.slots[4] === 'more', JSON.stringify(st));
      if (full) await p.shot('ring-selection-light-en');
      await lift(p); await p.keyboard.press('Escape'); await wait(300);
      check(`${tag}: Escape lets the ring go and keeps the selection`, await p.evaluate(n => !RING.open && document.getElementById('ring').hidden && sel.length === n, 2));

      check(`${tag}: the board is left clean (no stuck gesture)`, await p.evaluate(() => gesture === null && pointers.size === 0));
      check(`${tag}: no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }

    /* the desktop keeps its list: a right-click with a mouse never opens the ring */
    const c = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    await c.route(/^https?:\/\/(?!127\.0\.0\.1:\d+\/Vellum)/, r => r.abort());
    const d = await c.newPage(); await d.goto(base + '/Vellum-Lumen.html'); await d.waitForTimeout(2400); await d.waitForFunction(() => !camAnim, null, { timeout: 10000 });
    const r = await d.evaluate(() => { const a = board.nodes.find(n => n.type === 'direction' && n.letter === 'A'); const r = nodeEl(a.id).getBoundingClientRect(); return [r.x + 40, r.y + 40]; });
    await d.mouse.click(r[0], r[1], { button: 'right' }); await d.waitForTimeout(250);
    check('desktop: right-click opens the list, not the ring', await d.evaluate(() => !document.getElementById('cardMenu').hidden && document.getElementById('ring').hidden));
    await c.close();
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
