#!/usr/bin/env node
/* What a Copilot reply points at is the board's own object, and the board owns its state (review, 2026-12-14).
 * - Evidence at the point of doubt: the model is handed decisions as [D1]… and the evidence picked for a question as
 *   [E1]… and cites them. A raw "[D1]" told a person nothing. Each id the reply was given becomes a chip that is the
 *   thing it names: a decision wears its direction's letter and opens its record; evidence wears the sign of its
 *   rating and is shown on the board. Ids are frozen with the reply. An id it was never given stays as text.
 * - One object, one owner: "On the board" is read off the board, not remembered beside it. A second click goes to the
 *   card instead of making a copy; Undo, Discard or deleting the card puts the button back to "Put on board".
 * - Structure: a two-sided comparison in the panel shows both sides (it used to scroll one of them out of view), and
 *   below 1180px the participation switch folds its name away with the room held for it (it left an empty pill).
 * - One name per store: "project memory" and "studio rules" everywhere, and the save toasts speak Chinese.
 * Drives the real Vellum-Lumen.html against a scripted model endpoint. Light and dark, English and Chinese.
 *
 *   node tests/board-refs.cjs            (from the repo root)
 *   SHOTS=dir node tests/board-refs.cjs  (also save screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = process.env.VELLUM_FILE ? path.resolve(process.env.VELLUM_FILE) : path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
let reply = '';
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.method === 'GET' && req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
        let body = ''; req.on('data', c => body += c); req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          if (parsed.max_tokens === 1 && !parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          if (!reply) { rsp.writeHead(503); return rsp.end(''); }
          if (!parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: reply } }] })); }
          rsp.writeHead(200, { 'Content-Type': 'text/event-stream' });
          for (let k = 0; k < reply.length; k += 32) rsp.write('data: ' + JSON.stringify({ choices: [{ delta: { content: reply.slice(k, k + 32) } }] }) + '\n\n');
          rsp.end('data: [DONE]\n\n');
        }); return;
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
async function open(browser, base, { theme = 'light', lang = 'en', w = 1440, h = 900, model = true } = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis/, r => r.abort());
  await c.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch { } }, lang);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  await p.evaluate(([url, model]) => { SCOUT_GROUNDING = false; ALIGN_BEFORE = false; if (model) apiCfg = { enabled: true, baseUrl: url + '/v1', model: 'smoke', key: 'smoke' }; }, [base, model]);
  p.idle = async () => { await p.waitForTimeout(400); for (let i = 0; i < 100 && await p.evaluate(() => crewBusy() || copilotStreaming || (typeof advReplying !== 'undefined' && advReplying > 0)); i++) await p.waitForTimeout(250); await p.waitForTimeout(700); };
  p.ask = async q => { if (!await p.evaluate(() => copilotOpen)) { await p.click('#copilotBtn'); await p.waitForTimeout(600); } await p.click('#cpInput'); await p.keyboard.type(q); await p.keyboard.press('Enter'); await p.idle(); };
  p.last = () => p.evaluate(() => { const el = [...document.querySelectorAll('#copilotPanel .cp-msg.ai')].pop(), m = [...(board.copilot || [])].reverse().find(x => x.role === 'ai'); return { text: el?.querySelector('.cp-bubble')?.innerText.replace(/\s+/g, ' ') || '', chips: [...(el?.querySelectorAll('.cp-cite.go') || [])].map(b => ({ dec: b.dataset.cpCiteDec || '', card: b.dataset.cpRefGo || '', label: b.textContent.trim(), tip: b.title, cls: b.className, w: Math.round(b.getBoundingClientRect().width) })), cites: m?.cites || null, route: m?.route || '' }; });
  p.shot = async (name, sel) => { if (!SHOTS) return; const el = sel ? await p.$(sel) : null; await (el || p).screenshot({ path: path.join(SHOTS, name + '.png') }); };
  return p;
}
/* one confirmed constraint, so the request carries evidence ids ([E1]…) as well as decision ids */
const withConstraint = p => p.evaluate(() => { const s = board.nodes.find(n => n.type === 'source' && n.weight === 'observed'); pctx().items.push({ id: 'pc-t', type: 'requirement', text: 'A free user costs under $0.50 a month', status: 'on', prio: 0, t: NOW(), src: { id: s.id, title: titleOf(s), quote: fullTextOf(s).slice(0, 80), rev: 1, t: NOW() } }); });

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  try {
    /* 1. a reply's [D1] and [E1] are the decision and the evidence, and go to them */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const p = await open(browser, base, { theme, lang }), tag = `${theme}-${lang}`;
      await withConstraint(p);
      const ids = await p.evaluate(() => { const x = decisionList().decided[0]; return { dir: x.dir.id, letter: x.dir.letter, title: x.dir.title }; });
      reply = lang === 'zh' ? '**选它是为了先让人用上 [D1]。** 每分钟的成本是实测的 [E1]，另一条也是 [E2]。\n\n- 没给过的编号原样留着：[D9]、[E9]。\n- 代码里的不动：`[D1]`。'
        : '**It was chosen so people can try first [D1].** The per-minute cost is observed [E1], and so is the test [E2].\n\n- An id it was never given stays as written: [D9], [E9].\n- Inside code it is left alone: `[D1]`.';
      await p.ask(lang === 'zh' ? '为什么选了免费增值？' : 'Why did we pick Freemium?');
      const r = await p.last(), ev = await p.evaluate(() => [...(board.copilot || [])].reverse().find(x => x.role === 'ai').ctxRef.evidence.map(e => ({ id: e.id, w: byId(e.id)?.weight || 'none' })));
      check(`${tag}: the reply keeps the ids it was given, frozen with it`, r.cites?.D?.[0] === ids.dir && r.cites?.E?.length === ev.length && r.cites.E[0] === ev[0].id, JSON.stringify(r.cites));
      const d = r.chips.find(c => c.dec), es = r.chips.filter(c => c.card);
      check(`${tag}: [D1] is a chip wearing the direction's letter, named in its tooltip`, !!d && d.dec === ids.dir && d.label === ids.letter && d.tip.includes(ids.title) && d.cls.includes('pg-' + ids.letter), JSON.stringify(d));
      check(`${tag}: [E1] and [E2] are chips carrying the sign of each card's rating`, es.length === 2 && es[0].card === ev[0].id && es[0].cls.includes('ev-k-' + ev[0].w) && es[1].card === ev[1].id && es[1].cls.includes('ev-k-' + ev[1].w), JSON.stringify(es));
      check(`${tag}: no raw id the reply was given is left in the text; unknown ids and code keep theirs`, !/\[D1\]\s*[.。]/.test(r.text.split('`')[0].split(/Inside code|代码里/)[0]) && /\[D9\]/.test(r.text) && /\[E9\]/.test(r.text) && (r.text.match(/\[D1\]/g) || []).length === 1, r.text);
      check(`${tag}: a chip is the size of a numbered source`, r.chips.every(c => c.w >= 16 && c.w <= 22), JSON.stringify(r.chips.map(c => c.w)));
      await p.shot(`refs-reply-${tag}`, '#copilotPanel .cp-msg.ai:last-of-type');
      /* evidence: shown on the board */
      await p.evaluate(() => select([])); await p.click('#copilotPanel .cp-msg.ai:last-of-type .cp-cite.go[data-cp-ref-go]'); await p.waitForTimeout(700);
      check(`${tag}: clicking an evidence chip selects that card on the board`, await p.evaluate(id => sel.length === 1 && sel[0] === id, ev[0].id));
      /* the selection pill appears above the composer: the end of the reply (what it used) stays in view */
      const tail = await p.evaluate(() => { const sc = $('cpMsgs').getBoundingClientRect(), r = document.querySelector('#copilotPanel .cp-msg.ai:last-of-type .cp-ref')?.getBoundingClientRect(), pill = document.querySelector('#cpCompCards .cp-comp-chip'); return { pill: !!pill, in: !!r && r.top >= sc.top && r.bottom <= sc.bottom + 1 }; });
      check(`${tag}: the reply's last line, "What this answer used", is still in view once the selection pill appears`, tail.pill && tail.in, JSON.stringify(tail));
      /* a decision: its record opens, the one the Adopted stamp opens */
      await p.click('#copilotPanel .cp-msg.ai:last-of-type .cp-cite.go.dec'); await p.waitForTimeout(1100);
      check(`${tag}: clicking a decision chip opens that decision's record`, await p.evaluate(id => decOpen && decFocus === id && !$('decPanel').hidden && sel[0] === id, ids.dir));
      const hd = await p.evaluate(() => { const c = e => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }; return Math.abs(c(document.querySelector('#decPanel .dv-head b')) - c(document.querySelector('#decPanel .dv-x'))); });
      check(`${tag}: the record's close button sits on its title's centre line`, hd <= 1, String(hd));
      /* with Copilot open there is less room: the card and its record still end up side by side, not one over the other */
      const side = () => p.evaluate(id => { const a = $('decPanel').getBoundingClientRect(), c = nodeEl(id).getBoundingClientRect(), cp = $('copilotPanel').getBoundingClientRect(), t = $('topTools').getBoundingClientRect(); return { apart: a.right <= c.left || c.right <= a.left, inView: Math.min(a.left, c.left) >= t.right && Math.max(a.right, c.right) <= cp.left, cp: copilotOpen, s: +cam.s.toFixed(2) }; }, ids.dir);
      const w1 = await side();
      await p.evaluate(() => openDecisions(false)); await p.setViewportSize({ width: 1180, height: 760 }); await p.waitForTimeout(500);
      await p.click('#copilotPanel .cp-msg.ai:last-of-type .cp-cite.go.dec'); await p.waitForTimeout(1100); const w2 = await side();
      check(`${tag}: the record opens beside its card, clear of Copilot and the tools, at 1440 and at 1180 (the card a little smaller)`, w1.apart && w1.inView && w1.cp && w1.s === 1 && w2.apart && w2.inView && w2.cp && w2.s >= .66 && w2.s < 1, JSON.stringify([w1, w2]));
      await p.evaluate(() => { openDecisions(false); openCopilot(false); }); await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(500);
      await p.evaluate(id => goToDecision(board.id, id), ids.dir); await p.waitForTimeout(1100);
      const w3 = await p.evaluate(id => { const c = nodeEl(id).getBoundingClientRect(), v = viewRect(), a = $('decPanel').getBoundingClientRect(); return { off: Math.round((c.left + c.right) / 2 - (v.left + (v.w - v.left - v.right) / 2)), apart: a.right <= c.left || c.right <= a.left }; }, ids.dir);
      check(`${tag}: with room on either side nothing changes: the card is centred and the record beside it`, Math.abs(w3.off) <= 2 && w3.apart, JSON.stringify(w3));
      await p.evaluate(() => { openDecisions(false); openCopilot(true); }); await p.waitForTimeout(600);
      await p.shot(`refs-record-${tag}`);
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      /* frozen: a decision made later does not renumber an old answer */
      const still = await p.evaluate(() => { const m = [...(board.copilot || [])].reverse().find(x => x.role === 'ai'), was = m.cites.D[0]; const c = node('idea', { kind: 'Claim', text: 'A later claim.' }, { x: 300, y: 300 }), a = node('direction', { idea: c.id, letter: 'A', title: 'Later choice', text: 'x' }, { x: 700, y: 300 }); edge(c.id, a.id); adopt(a); renderAll(); renderCopilot(); const b = [...document.querySelectorAll('#copilotPanel .cp-msg.ai')].pop().querySelector('.cp-cite.go.dec'); return b?.dataset.cpCiteDec === was; });
      check(`${tag}: a later decision does not renumber an earlier answer`, still);
      check(`${tag}: no page errors`, p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    /* 2. with no model the reply was given no ids, so nothing is made a chip */
    {
      const p = await open(browser, base, { model: false }); reply = '';
      await p.ask('Why did we pick Freemium?');
      const r = await p.last();
      check('a built-in-rules reply carries no ids and draws no chips', !r.cites && r.chips.length === 0, JSON.stringify([r.cites, r.chips.length, r.route]));
      await p.context().close();
    }
    /* 3. "On the board" follows the board */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const p = await open(browser, base, { theme, lang }), tag = `${theme}-${lang}`, PUT = lang === 'zh' ? '放上画板' : 'Put on board', ON = lang === 'zh' ? '已放上' : 'On the board';
      reply = 'One guard worth writing down.\n```proposals\n' + JSON.stringify([{ kind: 'note', title: 'Cap free minutes', text: 'Free plan stops at 150 minutes a month.' }]) + '\n```';
      await p.ask('What cap should the free plan have?');
      const st = () => p.evaluate(() => { const b = [...document.querySelectorAll('#copilotPanel .cp-prop .cp-place')].pop(); return { cards: board.nodes.filter(n => !n.tombstone && n.title === 'Cap free minutes').length, btn: b.innerText.trim(), placed: b.classList.contains('placed'), sel: sel.slice() }; });
      const click = async () => { await p.evaluate(() => [...document.querySelectorAll('#copilotPanel .cp-prop .cp-place')].pop().click()); await p.waitForTimeout(1300); };
      const s0 = await st(); await click(); const s1 = await st();
      check(`${tag}: Put on board makes one draft card and says so`, s0.cards === 0 && s0.btn === PUT && s1.cards === 1 && s1.btn === ON && s1.placed, JSON.stringify([s0, s1]));
      await p.evaluate(() => select([])); await click(); const s2 = await st(), id = await p.evaluate(() => board.nodes.find(n => !n.tombstone && n.title === 'Cap free minutes').id);
      check(`${tag}: clicking "On the board" goes to that card and makes no second one`, s2.cards === 1 && s2.sel.length === 1 && s2.sel[0] === id, JSON.stringify(s2));
      await p.evaluate(() => undo()); await p.waitForTimeout(500); const s3 = await st();
      check(`${tag}: Undo takes the card away and the button is "Put on board" again, with the panel still open`, s3.cards === 0 && s3.btn === PUT && !s3.placed, JSON.stringify(s3));
      await p.shot(`refs-after-undo-${tag}`, '#copilotPanel .cp-msg.ai:last-of-type');
      await p.evaluate(() => redo()); await p.waitForTimeout(500); const s4 = await st();
      check(`${tag}: Redo brings both back`, s4.cards === 1 && s4.btn === ON, JSON.stringify(s4));
      /* Discard on the draft's own bar */
      await p.evaluate(() => { const n = board.nodes.find(n => !n.tombstone && n.title === 'Cap free minutes'); select([n.id]); focusNodes([n], 1, 0); }); await p.waitForTimeout(600);
      await p.evaluate(() => document.querySelector('#overlays [data-p="erase"]')?.click()); await p.waitForTimeout(700); const s5 = await st();
      check(`${tag}: Discard on the draft puts the button back too`, s5.cards === 0 && s5.btn === PUT, JSON.stringify(s5));
      await click(); const s6 = await st();
      check(`${tag}: and it can be put on the board again`, s6.cards === 1 && s6.btn === ON, JSON.stringify(s6));
      /* archived since: the button takes it out again, the way Find does, and Undo puts it away again */
      const aw = () => p.evaluate(() => { const n = board.nodes.find(n => !n.tombstone && n.title === 'Cap free minutes'); return { arch: !!n.archived, sel: sel.includes(n.id) }; });
      await p.evaluate(() => { archiveNodes([board.nodes.find(n => !n.tombstone && n.title === 'Cap free minutes').id]); select([]); }); await p.waitForTimeout(500); const a0 = await aw(), s7 = await st();
      await click(); const a1 = await aw(), s8 = await st();
      await p.evaluate(() => undo()); await p.waitForTimeout(400); const a2 = await aw();
      check(`${tag}: an archived card is taken out by its button (no second card), and Undo archives it again`, a0.arch && s7.btn === ON && !a1.arch && a1.sel && s8.cards === 1 && a2.arch, JSON.stringify([a0, a1, a2, s8]));
      check(`${tag}: no page errors`, p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    /* 4. the same for a comparison put on the board as a table, and for what was placed before ids were kept */
    {
      const p = await open(browser, base, { model: false });
      await p.click('#copilotBtn'); await p.waitForTimeout(700);
      const st = () => p.evaluate(() => { const b = document.querySelector('#copilotPanel .cp-place[data-cp-pin-ui]'); return { tables: board.nodes.filter(n => !n.tombstone && n.type === 'table').length, btn: b.innerText.trim() }; });
      const click = async () => { await p.evaluate(() => document.querySelector('#copilotPanel .cp-place[data-cp-pin-ui]').click()); await p.waitForTimeout(1200); };
      const t0 = await st(); await click(); const t1 = await st(); await click(); const t2 = await st();
      check('a comparison goes on the board once; its button then goes to the table', t1.tables === t0.tables + 1 && t2.tables === t1.tables && t1.btn === 'On the board' && t0.btn === 'Put on board', JSON.stringify([t0, t1, t2]));
      await p.evaluate(() => { const t = board.nodes.filter(n => !n.tombstone && n.type === 'table').pop(); select([t.id]); erase([t.id]); }); await p.waitForTimeout(600);
      const t3 = await st();
      check('deleting that table puts "Put on board" back', t3.tables === t0.tables && t3.btn === 'Put on board', JSON.stringify(t3));
      const legacy = await p.evaluate(() => { const m = (board.copilot || []).find(x => (x.proposals || []).length); const pr = m.proposals[0]; const had = { placed: !!pr.placed, nodeId: pr.nodeId || null }; pr.placed = true; delete pr.nodeId; renderCopilot(); const n0 = board.nodes.length; const b = document.querySelector(`#copilotPanel .cp-place[data-cp-place][data-cp-msg="${m.id}"]`); const lbl = b.innerText.trim(); b.click(); return { had, lbl, made: board.nodes.length - n0 }; });
      check('a card placed before ids were kept stays "On the board" and is not made again', legacy.lbl === 'On the board' && legacy.made === 0, JSON.stringify(legacy));
      check('no page errors', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    /* 5. a two-sided comparison shows both sides inside the panel */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const p = await open(browser, base, { theme, lang, model: false }), tag = `${theme}-${lang}`;
      await p.click('#copilotBtn'); await p.waitForTimeout(800);
      const m = await p.evaluate(() => { const w = document.querySelector('#copilotPanel .cp-ui .tbl-wrap'); w.scrollIntoView({ block: 'center' }); const t = w.querySelector('table'), wr = w.getBoundingClientRect(); return { client: w.clientWidth, scroll: w.scrollWidth, cols: [...t.querySelectorAll('thead th')].map(th => { const r = th.getBoundingClientRect(); return { w: Math.round(r.width), in: r.left >= wr.left - 1 && r.right <= wr.right + 1 }; }) }; });
      check(`${tag}: the comparison fits the panel: no sideways scroll, both sides in view`, m.scroll <= m.client && m.cols.length === 3 && m.cols.every(c => c.in), JSON.stringify(m));
      check(`${tag}: the two sides get the same room, and the factor column about as much`, Math.abs(m.cols[1].w - m.cols[2].w) <= 2 && Math.abs(m.cols[0].w - m.cols[1].w) <= 8, JSON.stringify(m.cols));
      await p.shot(`refs-compare-${tag}`, '#copilotPanel .cp-ui');
      await p.context().close();
    }
    /* 6. the participation switch: its name shows when there is room, and folds away whole when there is not */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      for (const w of [1440, 1180]) {
        const p = await open(browser, base, { theme, lang, w, h: w === 1180 ? 760 : 900, model: false }), tag = `${theme}-${lang}-${w}`;
        const m = await p.evaluate(() => { const bs = [...document.querySelectorAll('#partSw .part-b')], on = bs.find(b => b.getAttribute('aria-checked') === 'true'), off = bs.find(b => b !== on), l = on.querySelector('.part-l>span'); return { on: Math.round(on.getBoundingClientRect().width), off: Math.round(off.getBoundingClientRect().width), label: l.textContent, shown: +getComputedStyle(l).opacity > .5 && l.getBoundingClientRect().width > 8, tip: on.title }; });
        if (w === 1440) check(`${tag}: the chosen level shows its name`, m.shown && m.on > m.off + 20, JSON.stringify(m));
        else check(`${tag}: with the name folded away the chosen level is as narrow as the others (no empty pill), and still named in its tooltip`, !m.shown && Math.abs(m.on - m.off) <= 2 && m.tip.includes(m.label), JSON.stringify(m));
        if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `refs-topbar-${tag}.png`), clip: { x: w - 560, y: 0, width: 560, height: 64 } });
        await p.context().close();
      }
    }
    /* 7. one name per store, in the reader's language */
    {
      const p = await open(browser, base, { lang: 'zh', model: false });
      const toast = async fn => { await p.evaluate(() => document.querySelectorAll('#toasts > *').forEach(t => t.remove())); await p.evaluate(fn); await p.waitForTimeout(250); return p.evaluate(() => [...document.querySelectorAll('#toasts > *')].map(t => t.innerText.replace(/\s+/g, ' ')).join(' / ')); };
      const a = await toast(() => { rememberFact('价格是 68 元', { scope: 'board' }); }), b = await toast(() => { rememberFact('价格是 68 元', { scope: 'board' }); }), c = await toast(() => { rememberFact('回答要短', { scope: 'studio' }); });
      check('zh: saving to memory says where, in Chinese', /项目记忆/.test(a) && /已经有/.test(b) && /工作室规则/.test(c) && ![a, b, c].some(t => /[A-Za-z]{4,}/.test(t)), JSON.stringify([a, b, c]));
      reply = ''; await p.ask('记住：价格是 99 元');
      const tagTxt = await p.evaluate(() => [...document.querySelectorAll('#copilotPanel .cp-prop-tag')].pop()?.textContent || '');
      const dlg = await p.evaluate(() => { memoryDialog(); return [...document.querySelectorAll('.mem-sheet .mem-label label')].map(l => l.textContent); });
      check('zh: "记住：…" is saved, and the Copilot card and the Memory sheet call it the same thing', tagTxt === '项目记忆' && dlg.includes('项目记忆') && dlg.includes('工作室规则'), JSON.stringify([tagTxt, dlg]));
      const q = await p.evaluate(() => [parseMemoryIntent('记住了吗？'), parseMemoryIntent('请记住价格是 99 元')?.text, parseMemoryIntent('记住，所有画板都用公制单位')?.scope, parseMemoryIntent('这个方向记住了什么')]);
      check('zh: asking what was remembered saves nothing; a plain 记住 saves the fact, "所有画板" makes it a studio rule', q[0] === null && q[1] === '价格是 99 元' && q[2] === 'studio' && q[3] === null, JSON.stringify(q));
      await p.context().close();
      const e = await open(browser, base, { lang: 'en', model: false });
      await e.ask('remember that the price is $12');
      const en = await e.evaluate(() => ({ h4: [...document.querySelectorAll('#copilotPanel .cp-prop')].pop()?.querySelector('h4')?.textContent || '', tag: [...document.querySelectorAll('#copilotPanel .cp-prop-tag')].pop()?.textContent || '', text: [...document.querySelectorAll('#copilotPanel .cp-msg.ai .cp-bubble')].pop()?.innerText || '' }));
      const eDlg = await e.evaluate(() => { memoryDialog(); return [...document.querySelectorAll('.mem-sheet .mem-label label')].map(l => l.textContent); });
      const tint = await e.evaluate(() => { const t = [...document.querySelectorAll('#copilotPanel .cp-prop:not([class*="pg-"]) .cp-prop-tag')].pop(), bg = getComputedStyle(t).backgroundColor, k = /^color\(/.test(bg) ? 255 : 1, m = bg.match(/[\d.]+/g).map(Number).slice(0, 3).map(v => Math.round(v * k)); return { bg, rgb: m, spread: Math.max(...m) - Math.min(...m) }; });
      check('a suggestion that belongs to no direction wears no direction\'s colour (its tag is neutral)', tint.spread <= 12, JSON.stringify(tint));
      check('the memory card says where it was saved once (the tag), not again as a title; a reply saved with the old title does not print it either', en.h4 === '' && await e.evaluate(() => { const m = board.copilot[board.copilot.length - 1]; m.proposals[0].title = 'Board memory'; return !/<h4>/.test(renderCopilotMsg(m)); }), JSON.stringify(en.h4));
      check('en: "Project memory" on the card, in the reply and in the Memory sheet', en.tag === 'Project memory' && /Project memory/.test(en.text) && eDlg.includes('Project memory') && eDlg.includes('Studio rules'), JSON.stringify([en, eDlg]));
      await e.context().close();
    }
  } catch (e) { check('suite ran to the end', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' ')); }
  finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
