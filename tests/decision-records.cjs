#!/usr/bin/env node
/* Decisions saved as MADR 4 decision records (Mars, 1 Dec).
 * - One Markdown file per decision: standard front matter, MADR sections, the reasons and evidence the panel shows.
 * - Each file says it is a snapshot and links back to the live board; ?board=<id> opens that board.
 * - One decision saves one .md; several save a zip of decisions/NNNN-slug.md that unzips cleanly.
 * - Headings follow the interface language; front matter keys stay standard.
 *   node tests/decision-records.cjs   (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + String(detail).slice(0, 900)}`); if (!ok) failures++; }
(async () => {
  const srv = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); } r.writeHead(404); r.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort()); await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
    const ids = await p.evaluate(() => { persistNow(); board = blank('Pricing bet'); sel = [];
      const claim = node('idea', { text: 'Which price do we launch Pro at?' }, { x: BAY + 60, y: 100 });
      const ev = node('source', { title: 'Five founder calls', text: 'Four said $10–12 is fine.', weight: 'reported' }, { x: 60, y: 100 }); 
      const ctr = node('note', { title: 'Churn survey', text: 'Price was the top reason to leave.', weight: 'observed' }, { x: 60, y: 400 });
      const dA = node('direction', { idea: claim.id, letter: 'A', title: 'Launch at $8', text: 'Cheap.', whyNot: 'Too little to fund hosted models.' }, { x: BAY + 560, y: 100 });
      const dB = node('direction', { idea: claim.id, letter: 'B', title: 'Launch at $12 with a yearly plan', text: 'Mid.', test: 'Fails if fewer than 20 prepay in two weeks.' }, { x: BAY + 560, y: 400 });
      edge(claim.id, dA.id); edge(claim.id, dB.id); makeRelation(ev.id, dB.id, { rel: 'supports' }); makeRelation(ctr.id, dB.id, { rel: 'conflicts' });
      select([dB.id]); adopt(dB); dB.whyYes = 'Founders named $10–12 and the yearly plan softens it.'; renderAll(); persistNow();
      return { claim: claim.id, dA: dA.id, dB: dB.id, board: board.id }; });
    const one = await p.evaluate(() => decisionRecords());
    const md = one[0]?.md || '';
    check('one decision gives one record named NNNN-slug.md', one.length === 1 && one[0].name === '0001-launch-at-12-with-a-yearly-plan.md', one.map(r => r.name).join());
    check('front matter is standard MADR: status, date, decision-makers', /^---\nstatus: accepted\ndate: \d{4}-\d{2}-\d{2}\ndecision-makers: [^\n]+\n(consulted: [^\n]+\n)?---\n/.test(md), md.slice(0, 300));
    check('it says it is a snapshot and links back to the live board', /> Snapshot from the board “Pricing bet”, exported \d{4}-\d{2}-\d{2}\./.test(md) && md.includes(`?board=${encodeURIComponent(ids.board)}`), md.split('\n').find(l => l.startsWith('>')));
    check('MADR sections in order: context, options, outcome, consequences, confirmation, pros and cons, more', ['## Context and Problem Statement', '## Considered Options', '## Decision Outcome', '### Consequences', '### Confirmation', '## Pros and Cons of the Options', '## More Information'].map(h => md.indexOf(h)).every((v, i, a) => v > 0 && (i === 0 || v > a[i - 1])), md);
    check('the claim is the problem; both options are listed, chosen first', /## Context and Problem Statement\n\nWhich price do we launch Pro at\?/.test(md) && /\* B · Launch at \$12 with a yearly plan\n\* A · Launch at \$8/.test(md), md);
    check('chosen option carries the written reason', md.includes('Chosen option: “B · Launch at $12 with a yearly plan”, because Founders named $10–12'), md);
    check('a counter kept at adoption reads as an accepted cost', /\* Bad, because Churn survey \(Observed\)/.test(md), md);
    check('the test is the confirmation', /### Confirmation\n\nFails if fewer than 20 prepay in two weeks\./.test(md), md);
    check('the option set aside keeps its reason', /### A · Launch at \$8\n\n\* Set aside, because Too little to fund hosted models\./.test(md), md);
    check('More Information keeps what MADR has no field for: grounds with labels and reopen signs', /\* Rests on: [^\n]+· 1 source\n  \* Five founder calls \(Reported\)/.test(md) && /\* Reopen if\n  \* /.test(md), md);
    /* the panel button */
    await p.keyboard.press('d'); await p.waitForTimeout(500);
    const openMore = async () => { if (await p.evaluate(() => document.querySelector('.dv-menu')?.hidden !== false)) await p.click('[data-dv-more]'); await p.waitForTimeout(150); };
    const order = await p.evaluate(() => [...document.querySelectorAll('.dv-head .dv-x, .dv-head .dv-mi')].map(x => x.hasAttribute('data-dv-more') ? 'more' : x.hasAttribute('data-dv-time') ? 'time' : x.hasAttribute('data-dv-memo') ? 'memo' : x.hasAttribute('data-dv-adr') ? 'adr' : x.hasAttribute('data-dv-page') ? 'page' : x.hasAttribute('data-dv-close') ? 'close' : '?').join());
    check('Save as decision records sits beside Copy as a memo in the More menu, Close stays last', order === 'more,time,memo,adr,page,close', order);
    if (SHOTS) { const r = await p.evaluate(() => { const e = document.querySelector('#decPanel'); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: Math.min(b.height, 560) }; }); await p.click('[data-dv-more]'); await p.hover('[data-dv-adr]'); await p.waitForTimeout(900); await p.screenshot({ path: path.join(SHOTS, 'light-en-panel.png'), clip: r }); }
    const [dl1] = await (await openMore(), Promise.all([p.waitForEvent('download'), p.click('[data-dv-adr]')]));
    const got = fs.readFileSync(await dl1.path(), 'utf8');
    check('one decision downloads one .md file with the record', dl1.suggestedFilename() === one[0].name && got === md, dl1.suggestedFilename());
    check('saving says so', await p.evaluate(() => /Saved as a decision record \(MADR\)/.test(document.body.innerText)));
    /* a second decision: a zip */
    await p.evaluate(() => { const c2 = node('idea', { text: '本地模型用哪个？' }, { x: BAY + 60, y: 900 });
      const d = node('direction', { idea: c2.id, letter: 'A', title: '用 Qwen 9B', text: 'x' }, { x: BAY + 560, y: 900 }); edge(c2.id, d.id); select([d.id]); adopt(d); renderAll(); });
    await p.waitForTimeout(300);
    const [dl2] = await (await openMore(), Promise.all([p.waitForEvent('download'), p.click('[data-dv-adr]')]));
    const zp = await dl2.path();
    let list = '', okZip = false, inner = '';
    try { list = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip() is None);print("\\n".join(z.namelist()));print(z.read(z.namelist()[1]).decode())', zp], { encoding: 'utf8' }); okZip = list.startsWith('True'); inner = list; } catch (e) { list = String(e); }
    check('several decisions download a zip that unzips cleanly with valid checksums', /\.zip$/.test(dl2.suggestedFilename()) && okZip, list);
    check('the zip holds decisions/0001-…md and decisions/0002-qwen-9b.md (Chinese drops to its Latin part), oldest first', /decisions\/0001-launch-at-12-with-a-yearly-plan\.md\ndecisions\/0002-qwen-9b\.md/.test(list), list);
    check('a decision with no reason says so instead of inventing one', /Chosen option: “A · 用 Qwen 9B”, because \(no reason written\)/.test(inner), inner);
    /* Chinese */
    const zh = await p.evaluate(() => { store.set('.lang', 'zh'); const r = decisionRecords(); store.set('.lang', 'en'); return r[0].md; });
    check('in Chinese the headings are Chinese and the front matter keys stay standard', /^---\nstatus: accepted\n/.test(zh) && /## 背景与问题/.test(zh) && /## 决定结果\n\n选择：「B · Launch at \$12 with a yearly plan」，因为Founders/.test(zh) && /\* 代价：Churn survey/.test(zh) && /> 快照，来自看板「Pricing bet」/.test(zh), zh);
    /* the link back opens that board */
    await p.evaluate(() => { persistNow(); board = blank('Another board'); renderAll(); persistNow(); });
    await p.goto(base + '/Vellum-Lumen.html?board=' + encodeURIComponent(ids.board)); await p.waitForTimeout(2500);
    check('?board=<id> from a record opens that board', await p.evaluate(id => board.id === id && board.title === 'Pricing bet', ids.board), await p.evaluate(() => board.title));
    check('no page errors', !errs.length, errs.join(' | '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
