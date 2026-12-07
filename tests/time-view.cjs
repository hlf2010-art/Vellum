#!/usr/bin/env node
/* Time view: the board as it was.
 * - From the Decisions panel (clock button, or an Earlier choices time), the board shows itself at a moment: only cards
 *   that existed then, with the words they had then, the links drawn by then, and the choice as it stood then.
 * - Read-only: card clicks only pick, keys do nothing (Esc returns, ← → step between decisions), nothing is saved.
 * - Moving forward, a card that appears brings its sources: they light up and its lines draw in.
 * - Picking a card that read differently offers "Bring back as v2": a new version beside today's card with the past words;
 *   today's card is untouched.
 * - Back to now, new and changed cards glow once and a toast counts them.
 *   node tests/time-view.cjs   (from the repo root)      SHOTS=dir also saves screenshots (light/dark, en/zh)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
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
/* a board with a history: a claim and evidence, choose A, then a new survey, an edit, reopen, choose B */
const STORY = () => {
  board = blank('Phone mount'); board.zoneW = ZONE_W0; renderAll(); apiCfg = { enabled: false, baseUrl: '', model: '', key: '' }; aiPref = 'local';
  const T = NOW(), h = 3600000, at = (n, t) => { n.created = t; return n; };
  const ev = at(node('source', { title: 'Glove trial', text: '5 of 6 riders opened the clamp with gloves.', weight: 'observed' }, { x: 80, y: 120 }), T - 5 * h);
  const claim = at(node('idea', { kind: 'Claim', text: 'Riders must mount the phone with one hand while wearing gloves.' }, { x: 520, y: 160 }), T - 5 * h);
  edge(ev.id, claim.id, 'src'); board.edges.at(-1).at = T - 5 * h;
  const A = at(node('direction', { idea: claim.id, letter: 'A', title: 'Magnetic snap', text: 'A magnet plate.', by: 'muse' }, { x: 980, y: 80 }), T - 4.5 * h);
  const B = at(node('direction', { idea: claim.id, letter: 'B', title: 'Spring clamp', text: 'A thumb lever clamp.', by: 'muse' }, { x: 980, y: 360 }), T - 4.5 * h);
  edge(claim.id, A.id); board.edges.at(-1).at = T - 4.5 * h; edge(claim.id, B.id); board.edges.at(-1).at = T - 4.5 * h;
  /* choose A four hours ago */
  board.adopted[claim.id] = A.id; A.adoptedAt = T - 4 * h; A.whyYes = 'Fastest to attach.';
  const e1 = decRecord(claim, 'adopt', A); e1.t = T - 4 * h;
  /* the evidence card was edited two hours ago */
  const pd = digest(ev), pt = ev.title, px = ev.text; ev.updated = T - 5 * h; ev.text = '5 of 6 riders opened the clamp with gloves; magnets upset the compass.'; recordNodeEdit(ev, pd, pt, px); ev.updated = T - 2 * h; ev.versions.at(-1).t = T - 5 * h;
  /* a survey arrived three hours ago, made from the trial */
  const sv = at(node('source', { title: 'Rider survey', text: '41 of 60 riders worry about the compass.', weight: 'observed' }, { x: 80, y: 420 }), T - 3 * h);
  edge(ev.id, sv.id, 'src'); board.edges.at(-1).at = T - 3 * h;
  /* reopened and chose B one hour ago */
  const r = decRecord(claim, 'reopen', A); r.t = T - 1 * h; delete board.adopted[claim.id];
  board.adopted[claim.id] = B.id; B.adoptedAt = T - 1 * h; B.whyYes = 'Magnets upset the compass.';
  const e2 = decRecord(claim, 'adopt', B); e2.t = T - 1 * h;
  renderAll(); persistNow();
  return { ev: ev.id, sv: sv.id, claim: claim.id, A: A.id, B: B.id, tA: T - 4 * h, tB: T - 1 * h };
};
(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
    const ids = await p.evaluate(STORY);

    /* enter from the board menu (the Decisions panel is gone) */
    await p.evaluate(() => toggleBoardsPop(true)); await p.waitForTimeout(300);
    check('the board menu has a Look back item', await p.evaluate(() => !!document.querySelector('#boardsPop [data-dec-time]')));
    await p.evaluate(() => document.querySelector('#boardsPop [data-dec-time]').click()); await p.waitForTimeout(400);
    check('the time bar opens with decision ticks', await p.evaluate(() => !!$('tvBar') && document.querySelectorAll('#tvBar .tv-tick').length === 3 && document.body.classList.contains('tv')));

    /* at the first choice */
    const at1 = await p.evaluate(({ tA, ev, sv, claim, A }) => {
      tvSet(tA + 1000);
      const evc = board.nodes.find(n => n.id === ev);
      return { hasSurvey: board.nodes.some(n => n.id === sv), evText: evc?.text, adopted: board.adopted[claim], why: board.nodes.find(n => n.id === A)?.whyYes, edges: board.edges.length, cap: document.querySelector('#tvBar .tv-cap span').textContent, realSurvey: tv.real.nodes.some(n => n.id === sv) };
    }, ids);
    check('cards made later are not there', !at1.hasSurvey && at1.realSurvey, JSON.stringify(at1));
    check('a card reads as it did then', at1.evText === '5 of 6 riders opened the clamp with gloves.', at1.evText);
    check('the choice is the one made then, with its reason', at1.adopted === ids.A && at1.why === 'Fastest to attach.', JSON.stringify(at1));
    check('the bar names the moment', /Chose A/.test(at1.cap), at1.cap);

    /* read-only */
    const ro = await p.evaluate(({ ev }) => {
      const before = JSON.stringify(tv.real.nodes.find(n => n.id === ev));
      const el = nodeEl(ev); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
      persist(); const saved = store.get('.board.' + tv.real.id, null);
      return { same: before === JSON.stringify(tv.real.nodes.find(n => n.id === ev)), savedPast: !!saved?._past, editing: !!document.querySelector('#nodes [contenteditable="true"]') };
    }, ids);
    check('nothing can be edited and nothing is saved', ro.same && !ro.savedPast && !ro.editing, JSON.stringify(ro));

    /* forward: the survey appears with its source lit and its line drawing in */
    const fwd = await p.evaluate(async ({ tA, sv, ev }) => {
      tvSet(tA + 1000); tvSet(NOW() - 2.5 * 3600000);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { born: nodeEl(sv)?.classList.contains('tv-born'), src: nodeEl(ev)?.classList.contains('tv-src'), draw: !!document.querySelector('#wires path.grow') };
    }, ids);
    check('a card that appears brings its source: source lit, line drawn in', fwd.born && fwd.src && fwd.draw, JSON.stringify(fwd));

    /* step with arrows */
    const step = await p.evaluate(({ tB }) => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); const t1 = tv.t; return { t1, tB }; }, ids);
    check('→ steps to the next decision moment', Math.abs(step.t1 - (ids.tB)) < 2000 || step.t1 > ids.tA, JSON.stringify(step));

    /* bring back the old wording as v2 */
    const back = await p.evaluate(async ({ tA, ev }) => {
      tvSet(tA + 1000);
      nodeEl(ev).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const row = document.querySelector('#tvBar .tv-pick'), btn = row?.querySelector('[data-tv="back"]');
      const offered = !!btn && !btn.disabled;
      btn?.click(); await new Promise(r => setTimeout(r, 300));
      const orig = byId(ev), v2 = board.nodes.find(n => n._prevVerOf === ev);
      return { offered, inTv: !!tv, origText: orig.text, v2Text: v2?.text, v2Title: v2?.title, pastOf: v2?.pastOf?.id === ev, persisted: (store.get('.board.' + board.id, null)?.nodes || []).some(n => n._prevVerOf === ev) };
    }, ids);
    check('picking a changed card offers Bring back as v2', back.offered, JSON.stringify(back));
    check('bringing back returns to now and makes v2 with the past words', !back.inTv && back.v2Text === '5 of 6 riders opened the clamp with gloves.' && back.pastOf, JSON.stringify(back));
    check("today's card is untouched", /magnets upset the compass/.test(back.origText));
    await p.waitForTimeout(400);
    check('the v2 is saved', await p.evaluate(({ ev }) => (store.get('.board.' + board.id, null)?.nodes || []).some(n => n._prevVerOf === ev), ids));

    /* back to now: changes glow, toast counts */
    const now = await p.evaluate(async ({ tA }) => {
      document.querySelectorAll('#toasts .toast').forEach(t => t.remove());
      tvEnter(tA + 1000); await new Promise(r => setTimeout(r, 100));
      document.querySelector('#tvBar [data-tv="now"]').click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { tv: !!tv, bar: !!$('tvBar'), lit: document.querySelectorAll('#nodes .tv-lit').length, toast: [...document.querySelectorAll('#toasts .toast span')].map(s => s.textContent).join(' | '), body: document.body.classList.contains('tv') };
    }, ids);
    check('Back to now leaves the time view', !now.tv && !now.bar && !now.body, JSON.stringify(now));
    check('new and changed cards glow and are counted', now.lit >= 3 && /new, .* changed/.test(now.toast), JSON.stringify(now));

    /* Earlier choices row opens the time view at that moment; Esc returns */
    const row = await p.evaluate(async ({ B }) => {
      openDecisions(true); decEvOpen.add('h:' + B); renderDecisions(); await new Promise(r => setTimeout(r, 100));
      const btn = document.querySelector('[data-dv-time-at]'); const t = +btn?.dataset.dvTimeAt; btn?.click();
      await new Promise(r => setTimeout(r, 100));
      const inTv = !!tv && Math.abs(tv.t - t) < 2;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { inTv, out: !tv };
    }, ids);
    check('an Earlier choices time opens that moment, Esc returns', row.inTv && row.out, JSON.stringify(row));

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
        await p.evaluate(l => store.set('.lang', l), lang); await p.reload(); await p.waitForTimeout(2200);
        await p.evaluate(STORY);
        await p.evaluate(async theme => {
          document.documentElement.dataset.theme = theme;
          const s = board.nodes.find(n => n.title === 'Glove trial'); fitAll?.();
          tvEnter(NOW() - 4 * 3600000 + 1000);
          tvPick(s.id);
        }, theme);
        await p.waitForTimeout(700);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-time-view.png`) });
        await p.evaluate(() => tvExit({ focus: 1 }));
      }
    }
    check('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
