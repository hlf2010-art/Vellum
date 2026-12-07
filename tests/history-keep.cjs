#!/usr/bin/env node
/* History is never thrown away (compress the context, not the history).
 * - Project Memory reaches the prompt newest first: once it is longer than the budget, the oldest lines are left out,
 *   never the correction saved last, and the prompt says a newer line wins.
 * - The Memory sheet has no "Seed from board": decisions live in the decision record, not copied into memory.
 * - Card versions past 20, turned-down ideas past 1000, change-log entries past the hot window, the activity log and
 *   the Copilot conversation past 300 move to the board's cold archive instead of being dropped.
 * - Writing a decision's reason and "Still holds" count as key changes, so trimming keeps them on the board.
 * - Export carries the cold archive and Import restores it; deleting a card for good removes its cold versions.
 *   node tests/history-keep.cjs   (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);

    /* 1 memory: newest first, newest kept */
    const mem = await p.evaluate(() => {
      const lines = []; for (let i = 1; i <= 60; i++) lines.push(`- Old fact number ${i} about the pricing page and its copy`);
      board.memory = lines.join('\n');
      rememberFact('Price is now $12, not $10', { quiet: true });
      const full = memoryPromptBlock('full'), compact = memoryPromptBlock('compact');
      return { full, compact };
    });
    check('memory over budget still carries the newest fact', mem.full.includes('Price is now $12'), mem.full.slice(0, 200));
    check('compact memory still carries the newest fact', mem.compact.includes('Price is now $12'));
    check('newest line comes first', /\n- Price is now \$12/.test(mem.full.split('Project Memory')[1] || '') && (mem.full.split('Project Memory')[1] || '').indexOf('Price is now') < (mem.full.split('Project Memory')[1] || '').indexOf('Old fact'));
    check('oldest lines are the ones left out', !mem.full.includes('Old fact number 1 about') && mem.full.includes('Old fact number 60'));
    check('prompt says a newer line wins', /newer line wins/.test(mem.full));

    /* 2 no Seed from board */
    const seed = await p.evaluate(() => { memoryDialog(); const has = !!document.querySelector('[data-mem="seed"]'); const sheet = !!document.querySelector('.mem-sheet'); dlg.close(); return { has, sheet, fn: typeof seedBoardBrief }; });
    check('memory sheet opens', seed.sheet);
    check('Seed from board is gone', !seed.has && seed.fn === 'undefined', JSON.stringify(seed));

    /* 3 versions past 20 go cold, not away */
    const ver = await p.evaluate(async () => {
      const n = board.nodes.find(x => x.status === 'ink' && typeof x.text === 'string' && x.type !== 'group');
      for (let i = 0; i < 26; i++) { const pd = digest(n), pt = n.title, px = n.text; n.text = `${px} edit${i}`; recordNodeEdit(n, pd, pt, px); }
      const cold = await coldGet(board.id);
      return { id: n.id, hot: n.versions.length, rev: n.rev, cold: (cold?.versions?.[n.id] || []).length, firstCold: cold?.versions?.[n.id]?.[0]?.rev };
    });
    check('card keeps 20 versions on the board', ver.hot === 20, JSON.stringify(ver));
    check('older versions move to the cold archive', ver.cold === 6 && ver.firstCold === 1, JSON.stringify(ver));

    /* 4 declined, changes, log, copilot */
    const lists = await p.evaluate(async () => {
      board.declined = []; for (let i = 0; i < 1003; i++) board.declined.push({ id: 'dc-' + i, kind: 'draft', title: 'x' + i, at: NOW() });
      declineRecord('draft', { title: 'the newest one' });
      board.changes = []; for (let i = 0; i < 520; i++) board.changes.push({ t: NOW(), op: 'move', id: 'n' + i });
      board.changes.push({ t: NOW(), op: 'decision-why', id: 'd1' }, { t: NOW(), op: 'hold', id: 'd1' });
      trimChanges();
      board.log = []; for (let i = 0; i < 300; i++) board.log.push({ t: NOW(), who: 'you', html: 'l' + i });
      log('you', 'the newest line');
      board.copilot = Array.from({ length: 300 }, (_, i) => ({ id: 'm' + i, role: 'user', text: 't' + i }));
      board.copilot.push({ id: 'mx', role: 'user', text: 'x' }, { id: 'my', role: 'assistant', text: 'y' });
      if (board.copilot.length > 300) coldPush(board.id, 'copilot', board.copilot.splice(0, board.copilot.length - 300));
      const cold = await coldGet(board.id);
      return { dHot: board.declined.length, dCold: (cold.declined || []).length, dFirst: cold.declined?.[0]?.id,
        cHot: board.changes.length, cCold: (cold.changes || []).length, keptWhy: board.changes.some(x => x.op === 'decision-why') && board.changes.some(x => x.op === 'hold'),
        lHot: board.log.length, lCold: (cold.log || []).length, cpHot: board.copilot.length, cpCold: (cold.copilot || []).length, isKey: isKeyChange({ op: 'decision-why' }) && isKeyChange({ op: 'hold' }) };
    });
    check('turned-down ideas past 1000 go cold, oldest first', lists.dHot === 1000 && lists.dCold === 4 && lists.dFirst === 'dc-0', JSON.stringify(lists));
    check('trimmed change-log entries go cold', lists.cCold >= 22 && lists.cHot <= 500, JSON.stringify(lists));
    check('decision reason and Still holds are key changes and stay', lists.isKey && lists.keptWhy);
    check('activity log past 300 goes cold', lists.lHot === 300 && lists.lCold === 1);
    check('Copilot conversation past 300 goes cold', lists.cpHot === 300 && lists.cpCold === 2);

    /* 5 export carries it, import restores it */
    const io = await p.evaluate(async () => {
      const bundle = await buildBoardBundle();
      const file = new File([JSON.stringify(bundle)], 'b.vellum.json', { type: 'application/json' });
      const oldId = board.id; await importBoardFile(file);
      const cold = await coldGet(board.id);
      return { hasCold: !!bundle.cold, newId: board.id !== oldId, restored: (cold?.declined || []).length === 4 };
    });
    check('export carries the cold archive', io.hasCold);
    check('import restores it under the new board', io.newId && io.restored, JSON.stringify(io));

    /* 6 permanent delete forgets cold versions of that card */
    const forget = await p.evaluate(async () => {
      const n = board.nodes.find(x => x.status === 'ink' && typeof x.text === 'string' && x.type !== 'group');
      await coldPush(board.id, 'versions', [{ rev: 1, text: 'old' }], n.id);
      const before = !!(await coldGet(board.id)).versions[n.id];
      await permanentlyDeleteNodes([n.id], { animate: false });
      const after = !!(await coldGet(board.id)).versions[n.id];
      return { before, after };
    });
    check('deleting a card for good removes its cold versions', forget.before && !forget.after, JSON.stringify(forget));

    check('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
