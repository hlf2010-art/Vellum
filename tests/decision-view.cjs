#!/usr/bin/env node
/* The decision view: one place for every decision on the board.
 * - No top-bar entry (Mars, 6 Dec): the Adopted stamp on a direction opens its record (D opens the selected or most
 *   pressing one); Esc closes it. The tools and map step aside meanwhile. The stamp's dot carries the decision's state.
 * - Each decision shows the chosen direction (the claim in its tooltip), your reason (also on the adopted card), what it rests on with
 *   counters apart, and the directions set aside with their reasons. Reasons typed in the panel are saved and undoable.
 * - Evidence kept after the decision that bears on it shows as new; a counter marks the decision Countered (a dot on the
 *   entry, not in Focus), and leads the decision. Keep B keeps it, with an optional reason; Choose again clears the adoption. Nothing
 *   changes on its own.
 * - Claims with directions and nothing adopted are listed under Still open. The board switcher says decided / open.
 *   node tests/decision-view.cjs   (from the repo root)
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

    const ids = await p.evaluate(() => { const d = decisionsNow()[0]; return { claim: d.claim.id, dir: d.dir.id, a: board.nodes.find(n => n.type === 'direction' && n.idea === d.claim.id && n.letter === 'A').id }; });
    check('there is no Decisions entry in the top bar; the adopted card carries a stamp that opens its record', await p.evaluate(id => !document.getElementById('decBtn') && nodeEl(id).querySelector('.dec-stamp')?.dataset.a === 'decision' && !nodeEl(id).querySelector('.dec-stamp').dataset.st, ids.dir));
    await p.evaluate(id => nodeEl(id).querySelector('.dec-stamp').click(), ids.dir); await p.waitForTimeout(450);
    const v = await p.evaluate(() => ({ open: !$('decPanel').hidden, exp: String(document.querySelectorAll('.dv-dec').length === 1), beside: (() => { const pr = $('decPanel').getBoundingClientRect(), cr = document.querySelector('.card.adopted, .card .dec-stamp')?.closest('.card').getBoundingClientRect(); return $('decPanel').classList.contains('at-card') ? (pr.left >= cr.right + 8 || pr.right <= cr.left - 8) && (Math.abs(pr.top - Math.max(64, cr.top)) < 80 || pr.bottom >= innerHeight - 24) : getComputedStyle(document.querySelector('.top-tools')).opacity === '0'; })(),
      chose: document.querySelector('.dv-chose .dv-ct')?.textContent, chip: document.querySelector('.dv-chose .chip')?.textContent, st: document.querySelector('.dv-st')?.textContent || '',
      aside: [...document.querySelectorAll('.dv-al .dv-at')].map(x => x.textContent), ev: document.querySelector('.dv-ev>summary')?.textContent, rows: document.querySelectorAll('[data-dv-ev]:not([data-dv-ev^="s:"]) .dv-list .dv-row').length,
      since: !!document.querySelector('.dv-since'), calm: !document.querySelector('.dv-since:not(.calm)'), openN: document.querySelectorAll('.dv-open').length }));
    check('the stamp opens that one decision, beside its card (or at its home, with the tools stepping aside, when there is no room)', v.open && v.exp === 'true' && v.beside, JSON.stringify(v));
    check('the decision shows the chosen direction, and no status word when nothing has changed', v.chip === 'C' && /Freemium/i.test(v.chose) && v.st === '', JSON.stringify(v));
    check('what it rests on: a verdict and the number of sources, each one listed (material only, once each)', /based on 5 sources: mostly observed\./.test(v.ev) && v.rows === 5, JSON.stringify(v));
    check('the directions set aside are listed, and nothing new or open is shown on the sample (the beta test it already weighed folds away)', v.aside.join() === 'Free,Paid' && v.openN === 0 && v.calm, JSON.stringify(v));

    /* reasons */
    const why0 = await p.evaluate(id => byId(id).whyYes || '', ids.dir);
    await p.click('[data-dv-why]'); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Real meetings first, and a line on what free costs.'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    const w = await p.evaluate(id => ({ why: byId(id).whyYes, card: nodeEl(id).querySelector('.chose .aside-why')?.textContent, log: (board.changes || []).some(c => c.op === 'decision-why' && c.id === id) }), ids.dir);
    check('a reason typed in the panel is saved on the direction, shown on its card, and logged', w.why === 'Real meetings first, and a line on what free costs.' && w.card === w.why && w.log, JSON.stringify(w));
    await p.evaluate(() => undo()); await p.waitForTimeout(300);
    check('Undo takes the reason back', await p.evaluate(([id, w0]) => (byId(id).whyYes || '') === w0 && document.querySelector('[data-dv-why]').value === w0, [ids.dir, why0]));
    await p.click('[data-dv-whynot]'); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('No income, and 5,000 free users cost $1,500 a month.'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    check('a set-aside reason typed in the panel lands on that card and in decision memory', await p.evaluate(id => byId(id).whyNot === 'No income, and 5,000 free users cost $1,500 a month.' && /5,000 free users/.test(nodeEl(id).querySelector('.aside-why')?.textContent || '') && (board.declined || []).some(r => r.kind === 'passed-over' && r.ref === id && /5,000/.test(r.reason)), ids.a));
    check('Esc in a reason field puts it back without closing the panel', await (async () => { await p.click('[data-dv-why]'); await p.keyboard.type('half a thought'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); return p.evaluate(([id, w0]) => (byId(id).whyYes || '') === w0 && !$('decPanel').hidden, [ids.dir, why0]); })());

    /* new evidence since the decision */
    await p.evaluate(r => { const d = byId(r.dir); d.adoptedAt = NOW() - 3600e3; board.nodes.forEach(n => { if (n.id !== r.dir) { n.created = Math.min(n.created || 0, NOW() - 7200e3); n.inked = 0 } });
      const e1 = node('source', { title: 'Week 2 usage: meetings run long', text: 'Free users average 70 minutes a meeting.', weight: 'observed' }, { x: 120, y: 1500 });
      const e2 = node('note', { title: 'Two teams asked for the paid plan', text: '', weight: 'reported' }, { x: 120, y: 1800 });
      makeRelation(e1.id, r.dir, { via: 'wire' }).e.rel = 'conflicts'; makeRelation(e2.id, r.dir, { via: 'wire' }).e.rel = 'supports'; renderAll(); }, ids); await p.waitForTimeout(400);
    const n1 = await p.evaluate(() => ({ st: document.querySelector('.dv-st')?.textContent, k: document.querySelector('.dv-alert-h')?.textContent, first: document.querySelector('.dv-dec')?.firstElementChild?.classList.contains('dv-alert'), rows: [...document.querySelectorAll('.dv-since .dv-row:not(.old)')].map(x => x.querySelector('.dv-rel')?.textContent), ctrBox: document.querySelector('.dv-since')?.classList.contains('ctr'), dot: document.querySelector('.dec-stamp')?.dataset.st === 'bad', far: document.querySelector('.card.adopted .far-st')?.textContent, ctrInRests: !!document.querySelector('.dv-basis .dv-row.ctr') && !/against it/.test(document.querySelector('.dv-basis>summary').textContent) }));
    check('evidence kept after the decision leads the decision, headed by the conflict, with how each bears on it', n1.k === 'New evidence counters C' && n1.first && n1.rows.join() === 'Counters,Supports', JSON.stringify(n1));
    check('a counter marks the decision in the panel (said once, no status word beside the choice), as a red dot on the stamp and in the far label', !n1.st && n1.ctrBox && n1.dot && n1.far === 'Countered' && n1.ctrInRests, JSON.stringify(n1));
    check('nothing about the decision changed on its own', await p.evaluate(r => board.adopted[r.claim] === r.dir, ids));
    const focusDot = await p.evaluate(() => { const prev = crewSpeak; crewSpeak = 'never'; renderNodes(); const hid = !document.querySelector('.dec-stamp').dataset.st; crewSpeak = prev; renderNodes(); return hid && document.querySelector('.dec-stamp').dataset.st === 'bad'; });
    check('in Focus the stamp shows no state dot', focusDot);
    await p.click('[data-dv-hold]'); await p.waitForTimeout(250); await p.keyboard.type('A 45-minute cap keeps it under the line.'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
    const h = await p.evaluate(r => ({ held: byId(r.dir).held, st: document.querySelector('.dv-st')?.textContent || '', calm: !!document.querySelector('details.dv-since.calm'), kept: document.querySelector('.dv-kept q')?.textContent, dot: !document.querySelector('.dec-stamp').dataset.st, log: (board.changes || []).some(c => c.op === 'hold' && c.id === r.dir) }), ids);
    check('Still holds keeps the decision with your reason; the new evidence folds into "weighed"', h.held?.why === 'A 45-minute cap keeps it under the line.' && h.st === '' && h.calm && h.kept === 'A 45-minute cap keeps it under the line.' && h.dot && h.log, JSON.stringify(h));
    await p.evaluate(() => undo()); await p.waitForTimeout(300);
    check('Undo brings the new evidence back to weigh', await p.evaluate(r => byId(r.dir).held?.why !== 'A 45-minute cap keeps it under the line.' && !!document.querySelector('.dv-alert.ctr'), ids));
    await p.click('[data-dv-reopen]'); await p.waitForTimeout(400);
    const ro = await p.evaluate(r => ({ adopted: board.adopted[r.claim], shut: $('decPanel').hidden, stamps: document.querySelectorAll('.dec-stamp').length }), ids);
    check('Reopen the choice clears the adoption and the record closes with it', !ro.adopted && ro.shut && ro.stamps === 0, JSON.stringify(ro));
    await p.evaluate(r => { select([r.a]); adopt(byId(r.a)); }, ids); await p.waitForTimeout(500);
    await p.keyboard.press('d'); await p.waitForTimeout(450);
    const ad = await p.evaluate(r => ({ at: byId(r.a).adoptedAt > 0, meta: document.querySelector('.dv-meta')?.textContent, card: nodeEl(r.a).querySelector('.chose .aside-add')?.textContent, since: !!document.querySelector('.dv-since') }), ids);
    check('adopting records when and by whom, and the card offers to say why', ad.at && /^Chosen (at|on) .+$/.test(ad.meta) && ad.card === 'Why this one?', JSON.stringify(ad));
    await p.evaluate(r => setOutcome(byId(r.a), 'failed', 'Funding covers 7 months of speech costs, not 12.'), ids); await p.waitForTimeout(400);
    const fo = await p.evaluate(() => ({ st: document.querySelector('.dv-dec .dv-st')?.textContent, note: [...document.querySelectorAll('.dv-dec .dv-kept')].map(x => x.textContent).join('|'), acts: [...document.querySelectorAll('.dv-dec [data-dv-round],.dv-dec [data-dv-reopen]')].map(x => x.textContent).join(','), dot: document.querySelector('.dec-stamp')?.dataset.st === 'bad' }));
    check('a failed test marks the decision Test failed, shows what happened, and offers New round or Reopen the choice', fo.st === 'Test failed' && /Funding covers 7 months/.test(fo.note) && fo.acts === 'New round,Choose again' && fo.dot, JSON.stringify(fo));
    await p.evaluate(() => undo()); await p.waitForTimeout(300);
    await p.keyboard.press('Escape'); await p.waitForTimeout(350);
    check('Esc closes the panel, the tools come back and focus returns to the stamp', await p.evaluate(() => $('decPanel').hidden && !$('app').classList.contains('dv-on') && document.activeElement?.classList.contains('dec-stamp')));
    await p.keyboard.press('d'); await p.waitForTimeout(350); await p.click('[data-dv-go]'); await p.waitForTimeout(700);
    check('the chosen card in the panel takes you to it on the board, the panel stays', await p.evaluate(r => sel[0] === r.a && !$('decPanel').hidden, ids));
    await p.click('#projectBtn'); await p.waitForTimeout(300);
    check('the board switcher says where the board stands, not how many cards it holds', await p.evaluate(() => document.querySelector('.bp-row.cur small')?.textContent === '1 decision'));
    check('the board menu holds Look back and the decision exports', await p.evaluate(() => ['data-dec-time', 'data-dec-memo', 'data-dec-adr', 'data-dec-page'].every(a => document.querySelector(`#boardsPop [${a}]`))));
    await p.click('#projectBtn'); await p.waitForTimeout(200);

    /* empty board, Chinese, phone */
    await p.evaluate(() => { persistNow(); board = blank(''); sel = []; renderAll(); }); await p.waitForTimeout(300);
    check('on an empty board D says how a decision gets here, and the record stays shut', await (async () => { await p.evaluate(() => openDecisions()); await p.waitForTimeout(300); return p.evaluate(() => [...document.querySelectorAll('.toast')].some(t => /Nothing decided yet/.test(t.textContent)) && $('decPanel').hidden); })());
    await p.evaluate(() => { store.set('.lang', 'zh'); }); await p.evaluate(() => { board = sampleShowcase(); renderAll(); }); await p.waitForTimeout(400);
    await p.keyboard.press('d'); await p.waitForTimeout(450);
    const zh = await p.evaluate(() => ({ btn: document.querySelector('.dec-stamp')?.textContent, h: document.querySelector('.dv-head b')?.textContent, k: [...document.querySelectorAll('.dv-k')].map(x => x.textContent).join('|'), why: document.querySelector('[data-dv-why]')?.placeholder, basis: document.querySelector('.dv-basis>summary')?.textContent }));
    check('Chinese labels', zh.btn === '已采纳' && zh.h === '决定' && /为什么选它/.test(zh.why) && /依据 5 个来源，以实测为主。/.test(zh.basis) && /搁置的/.test(zh.k) && !/·/.test(zh.basis), JSON.stringify(zh));
    await p.evaluate(() => store.set('.lang', 'en'));
    await p.setViewportSize({ width: 390, height: 844 }); await p.evaluate(() => renderAll()); await p.waitForTimeout(400);
    const ph = await p.evaluate(() => { const r = $('decPanel').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, over: [...document.querySelectorAll('#decPanel *')].some(x => x.getBoundingClientRect().right > r.right + 1 && x.offsetParent) }; });
    check('on a phone the panel fits the screen with nothing spilling out', ph.l >= 8 && ph.r <= ph.w - 8 && !ph.over, JSON.stringify(ph));
    /* search finds decisions, here and on other boards, and opens the record (the panel's old job) */
    await p.setViewportSize({ width: 1440, height: 900 });
    const other = await p.evaluate(() => { leaveBoard(); board = blank('Pricing bet'); const c = node('idea', { text: 'How should we price the hosted crew?' }, { x: BAY + 60, y: 600 });
      const d = node('direction', { idea: c.id, letter: 'B', title: 'One paid tier at $12', text: 'x', whyYes: 'Founders named $10–12 in five calls.' }, { x: BAY + 560, y: 600 }); edge(c.id, d.id); select([d.id]); adopt(d); renderAll(); persistNow(); return board.id; });
    await p.evaluate(() => switchBoard('showcase')); await p.waitForTimeout(1200);
    await p.evaluate(() => openPalette({ search: true })); await p.waitForTimeout(300); await p.keyboard.type('price'); await p.waitForTimeout(400);
    const fs1 = await p.evaluate(() => ({ sec: document.querySelector('#findPanel .find-sec')?.textContent, row: document.querySelector('#findPanel [data-fdec]')?.textContent.replace(/\s+/g, ' ').trim() }));
    check('search lists a decision from another board with its reason, where it lives and whether it still stands', fs1.sec === 'Decisions' && /One paid tier at \$12/.test(fs1.row) && /Founders named/.test(fs1.row) && /Pricing bet/.test(fs1.row) && /Nothing new since/.test(fs1.row), JSON.stringify(fs1));
    await p.click('#findPanel [data-fdec]'); await p.waitForTimeout(1500);
    check('a click opens that board, selects the direction and opens its record', await p.evaluate(o => board.id === o && decOpen && document.querySelectorAll('.dv-dec').length === 1 && byId(sel[0])?.title === 'One paid tier at $12', other));
    check('no page errors', !errs.length, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
