#!/usr/bin/env node
/* A full redraw stays proportionate on a big board, and one value this build doesn't know never stops it.
 * - Every action redraws the board, and the redraw asks each decision what new material bears on it. That used to read
 *   the decision's sources and its context once per card, and the context read was then thrown away (only snaps and
 *   connectors count as news about a decision). On a 400-card board with 20 decisions every click, drop and adoption took
 *   over a second. Now the decision's sources and context are read once per pass, and not at all where they aren't used.
 *   The checks compare the answers with the plain per-card reading, so the speed-up changes nothing a person sees.
 * - A relation type saved by another version (or written by hand) reads as "related" instead of throwing, so the rest
 *   of the board, the map and Copilot's context still render.
 *
 *   node tests/render-scale.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
async function open(browser, base) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis/, r => r.abort());
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  return p;
}
/* runs in the page: a board of N cards in clusters of 20 (a claim, three directions with one chosen an hour ago, ten
   sources of which five are tied to the claim, six stickies), cards made two hours ago and one in ten material cards
   added after the decisions */
function buildBoard(N) {
  const H = 3600e3, now = NOW(); board = blank('Scale ' + N); sel = [];
  const groups = [];
  for (let k = 0; k < Math.ceil(N / 20); k++) {
    const ox = (k % 4) * 1700, oy = Math.floor(k / 4) * 1500;
    const claim = node('idea', { title: 'Claim ' + k + ': campers want a hands-free lantern', text: 'Campers need a lantern they can put up hands-free in seconds.' }, { x: ox, y: oy });
    const dirs = [0, 1, 2].map(j => node('direction', { idea: claim.id, letter: 'ABC'[j], title: 'Direction ' + j + ' magnet base ' + k, text: 'A strong magnet in the base sticks to car roofs.', test: '8 of 10 stick it up in under 5 s.' }, { x: ox + 460 * j, y: oy + 420 }));
    for (let j = 0; j < 10; j++) {
      const s = node('source', { title: 'Field note ' + j + ' cluster ' + k, text: '11 of 14 groups pitched within 3 m of their car; steel tent poles are common.', weight: j % 2 ? 'observed' : 'reported' }, { x: ox - 520 - (j > 4 ? 480 : 0), y: oy + (j % 5) * 280 });
      if (j < 5) { const r = makeRelation(s.id, claim.id, { via: 'wire' }); if (r?.e) r.e.rel = j === 4 ? 'conflicts' : 'supports'; }
    }
    for (let j = 0; j < 6; j++) node('note', { text: 'Sticky ' + j + ' on ' + k + ': ask about pole material in budget tents' }, { x: ox + 300 * (j % 3), y: oy + 820 + Math.floor(j / 3) * 220 });
    groups.push({ claim, dirs });
  }
  board.nodes.forEach(n => { n.created = now - 2 * H; });
  for (const { claim, dirs } of groups) { board.adopted[claim.id] = dirs[1].id; dirs[1].adoptedAt = now - H; }
  board.nodes.filter(n => n.type === 'source' || n.type === 'note').forEach((n, i) => { if (i % 10 === 0) n.created = now - H / 2; });
  cam = { x: 200, y: 120, s: 0.7 }; paintCam(); renderAll();
}

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    /* 1. the redraw on a 400-card board with 20 decisions */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(`(function () { ${buildBoard.toString()}; return (() => {
        buildBoard(400);
        const plain = d => { /* the per-card reading decSince used before: same rules, no shortcuts */
          const at = adoptedAt(d.dir), seen = new Map(), linked = b => b && (b.how === 'relation' || b.how === 'wire');
          const add = (e, rel) => { if (!e || !isMaterial(e) || seen.has(e.id)) return; seen.set(e.id, rel || 'related'); };
          if (at) for (const e of board.nodes) if (isMaterial(e) && keptAt(e) > at) { const b = bearsOn(e, d); if (linked(b)) add(e, b.rel); }
          return [...seen].sort().join();
        };
        const ds = decisionList().decided;
        const same = ds.every(x => plain(x) === decSince(x).map(f => [f.e.id, f.rel]).sort().join());
        const withNews = ds.filter(x => x.fresh.length).length;
        /* how often a redraw reads a decision's context: it used to be once per card per decision */
        const orig = contextFor; let reads = 0; contextFor = (...a) => { reads++; return orig(...a); };
        const t0 = performance.now(); renderAll(); const ms = performance.now() - t0;
        contextFor = orig;
        /* coming back to the board still reads shared words (sinceLastVisit keeps them), once per decision and target */
        const seenKeyName = seenKey(board.id); store.set(seenKeyName, NOW() - 3 * 3600e3);
        let backReads = 0; contextFor = (...a) => { backReads++; return orig(...a); }; const back = sinceLastVisit(); contextFor = orig;
        return { cards: board.nodes.length, decisions: ds.length, same, withNews, reads, ms: Math.round(ms), back: !!back && back.decisions, backReads };
      })(); })()`);
      check('the board has 400 cards and 20 decisions', r.cards === 400 && r.decisions === 20, JSON.stringify(r));
      check('what each decision counts as new is unchanged (same cards, same relation types)', r.same && r.withNews > 0, JSON.stringify(r));
      check('a redraw reads no decision context per card (it read it thousands of times)', r.reads <= 2 * r.decisions, JSON.stringify(r));
      check('coming back reads each decision\'s context once per target, not once per card', r.back > 0 && r.backReads <= 2 * r.decisions, JSON.stringify(r));
      check('a redraw of the 400-card board takes well under a second', r.ms < 800, JSON.stringify(r));
      check('no page errors (scale)', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    /* 2. a relation type this build doesn't know */
    {
      const p = await open(browser, base);
      await p.evaluate(() => {
        const b = blank('Saved by another build'), t = NOW();
        b.nodes = [{ id: 'a1', type: 'idea', title: 'Claim A', text: 'Claim A', x: 0, y: 0, status: 'ink', created: t, by: 'you', rev: 1 },
          { id: 'b1', type: 'source', title: 'Source B', text: 'Source B', x: 560, y: 0, status: 'ink', weight: 'observed', created: t, by: 'you', rev: 1 },
          { id: 'c1', type: 'note', text: 'third card', x: 0, y: 420, status: 'ink', created: t, by: 'you', rev: 1 }];
        b.edges = [{ id: 'e1', a: 'b1', b: 'a1', rel: 'blocks', via: 'wire', by: 'you', at: t, line: true }];
        store.set('.board.' + b.id, b); store.set('.active', b.id);
        const l = store.get('.list', []); l.unshift({ id: b.id, title: b.title, updated: t }); store.set('.list', l);
      });
      p.errors.length = 0; await p.reload(); await p.waitForTimeout(2600);
      const r = await p.evaluate(() => {
        let err = ''; try { renderAll(); } catch (e) { err = e.message; }
        const e = board.edges.find(x => x.id === 'e1');
        let ctx = ''; try { ctx = JSON.stringify(contextFor(byId('a1'), { limit: 6 }).picks.length); } catch (x) { ctx = 'ERR ' + x.message; }
        return { title: board.title, cards: document.querySelectorAll('#nodes .card').length, err, sentence: e ? relSentence(e) : '', kept: e?.rel, ctx, rail: document.querySelectorAll('#rail *').length };
      });
      check('a board with an unknown relation type opens and redraws without an error', r.title === 'Saved by another build' && r.cards === 3 && !r.err, JSON.stringify(r));
      check('the relation reads as related and its stored type is left as it was', /are related/.test(r.sentence) && r.kept === 'blocks', JSON.stringify(r));
      check('the rest of the interface still renders (the side map) and context still reads the card', r.rail > 0 && !/^ERR/.test(r.ctx), JSON.stringify(r));
      check('no page errors (unknown relation type)', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) {
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `\n${results.length - failures}/${results.length} passed` : `\nall ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
