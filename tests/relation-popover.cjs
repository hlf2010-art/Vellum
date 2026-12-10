#!/usr/bin/env node
/* The relation popover, and one line per pair.
 * One row: type, strength, note (on demand), ⋯ (rare things), delete. The two card names are not repeated.
 * An origin line ("made from") offers "When the source changes" behind ⋯; picking a type on it relates the pair
 * without touching the origin, and the pair then shows one line. A card the crew writes from another card arrives
 * with a suggested "related" line to it, visible at rest.
 *
 *   node tests/relation-popover.cjs          SHOTS=dir node tests/relation-popover.cjs  (also writes screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

async function open(browser, base, { theme = 'light', lang = 'en' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.route(/wikipedia\.org/, r => r.abort());
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  await p.click('#projectBtn'); await p.waitForTimeout(300); await p.getByText('New board', { exact: true }).click(); await p.waitForTimeout(700);
  if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(2200); }
  p.two = (ta, tb) => p.evaluate(([ta, tb]) => {
    const a = node('note', { text: ta }, { x: 200, y: 260 }), b = node('note', { text: tb }, { x: 820, y: 300 }); a.status = b.status = 'ink';
    cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); finishZoneGlide(); return [a.id, b.id];
  }, [ta, tb]);
  p.pop = () => p.evaluate(() => { const w = $('wirePop'), r = w.getBoundingClientRect(); return { open: !w.hidden, w: r.width, h: r.height,
    ends: !!w.querySelector('.wp-endpoints'), depBtn: !!w.querySelector('.wp-dep-btn'), types: w.querySelectorAll('[data-wire-rel]').length,
    on: w.querySelector('.wp-rel .on')?.dataset.wireRel || '', tie: !!w.querySelector('[data-wire-tie]'), noteBtn: !!w.querySelector('[data-wire-note-open]'),
    note: !!w.querySelector('[data-wire-note]'), more: !!w.querySelector('[data-wire-more]'), del: !!w.querySelector('[data-wire-del]'),
    lastIsDel: w.querySelector('.wp-pill')?.lastElementChild?.matches('[data-wire-del]') }; });
  p.drawn = (a, b) => p.evaluate(([a, b]) => board.edges.filter(e => (e.a === a && e.b === b) || (e.a === b && e.b === a)).filter(e => document.querySelector(`#wires .w-hit[data-edge="${e.id}"]`) || document.querySelector(`#relLayer .clasp:not(.gone)[data-clasp="${e.id}"]`)).map(e => e.rel || 'origin'), [a, b]);
  return p;
}

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    // P1. a relation: one row, no names, nothing folded open
    {
      const p = await open(browser, base);
      const [a, b] = await p.two('Pricing survey: most would pay $5', 'Since the fallback is "do nothing", go free');
      const id = await p.evaluate(([a, b]) => { const r = makeRelation(a, b, { via: 'wire' }).e; selectEdge(r.id); renderAll(); return r.id; }, [a, b]);
      await p.waitForTimeout(300);
      let s = await p.pop();
      check('the popover opens on a selected relation', s.open, JSON.stringify(s));
      check('it does not name the two cards (the line points at them)', !s.ends, JSON.stringify(s));
      check('it has no dependency dropdown on a relation', !s.depBtn, JSON.stringify(s));
      check('one row: the four types, a note button, ⋯ and delete (no strength: relations have none)', s.types === 4 && !s.tie && s.noteBtn && !s.note && s.more && s.del && s.h < 40, JSON.stringify(s));
      check('delete is the last button', s.lastIsDel, JSON.stringify(s));
      check('the row is short enough to sit over a line (under 520px in English)', s.w < 520, JSON.stringify(s));
      await p.keyboard.press('3'); await p.waitForTimeout(200);
      check('3 on a selected line makes it Counters', await p.evaluate(id => board.edges.find(e => e.id === id).rel === 'conflicts', id));
      await p.click('#wirePop [data-wire-note-open]'); await p.waitForTimeout(150);
      check('the note button opens the field', (await p.pop()).note);
      await p.mouse.click(700, 760); await p.evaluate(id => selectEdge(id), id); await p.waitForTimeout(250);
      check('a note field left empty folds away again', !(await p.pop()).note && (await p.pop()).noteBtn, JSON.stringify(await p.pop()));
      await p.evaluate(id => { setRelNote(id, 'only for solo hikers'); selectEdge(id); renderAll(); }, id); await p.waitForTimeout(200);
      s = await p.pop();
      check('a written note shows as an open field (it is content)', s.note && !s.noteBtn, JSON.stringify(s));
      await p.click('#wirePop [data-wire-more]'); await p.waitForTimeout(150);
      const menu = await p.evaluate(() => [...document.querySelectorAll('#wirePop .wp-dep-menu:not([hidden]) .wp-menu-item')].map(b => b.textContent.trim()));
      check('⋯ holds Swap direction', menu.includes('Swap direction'), JSON.stringify(menu));
      await p.keyboard.press('Escape'); await p.waitForTimeout(100);
      check('Esc closes the ⋯ menu', await p.evaluate(() => !document.querySelector('#wirePop .wp-dep-menu:not([hidden])')));
      check('no page errors (P1)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    // P2. an origin line: "when the source changes" lives here; a type relates the pair, one line remains
    {
      const p = await open(browser, base);
      const [a, b] = await p.two('Pricing Survey', 'Interview non-respondents');
      const oid = await p.evaluate(([a, b]) => { edge(a, b, 'derive', 'live'); const e = board.edges.find(x => x.a === a && x.b === b && !x.rel); selectEdge(e.id); renderAll(); return e.id; }, [a, b]);
      await p.waitForTimeout(300);
      check('a selected origin line stays drawn while its popover is open', (await p.drawn(a, b)).includes('origin'), JSON.stringify(await p.drawn(a, b)));
      let s = await p.pop();
      check('an origin line offers the types but no note (it is not a relation yet)', s.types === 4 && !s.on && !s.tie && !s.noteBtn, JSON.stringify(s));
      await p.click('#wirePop [data-wire-more]'); await p.waitForTimeout(150);
      const m = await p.evaluate(() => ({ h: document.querySelector('#wirePop .wp-menu-h')?.textContent, on: document.querySelector('#wirePop .wp-menu-item.on')?.dataset.wireDep }));
      check('⋯ on an origin line says what happens when the source changes, with the current choice ticked', m.h === 'When the source changes' && m.on === 'live', JSON.stringify(m));
      await p.click('#wirePop [data-wire-dep="frozen"]'); await p.waitForTimeout(200);
      check('choosing Freeze sets the origin line frozen', await p.evaluate(id => board.edges.find(e => e.id === id).depType === 'frozen', oid));
      await p.evaluate(id => selectEdge(id), oid); await p.waitForTimeout(150);
      await p.click('#wirePop [data-wire-rel="supports"]'); await p.waitForTimeout(300);
      const st = await p.evaluate(([a, b, oid]) => { const r = relBetween(a, b); return { rel: r?.rel, by: r?.by, sep: r && r.id !== oid, origin: !!board.edges.find(e => e.id === oid && !e.rel), sel: selectedEdgeId === r?.id }; }, [a, b, oid]);
      check('picking a type on an origin line makes a relation of its own and keeps the origin', st.rel === 'supports' && st.by === 'you' && st.sep && st.origin && st.sel, JSON.stringify(st));
      await p.evaluate(a => select([a]), a); await p.waitForTimeout(200);
      check('the pair shows one line, the relation, even with a card selected', JSON.stringify(await p.drawn(a, b)) === '["supports"]', JSON.stringify(await p.drawn(a, b)));
      check('the card still says where it came from', await p.evaluate(b => !!nodeEl(b).querySelector('.from-line'), b));
      await p.evaluate(([a, b]) => { deleteEdgeById(relBetween(a, b).id); select([a]); }, [a, b]); await p.waitForTimeout(200);
      check('removing the relation leaves the origin, drawn again while a card is selected', JSON.stringify(await p.drawn(a, b)) === '["origin"]', JSON.stringify(await p.drawn(a, b)));
      check('no page errors (P2)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    // P3. a card the crew writes from another card arrives related to it, on the board at rest
    {
      const p = await open(browser, base);
      const [t] = await p.two('Pricing Survey', 'unrelated');
      const r = await p.evaluate(t => { select([t]); const out = dispatchCanvasActionsRun([{ action: 'create', cardType: 'note', text: 'Interview non-respondents', from: t, by: 'critic' }], { userIntent: true }); select([]); selectedEdgeId = null; renderAll();
        const n = out.createdNodes[0], e = relBetween(t, n.id); return { n: n.id, rel: e?.rel, by: e?.by, line: !!e?.line, origin: !!board.edges.find(x => x.a === t && x.b === n.id && !x.rel) }; }, t);
      check('a crew-written card gets a suggested "related" relation to its source, and keeps its origin', r.rel === 'related' && r.by === 'critic' && r.origin, JSON.stringify(r));
      check('it is drawn as a line, never a snap, even if the crew placed the card edge to edge', r.line, JSON.stringify(r));
      check('with nothing selected, that pair shows exactly one line', JSON.stringify(await p.drawn(t, r.n)) === '["related"]', JSON.stringify(await p.drawn(t, r.n)));
      const d = await p.evaluate(t => { const out = dispatchCanvasActionsRun([{ action: 'create', cardType: 'direction', title: 'Go free', from: t, by: 'muse' }], { userIntent: true }); return !!relBetween(t, out.createdNodes[0].id); }, t);
      check('directions keep their quiet origin (no relation line)', !d);
      // a connector dropped on the source opens that relation instead of adding a second line
      const n2 = r.n;
      const before = await p.evaluate(() => board.edges.length);
      await p.evaluate(([t, n]) => { const B = nodeEl(t).getBoundingClientRect(); wireDrop(byId(n), false, B.x + B.width / 2, B.y + 40); }, [t, n2]); await p.waitForTimeout(250);
      const after = await p.evaluate(([t, n]) => ({ len: board.edges.length, sel: selectedEdgeId === relBetween(t, n)?.id, by: relBetween(t, n)?.by }), [t, n2]);
      check('a connector to the source edits that relation (now yours) and adds no second line', after.len === before && after.sel && after.by === 'you', JSON.stringify({ before, ...after }));
      check('no page errors (P3)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    // P4. boards saved before: crew-written cards get their relation once
    {
      const p = await open(browser, base);
      const r = await p.evaluate(() => {
        const a = node('source', { title: 'Pricing Survey' }, { x: 100, y: 100 }), b = node('note', { text: 'Old crew sticky', by: 'critic' }, { x: 600, y: 100 }), c = node('note', { text: 'Mine' }, { x: 600, y: 500 });
        a.status = b.status = c.status = 'ink'; b.by = 'critic'; c.by = 'you';
        edge(a.id, b.id, 'derive', 'live'); edge(a.id, c.id, 'derive', 'live');
        board.edgesV = 2; renderAll();
        return { crew: relBetween(a.id, b.id)?.by, mine: !!relBetween(a.id, c.id), v: board.edgesV };
      });
      check('an older board relates crew-written cards to their source, not cards you wrote', r.crew === 'critic' && !r.mine && r.v === 3, JSON.stringify(r));
      check('no page errors (P4)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    // P6. with the pen, a stroke that starts on a line is ink; a pen tap on a line selects it
    {
      const p = await open(browser, base);
      const [a, b] = await p.two('One', 'Two');
      const id = await p.evaluate(([a, b]) => { const r = makeRelation(a, b, { via: 'wire' }).e; r.rel = 'supports'; renderAll(); setTool('lasso'); return r.id; }, [a, b]);
      await p.waitForTimeout(250);
      const pt = await p.evaluate(id => { const h = document.querySelector(`#wires .w-hit[data-edge="${id}"]`), q = h.getPointAtLength(h.getTotalLength() / 4), m = h.getScreenCTM(); return { x: q.x * m.a + m.e, y: q.y * m.d + m.f }; }, id);
      await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(200);
      check('a pen tap on a line selects it', await p.evaluate(id => selectedEdgeId === id && !$('wirePop').hidden, id));
      await p.evaluate(() => { selectedEdgeId = null; renderAll(); });
      await p.mouse.move(pt.x, pt.y); await p.mouse.down(); for (let i = 1; i <= 12; i++) await p.mouse.move(pt.x + i * 8, pt.y + 120 + Math.sin(i) * 20);
      const inking = await p.evaluate(() => ({ live: document.querySelectorAll('#lasso .ink-live').length, sid: selectedEdgeId, g: gesture && gesture.type }));
      await p.mouse.up();
      check('a pen stroke that starts on a line draws ink instead of selecting the line', inking.g === 'pen' && !inking.sid, JSON.stringify(inking));
      check('no page errors (P6)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    // P7. zoomed out: a relation line stays at least ~1.4 screen px, and a table keeps its grid
    {
      const p = await open(browser, base);
      const ids = await p.evaluate(() => {
        const t = makeTableCard({ columns: [{ name: 'Q', type: 'text' }, { name: 'Pay', type: 'text' }], rows: [['Notion', '$5'], ['None', '0']] }, { title: 'Pricing Survey', at: { x: 400, y: 400 } }); t.status = 'ink';
        const out = dispatchCanvasActionsRun([{ action: 'create', cardType: 'note', text: 'Interview non-respondents', from: t.id, by: 'critic' }], { userIntent: true });
        select([]); selectedEdgeId = null; cam = { x: 100, y: 60, s: .3 }; paintCam(); renderAll();
        return [t.id, out.createdNodes[0].id];
      });
      // wires keep their DOM across redraws now, so the width eases to its zoomed-out value (.16s stroke-width transition)
      await p.waitForTimeout(400);
      const r = await p.evaluate(([tid]) => {
        const t = byId(tid), path = document.querySelector(`#wires path.w.rel[d]`);
        const w = parseFloat(getComputedStyle(path).strokeWidth) * cam.s;
        const grid = getComputedStyle(nodeEl(t.id).querySelector('.tbl-wrap')).visibility;
        return { w, grid, far: world.classList.contains('far') };
      }, ids);
      check('zoomed out to 30%, a relation line is still at least 1.4 screen px wide', r.far && r.w >= 1.4, JSON.stringify(r));
      check('zoomed out, a table card still shows its grid', r.grid === 'visible', JSON.stringify(r));
      check('no page errors (P7)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
    // P5. light and dark, English and Chinese
    if (SHOTS) for (const [theme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'zh'], ['dark', 'zh']]) {
      const p = await open(browser, base, { theme, lang }); const zh = lang === 'zh', tag = `${theme}-${lang}`;
      const [a, b] = await p.two(zh ? '定价调研：多数人愿付 $5' : 'Pricing survey: most would pay $5', zh ? '既然默认是“什么都不做”，就该免费' : 'Since the fallback is "do nothing", go free');
      const clip = async () => { const r = await p.evaluate(() => { const x = $('wirePop').getBoundingClientRect(); return { x: x.x, y: x.y, w: x.width, h: x.height }; }); return { x: r.x - 70, y: r.y - 40, width: r.w + 140, height: r.h + 210 }; };
      const id = await p.evaluate(([a, b]) => { const r = makeRelation(a, b, { via: 'wire' }).e; r.rel = 'supports'; selectEdge(r.id); renderAll(); return r.id; }, [a, b]);
      await p.waitForTimeout(450);
      const w = await p.evaluate(() => { const r = $('wirePop').getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0 && [...$('wirePop').querySelectorAll('button')].every(b => b.scrollWidth <= b.clientWidth + 1); });
      check(`${tag}: the popover fits and no label is cut`, w);
      await p.screenshot({ path: path.join(SHOTS, `${tag}-1-relation.png`), clip: await clip() });
      await p.click('#wirePop [data-wire-note-open]'); await p.keyboard.type(zh ? '只对独自徒步的人成立' : 'only for solo hikers'); await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(SHOTS, `${tag}-2-note.png`), clip: await clip() });
      await p.keyboard.press('Enter'); await p.evaluate(id => selectEdge(id), id); await p.waitForTimeout(200);
      await p.click('#wirePop [data-wire-more]'); await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(SHOTS, `${tag}-3-more.png`), clip: await clip() });
      await p.evaluate(id => { deleteEdgeById(id); }, id);
      await p.evaluate(([a, b]) => { edge(a, b, 'derive', 'live'); const e = board.edges.find(x => x.a === a && x.b === b && !x.rel); selectEdge(e.id); renderAll(); }, [a, b]); await p.waitForTimeout(350);
      await p.click('#wirePop [data-wire-more]'); await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(SHOTS, `${tag}-4-origin.png`), clip: await clip() });
      check(`no page errors (${tag})`, p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) { console.error(e); failures++; }
  finally { await browser.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(`\n${results.filter(r => r.startsWith('PASS')).length} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
