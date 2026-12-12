#!/usr/bin/env node
/* The product's working name (Sympo) is set in two places that must agree: APP_NAME in Vellum-Lumen.html (what the
 * page says) and APP_NAME in studio/macos-app/build_vellum_app.sh (Finder, Dock, menu bar, window, via Info.plist).
 * "Vellum" stays in code, storage keys, file formats and the bundle id, so boards and settings carry over a rename.
 *
 *   node tests/app-name.cjs            (from the repo root; SHOTS=dir saves screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS;
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

(async () => {
  // N1-N4: the sources agree and the Mac bundle gets no stray "Vellum"
  const html = fs.readFileSync(FILE, 'utf8');
  const sh = fs.readFileSync(path.join(ROOT, 'studio/macos-app/build_vellum_app.sh'), 'utf8');
  const plist = fs.readFileSync(path.join(ROOT, 'studio/macos-app/Info.plist'), 'utf8');
  const swift = fs.readFileSync(path.join(ROOT, 'studio/macos-app/VellumApp.swift'), 'utf8');
  const pageName = (html.match(/const APP_NAME="([^"]+)"/) || [])[1];
  const macName = (sh.match(/APP_NAME="\$\{APP_NAME:-([^}]+)\}"/) || [])[1];
  check('N1 the page and the Mac build use the same name', pageName && pageName === macName, `${pageName} vs ${macName}`);
  const built = plist.replace(/__APP_NAME__/g, macName || '?');
  const shown = ['CFBundleName', 'CFBundleDisplayName', 'CFBundleExecutable'].map(k => (built.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`)) || [])[1]);
  check('N2 Info.plist names the app from APP_NAME', shown.every(v => v === macName), shown.join(', '));
  check('N3 the bundle id stays ai.vellum.lumen (same boards, settings, mic permission)', /<key>CFBundleIdentifier<\/key>\s*<string>ai\.vellum\.lumen<\/string>/.test(plist));
  const strayPlist = (built.match(/<string>[^<]*Vellum[^<]*<\/string>/g) || []);
  const straySwift = (swift.match(/"[^"\n]*\bVellum\b[^"\n]*"/g) || []).filter(s => !/Vellum-Lumen|VellumMainWindow/.test(s));
  check('N4 no "Vellum" left in what macOS shows', !strayPlist.length && !straySwift.length, [...strayPlist, ...straySwift].join(' | '));
  // W1-W3: the Windows app (Tauri) shows the same name and keeps the identifier, so WebView2's boards carry over
  const tauri = JSON.parse(fs.readFileSync(path.join(ROOT, 'studio/windows-app/src-tauri/tauri.conf.json'), 'utf8'));
  check('W1 the Windows installer, program and publisher use APP_NAME', [tauri.productName, tauri.mainBinaryName, tauri.bundle?.publisher].every(v => v === pageName), [tauri.productName, tauri.mainBinaryName, tauri.bundle?.publisher].join(', '));
  check('W2 the Windows identifier stays ai.vellum.lumen (same WebView2 storage, same boards)', tauri.identifier === 'ai.vellum.lumen', tauri.identifier);
  const rs = fs.readFileSync(path.join(ROOT, 'studio/windows-app/src-tauri/src/main.rs'), 'utf8');
  const splash = fs.readFileSync(path.join(ROOT, 'studio/windows-app/splash/index.html'), 'utf8');
  const strayRs = (rs.match(/^(?!\s*\/\/).*"[^"\n]*\bVellum\b[^"\n]*"/gm) || []).map(l => (l.match(/"[^"\n]*\bVellum\b[^"\n]*"/) || [''])[0]).filter(s => !/^"Vellum"$|Vellum-Lumen|\\Vellum\\/.test(s));
  const straySplash = (splash.replace(/<!--[^]*?-->/g, '').replace(/\\Vellum\\/g, '').match(/[^\n]*\bVellum\b[^\n]*/g) || []);
  check('W3 no "Vellum" left in what Windows shows (window title, splash, status lines)', !strayRs.length && !straySplash.length && /\.title\("([^"]+)"\)/.exec(rs)?.[1] === pageName, [...strayRs, ...straySplash].join(' | '));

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
  const dialogTitle = p => p.evaluate(() => (document.querySelector('dialog[open] .d-head h2')?.textContent || '').trim());
  try {
    for (const [locale, lang, welcome, footer, backup] of [
      ['en-US', 'en', `Welcome to ${pageName}`, `exported from ${pageName}`, `Open the ${pageName} app`],
      ['zh-CN', 'zh', `欢迎使用 ${pageName}`, `由 ${pageName} 导出`, `打开 ${pageName} 应用`],
    ]) {
      const { ctx, p } = await open(locale, '?welcome=1');
      check(`N5 ${lang}: the welcome says ${welcome}`, (await dialogTitle(p)) === welcome, JSON.stringify(await dialogTitle(p)));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `welcome-${lang}.png`) }); }
      const r = await p.evaluate(() => {
        document.querySelector('dialog[open]')?.close();
        const was = backupState.ok; backupState.ok = false; const backup = backupLine(); backupState.ok = was;
        let page = ''; try { page = decisionPageHTML(); } catch (e) { page = 'threw: ' + e; }
        return { title: document.title, isl: islWho({ agent: 'nobody' }), backup, footer: (page.match(/<footer>[^]*?<\/footer>/) || [page.slice(0, 80)])[0] };
      });
      check(`N6 ${lang}: the tab and the island say ${pageName}, never Vellum`, r.title.includes(pageName) && !/Vellum/.test(r.title) && r.isl === pageName, JSON.stringify(r));
      check(`N7 ${lang}: backup and the read-only page name ${pageName}`, r.backup.includes(backup) && r.footer.includes(footer), JSON.stringify(r));
      await ctx.close();
    }
    // N8: Chinese copy spaces a Latin name and doesn't space a Chinese one (the demo's 思波)
    const { ctx, p } = await open('zh-CN');
    const zh = await p.evaluate(() => { const a = [`欢迎使用${zhBrand()}`.trim(), `${zhBrand()}怎么用`.trim(), `退出${zhBrand()}再重新打开`]; window.VELLUM_DEMO = { brand: 'Sympo', brandZh: '思波' }; const b = [`欢迎使用${zhBrand()}`.trim(), `${zhBrand()}怎么用`.trim()]; delete window.VELLUM_DEMO; return { a, b }; });
    check('N8 zh: a Latin name gets spaces, a Chinese one none', zh.a.join('|') === `欢迎使用 ${pageName}|${pageName} 怎么用|退出 ${pageName} 再重新打开` && zh.b.join('|') === '欢迎使用思波|思波怎么用', JSON.stringify(zh));
    await ctx.close();
    check('N9 no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  } catch (e) { check('ran without throwing', false, String(e)); }
  await browser.close(); srv.close();
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
