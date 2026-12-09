#!/usr/bin/env node
/* A view references, it doesn't copy (UX verify 04, Mars 6 Dec):
 * - a tree map branch that names one of its cards follows that card: rename the card, the branch reads the new name;
 *   your own words on a branch stop it following; a card deleted for good leaves the branch's last words.
 * - three asks in a row on the same cards (synthesis, kanban, tree map) land side by side, not on top of each other.
 *   node tests/views-reference.cjs   (from the repo root)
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
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
    const ids = await p.evaluate(() => { const a = node('note', { text: 'Riders want the route at a glance' }, { x: 200, y: 3000 }), b = node('note', { text: 'Night rides need a brighter screen' }, { x: 200, y: 3240 }); a.status = b.status = 'ink'; renderAll(); return [a.id, b.id]; });
    await p.evaluate(ids => { const ns = ids.map(byId); gather(ns); makeKanban(ns); makeTreeMap(ns); }, ids);
    for (let i = 0; i < 40 && await p.evaluate(() => board.nodes.filter(n => ['synthesis', 'kanban', 'treemap'].includes(n.type) && n.status === 'sketch').length < 3); i++) await p.waitForTimeout(250);
    const lay = await p.evaluate(() => { const r = board.nodes.filter(n => ['synthesis', 'kanban', 'treemap'].includes(n.type) && n.status === 'sketch').map(n => ({ x: n.x, y: n.y, w: nodeW(n), h: nodeH(n) })); let ov = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) ov++; } return { n: r.length, ov }; });
    check('synthesis, kanban and tree map asked in a row land apart', lay.n === 3 && lay.ov === 0, JSON.stringify(lay));
    const t = await p.evaluate(ids => { const tm = board.nodes.find(n => n.type === 'treemap'); const refs = treeMapOf(tm).children.filter(c => ids.includes(c.ref)).length; byId(ids[0]).text = 'Riders want the whole route on one screen'; renderAll(); return { id: tm.id, refs, br: treeMapOf(tm).children.map(c => c.text) }; }, ids);
    check('the tree map\'s branches reference the two cards', t.refs === 2, JSON.stringify(t));
    check('renaming a card renames its branch', t.br.some(x => /whole route on one/.test(x)) && !t.br.some(x => /at a glance/.test(x)), JSON.stringify(t.br));
    const own = await p.evaluate(({ id, ids }) => { const tm = byId(id), br = treeMapOf(tm).children.find(c => c.ref === ids[1]); editTreeNode(tm, br.id, 'Screen at night'); byId(ids[1]).text = 'Night rides need a dimmer screen'; renderAll(); return treeMapOf(tm).children.map(c => c.text); }, { id: t.id, ids });
    check('a branch you rewrote keeps your words', own.includes('Screen at night') && !own.some(x => /dimmer/.test(x)), JSON.stringify(own));
    const gone = await p.evaluate(({ id, ids }) => { const n = byId(ids[0]); n.tombstone = true; renderAll(); return treeMapOf(byId(id)).children.map(c => c.text); }, { id: t.id, ids });
    check('a card gone for good leaves the branch its last words', gone.some(x => /whole route on one/.test(x)), JSON.stringify(gone));
    check('no page errors', !errs.length, errs.join(' | '));
  } catch (e) { check('the run finished', false, String(e)); }
  finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `${failures} failed` : `all ${results.length} checks passed`); process.exit(failures ? 1 : 0);
})();
