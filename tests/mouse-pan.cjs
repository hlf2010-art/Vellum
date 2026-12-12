#!/usr/bin/env node
/* Canvas mouse operations:
 * - Middle-button (scroll wheel press) drag pans from anywhere on the canvas (empty space, cards, ports, links,
 *   buttons, editing stickies, Pen/Comment tools, Time View), prevents native autoscroll, preserves selection on
 *   stationary middle-click, suppresses auxclick after panning over a link while keeping stationary middle-click on links.
 * - Hand tool (H) and Space+drag pan cleanly over cards, ports, links and buttons with grab/grabbing cursors, swallow
 *   stray clicks/dblclicks, and never get stuck if the window loses focus.
 * - Mouse side buttons (3/4) do not trigger pan or deselect; minimap ignores non-primary buttons.
 * - Shift+wheel pans horizontally; Ctrl+wheel zooms at a steady discrete step; wheel mid-pan re-anchors cleanly.
 * - Comment tool shows crosshair cursor.
 *
 *   node tests/mouse-pan.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.url.startsWith('/Vellum-Lumen.html')) {
        rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return fs.createReadStream(FILE).pipe(rsp);
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

async function open(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.route('http://127.0.0.1:59639/**', r => r.abort());
  await ctx.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis|jsdelivr|example\.com/, r => r.abort());
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html');
  await p.waitForFunction(() => { try { return !!board && !camAnim && !!document.querySelector('#nodes .card'); } catch { return false; } }, null, { timeout: 20000 });
  await p.waitForTimeout(250);
  p.ctx = ctx;
  return p;
}

async function drag(p, x0, y0, x1, y1, { button = 'left', steps = 8, during } = {}) {
  await p.mouse.move(x0, y0);
  await p.mouse.down({ button });
  let mid = null;
  for (let i = 1; i <= steps; i++) {
    await p.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps);
    if (during && i === Math.floor(steps / 2)) mid = await during();
  }
  await p.mouse.up({ button });
  return mid;
}

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    const p = await open(browser, base);
    /* set up a clean board with note, link, kanban, and a button-bearing direction card */
    const ids = await p.evaluate(() => {
      board = blank('Mouse Pan Test');
      const n1 = node('note', { text: 'First sticky note' }, { x: 240, y: 200 });
      const lnk = node('link', { title: 'Docs', url: 'https://example.com/docs', text: 'Reference link' }, { x: 640, y: 200 });
      const lst = node('list', { title: 'Checklist', items: [{ t: 'Check pan over button', done: false }] }, { x: 240, y: 500 });
      cam = { x: 0, y: 0, s: 1 };
      paintCam(); renderAll(); select([n1.id]);
      return { n1: n1.id, lnk: lnk.id, lst: lst.id };
    });
    await p.waitForTimeout(200);

    /* 1. Middle-drag on empty canvas pans, prevents mousedown default (autoscroll), shows grabbing cursor, preserves selection */
    {
      const prevDef = await p.evaluate(() => {
        window.__midDef = null;
        wall.addEventListener('mousedown', e => { if (e.button === 1) window.__midDef = e.defaultPrevented; }, false);
        return { cam: { ...cam }, sel: [...sel] };
      });
      const midState = await drag(p, 1100, 500, 1260, 590, {
        button: 'middle',
        during: () => p.evaluate(() => ({
          panning: wall.classList.contains('panning'),
          curWall: getComputedStyle(wall).cursor,
          curCard: getComputedStyle(document.querySelector('#nodes .card')).cursor,
          defPrev: window.__midDef,
        })),
      });
      const after = await p.evaluate(() => ({ cam: { ...cam }, sel: [...sel], panning: wall.classList.contains('panning'), curWall: getComputedStyle(wall).cursor }));
      check('middle-drag on empty canvas moves camera by drag delta', Math.abs((after.cam.x - prevDef.cam.x) - 160) <= 2 && Math.abs((after.cam.y - prevDef.cam.y) - 90) <= 2, JSON.stringify([prevDef.cam, after.cam]));
      check('middle mousedown calls preventDefault() so native autoscroll never engages', midState.defPrev === true, JSON.stringify(midState));
      check('during middle-drag, wall and cards show grabbing cursor; restored on release', midState.panning && midState.curWall === 'grabbing' && midState.curCard === 'grabbing' && !after.panning, JSON.stringify([midState, after]));
      check('middle-drag preserves selection', after.sel.length === 1 && after.sel[0] === ids.n1, JSON.stringify(after.sel));
    }

    /* 2. Stationary middle-click on empty canvas does NOT deselect */
    {
      await p.mouse.click(1100, 650, { button: 'middle' });
      await p.waitForTimeout(100);
      const s = await p.evaluate(() => [...sel]);
      check('stationary middle-click on empty canvas preserves selection', s.length === 1 && s[0] === ids.n1, JSON.stringify(s));
    }

    /* 3. Middle-drag starting on a card body pans canvas without moving the card */
    {
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); });
      const before = await p.evaluate(id => { const n = byId(id), r = nodeEl(id).getBoundingClientRect(); return { nx: n.x, ny: n.y, cx: r.left + r.width / 2, cy: r.top + r.height / 2, cam: { ...cam } }; }, ids.n1);
      await drag(p, before.cx, before.cy, before.cx - 120, before.cy + 70, { button: 'middle' });
      const after = await p.evaluate(id => { const n = byId(id); return { nx: n.x, ny: n.y, cam: { ...cam } }; }, ids.n1);
      check('middle-drag starting on a card pans canvas and leaves card untouched', after.nx === before.nx && after.ny === before.ny && Math.abs(after.cam.x + 120) <= 2 && Math.abs(after.cam.y - 70) <= 2, JSON.stringify({ before, after }));
    }

    /* 4. Middle-drag starting on a card connector port pans instead of drawing a wire */
    {
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); });
      const pt = await p.evaluate(id => {
        const el = nodeEl(id), port = el.querySelector('[data-port]');
        const r = port.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, edges: board.edges.length };
      }, ids.n1);
      const mid = await drag(p, pt.x, pt.y, pt.x + 140, pt.y + 40, {
        button: 'middle',
        during: () => p.evaluate(() => ({ gType: gesture?.type, wire: !!wireDrag })),
      });
      const after = await p.evaluate(() => ({ cam: { ...cam }, edges: board.edges.length, wire: !!wireDrag }));
      check('middle-drag starting on a card port pans instead of wiring', mid.gType === 'pan' && !mid.wire && !after.wire && after.edges === pt.edges && Math.abs(after.cam.x - 140) <= 2, JSON.stringify({ mid, after }));
    }

    /* 5. Middle-drag on a link (<a href>) pans and suppresses auxclick; stationary middle-click on a link still allows auxclick */
    {
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); });
      const aRect = await p.evaluate(id => {
        const a = nodeEl(id).querySelector('a[href]');
        window.__auxLog = [];
        a.addEventListener('auxclick', e => { window.__auxLog.push({ def: e.defaultPrevented }); e.preventDefault(); });
        const r = a.getBoundingClientRect();
        return { x: r.left + Math.min(30, r.width / 2), y: r.top + r.height / 2 };
      }, ids.lnk);
      await drag(p, aRect.x, aRect.y, aRect.x + 110, aRect.y + 50, { button: 'middle' });
      const afterDrag = await p.evaluate(() => ({ cam: { ...cam }, aux: [...window.__auxLog] }));
      check('middle-drag starting on a link pans canvas and suppresses auxclick', Math.abs(afterDrag.cam.x - 110) <= 2 && afterDrag.aux.length === 0, JSON.stringify(afterDrag));

      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); window.__auxLog = []; });
      const aRect2 = await p.evaluate(id => { const r = nodeEl(id).querySelector('a[href]').getBoundingClientRect(); return { x: r.left + Math.min(30, r.width / 2), y: r.top + r.height / 2 }; }, ids.lnk);
      await p.mouse.click(aRect2.x, aRect2.y, { button: 'middle' });
      const afterClick = await p.evaluate(() => [...window.__auxLog]);
      check('stationary middle-click on a link does not block auxclick', afterClick.length === 1 && afterClick[0].def === false, JSON.stringify(afterClick));
    }

    /* 6. Middle-drag while editing a sticky note pans and preserves editing focus */
    {
      await p.evaluate(id => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); startEdit(id, 'text'); }, ids.n1);
      await p.waitForTimeout(100);
      const edBefore = await p.evaluate(id => { const r = nodeEl(id).getBoundingClientRect(); return { x: r.left + 40, y: r.top + 40, active: document.activeElement?.isContentEditable }; }, ids.n1);
      await drag(p, edBefore.x, edBefore.y, edBefore.x + 150, edBefore.y - 60, { button: 'middle' });
      const edAfter = await p.evaluate(() => ({ cam: { ...cam }, editing: !!document.querySelector('.card.note.is-editing'), active: !!document.activeElement?.isContentEditable }));
      check('middle-drag over an editing sticky pans canvas and keeps caret focus', edBefore.active && edAfter.editing && edAfter.active && Math.abs(edAfter.cam.x - 150) <= 2 && Math.abs(edAfter.cam.y + 60) <= 2, JSON.stringify({ edBefore, edAfter }));
      await p.evaluate(() => document.activeElement?.blur?.());
      await p.waitForTimeout(100);
    }

    /* 7. Middle-drag works in Pen (P) and Comment (C) tools; Comment tool shows crosshair */
    {
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); setTool('comment'); });
      const commentCur = await p.evaluate(() => ({ wall: getComputedStyle(wall).cursor, card: getComputedStyle(document.querySelector('#nodes .card')).cursor }));
      check('Comment tool shows crosshair cursor on wall and cards', commentCur.wall === 'crosshair' && commentCur.card === 'crosshair', JSON.stringify(commentCur));
      await drag(p, 900, 400, 780, 460, { button: 'middle' });
      const afterCommentPan = await p.evaluate(() => ({ tool, cam: { ...cam }, spot: !!spotOpen }));
      check('middle-drag in Comment tool pans without opening a comment and keeps Comment tool active', afterCommentPan.tool === 'comment' && !afterCommentPan.spot && Math.abs(afterCommentPan.cam.x + 120) <= 2, JSON.stringify(afterCommentPan));

      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); setTool('lasso'); });
      const lassoMid = await drag(p, 900, 400, 1020, 450, { button: 'middle', during: () => p.evaluate(() => ({ gType: gesture?.type, inking: document.body.classList.contains('is-inking') })) });
      const afterLassoPan = await p.evaluate(() => ({ tool, cam: { ...cam } }));
      check('middle-drag in Pen tool pans instead of inking and keeps Pen tool active', lassoMid.gType === 'pan' && !lassoMid.inking && afterLassoPan.tool === 'lasso' && Math.abs(afterLassoPan.cam.x - 120) <= 2, JSON.stringify({ lassoMid, afterLassoPan }));
      await p.evaluate(() => setTool('select'));
    }

    /* 8. Double-click right after middle-drag still creates a sticky note */
    {
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); });
      const nBefore = await p.evaluate(() => board.nodes.length);
      await drag(p, 1100, 600, 1020, 600, { button: 'middle' });
      await p.mouse.dblclick(1020, 600);
      await p.waitForTimeout(200);
      const nAfter = await p.evaluate(() => board.nodes.length);
      check('double-clicking empty space right after a middle-drag still creates a sticky note', nAfter === nBefore + 1, `${nBefore} -> ${nAfter}`);
      await p.evaluate(() => { document.activeElement?.blur?.(); });
      await p.mouse.click(1200, 760);
      await p.waitForTimeout(150);
    }

    /* 9. Hand tool (H) and Space+drag: grab/grabbing cursors, pan over card buttons/links/ports, no stray dblclick, blur clears spaceHeld */
    {
      await p.evaluate(id => { cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); select([id]); setTool('hand'); }, ids.n1);
      const handCur = await p.evaluate(() => ({ wall: getComputedStyle(wall).cursor, card: getComputedStyle(document.querySelector('#nodes .card')).cursor }));
      check('Hand tool shows grab cursor on both wall and cards', handCur.wall === 'grab' && handCur.card === 'grab', JSON.stringify(handCur));

      const portPt = await p.evaluate(id => { const r = nodeEl(id).querySelector('[data-port]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids.n1);
      const handMid = await drag(p, portPt.x, portPt.y, portPt.x + 130, portPt.y + 40, { button: 'left', during: () => p.evaluate(() => ({ gType: gesture?.type, cur: getComputedStyle(wall).cursor })) });
      const afterHand = await p.evaluate(() => ({ cam: { ...cam }, wire: !!wireDrag }));
      check('Hand tool left-drag over a card port pans with grabbing cursor instead of wiring', handMid.gType === 'pan' && handMid.cur === 'grabbing' && !afterHand.wire && Math.abs(afterHand.cam.x - 130) <= 2, JSON.stringify({ handMid, afterHand }));

      const countBefore = await p.evaluate(() => board.nodes.length);
      await p.mouse.dblclick(1150, 700);
      await p.waitForTimeout(150);
      const countAfter = await p.evaluate(() => board.nodes.length);
      check('double-clicking empty space in Hand tool does not create a sticky note', countAfter === countBefore, `${countBefore} -> ${countAfter}`);

      /* Hand tool drag and middle-drag starting over a card button pan without clicking the button */
      const btnPt = await p.evaluate(id => {
        cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll();
        const b = nodeEl(id).querySelector('button');
        window.__btnClicked = 0;
        b.addEventListener('click', () => { window.__btnClicked++; });
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, ids.lst);
      await drag(p, btnPt.x, btnPt.y, btnPt.x + 110, btnPt.y + 30, { button: 'left' });
      const afterBtnPan = await p.evaluate(id => ({ cam: { ...cam }, clicks: window.__btnClicked, done: byId(id).items[0].done }), ids.lst);
      check('Hand tool drag starting on a card button pans without triggering the button click', Math.abs(afterBtnPan.cam.x - 110) <= 2 && afterBtnPan.clicks === 0 && !afterBtnPan.done, JSON.stringify(afterBtnPan));

      await p.evaluate(() => { setTool('select'); cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); });
      const btnPt2 = await p.evaluate(id => { const r = nodeEl(id).querySelector('button').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids.lst);
      await drag(p, btnPt2.x, btnPt2.y, btnPt2.x + 95, btnPt2.y + 45, { button: 'middle' });
      const afterMidBtn = await p.evaluate(id => ({ cam: { ...cam }, done: byId(id).items[0].done }), ids.lst);
      check('middle-drag starting on a card button pans without toggling the button', Math.abs(afterMidBtn.cam.x - 95) <= 2 && Math.abs(afterMidBtn.cam.y - 45) <= 2 && !afterMidBtn.done, JSON.stringify(afterMidBtn));

      /* Space+drag and window blur recovery */
      await p.evaluate(() => { setTool('select'); cam = { x: 0, y: 0, s: 1 }; paintCam(); });
      await p.keyboard.down('Space');
      const spBefore = await p.evaluate(() => ({ spaceHeld, hasHand: wall.classList.contains('hand'), cardCur: getComputedStyle(document.querySelector('#nodes .card')).cursor }));
      const cardPt = await p.evaluate(id => { const r = nodeEl(id).getBoundingClientRect(); return { x: r.left + 40, y: r.top + 40 }; }, ids.n1);
      await drag(p, cardPt.x, cardPt.y, cardPt.x + 90, cardPt.y + 50, { button: 'left' });
      const spCam = await p.evaluate(() => ({ ...cam }));
      /* simulate losing window focus while Space is held */
      await p.evaluate(() => window.dispatchEvent(new Event('blur')));
      const spBlur = await p.evaluate(() => ({ spaceHeld, hasHand: wall.classList.contains('hand') }));
      await p.keyboard.up('Space');
      check('Space+drag over a card pans canvas and shows grab cursor', spBefore.spaceHeld && spBefore.hasHand && spBefore.cardCur === 'grab' && Math.abs(spCam.x - 90) <= 2, JSON.stringify({ spBefore, spCam }));
      check('window blur while holding Space resets spaceHeld and hand cursor', !spBlur.spaceHeld && !spBlur.hasHand, JSON.stringify(spBlur));
    }

    /* 10. Side mouse buttons (3/4) are ignored */
    {
      await p.evaluate(id => { cam = { x: 0, y: 0, s: 1 }; paintCam(); select([id]); }, ids.n1);
      const sideRes = await p.evaluate(() => {
        wall.dispatchEvent(new PointerEvent('pointerdown', { button: 3, pointerId: 9, clientX: 1100, clientY: 500, bubbles: true }));
        const g1 = gesture;
        wall.dispatchEvent(new PointerEvent('pointerup', { button: 3, pointerId: 9, clientX: 1100, clientY: 500, bubbles: true }));
        wall.dispatchEvent(new PointerEvent('pointerdown', { button: 4, pointerId: 10, clientX: 1100, clientY: 500, bubbles: true }));
        const g2 = gesture;
        wall.dispatchEvent(new PointerEvent('pointerup', { button: 4, pointerId: 10, clientX: 1100, clientY: 500, bubbles: true }));
        return { g1, g2, sel: [...sel], panning: wall.classList.contains('panning') };
      });
      check('mouse side buttons (3/4) do not start a pan or clear selection', !sideRes.g1 && !sideRes.g2 && !sideRes.panning && sideRes.sel.length === 1 && sideRes.sel[0] === ids.n1, JSON.stringify(sideRes));
    }

    /* 11. Shift+wheel pans horizontally; Ctrl+wheel zooms smoothly; wheel mid-pan re-anchors cleanly */
    {
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); });
      await p.mouse.move(720, 450);
      await p.evaluate(() => {
        wall.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: 120, shiftKey: true, clientX: 720, clientY: 450, bubbles: true, cancelable: true }));
      });
      const sh = await p.evaluate(() => ({ ...cam }));
      check('Shift+wheel with vertical deltaY pans horizontally', sh.x === -120 && sh.y === 0, JSON.stringify(sh));

      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); });
      await p.evaluate(() => {
        wall.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: -100, ctrlKey: true, clientX: 720, clientY: 450, bubbles: true, cancelable: true }));
      });
      await p.waitForTimeout(200);
      const zm = await p.evaluate(() => ({ ...cam }));
      check('Ctrl+wheel discrete mouse notch zooms by a smooth ~22% step (1.15–1.30x)', zm.s > 1.15 && zm.s < 1.30, JSON.stringify(zm));

      /* wheel while middle-panning does not snap camera back on next pointermove */
      await p.evaluate(() => { cam = { x: 0, y: 0, s: 1 }; paintCam(); });
      await p.mouse.move(700, 400);
      await p.mouse.down({ button: 'middle' });
      await p.mouse.move(750, 400);
      await p.evaluate(() => {
        wall.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY: 100, clientX: 750, clientY: 400, bubbles: true, cancelable: true }));
      });
      await p.mouse.move(780, 400);
      await p.mouse.up({ button: 'middle' });
      const afterMidWheel = await p.evaluate(() => ({ ...cam }));
      check('wheel during an active middle-pan stays anchored without snapping back', Math.abs(afterMidWheel.x - 80) <= 2 && Math.abs(afterMidWheel.y + 100) <= 2, JSON.stringify(afterMidWheel));
    }

    /* 12. Minimap ignores right/middle clicks */
    {
      await p.evaluate(() => {
        cam = { x: 0, y: 0, s: 1 }; paintCam();
        $('map').classList.add('open'); paintMap();
      });
      const mc = await p.evaluate(() => { const r = $('mapCanvas').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 20 }; });
      await p.mouse.click(mc.x, mc.y, { button: 'middle' });
      await p.mouse.click(mc.x, mc.y, { button: 'right' });
      const afterMap = await p.evaluate(() => ({ ...cam }));
      check('minimap ignores middle and right mouse buttons', afterMap.x === 0 && afterMap.y === 0, JSON.stringify(afterMap));
    }

    /* 13. Time View still allows middle-drag panning starting on a card */
    {
      const tvPt = await p.evaluate(id => {
        tvEnter();
        cam = { x: 0, y: 0, s: 1 }; paintCam();
        const r = nodeEl(id).getBoundingClientRect();
        return { active: !!tv, x: r.left + 40, y: r.top + 40 };
      }, ids.n1);
      await drag(p, tvPt.x, tvPt.y, tvPt.x + 120, tvPt.y + 50, { button: 'middle' });
      const tvAfter = await p.evaluate(() => { const c = { ...cam }; tvExit(); return c; });
      check('Time View allows middle-drag panning starting over a card', tvPt.active && Math.abs(tvAfter.x - 120) <= 2 && Math.abs(tvAfter.y - 50) <= 2, JSON.stringify({ tvPt, tvAfter }));
    }

    /* 14. Shortcuts help mentions middle-drag pan in EN and ZH */
    {
      const helpTxt = await p.evaluate(() => {
        store.set('.lang', 'en'); helpDialog();
        const en = dlg.innerText; dlg.close();
        store.set('.lang', 'zh'); helpDialog();
        const zh = dlg.innerText; dlg.close();
        store.set('.lang', 'en');
        return { en, zh };
      });
      check('Shortcuts dialog documents middle-drag panning in EN and ZH', /middle-drag/i.test(helpTxt.en) && /按住滚轮拖动/.test(helpTxt.zh), JSON.stringify([helpTxt.en.slice(0, 120), helpTxt.zh.slice(0, 120)]));
    }

    check('no page errors', !p.errors.length, p.errors.join(' | '));
    await p.ctx.close();
  } catch (e) {
    check('test run finished', false, String(e && e.stack || e));
  } finally {
    await browser.close();
    srv.close();
    console.log(results.join('\n'));
    console.log(`\n${results.length - failures}/${results.length} passed`);
    process.exit(failures ? 1 : 0);
  }
})();
