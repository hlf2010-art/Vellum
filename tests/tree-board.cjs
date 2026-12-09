#!/usr/bin/env node
/* A board shaped like an issue tree: a core claim, sub-claims stacked under it, directions beside it.
 * - A relation's label never sits on a card: a line that runs behind stacked cards slides its label clear.
 * - A notepad brief is not a claim until a direction is built on it, so it does not move the board to Explore.
 * - A direction's foot with an action and a counter keeps the counter's words whole.
 * - Decisions copy as a memo and save as a read-only page; a card can be signed as a teammate's.
 *   node tests/tree-board.cjs   (from the repo root)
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
    const c = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort()); await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
    const ids = await p.evaluate(() => { persistNow(); board = blank('Tree'); sel = [];
      const brief = node('notepad', { title: 'Brief', text: 'Which wedge first?', weight: 'proposed' }, { x: 60, y: 100 });
      const st = boardStage().stage;
      const gov = node('idea', { text: 'Controllers will pay for a close agent.' }, { x: BAY + 60, y: 100 });
      const h1 = node('idea', { text: 'Bank rec is the biggest block of close time.' }, { x: BAY + 60, y: 380 });
      const h2 = node('idea', { text: 'Controllers can sign without the CFO.' }, { x: BAY + 60, y: 640 });
      const e2 = node('note', { title: 'Procurement', text: 'GL tools need the CFO.', weight: 'reported' }, { x: 60, y: 640 });
      const e1 = node('source', { title: 'Close diaries', text: '31% of close hours.', weight: 'observed' }, { x: 60, y: 380 }); makeRelation(e1.id, h1.id, { rel: 'supports' });
      makeRelation(h1.id, gov.id, { rel: 'supports' }); makeRelation(h2.id, gov.id, { rel: 'supports' }); makeRelation(e2.id, h2.id, { rel: 'conflicts' });
      const dB = node('direction', { idea: gov.id, letter: 'B', title: 'Partner with mid-tier audit firms', text: 'Resell.', test: 'Fails if neither firm co-sells.' }, { x: BAY + 560, y: 100 });
      edge(gov.id, dB.id); select([dB.id]); adopt(dB); renderAll();
      return { st, brief: brief.id, h1: h1.id, h2: h2.id, gov: gov.id, dB: dB.id }; });
    check('a notepad brief alone leaves the board in Gather', ids.st === 'gather', ids.st);
    check('a notepad with a direction on it counts as a claim', await p.evaluate(i => { const d = node('direction', { idea: i.brief, letter: 'A', title: 'x', text: 'x', test: 'x', status: 'ink' }, { x: 0, y: 0 }); const ok = boardStage().claims.some(n => n.id === i.brief); board.nodes = board.nodes.filter(n => n !== d); return ok; }, ids));
    await p.evaluate(i => { focusNodes([byId(i.gov), byId(i.h2)], 1, 0); renderAll(); }, ids); await p.waitForTimeout(700);
    const over = await p.evaluate(() => { const cards = [...document.querySelectorAll('.card')].map(e => e.getBoundingClientRect());
      return [...document.querySelectorAll('.rel-tag')].map(t => { const r = t.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2; return { t: t.textContent, hit: cards.some(c => cx > c.left && cx < c.right && cy > c.top && cy < c.bottom) }; }); });
    check('no relation label sits on a card, including the line that runs behind the stacked sub-claim', over.length >= 2 && over.every(o => !o.hit), JSON.stringify(over));
    await p.evaluate(i => { focusNodes([byId(i.dB)], 1, 0); renderAll(); }, ids); await p.waitForTimeout(700);
    const ft = await p.evaluate(i => { const el = nodeEl(i.dB), c = el.querySelector('.foot .ev-ctr'); return { txt: c?.textContent, whole: c ? c.scrollWidth <= c.parentElement.clientWidth + 1 && c.getBoundingClientRect().right <= c.parentElement.getBoundingClientRect().right + 1 : false, btn: !!el.querySelector('.foot-branch') }; }, ids);
    check('an adopted direction with a counter keeps "1 counter" whole beside its Prototype button', ft.btn && ft.txt === '1 counter' && ft.whole, JSON.stringify(ft));
    /* a claim that leans on an unbacked sub-claim says so beside its verdict; nothing else changes */
    const wk = await p.evaluate(i => ({ legs: weakLegs(byId(i.gov)).map(n => n.id), dir: weakLegs(byId(i.dB)).map(n => n.id), card: nodeEl(i.gov)?.querySelector('.ev-weak')?.textContent || '', dirCard: !!nodeEl(i.dB)?.querySelector('.ev-weak'), k: groundOf(byId(i.gov)).k }), ids);
    check('a claim names the sub-claim it leans on that has nothing behind it, on its card only', JSON.stringify(wk.legs) === JSON.stringify([ids.h2]) && wk.card === '1 claim unbacked' && !wk.dirCard, JSON.stringify(wk));
    check('its direction reads the same legs, for the decision view and the memo', JSON.stringify(wk.dir) === JSON.stringify([ids.h2]), JSON.stringify(wk));
    await p.evaluate(i => { const e = node('source', { title: 'Signing limits survey', text: '14 of 20 controllers sign under $20k.', weight: 'observed' }, { x: 60, y: 900 }); makeRelation(e.id, i.h2, { rel: 'supports' }); renderAll(); }, ids);
    check('once the sub-claim is backed, the note goes away', await p.evaluate(i => !weakLegs(byId(i.gov)).length && !nodeEl(i.gov)?.querySelector('.ev-weak'), ids));
    await p.evaluate(i => { const e = board.nodes.find(n => n.title === 'Signing limits survey'); board.edges = board.edges.filter(x => x.a !== e.id && x.b !== e.id); board.nodes = board.nodes.filter(n => n !== e); renderAll(); }, ids);
    /* the decision as a memo */
    await p.evaluate(i => { byId(i.dB).whyYes = 'Audit firms already sit at the close table.'; renderAll(); }, ids);
    await p.evaluate(() => toggleBoardsPop(true)); await p.waitForTimeout(400);
    const memo = await p.evaluate(() => ({ btn: !!document.querySelector('#boardsPop [data-dec-memo]'), md: decisionMemo() }));
    const parts = memo.md.split('**Counters**');
    check('the board menu offers Copy decisions as a memo', memo.btn, '');
    check('the memo leads with the choice, then why and what it rests on', /^# Tree/.test(memo.md) && /## B · Partner with mid-tier audit firms/.test(memo.md) && /\*\*Why\*\*: Audit firms already sit/.test(memo.md) && /\*\*Rests on\*\*:/.test(memo.md), memo.md);
    check('the memo names the unbacked claim it leans on', /Leans on, unbacked\*\*:\n  - Controllers can sign without the CFO\./.test(memo.md), memo.md);
    check('counters are listed apart from the sources, with their label', parts.length === 2 && !/Procurement/.test(parts[0].split('**Rests on**')[1] || '') && /Procurement \(Reported\)/.test(parts[1]), memo.md);
    await p.click('#boardsPop [data-dec-export]'); await p.click('#boardsPop [data-dec-memo]'); await p.waitForTimeout(400);
    check('Copy as a memo says it copied', await p.evaluate(() => /Copied as a memo/.test(document.body.innerText)));
    /* the read-only page: one HTML file built from the memo */
    await p.evaluate(() => toggleBoardsPop(true)); await p.waitForTimeout(400);
    const order = await p.evaluate(() => [...document.querySelectorAll('#boardsPop [data-dec-time],#boardsPop [data-dec-memo],#boardsPop [data-dec-adr],#boardsPop [data-dec-page]')].map(x => x.hasAttribute('data-dec-memo') ? 'memo' : x.hasAttribute('data-dec-adr') ? 'adr' : x.hasAttribute('data-dec-page') ? 'page' : 'time').join());
    await p.click('#boardsPop [data-dec-export]');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#boardsPop [data-dec-page]')]);
    const page = fs.readFileSync(await dl.path(), 'utf8');
    check('Save decisions as a page sits after decision records in the board menu and downloads one HTML file', order === 'time,memo,adr,page' && /\.html$/.test(dl.suggestedFilename()) && /Tree/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check('the page carries the memo: the choice, why, sources and counters, with no script', /<h2>B · Partner with mid-tier audit firms<\/h2>/.test(page) && /<b>Why<\/b>: Audit firms/.test(page) && /Procurement \(Reported\)/.test(page) && !/<script/i.test(page) && /prefers-color-scheme:dark/.test(page), page.slice(0, 400));
    check('saving the page says so', await p.evaluate(() => /read-only page/.test(document.body.innerText)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    /* signing a card as a teammate's: a name only */
    const e2id = await p.evaluate(() => board.nodes.find(n => n.title === 'Procurement').id);
    await p.evaluate(id => { select([id]); renderAll(); const r = nodeEl(id).getBoundingClientRect(); openCardMenu(byId(id), r.x + 20, r.y + 20); }, e2id); await p.waitForTimeout(200);
    check('the card menu offers Sign as a teammate on your own cards', await p.evaluate(() => !!document.querySelector('#cardMenu [data-cm="sign"]')));
    await p.click('#cardMenu [data-cm="sign"]'); await p.waitForTimeout(300);
    check('the sign menu opens with the name field in focus', await p.evaluate(() => document.activeElement?.classList.contains('sg-in')));
    await p.keyboard.type('Priya Shah'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    const sg = await p.evaluate(id => { const n = byId(id), s = nodeEl(id)?.querySelector('.by-seal'); return { from: n.prov?.from, team: teamNames(), ini: s?.querySelector('.mk')?.textContent, tip: s?.getAttribute('title'), memo: decisionMemo(), toast: document.body.innerText.includes("Signed as Priya Shah's") }; }, e2id);
    check('signing sets the name on the card: initials on the seal, "From … added by you" in its tip', sg.from === 'Priya Shah' && sg.ini === 'PS' && /From Priya Shah, added by/.test(sg.tip || '') && sg.toast, JSON.stringify(sg));
    check('the name is remembered for next time and shows in the memo', sg.team[0] === 'Priya Shah' && /Procurement \(Reported\) · Priya Shah/.test(sg.memo), JSON.stringify(sg.team));
    await p.evaluate(() => undo()); await p.waitForTimeout(200);
    check('Undo takes the name off', await p.evaluate(id => !byId(id).prov?.from, e2id));
    check('crew drafts are not offered for signing', await p.evaluate(() => { const d = node('note', { title: 'x', text: 'x', by: 'scout' }, { x: 0, y: 0 }); d.inked = 1; const ok = !fullCardMenuActs(d).some(a => a.k === 'sign'); board.nodes = board.nodes.filter(n => n !== d); return ok; }));
    /* the Estimate label: worked out from data, between Reported and Proposal */
    const est = await p.evaluate(() => { persistNow(); board = blank('Est'); sel = [];
      const c = node('idea', { text: 'The market is big enough.' }, { x: BAY + 60, y: 100 });
      const e = node('source', { title: 'Top-down TAM', text: '42k firms x $18k.', weight: 'estimated' }, { x: 60, y: 100 });
      makeRelation(e.id, c.id, { rel: 'supports' }); renderAll();
      const g = groundOf(c), pill = nodeEl(e.id)?.querySelector('.weight')?.textContent || '';
      const order = WEIGHT_ORDER.join();
      const p2 = node('source', { title: 'Our guess', text: 'x', weight: 'proposed' }, { x: 60, y: 400 }); makeRelation(p2.id, c.id, { rel: 'supports' });
      const g2 = groundOf(c);
      store.set('.lang', 'zh'); const zh = { label: weightLabel('estimated'), v: groundOf(c).txt }; store.set('.lang', 'en');
      return { k: g.k, txt: g.txt, flag: g.flag, pill, order, txt2: g2.txt, zh }; });
    check('Estimate sits between Reported and Proposal in the label menu', est.order === 'observed,reported,estimated,proposed,illustrative', est.order);
    check('a claim resting on an estimate reads "Estimates only", not "Rests on proposals", and is not flagged as an assumption', est.k === 'grounded' && est.txt === 'Estimates only' && !est.flag && /Estimate/.test(est.pill), JSON.stringify(est));
    check('estimates with proposals read "Mostly estimates"; Chinese says 估算', est.txt2 === 'Mostly estimates' && est.zh.label === '估算' && est.zh.v === '多为估算', JSON.stringify(est));
    /* the Business decision template */
    const tp = await p.evaluate(() => { createBoardFromTemplate('decision', { brief: 'Mid-market finance teams will pay for a close agent', constraints: '18 months of runway' });
      const claim = board.nodes.find(n => n.type === 'idea'); const dirs = templateDirections(claim, 3);
      return { id: board.template?.id, claim: !!claim, stage: boardStage().stage, brief: templateBrief('explore'), dirs: dirs?.map(d => d.title), plan: dirs?.[0]?.plan || '', build: templateBuildNote(), chips: templateChips('gather') }; });
    check('Business decision makes a board whose brief is the first claim', tp.id === 'decision' && tp.claim && tp.stage === 'explore', JSON.stringify(tp));
    check('the crew is told to ask what would have to be true and keep estimates apart', /what would have to be true/.test(tp.brief) && /estimates/i.test(tp.brief), tp.brief);
    check('offline it offers options about the topic, each with a test that could fail', tp.dirs?.length === 3 && /close agent|finance/.test(tp.plan) && /Who, How long/.test(tp.build) && tp.chips.length === 2, JSON.stringify(tp));
    check('no page errors', !errs.length, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
