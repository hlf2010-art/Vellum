#!/usr/bin/env node
/* Relation strength: how tight a tie is lives on the relation, never in how near two cards sit (relations-contract.md).
 * Nearness only drives the feel (the card leans toward the seam); a new snap held still, or any snapped card pressed
 * into its neighbour, makes the tie strong; strong ties hold harder and keep their weight as a line.
 *
 *   node tests/relation-strength.cjs            (from the repo root)
 *   SHOTS=dir node tests/relation-strength.cjs  (also saves light/dark, en/zh screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

async function open(browser, base, { theme = 'light', lang = 'en', reduced = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, reducedMotion: reduced ? 'reduce' : 'no-preference', deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.route(/wikipedia\.org/, r => r.abort());
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  await p.click('#projectBtn'); await p.waitForTimeout(300); await p.getByText('New board', { exact: true }).click(); await p.click('[data-tpl="blank"]'); await p.click('[data-tpl-go]'); await p.waitForTimeout(700);
  if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(2200); }
  p.cards = specs => p.evaluate(specs => {
    const ids = specs.map(([type, f, x, y]) => { const n = node(type, f, { x, y }); n.status = 'ink'; return n.id; });
    cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); finishZoneGlide(); return ids;
  }, specs);
  p.box = id => p.evaluate(id => { const r = nodeEl(id).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, id);
  p.edges = () => p.evaluate(() => board.edges.filter(e => e.rel).map(e => ({ id: e.id, a: e.a, b: e.b, rel: e.rel, strength: e.strength || '', bonded: isBonded(e) })));
  /* press on the card's header and glide so its top-left reaches (tx, ty), like a hand would */
  p.drag = async (id, tx, ty, { steps = 18, hold = 0, release = true } = {}) => {
    const b = await p.box(id), gx = 24, gy = 14;
    await p.mouse.move(b.x + gx, b.y + gy); await p.mouse.down();
    for (let i = 1; i <= steps; i++) { await p.mouse.move(b.x + gx + (tx - b.x) * i / steps, b.y + gy + (ty - b.y) * i / steps); await p.waitForTimeout(12); }
    if (hold) await p.waitForTimeout(hold);
    if (release) { await p.mouse.up(); await p.waitForTimeout(450); }
  };
  return p;
}

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    // S1. the field: the card leans toward the seam as it comes in, and nothing is stored
    {
      const p = await open(browser, base);
      const [a, b] = await p.cards([['note', { text: 'Users abandon setup at step 3' }, 200, 200], ['image', { title: 'Setup screen photo' }, 760, 220]]);
      const A = await p.box(a), B = await p.box(b), spotX = B.x - A.w - 12;
      await p.drag(a, spotX - 56, A.y + 20, { release: false, hold: 60 });
      const far = await p.evaluate(id => getComputedStyle(nodeEl(id)).translate, a);
      await p.mouse.move(spotX - 30 + 24, A.y + 20 + 14); await p.waitForTimeout(60);
      const near = await p.evaluate(([a, b]) => ({ tr: nodeEl(a).style.translate, x: byId(a).x, guide: document.querySelector('#relLayer .snap-guide')?.className || '', t: +getComputedStyle(document.querySelector('#relLayer .snap-guide')).getPropertyValue('--t'), target: nodeEl(b).classList.contains('snap-target'), edges: board.edges.length }), [a, b]);
      const lean = parseFloat(near.tr) || 0, rawX = Math.round(spotX - 30 - 0 /* camera at 0, s 1 */);
      check('inside the field the card leans toward the seam (a translate, more as it closes in)', lean > 2 && lean < 12 && (far === 'none' || parseFloat(far) < lean), JSON.stringify({ far, near }));
      check('the lean is feel only: the card\'s stored position is where the hand put it', Math.abs(near.x - rawX) <= 1, JSON.stringify({ x: near.x, rawX }));
      check('a faint seam previews in the field, the neighbour is not lit yet, and nothing is linked', /near/.test(near.guide) && near.t > 0 && near.t < 1 && !near.target && near.edges === 0, JSON.stringify(near));
      await p.mouse.up(); await p.waitForTimeout(450);
      const after = await p.evaluate(id => ({ tr: nodeEl(id).style.translate, x: byId(id).x, edges: board.edges.length, guide: document.querySelector('#relLayer .snap-guide')?.classList.contains('on') }), a);
      check('let go in the field: no relation, the lean springs back, the card stays where it was put', after.edges === 0 && !after.tr && Math.abs(after.x - rawX) <= 1 && !after.guide, JSON.stringify(after));
      check('no page errors (S1)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }

    // S2-S4. a quick snap is a normal tie; held still it turns strong; 5 toggles it; Undo
    {
      const p = await open(browser, base);
      const [a, b, c, d] = await p.cards([['note', { text: 'Quick snap' }, 200, 160], ['note', { text: 'Neighbour one' }, 760, 160], ['note', { text: 'Held snap' }, 200, 520], ['note', { text: 'Neighbour two' }, 760, 520]]);
      let A = await p.box(a), B = await p.box(b);
      await p.drag(a, B.x - A.w - 12 - 6, A.y + 4);
      let es = await p.edges();
      check('a quick snap makes a normal tie (no strength stored)', es.length === 1 && es[0].strength === '' && es[0].bonded, JSON.stringify(es));
      await p.keyboard.press('Escape');
      const C = await p.box(c), D = await p.box(d);
      await p.drag(c, D.x - C.w - 12 - 6, C.y + 4, { release: false, hold: 300 });
      const mid = await p.evaluate(() => document.querySelector('#relLayer .snap-guide').className);
      await p.waitForTimeout(600);
      const full = await p.evaluate(() => ({ cls: document.querySelector('#relLayer .snap-guide').className, label: getComputedStyle(document.querySelector('#relLayer .snap-guide b')).opacity, text: document.querySelector('#relLayer .snap-guide b').textContent }));
      check('held still in the catch, the ghost clasp charges', /charging/.test(mid) && !/strong/.test(mid), mid);
      check('after about 0.65s it turns strong and says so', /strong/.test(full.cls) && full.text === 'Strong', JSON.stringify(full));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'light-en-1-held-strong.png'), clip: { x: C.x - 40, y: C.y - 80, width: D.x + D.w - C.x + 80, height: C.h + 160 } });
      await p.mouse.up(); await p.waitForTimeout(450);
      es = await p.edges();
      const held = es.find(e => (e.a === c && e.b === d) || (e.a === d && e.b === c));
      const look = await p.evaluate(id => ({ clasp: document.querySelector(`#relLayer .clasp[data-clasp="${id}"]`)?.className || '', tie: document.querySelector('#relPick .rp-tie')?.getAttribute('aria-pressed'), log: board.log.slice(-1)[0]?.html || board.log.slice(-1)[0]?.text || '' }), held && held.id);
      check('let go: the relation is stored as strong, its type still "related"', held && held.strength === 'strong' && held.rel === 'related', JSON.stringify(es));
      check('a strong clasp shows two bars, and the picker shows Strong on', /tie-strong/.test(look.clasp) && look.tie === 'true', JSON.stringify(look));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'light-en-2-strong-clasp-picker.png'), clip: { x: C.x - 40, y: C.y - 110, width: D.x + D.w - C.x + 80, height: C.h + 170 } });
      await p.keyboard.press('2'); await p.waitForTimeout(200);
      es = await p.edges();
      check('strength and type are separate: picking Supports keeps it strong', es.find(e => e.id === held.id).rel === 'supports' && es.find(e => e.id === held.id).strength === 'strong', JSON.stringify(es));
      await p.keyboard.press('5'); await p.waitForTimeout(200);
      es = await p.edges();
      check('5 in the picker turns it back to a normal tie', es.find(e => e.id === held.id).strength === '', JSON.stringify(es));
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      await p.keyboard.press('Meta+z'); await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
      es = await p.edges();
      check('Undo brings the strong tie back', es.find(e => e.id === held.id)?.strength === 'strong', JSON.stringify(es));
      const logs = await p.evaluate(() => board.log.map(l => (l.html || l.text || l.msg || '')).join(' | '));
      check('the Activity log says when a tie was made strong or normal', /strong tie/i.test(logs) && /normal tie/i.test(logs), logs.slice(-400));
      check('no page errors (S2-S4)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }

    // S5. tidying never tightens by waiting; pressing a snapped card into its neighbour does
    {
      const p = await open(browser, base);
      const [a, b] = await p.cards([['note', { text: 'Claim' }, 200, 200], ['note', { text: 'Evidence' }, 760, 200]]);
      let A = await p.box(a), B = await p.box(b);
      await p.drag(b, A.x + A.w + 12 + 6, A.y + 4); await p.keyboard.press('Escape');
      let es = await p.edges();
      B = await p.box(b);
      // a planet (b) nudged along the seam and held still for a second: stays normal
      await p.drag(b, B.x + 4, B.y + 20, { hold: 1000 });
      es = await p.edges();
      check('a snapped card held still while tidying stays a normal tie', es.length === 1 && es[0].strength === '' && es[0].bonded, JSON.stringify(es));
      await p.keyboard.press('Escape');
      B = await p.box(b);
      await p.drag(b, B.x - 30, B.y, { hold: 80 });
      es = await p.edges();
      const geo = await p.evaluate(([a, b]) => byId(b).x - (byId(a).x + nodeW(byId(a))), [a, b]);
      check('pressing it into its neighbour makes the tie strong, and it settles back on the 12px seam', es.length === 1 && es[0].strength === 'strong' && geo === 12, JSON.stringify({ es, geo }));
      await p.keyboard.press('Escape');
      // a strong tie holds harder: a 46px pull (past the normal 34px) springs back
      B = await p.box(b);
      await p.drag(b, B.x + 46, B.y, { hold: 40 });
      es = await p.edges();
      check('a strong tie holds harder: a 46px pull springs back to the seam', es[0].bonded, JSON.stringify(es));
      // pulled well away: the relation stays, drawn as a thick line
      B = await p.box(b);
      await p.drag(b, B.x + 260, B.y + 80);
      es = await p.edges();
      const line = await p.evaluate(() => { const s = document.querySelector('#wires path.w.rel.tie-strong'); return s && parseFloat(getComputedStyle(s).strokeWidth); });
      check('pulled apart, the strong tie stays and keeps its weight as a thick line', es.length === 1 && !es[0].bonded && es[0].strength === 'strong' && line > 3, JSON.stringify({ es, line }));
      const ctx = await p.evaluate(([a, b]) => ctxRelText(ctxHumanRel(a, b)), [a, b]);
      check('the crew reads the strength as you stated it', /strong tie/.test(ctx), ctx);
      if (SHOTS) {
        await p.evaluate(id => { selectEdge(id); renderAll(); }, es[0].id); await p.waitForTimeout(400);
        await p.screenshot({ path: path.join(SHOTS, 'light-en-3-strong-line-popover.png') });
      }
      check('no page errors (S5)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }

    // S6. reduced motion: no lean, and the tie still turns strong when held
    {
      const p = await open(browser, base, { reduced: true });
      const [a, b] = await p.cards([['note', { text: 'One' }, 200, 200], ['note', { text: 'Two' }, 760, 200]]);
      await p.waitForTimeout(1200); // the camera settles without a glide; measure after it has
      const A = await p.box(a), B = await p.box(b);
      await p.drag(a, B.x - A.w - 12 - 30, A.y, { release: false, hold: 60 });
      const tr = await p.evaluate(id => nodeEl(id).style.translate, a);
      check('with reduced motion the card does not lean', !tr, tr);
      await p.mouse.move(B.x - A.w - 12 + 24 - 4, A.y + 14); await p.waitForTimeout(900);
      await p.mouse.up(); await p.waitForTimeout(300);
      const es = await p.edges();
      check('with reduced motion holding still still makes it strong', es.length === 1 && es[0].strength === 'strong', JSON.stringify(es));
      check('no page errors (S6)', p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }

    // S7. light and dark, English and Chinese: the charge, the strong clasp and picker, the thick line and popover
    if (SHOTS) for (const [theme, lang] of [['dark', 'en'], ['light', 'zh'], ['dark', 'zh']]) {
      const p = await open(browser, base, { theme, lang });
      const tag = `${theme}-${lang}`;
      const zh = lang === 'zh';
      const [c, d, e2, f] = await p.cards([['note', { text: zh ? '用户在第 3 步放弃设置' : 'Users abandon setup at step 3' }, 200, 200], ['note', { text: zh ? '访谈：设置太长' : 'Interview: setup is too long' }, 760, 200], ['note', { text: zh ? '日志：第 3 步流失 41%' : 'Logs: 41% drop at step 3' }, 200, 560], ['note', { text: zh ? '简化设置' : 'Simplify setup' }, 900, 640]]);
      const C = await p.box(c), D = await p.box(d);
      await p.drag(c, D.x - C.w - 12 - 6, C.y + 4, { release: false, hold: 900 });
      await p.screenshot({ path: path.join(SHOTS, `${tag}-1-held-strong.png`), clip: { x: C.x - 40, y: C.y - 80, width: D.x + D.w - C.x + 80, height: C.h + 160 } });
      await p.mouse.up(); await p.waitForTimeout(450);
      await p.screenshot({ path: path.join(SHOTS, `${tag}-2-strong-clasp-picker.png`), clip: { x: C.x - 40, y: C.y - 110, width: D.x + D.w - C.x + 80, height: C.h + 170 } });
      const label = await p.evaluate(() => document.querySelector('#relPick .rp-tie')?.textContent);
      check(`${tag}: the strength toggle is labelled in the board's language`, label === (zh ? '紧密' : 'Strong'), label);
      await p.keyboard.press('Escape');
      await p.evaluate(([a, b, x, y]) => { const r1 = makeRelation(a, b, { via: 'wire' }).e; r1.strength = 'strong'; makeRelation(x, y, { via: 'wire' }); selectEdge(r1.id); renderAll(); }, [e2, f, c, f]);
      await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(SHOTS, `${tag}-3-strong-line-popover.png`) });
      const pop = await p.evaluate(() => { const r = $('wirePop').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
      check(`${tag}: the relation popover fits on screen`, pop.l >= 0 && pop.r <= pop.w, JSON.stringify(pop));
      check(`no page errors (${tag})`, p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) { console.error(e); failures++; }
  finally { await browser.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(`\n${results.filter(r => r.startsWith('PASS')).length} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
