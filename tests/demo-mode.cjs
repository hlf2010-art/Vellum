#!/usr/bin/env node
/* The in-browser demo (tools/demo/build.mjs → dist/demo), as a visitor gets it from a static host with the demo's headers:
 * - the build: no crew prompts, model calls or local endpoints in the page; fonts split out; the page stays small
 * - it opens on the demo board (the pricing story, same as the website and the app's sample), says it is a demo, and never asks for a local AI setup
 * - nothing leaves the browser: every request is to the page's own origin, nothing is kept in localStorage or IndexedDB,
 *   and a refresh starts over
 * - the moment the crew was recorded on: Add the bill → it counters the estimate, which hits the decision's reopen condition → the crew's re-check is replayed
 *   and labelled as a recording on the note and in the decision view → the choice stays the visitor's (Still holds works)
 * - things that need no model work for real: relations, the decision view, board checks
 * - Chinese: the board and the cue in Chinese, and the Chinese font loads only then
 *   node tests/demo-mode.cjs   (from the repo root; builds dist/demo first)  SHOTS=dir saves screenshots
 */
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'tools/demo/build.mjs')], { stdio: 'pipe' });
  const page = fs.readFileSync(path.join(ROOT, 'dist/demo/index.html'), 'utf8');
  /* the part of the app the first screen never runs ships as a script beside the page; the build checks read both */
  const rest = page.match(/s\.src="(assets\/[0-9a-f]{12}\.js)"/)?.[1];
  check('build: the first screen\'s code is in the page, the rest in one file loaded after it', !!rest && fs.existsSync(path.join(ROOT, 'dist/demo', rest)), String(rest));
  const html = page + (rest ? '\n' + fs.readFileSync(path.join(ROOT, 'dist/demo', rest), 'utf8') : '');
  /* the build */
  check('build: no crew prompts in the page', !/You are (Scout|Strategist|Wright|Critic|Lumen Copilot)/.test(html) && !/Right now you are re-checking/.test(html));
  check('build: no local AI or cloud endpoints', !/127\.0\.0\.1:596(31|39)/.test(html) && !/chat\/completions/.test(html));
  check('build: model calls are stubbed', /async function studioChat\([^)]*\)\{throw new Error\("demo"\)\}/.test(html) || !/studio\/generate/.test(html));
  check('build: no embedded fonts or sample media', !/data:font\/woff2;base64/.test(html) && !/data:video\/mp4;base64/.test(html));
  const gz = zlib.gzipSync(Buffer.from(html), { level: 9 }).length;
  /* the first screen waits only for the page; the rest loads after it. Budgets: page 400 kB, page + rest 720 kB gzipped
     (was 600 kB for both together until the 2026-12-03 integration of PRs 109-130 brought it to ~665 kB; 700 until the
     2026-12-10 creative-flow Craft pack (zoom, inertia, sound, Evidence Lens, Check-Back Date: code the demo runs) took it
     to ~701.5 kB after stubbing what the demo can't reach; see PR 194; 715 since the prompt library (2026-12-11, ~9 kB of code
     the demo's / menu runs; its 12 built-in prompts are left out of the demo); 720 with creative-flow's 2026-12-10/11
     walkthrough and Cloud API 503 fixes (Mars set 720 there) */
  const gzPage = zlib.gzipSync(Buffer.from(page), { level: 9 }).length;
  check('build: first-screen page under 400 kB gzipped', gzPage < 400e3, `${Math.round(gzPage / 1e3)} kB`);
  check('build: page and the rest under 720 kB gzipped', gz < 720e3, `${Math.round(gz / 1e3)} kB`);
  check('build: no comments or source maps', !/sourceMappingURL/.test(html) && !/\/\* ── /.test(html));

  const srv = await require(path.join(ROOT, 'tools/demo/serve.cjs')).start(0), base = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch();
  try {
    for (const [lang, theme] of [['en', 'light'], ['zh', 'dark']]) {
      const c = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
      const p = await c.newPage(); const errs = [], reqs = [];
      /* what the app itself paints first, to compare with the frame the page painted before the app's code arrived */
      await p.addInitScript(() => { if (window !== top) return; document.addEventListener('DOMContentLoaded', () => { const w = document.getElementById('world'); window.__boot = { t: w.style.transform, bays: [...document.getElementById('bays').children].map(e => e.outerHTML).join(''), title: document.getElementById('projectName').textContent }; }); });
      p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
      p.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) errs.push('csp: ' + m.text().slice(0, 140)); });
      p.on('request', r => { const u = r.url(); if (!/^(data|blob):/.test(u)) reqs.push(u); });
      await p.goto(`${base}?lang=${lang}`); await p.waitForTimeout(2600);
      const fr = await p.evaluate(() => { const f = window.vlFrame, b = window.__boot, m = /translate3d\(([-\d.]+)px, ([-\d.]+)px, 0px\) scale\(([-\d.]+)\)/.exec(b?.t || '');
        const F = JSON.parse(document.querySelector('script:not([src])')?.textContent.match(/var F=(\{.*?\}),q=/)?.[1] || 'null');
        return { painted: !!f, cam: !!(f && m && Math.abs(f.x - m[1]) < 0.01 && Math.abs(f.y - m[2]) < 0.01 && Math.abs(f.s - m[3]) < 1e-5), bays: !!F && b.bays === F[document.documentElement.lang.startsWith('zh') ? 'zh' : 'en'].bays, title: !!F && b.title === F[document.documentElement.lang.startsWith('zh') ? 'zh' : 'en'].title }; });
      check(`${lang}: the frame painted before the app's code (lanes, title, camera) is exactly what the app then draws`, fr.painted && fr.cam && fr.bays && fr.title, JSON.stringify(fr) + ' (stale? re-run tools/demo/first-frame.cjs)');
      const split = await p.evaluate(() => ({ early: window.__VLsync, loaded: window.__VLok }));
      check(`${lang}: the first screen never waits for the rest of the code, which arrives once the page is up`, split.early === 0 && split.loaded === 1, JSON.stringify(split));
      const T = (en, zh) => lang === 'zh' ? zh : en;
      const st = await p.evaluate(() => ({ demo: !!board.demo, id: board.id, title: board.title, ev: board.nodes.filter(n => isEvidenceCard(n)).length,
        decided: decisionsNow().length, chip: !!document.querySelector('#dmChip'), cue: document.querySelector('#dmCue')?.textContent || '', welcome: !!document.querySelector('.welcome:not([hidden])') }));
      check(`${lang}: opens on the demo board`, st.demo && st.id === 'demo' && st.decided === 1 && st.ev >= 3, JSON.stringify(st));
      check(`${lang}: the board is in ${lang}`, lang === 'zh' ? /收费/.test(st.title) : /How to charge/.test(st.title), st.title);
      check(`${lang}: says it is a demo, with one cue and no welcome`, st.chip && st.cue.includes(T('New evidence', '新证据')) && !st.welcome, JSON.stringify(st));
      /* no local AI setup */
      await p.click('#crew').catch(() => {}); await p.waitForTimeout(300);
      const pop = await p.evaluate(() => { const el = document.querySelector('#studioPop'); return el && !el.hidden ? el.textContent : ''; });
      if (pop) check(`${lang}: the crew menu says it is a recorded run, with no Local model or API setup`, pop.includes(T('Recorded run', '录制回放')) && !/Local model|Cloud API|本地模型|云端 API/.test(pop), pop.slice(0, 160));
      await p.keyboard.press('Escape'); await p.mouse.click(700, 600); await p.waitForTimeout(200);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-1-open.png`) });

      /* the recorded moment */
      await p.click('[data-dm="add"]'); await p.waitForTimeout(600);
      await p.waitForTimeout(1200);
      const added = await p.evaluate(() => { const n = board.nodes.find(x => x.demoNew), est = board.nodes.find(x => x.weight === 'estimated'), d = decisionsNow()[0].dir; const r = n && relBetween(n.id, est.id); return { n: !!n, rel: r?.rel, direct: !!(n && relBetween(n.id, d.id)), hit: !!signTrip(d), cue: document.querySelector('#dmCue')?.textContent || '' }; });
      check(`${lang}: Add brings in the bill, countering the estimate (not the decision itself)`, added.n && added.rel === 'conflicts' && !added.direct, JSON.stringify(added));
      check(`${lang}: the bill hits the reopen condition on the decision built on that estimate`, added.hit, JSON.stringify(added));
      check(`${lang}: the cue says the crew is re-checking a recording`, added.cue.includes(T('recorded run', '录制回放')), added.cue);
      let note = null;
      for (let i = 0; i < 60 && !note; i++) { await p.waitForTimeout(500); note = await p.evaluate(() => { const d = decisionsNow()[0].dir; return (board.pins[d.id] || []).find(x => x.check === 'revisit') || null; }); }
      check(`${lang}: the crew's re-check arrives as one note on the decision`, !!note && note.recheck?.model === 'replay', JSON.stringify(note)?.slice(0, 200));
      await p.waitForTimeout(900);
      const pinUI = await p.evaluate(() => document.querySelector('.adv-eng')?.textContent || '');
      check(`${lang}: the note is labelled as a recording`, pinUI.includes(T('recorded', '录制')), pinUI);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-2-recorded-note.png`) });
      await p.click('[data-dm="dec"]'); await p.waitForTimeout(900);
      const dv = await p.evaluate(() => ({ open: !document.querySelector('#decPanel')?.hidden, txt: document.querySelector('#decPanel')?.textContent || '', rc: document.querySelector('#decPanel .dv-rc')?.title || '' }));
      check(`${lang}: the decision view shows the recorded re-check and the new evidence`, dv.open && dv.rc.includes(T('Recorded run', '录制回放')) && dv.txt.includes(T('November invoice', '11 月账单')), JSON.stringify({ rc: dv.rc, txt: dv.txt.slice(0, 300) }));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-3-decision-view.png`) });
      await p.click('[data-dv-hold]'); await p.waitForTimeout(300);
      await p.click('[data-dv-hold-save]').catch(() => {}); await p.waitForTimeout(400);
      const held = await p.evaluate(() => ({ held: (decisionsNow()[0].dir.held?.t || 0) > NOW() - 60000, still: decisionsNow().length }));
      check(`${lang}: Still holds is the visitor's call and works without a model`, held.held && held.still === 1, JSON.stringify(held));

      /* relations work for real */
      const rel = await p.evaluate(() => { const a = board.nodes.find(n => n.type === 'source' && n.weight === 'observed'), d = board.nodes.find(n => n.type === 'direction' && n.letter === 'A'); const r = makeRelation(a.id, d.id, { rel: 'supports' }); renderAll(); return !!r.e && !!relBetween(a.id, d.id); });
      check(`${lang}: relations work`, rel);

      /* nothing leaves the browser, nothing is kept */
      const own = reqs.every(u => u.startsWith(base));
      check(`${lang}: every request goes to the page's own origin`, own, reqs.filter(u => !u.startsWith(base)).join(', '));
      check(`${lang}: the Chinese font loads only for Chinese, and only its interface slice`, lang === 'zh' ? reqs.some(u => /assets\/.*\.woff2/.test(u)) && reqs.filter(u => u.endsWith('.woff2')).length === 3 : reqs.filter(u => u.endsWith('.woff2')).length <= 2, reqs.filter(u => u.endsWith('.woff2')).length + ' fonts');
      const kept = await p.evaluate(async () => ({ ls: Object.keys(localStorage).filter(k => k.startsWith('vellum')), idb: (await indexedDB.databases?.() || []).map(d => d.name) }));
      check(`${lang}: nothing is kept in localStorage or IndexedDB`, !kept.ls.length && !kept.idb.includes('vellum'), JSON.stringify(kept));
      await p.reload(); await p.waitForTimeout(2200);
      const fresh = await p.evaluate(() => ({ n: board.nodes.some(x => x.demoNew), held: !/41/.test(decisionsNow()[0]?.dir.held?.why || ''), cue: document.querySelector('#dmCue')?.textContent || '' }));
      check(`${lang}: a refresh starts over`, !fresh.n && !fresh.held && fresh.cue.includes(T('New evidence', '新证据')), JSON.stringify(fresh));
      check(`${lang}: no page errors or blocked requests`, !errs.length, errs.join(' | '));
      await c.close();
    }
    /* phone: the board opens and the cue fits */
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base); await p.waitForTimeout(2600);
    const cue = await p.evaluate(() => { const r = document.querySelector('#dmCue').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
    check('phone: the cue fits the screen', cue.l >= 15 && cue.r <= cue.w - 15, JSON.stringify(cue));
    check('phone: no page errors', !errs.length, errs.join(' | '));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'phone-en-1-open.png') });
    await c.close();
    /* the main path on a big screen (Mars's review, 2026-12-02): all four lanes in view, nothing cut, nothing glued,
       the public name in the tab, a new board without the demo's cue, and Write a note that keeps the caret */
    for (const lang of ['en', 'zh']) {
      const c = await b.newContext({ viewport: { width: 1920, height: 1000 } });
      const p = await c.newPage();
      await p.goto(`${base}?lang=${lang}`); await p.waitForTimeout(3000);
      const v = await p.evaluate(() => {
        const heads = [...document.querySelectorAll('.bay-head')].map(h => h.getBoundingClientRect());
        return { inView: heads.length === 4 && heads.every(r => r.left >= 0 && r.right <= innerWidth), rules: new Set(heads.map(r => Math.round(r.bottom))).size,
          cut: [...document.querySelectorAll('.bay-head p')].filter(e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).length,
          glued: document.body.innerText.match(/\b(Test|验证标准)(?=[A-Z一-鿿])|No\. \d+(?:of|来自)/g) || [], title: document.title };
      });
      check(`${lang} 1920: all four lanes in view, rules in line, no lane title cut`, v.inView && v.rules === 1 && !v.cut, JSON.stringify(v));
      check(`${lang}: no words glued together (Test + text, No. 1 + of)`, !v.glued.length, v.glued.join(','));
      check(`${lang}: the tab says the public name, not Vellum`, /Sympo|思波/.test(v.title) && !/Vellum/.test(v.title), v.title);
      await p.evaluate(() => { const n = blank(''); board = n; renderAll(); });
      await p.waitForTimeout(300);
      const cue = await p.evaluate(() => { const el = document.querySelector('#dmCue'); return el && !el.hidden ? el.textContent : ''; });
      check(`${lang}: a new board does not carry the demo's cue`, !cue, cue);
      await p.click('[data-bay-go="note"]'); await p.waitForTimeout(120); await p.mouse.click(1200, 700); await p.waitForTimeout(250);
      await p.keyboard.type('kept'); await p.waitForTimeout(150);
      const kept = await p.evaluate(() => ({ inSticky: !!document.activeElement.closest?.('.card.note'), text: document.activeElement.innerText || '' }));
      check(`${lang}: Write a note keeps the caret through a quick second click`, kept.inSticky && /kept/.test(kept.text), JSON.stringify(kept));
      await c.close();
    }
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
