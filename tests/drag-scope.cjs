#!/usr/bin/env node
/* Moving one card changes one card. Mars (11 Dec): dragging a card should move that card and its lines; nothing else
 * should redraw, nothing should be written while the pointer moves, and the Copilot conversation must not notice.
 * Measured on main before this suite: every move rebuilt every line on the board (and re-set every label's tooltip),
 * the drag's first move rewrote an attribute on all 400 cards, and a pan or zoom saved the whole board as a new version
 * and uploaded it to the other devices.
 * - while a card moves: no save, no sync, no backup; the board's own line layer is left alone and only the lines that
 *   touch the moving card are rebuilt; no other card's element changes
 * - one save after the drop; the lines then match a full redraw from scratch
 * - Copilot stays open with the same conversation and the half-typed question
 * - a pan or zoom writes only this device's small view key: no board write, no new version, no upload; reopening the
 *   page comes back to where you were looking
 *
 *   node tests/drag-scope.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
const ready = p => p.waitForFunction(() => { try { return !!board && !camAnim && !!document.querySelector('#nodes .card') } catch { return false } }, null, { timeout: 20000 });
function buildBoard(N) {
  board = blank('Drag scope ' + N); sel = [];
  for (let k = 0; k < Math.ceil(N / 20); k++) {
    const ox = (k % 4) * 1700, oy = Math.floor(k / 4) * 1500;
    const claim = node('idea', { title: 'Claim ' + k, text: 'Campers need a lantern they can put up hands-free.' }, { x: ox, y: oy });
    [0, 1, 2].forEach(j => node('direction', { idea: claim.id, letter: 'ABC'[j], title: 'Direction ' + j + ' of ' + k, text: 'A magnet base.' }, { x: ox + 460 * j, y: oy + 420 }));
    for (let j = 0; j < 10; j++) { const s = node('source', { title: 'Field note ' + j + ' / ' + k, text: '11 of 14 groups.' }, { x: ox - 520 - (j > 4 ? 480 : 0), y: oy + (j % 5) * 280 }); if (j < 5) { const r = makeRelation(s.id, claim.id, { via: 'wire' }); if (r?.e) r.e.rel = j === 4 ? 'conflicts' : 'supports'; } }
    for (let j = 0; j < 6; j++) node('note', { text: 'Sticky ' + j + ' on ' + k }, { x: ox + 300 * (j % 3), y: oy + 820 + Math.floor(j / 3) * 220 });
  }
  board.nodes = board.nodes.slice(0, N);
  const ids = new Set(board.nodes.map(n => n.id)); board.edges = board.edges.filter(e => ids.has(e.a) && ids.has(e.b));
  board.copilot = [{ id: 'm1', role: 'user', text: 'What is the weakest claim here?', at: NOW() }, { id: 'm2', role: 'assistant', text: 'Claim 0 rests on one reported note.', at: NOW() }];
  /* the dragged card sits in view, left of Copilot */
  const e = board.edges.find(e => e.rel && byId(e.a)?.type === 'source'), n = byId(e.a); window.__dragId = n.id;
  cam = { x: 420 - n.x * 0.7, y: 380 - n.y * 0.7, s: 0.7 }; paintCam(); renderAll(); persistNow();
}
function watch() {
  const C = window.__w = { phase: 'idle', calls: {}, cards: {}, groups: {} };
  const bump = k => { const p = C.phase; (C.calls[p] ||= {})[k] = (C.calls[p][k] || 0) + 1; };
  for (const f of ['persist', 'persistNow', 'keepBoard', 'stampRev', 'syncSoon', 'scheduleBackup', 'renderAll']) { const o = window[f]; window[f] = function (...a) { bump(f); return o.apply(this, a); }; }
  const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { bump('idb:' + this.name); return put.apply(this, a); };
  const si = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { bump('ls:' + k.replace(/^[^.]*\.v1/, '').replace(/[0-9a-f-]{6,}$/, 'ID')); return si.call(this, k, v); };
  new MutationObserver(ms => { for (const m of ms) { const el = m.target.nodeType === 1 ? m.target : m.target.parentElement; const card = el?.closest?.('#nodes .card'); if (card) { const c = (C.cards[C.phase] ||= {}); c[card.dataset.id] = 1; } const g = el?.closest?.('#wires > g'); if (g) { const q = (C.groups[C.phase] ||= {}); q[g.dataset.w] = (q[g.dataset.w] || 0) + 1; } } })
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
}

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis|jsdelivr/, r => r.abort());
    const net = { put: 0 };
    /* a paired sync server, so an upload would be seen */
    await c.route('http://sync.test/**', r => { if (r.request().method() === 'PUT') { net.put++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rev: 'r' + net.put }) }); } return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ boards: [], seq: 0 }) }); });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await ready(p);
    await p.evaluate(buildBoard, 400); await p.waitForTimeout(600);
    await p.evaluate(() => store.set('.sync', { server: 'http://sync.test', token: 't', seq: 0 }));
    await p.evaluate(() => syncSoon(0)); await p.waitForTimeout(2500);
    await p.evaluate(() => openCopilot(true)); await p.waitForTimeout(400);
    await p.fill('#cpInput', 'half-typed question about claim 0');
    await p.evaluate(() => { document.querySelector('#copilotPanel *').__kept = 1; });
    /* put the card in view, left of Copilot (opening Copilot moves the view) */
    await p.evaluate(() => { const n = byId(window.__dragId); cam = { x: 420 - n.x * 0.7, y: 380 - n.y * 0.7, s: 0.7 }; paintCam(); });
    await p.waitForTimeout(1200);
    await p.evaluate(watch); net.put = 0;
    const id = await p.evaluate(() => window.__dragId), rel = await p.evaluate(id => board.edges.filter(e => e.rel && (e.a === id || e.b === id)).map(e => e.id), id);

    /* 1. the drag */
    const at = await p.evaluate(id => { const b = nodeEl(id).getBoundingClientRect(); return { x: b.left + 40, y: b.top + 16 }; }, id);
    await p.mouse.move(at.x, at.y); await p.mouse.down();
    await p.mouse.move(at.x + 6, at.y + 3); await p.evaluate(() => { __w.phase = 'move'; });   // the drag has started (select, history step)
    for (let i = 1; i <= 30; i++) await p.mouse.move(at.x + 6 + i * 4, at.y + 3 + i * 2);
    const during = await p.evaluate(() => { const w = __w; return { calls: w.calls.move || {}, cards: Object.keys(w.cards.move || {}), groups: w.groups.move || {}, puts: 0, rev: board.rev }; });
    during.puts = net.put;
    check('while the card moves nothing is saved, versioned or backed up', !Object.keys(during.calls).some(k => /persist|keepBoard|stampRev|syncSoon|scheduleBackup|idb:boards|ls:\.board/.test(k)) && !during.puts, JSON.stringify(during.calls) + ' uploads ' + during.puts);
    check('while the card moves the board is not redrawn', !during.calls.renderAll, JSON.stringify(during.calls));
    check('while the card moves no other card changes', during.cards.length === 1 && during.cards[0] === id, during.cards.length + ' cards changed');
    check('the board\'s own lines are left alone; only the moving card\'s lines are rebuilt', !during.groups.board && during.groups.moving >= 25, JSON.stringify(during.groups));
    check('the moving layer holds exactly the moving card\'s lines', await p.evaluate(rel => { const got = [...document.querySelectorAll('#wires g[data-w="moving"] .w-hit')].map(h => h.dataset.edge).sort(); return JSON.stringify(got) === JSON.stringify([...rel].sort()); }, rel), JSON.stringify(rel));
    await p.evaluate(() => { __w.phase = 'drop'; });
    await p.mouse.up(); await p.waitForTimeout(3800);
    const after = await p.evaluate(() => __w.calls.drop || {});
    check('the drop saves once', after.persist === 1 && (after.stampRev || 0) === 1, JSON.stringify(after));
    check('the drop uploads the board once', net.put === 1, 'uploads ' + net.put);
    check('after the drop the lines match a redraw from scratch', await p.evaluate(() => { const now = [...wiresEl._gs].map(g => g.innerHTML).join('|'), labels = [...document.querySelectorAll('#relLayer .rel-tag')].map(t => t.dataset.reltag + t.style.left + t.style.top).join(); wiresEl.innerHTML = ''; wiresEl._gs = null; tagAtMemo.clear(); drawWires(); return now === [...wiresEl._gs].map(g => g.innerHTML).join('|') && labels === [...document.querySelectorAll('#relLayer .rel-tag')].map(t => t.dataset.reltag + t.style.left + t.style.top).join() && !wiresEl._gs[1].innerHTML; }));
    const cp = await p.evaluate(() => { const pan = $('copilotPanel'); return { open: !pan.hidden, msgs: board.copilot.length, val: $('cpInput')?.value, same: !!pan.querySelector('*')?.__kept }; });
    check('Copilot keeps its conversation and the half-typed question', cp.open && cp.msgs === 2 && cp.val === 'half-typed question about claim 0' && cp.same, JSON.stringify(cp));

    /* 2. pan and zoom */
    const b0 = await p.evaluate(() => ({ rev: board.rev, updated: board.updated }));
    await p.evaluate(() => { __w.phase = 'pan'; }); net.put = 0;
    for (let i = 0; i < 8; i++) { await p.mouse.move(700, 450); await p.mouse.wheel(30, 40); await p.waitForTimeout(20); }
    await p.keyboard.down('Control'); await p.mouse.wheel(0, -60); await p.keyboard.up('Control');
    await p.waitForTimeout(3800);
    const pan = await p.evaluate(() => ({ calls: __w.calls.pan || {}, rev: board.rev, updated: board.updated, view: store.get('.view.' + board.id, null), cam: { ...cam } }));
    check('a pan or zoom writes no board and makes no new version', !Object.keys(pan.calls).some(k => /persist|keepBoard|stampRev|scheduleBackup|idb:boards|ls:\.board|ls:\.list/.test(k)) && pan.rev === b0.rev && pan.updated === b0.updated, JSON.stringify(pan.calls));
    check('a pan or zoom uploads nothing', net.put === 0, 'uploads ' + net.put);
    check('this device keeps where you were looking', !!pan.view && Math.abs(pan.view.x - pan.cam.x) < 1 && Math.abs(pan.view.s - pan.cam.s) < 1e-6, JSON.stringify(pan.view) + ' vs ' + JSON.stringify(pan.cam));
    await p.evaluate(() => store.del('.sync'));
    await p.reload(); await ready(p); await p.waitForTimeout(500);
    const back = await p.evaluate(() => ({ cam: { ...cam }, id: board.id }));
    check('reopening comes back to the same view', Math.abs(back.cam.x - pan.cam.x) < 2 && Math.abs(back.cam.y - pan.cam.y) < 2 && Math.abs(back.cam.s - pan.cam.s) < 1e-6, JSON.stringify(back.cam) + ' vs ' + JSON.stringify(pan.cam));
    /* a later edit saves the camera with the board, so the board's own saved view wins over an older local one */
    const later = await p.evaluate(() => { cam = { x: cam.x + 300, y: cam.y, s: cam.s }; board.cam = { ...cam }; const want = { ...cam }; const v = store.get('.view.' + board.id); v.t = 1; store.set('.view.' + board.id, v); board.updated = NOW(); const b = takeView(JSON.parse(JSON.stringify(board))); return Math.abs(b.cam.x - want.x) < 1; });
    check('a board saved after the local view keeps its own camera', later);
    check('no page errors', !errs.length, errs.slice(0, 3).join(' | '));
    await c.close();
  } catch (e) { check('the run finished', false, String(e && e.stack || e)); }
  finally {
    await browser.close(); srv.close();
    console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`);
    process.exit(failures ? 1 : 0);
  }
})();
