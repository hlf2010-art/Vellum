#!/usr/bin/env node
/* Nothing from nowhere: a card the crew made with no card behind it (no source line, no parent, no link) is labelled
 * Proposal, so it never reads as evidence. Linking something to it takes the label off again. The designer's own cards and
 * crew cards with a basis are left alone.
 *   node tests/no-basis.cjs   (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
(async () => {
  const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(`http://127.0.0.1:${srv.address().port}/Vellum-Lumen.html`); await p.waitForTimeout(2500);
    const r = await p.evaluate(() => {
      board = blank('No basis'); renderAll();
      const loose = node('note', { text: 'Riders probably want a bell too.', by: 'muse' }, { x: 200, y: 200 });
      const mine = node('note', { text: 'My own hunch.' }, { x: 600, y: 200 });
      const ev = node('source', { title: 'Glove trial', text: '5 of 6 opened it.', weight: 'observed' }, { x: 200, y: 600 });
      const based = node('note', { text: 'The clamp works with gloves.', by: 'scout' }, { x: 600, y: 600 }); edge(ev.id, based.id, 'src');
      renderAll();
      const out = { loose: [loose.weight, !!loose.noBasis], mine: mine.weight || null, based: [based.weight || null, !!based.noBasis] };
      edge(ev.id, loose.id, 'src'); renderAll();
      out.after = [loose.weight || null, !!loose.noBasis];
      const kept = node('note', { text: 'Kept as a proposal on purpose.', by: 'muse', weight: 'estimated' }, { x: 1000, y: 200 }); renderAll();
      out.kept = [kept.weight, !!kept.noBasis];
      return out;
    });
    check('a crew card with nothing behind it is a Proposal', r.loose[0] === 'proposed' && r.loose[1], JSON.stringify(r.loose));
    check('the designer\'s own card is left alone', r.mine === null, String(r.mine));
    check('a crew card with a source is left alone', r.based[0] === null && !r.based[1], JSON.stringify(r.based));
    check('linking a source takes the label off', r.after[0] === null && !r.after[1], JSON.stringify(r.after));
    check('a label someone already set is kept', r.kept[0] === 'estimated' && !r.kept[1], JSON.stringify(r.kept));
    check('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
