#!/usr/bin/env node
/* A sticky that holds a lot of words becomes a long note in place: the same card (same id, colour and place) gets
 * wider, its type a step smaller with more leading. It happens while you type or dictate, with no prompt, and narrows
 * back when the words get short (with a gap between the two thresholds, so it never flickers). The strip has a switch
 * to choose by hand; choosing what the words would choose anyway returns it to automatic. A width you dragged is kept.
 *   node tests/long-note.cjs              (from the repo root)
 *   SHOTS=dir node tests/long-note.cjs    (also saves light/dark, en/zh screenshots) */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const TEXT = {
  en: { short: 'Start with solo founders.', long: ' I think we should start with solo founders, not agencies, because agencies want team features we do not have yet. We talked to twenty people last week and eleven of them said they would pay for the hosted crew. What I still do not know is whether the free plan is too generous. Thirty asks a month, then see.' },
  zh: { short: '先做海外市场。', long: '我觉得我们应该先做海外市场，国内用户付费意愿确实比较低。上个月我们问了三十个用户，其中有八个愿意付钱，这个比例其实还可以。但是定价到底多少合适？我原来想定十块，不对，应该是十二块一个月，因为重度用户的成本会比较高。不过这样的话，国内用户可能就没了，这个我们得想清楚。' },
};

