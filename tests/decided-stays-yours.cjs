#!/usr/bin/env node
/* What the person decided stays theirs (project boundary: the AI may challenge what they confirmed, never replace it).
 * With crew autonomy "Edit: do it directly", a model's edit to an adopted direction or to the claim it answers becomes a
 * suggestion; the card keeps its words until the person accepts. Undecided cards still change directly, and an edit the
 * person typed themselves (userIntent) still applies to a decided card.
 * Failing case (2026-12-09, main 67dc5da): setAutonomy({edit:'direct'}) then a crew edit rewrote "Freemium" and its claim.
 *
 *   node tests/decided-stays-yours.cjs        (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const browser = await chromium.launch();
  try {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e).split('\n')[0]));
    await p.goto('http://127.0.0.1:' + srv.address().port + '/Vellum-Lumen.html');
    await p.waitForFunction(() => typeof board !== 'undefined' && board.nodes.length && typeof camAnim !== 'undefined' && !camAnim, null, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(400);
    const r = await p.evaluate(() => {
      setAutonomy({ edit: 'direct' });
      const d = board.nodes.find(n => n.type === 'direction' && board.adopted[n.idea] === n.id);
      const claim = d && byId(d.idea);
      const other = board.nodes.find(n => n.status === 'ink' && n.type === 'note' && n !== claim && !board.adopted[n.id] && !isLocked(n));
      const before = { d: d?.title, c: claim?.text, o: other?.text };
      const run = dispatchCanvasActionsRun([
        { action: 'edit', target: d.id, title: 'Rewritten by the crew' },
        { action: 'edit', target: claim.id, text: 'Claim rewritten by the crew' },
        { action: 'edit', target: other.id, text: 'Note changed by the crew' },
      ], { by: 'critic' });
      const mid = { d: d.title, c: claim.text, o: other.text, proposed: run.proposed.map(x => x.id), applied: run.applied.map(x => x.id) };
      const mine = dispatchCanvasActionsRun([{ action: 'edit', target: d.id, title: 'My own new name' }], { by: 'critic', userIntent: true });
      return { found: !!(d && claim && other), perm: perm('edit'), before, mid, ids: { d: d.id, c: claim.id, o: other.id }, mine: d.title, mineApplied: mine.applied.length };
    });
    check('D0 the sample has an adopted direction, its claim and an undecided note; Edit is set to direct', r.found && r.perm === 'direct', JSON.stringify(r));
    check('D1 a crew edit leaves the adopted direction as the person named it', r.mid.d === r.before.d, r.mid.d);
    check('D2 a crew edit leaves the decided claim\'s words alone', r.mid.c === r.before.c, r.mid.c);
    check('D3 both become suggestions the person can accept', r.mid.proposed.includes(r.ids.d) && r.mid.proposed.includes(r.ids.c), JSON.stringify(r.mid));
    check('D4 an undecided card still changes directly when Edit is direct', r.mid.o === 'Note changed by the crew' && r.mid.applied.includes(r.ids.o), JSON.stringify(r.mid));
    check('D5 an edit the person typed still renames the decided direction', r.mine === 'My own new name' && r.mineApplied === 1, JSON.stringify(r));
    check('D6 no page errors', !errors.length, errors.join(' | '));
  } catch (e) {
    check('the run finished', false, String(e).split('\n')[0]);
  } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `${failures} failed` : `all ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
