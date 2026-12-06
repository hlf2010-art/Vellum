#!/usr/bin/env node
/* Zones sized by their content (never narrower than ZONE_MIN), and cards that stay inside them.
 * Drives the real Vellum-Lumen.html in headless Chromium.
 *
 *   node tests/zone-width.cjs            (from the repo root)
 *   node tests/zone-width.cjs --headed   (watch it)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

async function page(browser, base, init) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.route(/wikipedia\.org/, r => r.abort());
  if (init) await ctx.addInitScript(init.fn, init.arg);
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  return p;
}
async function newBoard(p) {
  await p.click('#projectBtn'); await p.waitForTimeout(300); await p.getByText('New board', { exact: true }).click();
  await p.waitForTimeout(800);
  await p.evaluate(() => { delete board.freeform; renderAll(); });  /* these checks are about the lanes, which a fresh blank board holds back */
}
/* every unit inside one zone, with ZONE_IN to spare */
const insideAll = p => p.evaluate(() => visibleNodes().filter(n => n.type !== 'group').map(n => {
  const z = bayOf(n), w = nodeW(n); return { t: n.text || n.title, x: n.x, w, z, ok: n.x >= zoneX(z) + ZONE_IN - 1 && n.x + w <= zoneX(z + 1) - ZONE_IN + 1 };
}).filter(r => !r.ok));

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  try {
    // Z1. a board saved with 1000 px zones opens with each card still in its zone, in the same place inside it
    {
      const old = {
        id: 'oldzones', title: 'Old zones', speak: 'matters', memory: '', mcpContext: [], adopted: {}, threads: {}, pins: {}, copilot: [], log: [], proposals: [], changes: [],
        cam: { x: 0, y: 0, s: .5 }, created: 1, updated: 1,
        nodes: [
          { id: 'g1', type: 'source', title: 'Interview', text: 'x', x: 120, y: 200, status: 'ink', by: 'you', rev: 1, created: 1 },
          { id: 'e1', type: 'idea', kind: 'Claim', text: 'A judgment', x: 1080, y: 200, status: 'ink', by: 'you', rev: 1, created: 1 },
          { id: 'p1', type: 'note', text: 'Prototype note', x: 2300, y: 300, status: 'ink', by: 'you', rev: 1, created: 1 },
          { id: 's1', type: 'note', text: 'Snapshot note', x: 3500, y: 300, status: 'ink', by: 'you', rev: 1, created: 1 },
          // two stickies snapped together, hanging over Gather's left edge (as in the report)
          { id: 'a', type: 'note', text: 'Left sticky', x: -60, y: 700, status: 'ink', by: 'you', rev: 1, created: 1 },
          { id: 'b', type: 'note', text: 'Right sticky', x: 192, y: 700, status: 'ink', by: 'you', rev: 1, created: 1 },
          // a group in Explore with a card inside it
          { id: 'grp', type: 'group', title: 'Cluster', x: 1100, y: 900, gw: 600, gh: 400, status: 'ink', by: 'you', rev: 1, created: 1 },
          { id: 'in', type: 'note', text: 'In the group', x: 1150, y: 980, status: 'ink', by: 'you', rev: 1, created: 1 },
        ],
        edges: [{ id: 'r1', a: 'a', b: 'b', rel: 'related', by: 'you', via: 'snap' }],
      };
      const p = await page(browser, base, { fn: b => { try { localStorage.setItem('vellum-lumen.v1.board.' + b.id, JSON.stringify(b)); localStorage.setItem('vellum-lumen.v1.active', JSON.stringify(b.id)); } catch {} }, arg: old });
      const s = await p.evaluate(() => {
        const at = id => { const n = byId(id); return { x: n.x, y: n.y, z: bayOf(n), rel: n.x - zoneX(bayOf(n)) }; };
        return { zoneW: board.zoneW, zones: board.zones, MIN: ZONE_MIN, g1: at('g1'), e1: at('e1'), p1: at('p1'), s1: at('s1'), a: at('a'), b: at('b'), grp: at('grp'), inn: at('in'),
          bonded: isBonded(board.edges.find(e => e.id === 'r1')), moves: (board.changes || []).filter(c => c.op === 'edit' || c.op === 'move').length,
          zoneLeft: document.querySelector('.bay-1').offsetLeft, zoneWidth: document.querySelector('.bay-1').offsetWidth };
      });
      check('light zones shrink to their minimum width and are drawn that wide', s.zones.join() === [s.MIN, s.MIN, s.MIN, s.MIN].join() && s.zoneLeft === s.MIN && s.zoneWidth === s.MIN, JSON.stringify(s));
      check('the old board is marked as moved over', s.zoneW === 1400, JSON.stringify(s));
      check('each card stays in its zone, at the same place inside it', s.g1.rel === 120 && s.e1.rel === 80 && s.p1.rel === 300 && s.s1.rel === 500 && [s.g1.z, s.e1.z, s.p1.z, s.s1.z].join() === '0,1,2,3', JSON.stringify(s));
      check('the snapped stickies slide inside Gather together and stay snapped', s.a.x >= 36 && s.b.x - s.a.x === 252 && s.bonded, JSON.stringify(s));
      check('a group keeps the card inside it', s.grp.rel === 100 && s.inn.x - s.grp.x === 50 && s.grp.z === 1, JSON.stringify(s));
      check('moving zones is not logged as an edit', s.moves === 0, JSON.stringify(s));
      const out = await insideAll(p);
      check('no card hangs over a zone edge after the move', !out.length, JSON.stringify(out));
      await p.reload(); await p.waitForTimeout(2000);
      const again = await p.evaluate(() => ({ e1: byId('e1').x, zoneW: board.zoneW }));
      check('the move happens once (a reload does not shift cards again)', again.e1 === s.e1.x && again.zoneW === 1400, JSON.stringify(again));
      check('no page errors (old board)', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }

    // Z2. the sample opens inside its zones too, and new boards start with wide zones
    {
      const p = await page(browser, base);
      const out = await insideAll(p);
      check('the sample board has every card inside a zone', !out.length, JSON.stringify(out));
      const sample = await p.evaluate(() => ({ zoneW: board.zoneW, s: cam.s }));
      check('the sample opens at a readable zoom', sample.zoneW === 1400 && sample.s >= .55, JSON.stringify(sample));
      await newBoard(p);
      const nb = await p.evaluate(() => { const r = document.querySelector('.bay-0 .bay-zone').getBoundingClientRect(); return { zoneW: board.zoneW, left: r.left, right: r.right, vw: innerWidth, s: cam.s }; });
      check('a new board is laid out in wide zones and shows all of Gather', nb.zoneW === 1400 && nb.left >= 0 && nb.right <= nb.vw && nb.s >= .6, JSON.stringify(nb));

      // Z3. a sticky made at Gather's left edge lands inside it
      await p.evaluate(() => { cam = { x: 300, y: 100, s: 1 }; paintCam(); });
      await p.mouse.dblclick(300 + 10, 400); await p.waitForTimeout(500);
      await p.keyboard.type('Edge sticky'); await p.keyboard.press('Escape'); await p.mouse.click(1200, 820); await p.waitForTimeout(500);
      const n1 = await p.evaluate(() => { const n = board.nodes.find(n => n.text === 'Edge sticky'); return n && { x: n.x }; });
      check('a sticky double-clicked at the zone edge lands inside the zone', n1 && n1.x >= 36, JSON.stringify(n1));

      // Z4. snapping a sticky to the left of one at the edge keeps both inside, still snapped
      await p.evaluate(() => { const n = board.nodes.find(n => n.text === 'Edge sticky'); n.x = 36; n.y = 200; node('note', { text: 'Drag me' }, { x: 500, y: 600 }); renderAll(); });
      await p.waitForTimeout(300);
      const r = await p.evaluate(() => { const t = board.nodes.find(n => n.text === 'Edge sticky'), d = board.nodes.find(n => n.text === 'Drag me'); const a = nodeEl(d.id).getBoundingClientRect(), b = nodeEl(t.id).getBoundingClientRect(); return { a: { x: a.x, y: a.y, w: a.width }, b: { x: b.x, y: b.y, w: b.width, h: b.height } }; });
      const x0 = r.a.x + r.a.w / 2, y0 = r.a.y + 14, tx = r.b.x - r.a.w / 2 - 10, ty = r.b.y + 14;
      await p.mouse.move(x0, y0); await p.mouse.down();
      for (let i = 1; i <= 20; i++) { await p.mouse.move(x0 + (tx - x0) * i / 20, y0 + (ty - y0) * i / 20); await p.waitForTimeout(14); }
      await p.mouse.up(); await p.waitForTimeout(600);
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      const z4 = await p.evaluate(() => { const t = board.nodes.find(n => n.text === 'Edge sticky'), d = board.nodes.find(n => n.text === 'Drag me'); const e = relBetween(t.id, d.id); return { t: t.x, d: d.x, bonded: !!e && isBonded(e) }; });
      check('snapping to the left of an edge card slides the pair inside the zone, still snapped', z4.bonded && z4.d >= 36 && z4.t > z4.d, JSON.stringify(z4));

      // Z5. a card dropped across the gap between two zones settles into the zone it is mostly in
      await p.evaluate(() => { node('note', { text: 'Straddler' }, { x: 300, y: 900 }); renderAll(); });
      await p.waitForTimeout(200);
      const sb = await p.evaluate(() => { const n = board.nodes.find(n => n.text === 'Straddler'); const r = nodeEl(n.id).getBoundingClientRect(); const target = toScreen(zoneX(1) - 100, 900); return { x: r.x + r.width / 2, y: r.y + 14, tx: target.x, ty: target.y + 14 }; });
      await p.mouse.move(sb.x, sb.y); await p.mouse.down();
      for (let i = 1; i <= 20; i++) { await p.mouse.move(sb.x + (sb.tx - sb.x) * i / 20, sb.y + (sb.ty - sb.y) * i / 20); await p.waitForTimeout(14); }
      await p.mouse.up(); await p.waitForTimeout(600);
      const z5 = await p.evaluate(() => { const n = board.nodes.find(n => n.text === 'Straddler'); return { x: n.x, w: nodeW(n), z: bayOf(n) }; });
      const z5b = await p.evaluate(() => ({ L: zoneX(bayOf(board.nodes.find(n => n.text === 'Straddler'))), R: zoneX(bayOf(board.nodes.find(n => n.text === 'Straddler')) + 1) }));
      check('a card dropped over the gap between zones settles inside one', z5.x + z5.w <= z5b.R - 36 + 1 && z5.x >= z5b.L + 36 - 1, JSON.stringify({ z5, z5b }));
      check('no page errors (placement)', !p.errors.length, p.errors.join(' | '));

      // Z6. the lane lock is a real button: a bare icon with a 44px target, no frame, a clear state, a tooltip; the lane title has no decorative icon
      await p.evaluate(() => { cam = { x: 0, y: 320, s: 1 }; paintCam(); });
      const lk = await p.evaluate(() => { const b = document.querySelector('[data-bay-lock="0"]'), cs = getComputedStyle(b); const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, deco: !!document.querySelector('.bay-head .bay-ico'), frame: cs.boxShadow !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)', color: cs.color, tip: b.dataset.tip, aria: b.getAttribute('aria-label'), icon: b.querySelector('svg').innerHTML.includes('6.9-.9'), pressed: b.getAttribute('aria-pressed') }; });
      check('the lane lock has a 44 px target, no frame at rest, and the lane title no decorative icon', lk.w >= 43 && lk.h === lk.w && !lk.frame && !lk.deco, JSON.stringify(lk));
      /* the tooltip is the short name (one style for every tooltip); what locking does is the accessible name */
      check('unlocked, it shows an open lock and says what locking does', lk.icon && lk.pressed === 'false' && /^Lock lane$/.test(lk.tip || '') && /^Lock .+ so only you can change/.test(lk.aria || ''), JSON.stringify(lk));
      const lr = await p.evaluate(() => { const r = document.querySelector('[data-bay-lock="0"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[data-bay-lock]') ? 'lock' : document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.outerHTML.slice(0, 120) }; });
      check('nothing covers the lane lock', lr.top === 'lock', JSON.stringify(lr));
      await p.mouse.click(lr.x, lr.y); await p.waitForTimeout(300);
      const lk2 = await p.evaluate(() => { const b = document.querySelector('[data-bay-lock="0"]'); const cs = getComputedStyle(b); return { pressed: b.getAttribute('aria-pressed'), on: b.classList.contains('on'), color: cs.color, tip: b.dataset.tip, aria: b.getAttribute('aria-label'), locked: lockedBays().includes(0) }; });
      check('locked, it is drawn in full ink and says how to unlock', lk2.locked && lk2.on && lk2.pressed === 'true' && lk2.color !== lk.color && /unlock/i.test(lk2.tip), JSON.stringify([lk.color, lk2]));
      await p.mouse.move(lr.x + 2, lr.y + 2); await p.waitForTimeout(600);
      const tipOp = await p.evaluate(() => getComputedStyle(document.querySelector('[data-bay-lock="0"]'), '::after').opacity);
      check('hovering the lock shows its tooltip', +tipOp > .9, tipOp);
      check('no page errors (lock)', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }

    // Z7. zones follow their content: a full zone widens, the next zones move with their cards, nothing moves mid-drag
    {
      const p = await page(browser, base);
      await newBoard(p);
      const empty = await p.evaluate(() => { const st = document.querySelector('.bay-0 .bay-start')?.getBoundingClientRect(), z = document.querySelector('.bay-0 .bay-zone').getBoundingClientRect(); return { zones: board.zones.slice(), MIN: ZONE_MIN, fits: !st || (st.right <= z.right && st.left >= z.left) }; });
      check('an empty board starts with every zone at the minimum width', empty.zones.every(w => w === empty.MIN), JSON.stringify(empty));
      check('the empty lane invitation fits inside a minimum-width zone', empty.fits, JSON.stringify(empty));
      // three judgments side by side in Explore, one prototype note in Prototype
      const a = await p.evaluate(() => {
        const x1 = zoneX(1), x2 = zoneX(2);
        for (let i = 0; i < 3; i++) node('note', { text: 'Explore ' + i, status: 'ink', by: 'you' }, { x: x1 + 40 + i * 300, y: 300 });
        node('note', { text: 'Proto', status: 'ink', by: 'you' }, { x: x2 + 60, y: 300 });
        renderAll(); finishZoneGlide();
        const pr = board.nodes.find(n => n.text === 'Proto'), e2 = board.nodes.find(n => n.text === 'Explore 2');
        return { zones: board.zones.slice(), protoRel: pr.x - zoneX(bayOf(pr)), protoZ: bayOf(pr), e2z: bayOf(e2), right: e2.x + nodeW(e2) - zoneX(1), pad: ZONE_PAD };
      });
      check('a zone with more cards than fit grows to hold them', a.zones[1] === Math.ceil(a.right + a.pad) && a.zones[1] > a.zones[0] && a.e2z === 1, JSON.stringify(a));
      check('the next zone moves over with its card, which keeps its place inside it', a.protoZ === 2 && a.protoRel === 60, JSON.stringify(a));
      check('quiet zones stay at the minimum', a.zones[0] === 880 && a.zones[2] === 880, JSON.stringify(a));
      // drag "Explore 2" further right, past Explore's edge: nothing moves while dragging; the zone widens on release
      await p.evaluate(() => { const n = board.nodes.find(n => n.text === 'Explore 1'); cam = { x: 0, y: 0, s: .5 }; cam.x = innerWidth / 2 - (zoneX(2)) * cam.s; cam.y = 200; paintCam(); });
      await p.waitForTimeout(300);
      const d = await p.evaluate(() => { const n = board.nodes.find(n => n.text === 'Explore 2'), r = nodeEl(n.id).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 12 }; });
      await p.mouse.move(d.x, d.y); await p.keyboard.down('Alt'); await p.mouse.down();
      for (let i = 1; i <= 16; i++) { await p.mouse.move(d.x + 40 * i / 16, d.y); await p.waitForTimeout(16); }
      const mid = await p.evaluate(() => ({ zones: board.zones.slice(), proto: board.nodes.find(n => n.text === 'Proto').x, bay2: document.querySelector('.bay-2').offsetLeft }));
      check('mid-drag the zones hold still (no edge running away from the card)', mid.zones.join() === a.zones.join() && mid.bay2 === a.zones[0] + a.zones[1], JSON.stringify({ mid, a }));
      await p.mouse.up(); await p.keyboard.up('Alt');
      await p.waitForTimeout(120);
      const glide = await p.evaluate(() => ({ w: document.querySelector('.bay-1').offsetWidth, gliding: !!zoneGlide }));
      await p.waitForTimeout(500);
      const after = await p.evaluate(() => { const pr = board.nodes.find(n => n.text === 'Proto'), e2 = board.nodes.find(n => n.text === 'Explore 2'); return { zones: board.zones.slice(), w: document.querySelector('.bay-1').offsetWidth, left2: document.querySelector('.bay-2').offsetLeft, protoRel: pr.x - zoneX(2), e2z: bayOf(e2), gliding: !!zoneGlide }; });
      check('on release the zone widens to fit the moved card', after.zones[1] > a.zones[1] && after.e2z === 1 && after.w === after.zones[1] && after.left2 === after.zones[0] + after.zones[1], JSON.stringify(after));
      check('it widens in a glide, not a jump', glide.gliding && glide.w > a.zones[1] && glide.w < after.zones[1], JSON.stringify({ glide, a: a.zones[1], after: after.zones[1] }));
      check('the next zone keeps its card in the same place inside it', after.protoRel === 60, JSON.stringify(after));
      // undo puts the card and the zone back together
      await p.keyboard.press('Escape'); await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(500);
      const un = await p.evaluate(() => { const pr = board.nodes.find(n => n.text === 'Proto'); return { zones: board.zones.slice(), protoRel: pr.x - zoneX(bayOf(pr)), protoZ: bayOf(pr) }; });
      check('undo narrows the zone back and the next zone follows', un.zones.join() === a.zones.join() && un.protoRel === 60 && un.protoZ === 2, JSON.stringify({ un, a }));
      // moving cards out narrows the zone again, back to the minimum
      await p.evaluate(() => { for (const t of ['Explore 1', 'Explore 2']) { const n = board.nodes.find(n => n.text === t); n.x = 100 + (t === 'Explore 2' ? 300 : 0); n.y = 700; } renderAll(); finishZoneGlide(); persistNow(); });
      const sh = await p.evaluate(() => { const pr = board.nodes.find(n => n.text === 'Proto'); return { zones: board.zones.slice(), protoRel: pr.x - zoneX(2), MIN: ZONE_MIN }; });
      check('a zone that empties narrows back to the minimum, and the next zone follows', sh.zones[1] === sh.MIN && sh.protoRel === 60, JSON.stringify(sh));
      await p.reload(); await p.waitForTimeout(1800);
      const rl = await p.evaluate(() => { const pr = board.nodes.find(n => n.text === 'Proto'); return { zones: board.zones.slice(), protoRel: pr.x - zoneX(2) }; });
      check('zone widths survive a reload without moving anything', rl.zones.join() === sh.zones.join() && rl.protoRel === 60, JSON.stringify(rl));
      check('no page errors (content-sized zones)', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) { check('test ran to the end', false, String(e).split('\n').slice(0, 3).join(' ')); } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `\n${failures} check(s) failed` : `\nAll ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