(async () => {
  const srv = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); } else { r.writeHead(404); r.end(); } });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  const open = async ({ theme = 'light', lang = 'en', calm = false } = {}) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 820 }, colorScheme: theme, reducedMotion: calm ? 'reduce' : 'no-preference', deviceScaleFactor: SHOTS ? 2 : 1 });
    await c.route('http://127.0.0.1:59631/**', r => r.abort());
    const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(1500);
    if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(1500); }
    await p.click('#projectBtn'); await p.waitForTimeout(250); await p.click('#boardsPop [data-new]'); await p.waitForTimeout(700);
    return p;
  };
  const card = (p, id) => p.evaluate(id => { const e = nodeEl(id), h = e.querySelector('h4'), cs = getComputedStyle(h);
    return { w: e.offsetWidth, x: byId(id).x, long: e.classList.contains('long'), morph: e.classList.contains('note-morph'), fs: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize), n: board.nodes.length, id: board.nodes[0]?.id, tone: e.dataset.tone || '' }; }, id);
  const shot = async (p, id, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name + '.png'), clip: await p.evaluate(id => { const r = nodeEl(id).getBoundingClientRect(); return { x: r.x - 30, y: r.y - 64, width: Math.max(r.width, 420) + 60, height: r.height + 110 }; }, id) }); };
  try {
    for (const [theme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'zh'], ['dark', 'zh']]) {
      const tag = `${theme} ${lang}`, T = TEXT[lang], p = await open({ theme, lang });
      /* the blank board's first card, before it is one, does the same, and never hides words (Mars's Mac, 2026-12-06) */
      await p.click('#blankWrite'); await p.keyboard.type(T.short);
      const bw0 = await p.evaluate(() => ({ long: $('blankWrite').classList.contains('long'), w: $('blankWrite').offsetWidth }));
      await p.evaluate(t => { const ta = $('blankWrite'); ta.value += t.repeat(3); ta.dispatchEvent(new Event('input', { bubbles: true })); }, T.long); await p.waitForTimeout(500);
      const bw1 = await p.evaluate(() => { const ta = $('blankWrite'), cs = getComputedStyle(ta); return { long: ta.classList.contains('long'), w: ta.offsetWidth, fs: parseFloat(cs.fontSize), hidden: ta.scrollHeight > ta.clientHeight + 2 && cs.overflowY === 'hidden', scrolls: cs.overflowY }; });
      check(`[${tag}] the first card widens into a long note too, and words past its height scroll instead of being cut off`, !bw0.long && bw0.w === 240 && bw1.long && bw1.w === 360 && bw1.fs === 15 && !bw1.hidden, JSON.stringify({ bw0, bw1 }));
      await p.evaluate(t => { const ta = $('blankWrite'); ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); }, T.short); await p.waitForTimeout(500);
      const bw2 = await p.evaluate(() => ({ long: $('blankWrite').classList.contains('long'), w: $('blankWrite').offsetWidth }));
      check(`[${tag}] and back to a sticky when short`, !bw2.long && bw2.w === 240, JSON.stringify(bw2));
      await p.keyboard.press('Enter'); await p.waitForTimeout(500);
      const id = await p.evaluate(() => board.nodes[0].id);
      await p.evaluate(id => { byId(id).tone = 'sky'; renderAll(); }, id);
      const a = await card(p, id);
      check(`[${tag}] a short sticky stays a sticky`, !a.long && a.w === 240 && a.fs === 16, JSON.stringify(a));
      await p.evaluate(id => startEdit(id, 'text', { collapseEnd: true }), id); await p.waitForTimeout(300);
      await p.keyboard.type(T.long); await p.waitForTimeout(80);
      const mid = await card(p, id);
      await p.waitForTimeout(600);
      const b = await card(p, id);
      check(`[${tag}] while you write past the line it widens into a long note, smaller type and more leading, gliding there`,
        b.long && b.w === 360 && b.fs === 15 && b.lh > 1.6 && mid.morph && !b.morph, JSON.stringify({ mid, b }));
      check(`[${tag}] same card, same place, same colour; nothing new appears`, b.n === 1 && b.id === id && b.x === a.x && b.tone === 'sky', JSON.stringify(b));
      await shot(p, id, `${theme}-${lang}-1-long-editing`);
      /* a little shorter stays long (no flicker at the line); much shorter goes back */
      for (let i = 0; i < 12; i++) await p.keyboard.press('Backspace');
      await p.waitForTimeout(450);
      const c1 = await card(p, id);
      check(`[${tag}] deleting a few words doesn't flip it back`, c1.long, JSON.stringify(c1));
      await p.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a'); await p.keyboard.type(T.short); await p.waitForTimeout(500);
      const c2 = await card(p, id);
      check(`[${tag}] short again: back to a sticky`, !c2.long && c2.w === 240 && c2.fs === 16, JSON.stringify(c2));
      await p.keyboard.type(T.long); await p.waitForTimeout(450);
      await p.mouse.click(1150, 760); await p.waitForTimeout(500);
      const saved = await p.evaluate(id => ({ text: byId(id).text, form: byId(id).form || null, live: '_liveText' in byId(id) }), id);
      const d = await card(p, id);
      check(`[${tag}] after the edit it stays long, the words are saved, nothing is stored about the form`, d.long && saved.text.length > 100 && !saved.form && !saved.live, JSON.stringify({ d, saved }));
      await p.evaluate(id => select([id]), id); await p.waitForTimeout(400);
      const sw = await p.evaluate(() => { const b = document.querySelector('#strip [data-k="note-form"]'); return b ? { pressed: b.getAttribute('aria-pressed'), tip: b.dataset.tip } : null; });
      check(`[${tag}] the strip has a layout switch, pressed on a long note`, sw && sw.pressed === 'true' && /Sticky layout|便签排版/.test(sw.tip), JSON.stringify(sw));
      await shot(p, id, `${theme}-${lang}-2-long-selected`);
      await p.click('#strip [data-k="note-form"]'); await p.waitForTimeout(500);
      const e1 = await card(p, id), f1 = await p.evaluate(id => byId(id).form, id);
      check(`[${tag}] switching by hand makes it a sticky again and remembers that`, !e1.long && e1.w === 240 && f1 === 'short', JSON.stringify({ e1, f1 }));
      await p.evaluate(id => select([id]), id); await p.waitForTimeout(300);
      await p.click('#strip [data-k="note-form"]'); await p.waitForTimeout(500);
      const e2 = await card(p, id), f2 = await p.evaluate(id => byId(id).form ?? null, id);
      check(`[${tag}] switching back to what the words would choose returns to automatic`, e2.long && f2 === null, JSON.stringify({ e2, f2 }));
      await p.evaluate(() => undo()); await p.waitForTimeout(400);
      const u = await p.evaluate(id => ({ form: byId(id).form, long: nodeEl(id).classList.contains('long') }), id);
      check(`[${tag}] Undo takes the switch back`, u.form === 'short' && !u.long, JSON.stringify(u));
      /* a width you dragged is yours: only the type changes */
      await p.evaluate(id => { const n = byId(id); delete n.form; n.gw = 300; renderAll(); }, id); await p.waitForTimeout(300);
      const g = await card(p, id);
      check(`[${tag}] a dragged width is kept; the type still becomes the long note's`, g.w === 300 && g.long && g.fs === 15, JSON.stringify(g));
      const over = await p.evaluate(id => { const e = nodeEl(id), h = e.querySelector('h4'); const r = e.getBoundingClientRect(), hr = h.getBoundingClientRect(); return h.scrollWidth > h.clientWidth + 1 || hr.right > r.right - 12 || hr.bottom > r.bottom - 12; }, id);
      check(`[${tag}] nothing overflows`, !over);
      check(`[${tag}] no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    const p = await open({ calm: true });
    await p.click('#blankWrite'); await p.keyboard.type(TEXT.en.short); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    const id = await p.evaluate(() => board.nodes[0].id);
    await p.evaluate(id => startEdit(id, 'text', { collapseEnd: true }), id); await p.waitForTimeout(300);
    await p.keyboard.type(TEXT.en.long); await p.waitForTimeout(60);
    const r = await card(p, id);
    check('reduced motion: it changes at once, no glide', r.long && !r.morph && r.w === 360, JSON.stringify(r));
    await p.context().close();
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
})();
