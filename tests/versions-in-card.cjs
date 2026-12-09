#!/usr/bin/env node
/* Versions live inside the card (Mars, 6 Dec; UX 07): an edited card says "v3" in its footer, the chip opens its
 * versions newest first, Restore puts old words back in place (today's become a version, nothing lost, Undo works),
 * Compare beside is the only path that adds a card. Unedited cards and drafts show no chip.
 *   node tests/versions-in-card.cjs   (from the repo root)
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
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForFunction(() => typeof camAnim !== 'undefined' && !camAnim, null, { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(600);
    const id = await p.evaluate(() => { const n = node('idea', { text: 'First words.' }, { x: 200, y: 2600 }); n.status = 'ink'; renderAll(); return n.id; });
    check('a card nobody edited shows no version chip', await p.evaluate(id => !nodeEl(id).querySelector('.card-ver'), id));
    await p.evaluate(id => { const n = byId(id); for (const t of ['Second words.', 'Third words.']) { const d = digest(n), pt = n.title, px = n.text; n.text = t; recordNodeEdit(n, d, pt, px); } renderAll(); focusNodes([n], 1, 0); }, id);
    await p.waitForTimeout(300);
    check('after two edits the footer says v3, and no new card was made', await p.evaluate(id => nodeEl(id).querySelector('.card-ver')?.textContent === 'v3' && board.nodes.filter(n => /words\./.test(n.text || '')).length === 1, id));
    await p.evaluate(id => nodeEl(id).querySelector('.card-ver').click(), id); await p.waitForTimeout(200);
    const list = await p.evaluate(() => [...document.querySelectorAll('#verPop .ver-row')].map(r => r.querySelector('b').textContent + ':' + r.querySelector('p').textContent));
    check('the chip opens the versions newest first, with their words', list.join('|') === 'v3:Third words.|v2:Second words.|v1:First words.', list.join('|'));
    check('only older versions offer Restore (rightmost) and Compare beside', await p.evaluate(() => { const rows = [...document.querySelectorAll('#verPop .ver-row')]; const last = rows[2].querySelector('.ver-acts').lastElementChild; return !rows[0].querySelector('.ver-acts') && last.matches('[data-ver-restore]') && !!rows[2].querySelector('[data-ver-side]'); }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    check('Esc closes the list', await p.evaluate(() => !document.getElementById('verPop')));
    await p.evaluate(id => nodeEl(id).querySelector('.card-ver').click(), id); await p.waitForTimeout(150);
    await p.click('#verPop [data-ver-restore="1"]'); await p.waitForTimeout(300);
    const r1 = await p.evaluate(id => { const n = byId(id); return { text: n.text, rev: n.rev, kept: n.versions.map(v => v.text), cards: board.nodes.filter(x => /words\./.test(x.text || '')).length }; }, id);
    check('Restore puts v1 back in place and keeps today\'s words as a version (nothing lost, no new card)', r1.text === 'First words.' && r1.rev === 4 && r1.kept.includes('Third words.') && r1.cards === 1, JSON.stringify(r1));
    await p.evaluate(() => undo()); await p.waitForTimeout(250);
    check('Undo takes the restore back', await p.evaluate(id => byId(id).text === 'Third words.', id));
    await p.evaluate(id => nodeEl(id).querySelector('.card-ver').click(), id); await p.waitForTimeout(150);
    await p.click('#verPop [data-ver-side="2"]'); await p.waitForTimeout(300);
    const s1 = await p.evaluate(id => ({ orig: byId(id).text, beside: board.nodes.filter(x => x.id !== id && x.text === 'Second words.' && x.pastOf?.id === id).length }), id);
    check('Compare beside adds one card with v2\'s words and leaves the original as it is', s1.orig === 'Third words.' && s1.beside === 1, JSON.stringify(s1));
    check('no page errors', !errs.length, errs.join(' | '));
  } catch (e) { check('the run finished', false, String(e)); }
  finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `${failures} failed` : `all ${results.length} checks passed`); process.exit(failures ? 1 : 0);
})();
