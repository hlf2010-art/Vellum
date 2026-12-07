#!/usr/bin/env node
/* First launch follows the system language: Chinese when the system's languages include any Chinese variant
 * (unless English comes first), English otherwise. The Mac app passes macOS's own first preferred language as
 * ?syslang= because WKWebView reports the bundle's language. A language picked in Settings is saved and wins.
 *
 *   node tests/system-lang.cjs            (from the repo root; SHOTS=dir saves screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS;
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port + '/Vellum-Lumen.html';
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  const errors = [];
  async function open(locale, query = '', init = null) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale });
    await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
    await ctx.route('http://127.0.0.1:59639/**', r => r.abort());
    await ctx.route(/wikipedia\.org/, r => r.abort());
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e).split('\n')[0]));
    await p.goto(base + query); await p.waitForTimeout(1800);
    return { ctx, p };
  }
  const state = p => p.evaluate(() => ({ ui: uiLang(), html: document.documentElement.lang, saved: localStorage.getItem('vellum-lumen.v1.lang') }));
  try {
    let { ctx, p } = await open('zh-CN');
    let s = await state(p);
    check('L1 a Chinese system opens in Chinese, nothing saved', s.ui === 'zh' && s.html === 'zh-CN' && s.saved === null, JSON.stringify(s));
    // L2: picking English in Settings is saved and survives a reload
    await p.evaluate(() => systemSettingsDialog()); await p.waitForTimeout(400);
    await p.click('[data-lang="en"]'); await p.waitForTimeout(400);
    await p.reload(); await p.waitForTimeout(1500);
    s = await state(p);
    check('L2 an English pick in Settings wins over a Chinese system', s.ui === 'en' && s.html === 'en' && s.saved === '"en"', JSON.stringify(s));
    await ctx.close();

    ({ ctx, p } = await open('en-US'));
    s = await state(p);
    check('L3 an English system opens in English', s.ui === 'en' && s.html === 'en' && s.saved === null, JSON.stringify(s));
    await ctx.close();

    ({ ctx, p } = await open('zh-TW'));
    check('L4 any Chinese variant counts (zh-TW)', (await state(p)).ui === 'zh');
    await ctx.close();

    ({ ctx, p } = await open('en-US', '?syslang=zh-Hans-CN'));
    check('L5 the Mac app\'s ?syslang=zh-Hans-CN beats WKWebView\'s English', (await state(p)).ui === 'zh');
    await ctx.close();

    ({ ctx, p } = await open('zh-CN', '?syslang=en-GB'));
    check('L6 ?syslang=en-GB gives English', (await state(p)).ui === 'en');
    await ctx.close();

    ({ ctx, p } = await open('en-US', '?syslang=zh-Hans-CN', () => { try { localStorage.setItem('vellum-lumen.v1.lang', '"en"'); } catch {} }));
    check('L7 a saved Settings choice beats ?syslang', (await state(p)).ui === 'en');
    await ctx.close();

    ({ ctx, p } = await open('fr-FR'));
    check('L8 other systems get English', (await state(p)).ui === 'en');
    await ctx.close();

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) for (const [loc, tag] of [['en-US', 'en'], ['zh-CN', 'zh']]) {
        ({ ctx, p } = await open(loc, '', `try{localStorage.setItem('vellum-lumen.v1.theme',${JSON.stringify(JSON.stringify(theme))})}catch{}`));
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${tag}-first-launch.png`) });
        await p.evaluate(() => systemSettingsDialog()); await p.waitForTimeout(500);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${tag}-settings.png`) });
        await ctx.close();
      }
    }
    check('L9 no page errors', !errors.length, errors.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : '\nall passed'); process.exit(failures ? 1 : 0);
})();
