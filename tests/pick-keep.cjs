#!/usr/bin/env node
/* Pick one / keep any: how a set of drafts is reviewed.
 * - Keep any (sources, images, links): a square tick on each card, all on; the primary says "Keep all" / "Keep N";
 *   pressing it keeps the ticked and discards the rest, as one undo step. ⌘↵ presses the primary.
 * - Pick one (directions): letters on the bar, no ticks. Adopting a draft direction (from its card or the letter)
 *   keeps the set, sets the others aside and writes them to the passed-over record, as one undo step.
 *   node tests/pick-keep.cjs        SHOTS=dir node tests/pick-keep.cjs
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = process.env.VELLUM_FILE || path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

const FORK = JSON.stringify({ directions: [
  { title: 'Hours-left ring', plan: 'A ring of light that shrinks as hours run out.', test: '8 of 10 hikers read the hours left at a glance', mode: 'story' },
  { title: 'Spoken countdown', plan: 'The lantern says the hours left when tapped twice.', test: 'Hikers ask for it on 3 of 4 nights', mode: 'story' },
  { title: 'Glow tiers', plan: 'Three brightness tiers.', test: 'Users pick a tier in 5 s', mode: 'story' }] });
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.method === 'GET' && req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
        let body = ''; req.on('data', c => body += c); req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          const flat = (parsed.messages || []).map(m => typeof m.content === 'string' ? m.content : (m.content || []).map(p => p.text || '').join(' ')).join('\n');
          if (parsed.max_tokens === 1 && !parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          const text = /Fork it into exactly/.test(flat) ? FORK : 'An answer.';
          if (!parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: text } }] })); }
          rsp.writeHead(200, { 'Content-Type': 'text/event-stream' });
          for (let k = 0; k < text.length; k += 40) rsp.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text.slice(k, k + 40) } }] }) + '\n\n');
          rsp.end('data: [DONE]\n\n');
        }); return;
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
async function open(b, base, { theme = 'light', lang = 'en' } = {}) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route(/wikipedia|wikimedia|keenable|openverse/, r => r.abort());
  const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2000); await p.waitForFunction(() => !camAnim, null, { timeout: 10000 }); // the opening shot has landed
  if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(2000); }
  await p.evaluate(t => { store.set('.theme', t); document.documentElement.dataset.theme = t; }, theme);
  await p.evaluate(url => { apiCfg = { enabled: true, baseUrl: url + '/v1', model: 'smoke', key: 'smoke' }; renderCrew(); }, base);
  p.fresh = () => p.evaluate(() => { board.nodes = []; board.edges = []; board.adopted = {}; board.declined = []; board.pins = {}; board.proposals = []; sel = []; renderAll(); });
  p.forkLantern = async (zh = false) => {
    await p.evaluate(zh => { checkpoint(); const idea = node('idea', { text: zh ? '一盏露营灯，告诉夜行的人还剩几小时光' : 'A camping lantern that tells night hikers how many hours of light are left' }, { x: 3000, y: 3000 }); renderAll(); window._idea = idea.id; window._f = fork(byId(idea.id), 3, '', { ask: false }); }, zh);
    await p.evaluate(() => window._f); await p.waitForTimeout(900);
  };
  return p;
}


/* a set of three Scout source drafts in one group, in view */
const sources = p => p.evaluate(() => {
  checkpoint(); const pid = 'p-src-' + Math.random().toString(36).slice(2, 6), ids = [];
  [['Headlamp', 'Hands-free lights hikers already wear.'], ['Lithium battery', 'Capacity drops in the cold.'], ['Beavis and Butt-Head', 'Animated sitcom (1993).']].forEach(([t, d], i) => {
    const n = node('source', { title: t, text: d, by: 'scout', status: 'sketch', pid }, { x: 3000 + i * 360, y: 3000 }); ids.push(n.id); });
  renderAll(); const r = wall.getBoundingClientRect(); cam.s = .8; cam.x = r.width * .4 - 3500 * cam.s; cam.y = r.height / 2 - 3080 * cam.s; paintCam(); renderBars();
  return { pid, ids };
});
const bar = p => p.evaluate(() => { const b = document.querySelector('.pbar'); return b ? { primary: b.querySelector('.primary')?.innerText.trim(), disabled: !!b.querySelector('.primary')?.disabled, ticks: [...document.querySelectorAll('.keep-tick')].map(t => t.getAttribute('aria-checked')), later: b.querySelector('.later')?.innerText.trim() || '', letters: b.querySelectorAll('[data-p="pick"]').length } : null; });

