#!/usr/bin/env node
/* The evidence line on a card's bottom row: a plain verdict on how well the card is backed, and a card that
 * explains it on hover. Also checks that a card's bottom row never runs past its edge.
 *
 *   node tests/evidence-line.cjs            (from the repo root)
 *   node tests/evidence-line.cjs --headed   (watch it)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

async function open(browser, base, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: opts.dark ? 'dark' : 'light' });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.route(/wikipedia\.org/, r => r.abort());
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  /* boot ends sooner since boards moved to IndexedDB (PR 181), so the 1.95 s opening fly can still be running here */
  await p.waitForFunction(() => { try { return !camAnim; } catch { return false; } }, null, { timeout: 10000 }); await p.waitForTimeout(200);
  if (opts.zh) await p.evaluate(() => { store.set('.lang', 'zh'); renderAll(); });
  p.pop = () => p.evaluate(() => { const d = document.getElementById('byPop'); return d && !d.hidden && d.classList.contains('in') ? { head: d.querySelector('.ev-head b')?.textContent || '', sent: d.querySelector('.ev-sent')?.textContent || '', rows: [...d.querySelectorAll('.ev-row')].map(li => li.querySelector('b').textContent + ' ' + li.querySelector('.ev-n').textContent), acts: [...d.querySelectorAll('[data-ev-act]')].map(b => b.dataset.evAct + ':' + b.textContent) } : null; });
  p.frame = id => p.evaluate(id => { const n = byId(id); cam = { s: 1, x: 720 - (n.x + nodeW(n) / 2), y: 560 - (n.y + nodeH(n)) }; paintCam(); renderAll(); }, id);
  p.hover = async sel => { const r = await p.evaluate(sel => { const e = document.querySelector(sel).getBoundingClientRect(); return { x: e.x + 20, y: e.y + e.height / 2 }; }, sel); await p.mouse.move(r.x, r.y); await p.waitForTimeout(700); };
  /* how far any bottom-row element runs past the card's inner edge, per card, in world px */
  p.overflow = () => p.evaluate(() => [...document.querySelectorAll('#nodes .card')].map(c => {
    const f = c.querySelector('.foot'); if (!f) return null;
    const cr = c.getBoundingClientRect(), pad = parseFloat(getComputedStyle(c.querySelector('.in') || c).paddingRight) || 0;
    let mx = 0; f.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && getComputedStyle(e).visibility !== 'hidden') mx = Math.max(mx, r.right); });
    const over = (mx - (cr.right - pad * cam.s)) / cam.s; return over > 0.5 ? { type: c.classList[1], over: +over.toFixed(1) } : null;
  }).filter(Boolean));
  return p;
}

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  try {
    // E1. the verdicts
    {
      const p = await open(browser, base);
      const v = await p.evaluate(() => {
        const t = (o, r, pr, il, n) => evidenceVerdict({ observed: o, reported: r, proposed: pr, illustrative: il, none: n });
        return { strong: t(3, 1, 0, 0, 0), half: t(1, 1, 0, 0, 0), twoOfFive: t(2, 1, 0, 0, 2), thirdRep: t(1, 2, 0, 0, 3), part: t(2, 1, 2, 0, 0), mostlyRep: t(1, 2, 0, 0, 0), repOnly: t(0, 2, 0, 0, 1), ideas: t(0, 0, 2, 1, 0), none: t(0, 0, 0, 0, 4) };
      });
      check('mostly observed: more than half of everything it rests on was watched', v.strong.txt === 'Mostly observed' && v.strong.ico === 'observed', JSON.stringify(v));
      /* "mostly" above "2 of 5 sources were watched" overstated the footing: half is not most, and unrated sources count */
      check('exactly half, or 2 of 5 with unrated ones, is partly observed, never mostly', v.half.txt === 'Partly observed' && v.twoOfFive.txt === 'Partly observed' && v.twoOfFive.ico === 'observed', JSON.stringify([v.half, v.twoOfFive]));
      check('mostly second-hand takes a majority too: 2 reports among 6 sources is partly observed', v.thirdRep.txt === 'Partly observed', JSON.stringify(v.thirdRep));
      check('partly observed: some watched, short of a majority', v.part.txt === 'Partly observed' && v.part.ico === 'observed', JSON.stringify(v.part));
      check('second-hand: reports outweigh what was watched; "only" when nothing was', v.mostlyRep.txt === 'Mostly second-hand' && v.repOnly.txt === 'Second-hand only' && v.repOnly.ico === 'reported' && v.mostlyRep.ico === 'reported', JSON.stringify([v.mostlyRep, v.repOnly]));
      check('ideas and pictures are not evidence', v.ideas.txt === 'Rests on proposals' && v.ideas.ico === 'proposed', JSON.stringify(v.ideas));
      check('nothing rated says so', v.none.txt === 'Not rated yet', JSON.stringify(v.none));

      // signs say what kind of evidence it is, not a strength meter (bars read as a phone signal)
      const signs = await p.evaluate(() => { const D = EV_ICON.observed.match(/d="([^"]+)"/)[1], bars = document.querySelectorAll('.w-bars, .ev-bars').length,
        pill = document.querySelector('#nodes .weight.observed svg.w-ico path')?.getAttribute('d') === D;
        /* the sample's claim rests on what people told us; watch it first-hand for a moment to see the line's eye
           (its other source is unrated, so the line reads partly observed) */
        const rep = board.nodes.find(n => n.weight === 'reported'); rep.weight = 'observed'; renderAll();
        const line = document.querySelector('#nodes .ev-line.ev-part svg.ev-ico path, #nodes .ev-line.ev-obs svg.ev-ico path')?.getAttribute('d') === D; rep.weight = 'reported'; renderAll();
        return { bars, pill, line }; });
      check('an eye marks observed evidence, on a source\'s pill and on the line; no signal bars anywhere', !signs.bars && signs.pill && signs.line, JSON.stringify(signs));

      // E2. the line on the card: short, no chart, no "6/5"
      const lines = await p.evaluate(() => [...document.querySelectorAll('#nodes .ev-line')].map(e => ({ type: e.closest('.card').classList[1], text: e.textContent, scale: !!e.closest('.foot').querySelector('.scale') })));
      check('idea and synthesis cards show a short verdict, not a bar chart', lines.length >= 2 && lines.every(l => !l.scale && !/rated|\//.test(l.text) && l.text.length <= 22), JSON.stringify(lines));
      const syn = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'synthesis'); return { id: n.id, of: n.of.length, rated: n.of.map(byId).filter(x => x && x.weight).length }; });
      await p.frame(syn.id); await p.hover(`[data-id="${syn.id}"] .ev-line`);
      const sp = await p.pop();
      check('the synthesis counts the sources it rests on (it used to say "6/5 rated")', sp && new RegExp(`of ${syn.of} sources`).test(sp.sent) && sp.rows.reduce((a, r) => a + +r.split(' ').pop(), 0) === syn.of, JSON.stringify({ syn, sp }));

      // E3. the evidence card
      const idea = await p.evaluate(() => board.nodes.find(n => n.type === 'idea').id);
      await p.mouse.move(5, 450); await p.waitForTimeout(400);
      await p.frame(idea); await p.hover(`[data-id="${idea}"] .ev-line`);
      const ip = await p.pop();
      check('hovering the line opens a card: the verdict, a sentence, and each kind with what it means', ip && ip.head === 'Second-hand only' && /^Nobody has watched this happen yet; 1 of 2 sources are what someone told us\.$/.test(ip.sent) && ip.rows.includes('Reported 1') && ip.rows.includes('Not rated 1'), JSON.stringify(ip));
      check('it offers what to do next: show the sources, or (primary, last) rate the unrated', ip && ip.acts[0] === 'show:View' && ip.acts[1] === 'rate:Rate', JSON.stringify(ip?.acts));
      await p.click('#byPop [data-ev-act="rate"]'); await p.waitForTimeout(900);
      const picked = await p.evaluate(() => ({ sel: sel.slice(), weight: byId(sel[0])?.weight || null, type: byId(sel[0])?.type, popGone: document.getElementById('byPop').hidden || !document.getElementById('byPop').classList.contains('in') }));
      check('"Rate" selects an unrated source and takes you to it', picked.sel.length === 1 && !picked.weight && picked.popGone, JSON.stringify(picked));
      await p.frame(idea); await p.hover(`[data-id="${idea}"] .ev-line`);
      await p.click('#byPop [data-ev-act="show"]'); await p.waitForTimeout(900);
      const shown = await p.evaluate(id => ({ n: sel.length, all: backingOf(byId(id)).sup.every(s => sel.includes(s.id)) }), idea);
      check('"Show sources" selects every source the card rests on', shown.n >= 2 && shown.all, JSON.stringify(shown));

      // keyboard
      await p.evaluate(() => { sel = []; renderAll(); }); await p.frame(idea);
      await p.focus(`[data-id="${idea}"] .ev-line`); await p.waitForTimeout(400);
      check('keyboard focus opens it at once; Escape closes it', !!(await p.pop()) && (await p.keyboard.press('Escape'), await p.waitForTimeout(400), !(await p.pop())));

      // E4. the bottom row never runs past the card's edge: at rest, with everything selected, and with five contributors each
      await p.evaluate(() => { store.set('.me', 'Mars'); cam = { s: 1, x: 0, y: 0 }; paintCam(); sel = []; renderAll(); });
      const rest = await p.overflow();
      await p.evaluate(() => { const T = Date.now(); for (const n of board.nodes) if (n.type !== 'group') n.contrib = [{ who: 'you', name: 'Mars', edits: 2, t: T - 6e5 }, { who: 'critic', edits: 1, t: T - 5e5 }, { who: 'muse', edits: 1, t: T - 4e5 }, { who: 'wright', edits: 1, t: T - 3e5 }, { who: 'scout', edits: 1, t: T - 2e5 }]; sel = board.nodes.map(n => n.id); renderAll(); });
      await p.waitForTimeout(700);
      const busy = await p.overflow();
      check('no card\'s bottom row runs past its edge (time and avatars stay inside)', !rest.length && !busy.length, JSON.stringify({ rest, busy }));
      // E4b. an adopted direction's bottom row: no page-type label, and the proof is a link that takes you there
      await p.evaluate(() => { cam = { s: 1, x: 0, y: 0 }; paintCam(); sel = []; renderAll(); });
      /* the link to its proof is part of the direction's expanded state */
      await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'direction' && board.adopted[n.idea] === n.id && outputsOf(n.id).some(o => o.type === 'proof')); if (n) { select([n.id]); setXp(n.id); } }); await p.waitForTimeout(450);
      const dir = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'direction' && board.adopted[n.idea] === n.id && outputsOf(n.id).some(o => o.type === 'proof')); return n && { id: n.id, foot: document.querySelector(`[data-id="${n.id}"] .foot`)?.innerText.replace(/\s+/g, ' ') || '' }; });
      check('an adopted direction says Adopted and links to its proof, with no page-type label', dir && /Adopted/.test(dir.foot) && /See proof/.test(dir.foot) && !/Explore Desk|Guided Tour|Slide Deck|Proof built/.test(dir.foot), JSON.stringify(dir));
      if (dir) { await p.frame(dir.id); /* a crew draft's bar can float over the card's bottom row once the card grows (decision line, flag); press the link itself */ await p.locator(`[data-id="${dir.id}"] .foot-link`).dispatchEvent('click'); await p.waitForTimeout(800); }
      const went = await p.evaluate(() => sel.length === 1 && byId(sel[0])?.type === 'proof');
      check('"Proof →" selects the proof and flies to it', went);
      check('E no page errors', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    // E5. Chinese
    {
      const p = await open(browser, base, { zh: true, dark: true });
      const idea = await p.evaluate(() => board.nodes.find(n => n.type === 'idea').id);
      await p.frame(idea); await p.hover(`[data-id="${idea}"] .ev-line`);
      const ip = await p.pop();
      check('Chinese: 只有转述, one sentence, 查看 / 评估', ip && ip.head === '只有转述' && /^还没有人亲眼看到过；2 个来源中有 1 个是别人的转述。$/.test(ip.sent) && ip.acts[1] === 'rate:评估' && ip.acts[0] === 'show:查看', JSON.stringify(ip));
      check('E5 no page errors', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) { check('test run', false, String(e.stack || e)); }
  await browser.close(); srv.close();
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