(async () => {
  const srv = await serve(); const base = 'http://127.0.0.1:' + srv.address().port;
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch();
  try {
    const p = await open(b, base);

    /* 1. keep any: square ticks, all on; the primary counts what it keeps */
    await p.fresh(); const s = await sources(p); await p.waitForTimeout(250);
    let r = await bar(p);
    check('a set of sources shows a square tick on each card, all ticked', r && r.ticks.length === 3 && r.ticks.every(t => t === 'true'), JSON.stringify(r));
    check('the primary reads "Keep all" while everything is ticked', r && r.primary === 'Keep all', JSON.stringify(r));
    check('a keep-any set has no letters to pick', r && r.letters === 0, JSON.stringify(r));
    const tickPos = await p.evaluate(id => { const t = document.querySelector(`.keep-tick[data-id="${id}"]`).getBoundingClientRect(), c = nodeEl(id).getBoundingClientRect(); return t.left > c.left + c.width / 2 && t.right <= c.right && t.top >= c.top && t.bottom < c.top + 44; }, s.ids[2]);
    check('the tick sits in the card\'s top-right corner', tickPos);
    await p.click(`.keep-tick[data-id="${s.ids[2]}"]`); await p.waitForTimeout(150);
    r = await bar(p);
    check('unticking one: the primary reads "Keep 2"', r && r.primary === 'Keep 2' && r.ticks[2] === 'false', JSON.stringify(r));
    check('the unticked card fades', await p.evaluate(id => nodeEl(id).classList.contains('unticked') && +getComputedStyle(nodeEl(id)).opacity < .6, s.ids[2]));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'light-en-keep-any.png') });
    await p.click('.pbar .primary'); await p.waitForTimeout(600);
    let st = await p.evaluate(ids => ids.map(id => byId(id)?.status || 'gone'), s.ids);
    check('Keep 2 keeps the ticked two and discards the third', st[0] === 'ink' && st[1] === 'ink' && st[2] === 'gone', JSON.stringify(st));
    check('the discarded one is remembered (decline record)', await p.evaluate(() => (board.declined || []).some(d => /Beavis/.test(d.title))));
    await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(500);
    st = await p.evaluate(ids => ids.map(id => byId(id)?.status || 'gone'), s.ids);
    check('one Undo brings back all three as drafts', st.every(x => x === 'sketch'), JSON.stringify(st));
    r = await bar(p);
    check('after Undo every tick is on again', r && r.ticks.every(t => t === 'true'), JSON.stringify(r));

    /* untick all: nothing to keep */
    for (const id of s.ids) await p.click(`.keep-tick[data-id="${id}"]`);
    r = await bar(p);
    check('with nothing ticked the primary is disabled', r && r.disabled, JSON.stringify(r));
    for (const id of s.ids) await p.click(`.keep-tick[data-id="${id}"]`);

    /* ⌘↵ presses the primary of the group under review */
    await p.click(`.keep-tick[data-id="${s.ids[0]}"]`); await p.evaluate(() => { sel = []; document.activeElement?.blur?.(); });
    await p.keyboard.press('ControlOrMeta+Enter'); await p.waitForTimeout(600);
    st = await p.evaluate(ids => ids.map(id => byId(id)?.status || 'gone'), s.ids);
    check('⌘↵ does what the primary does (keeps the ticked, drops the rest)', st[0] === 'gone' && st[1] === 'ink' && st[2] === 'ink', JSON.stringify(st));

    /* 2. pick one: adopting a draft direction from its card is "go with it" */
    await p.fresh(); await p.forkLantern(); await p.waitForTimeout(400);
    r = await bar(p);
    check('a set of directions is a single choice (letters, no ticks)', r && r.letters === 3 && r.ticks.length === 0, JSON.stringify(r));
    const ds = await p.evaluate(() => board.nodes.filter(n => n.type === 'direction').sort((a, b) => a.letter.localeCompare(b.letter)).map(n => n.id));
    await p.evaluate(id => adopt(byId(id)), ds[1]); await p.waitForTimeout(400);
    st = await p.evaluate(ids => ids.map(id => byId(id).status), ds);
    check('adopting B keeps the whole set (no drafts left behind)', st.every(x => x === 'ink'), JSON.stringify(st));
    check('B is adopted, A and C are set aside', await p.evaluate(([a, bb, c]) => board.adopted[byId(bb).idea] === bb && !!setAsideFor(byId(a)) && !!setAsideFor(byId(c)), ds));
    const rec = await p.evaluate(() => (board.declined || []).filter(d => d.kind === 'passed-over').map(d => d.title));
    check('A and C are written to the passed-over record', rec.length === 2 && rec.some(t => /^A/.test(t)) && rec.some(t => /^C/.test(t)), JSON.stringify(rec));
    check('no review bar is left for that set', await p.evaluate(() => !document.querySelector('.pbar')));
    await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(500);
    const u = await p.evaluate(ids => ({ st: ids.map(id => byId(id).status), adopted: Object.keys(board.adopted).length, rec: (board.declined || []).filter(d => d.kind === 'passed-over').length }), ds);
    check('one Undo puts all three back as drafts, nothing adopted, no record', u.st.every(x => x === 'sketch') && u.adopted === 0 && u.rec === 0, JSON.stringify(u));

    /* the bar's letter does the same, also one undo */
    await p.click(`.pbar [data-p="pick"][data-id="${ds[2]}"]`); await p.waitForTimeout(400);
    check('the bar\'s letter C adopts C', await p.evaluate(c => board.adopted[byId(c).idea] === c, ds[2]));
    await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(500);
    check('one Undo after the letter puts the set back as drafts', await p.evaluate(ids => ids.every(id => byId(id).status === 'sketch') && !Object.keys(board.adopted).length, ds));
    check('no page errors', !p.errs.length, p.errs.join(' | '));
    await p.context().close();

    if (SHOTS) for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
      const q = await open(b, base, { theme, lang }); await q.fresh(); const s2 = await sources(q); await q.waitForTimeout(250);
      await q.click(`.keep-tick[data-id="${s2.ids[2]}"]`); await q.waitForTimeout(250);
      await q.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-keep-any.png`) }); await q.context().close();
    }
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
