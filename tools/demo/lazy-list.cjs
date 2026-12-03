#!/usr/bin/env node
/* Lists the app functions the demo's first screen never runs, for tools/demo/build.mjs to load after the page is up.
 *   node tools/demo/build.mjs && node tools/demo/lazy-list.cjs     (needs playwright; writes demo/lazy-functions.json)
 * Opens the built demo the way visitors do (English and Chinese, light and dark, desktop and phone), waits for it to
 * settle, and records which top-level functions ran. Everything else is listed as lazy.
 * The list only steers speed, never behaviour: a lazy function called early still works (the build loads the rest
 * synchronously then), and a function missing from the list just stays in the page. Re-run after big app changes;
 * tests/demo-mode.cjs fails if the first screen ever has to load the rest early. */
const fs = require('fs'), path = require('path'), acorn = require('acorn');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'demo', 'lazy-functions.json');

(async () => {
  const srv = await require('./serve.cjs').start(0), base = `http://127.0.0.1:${srv.address().port}/`;
  const html = fs.readFileSync(path.join(ROOT, 'dist/demo/index.html'), 'utf8');
  if (/__VLI/.test(html)) throw new Error('dist/demo is already split: build with LAZY=0 node tools/demo/build.mjs first');
  const main = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
  const top = new Map();
  for (const n of acorn.parse(main, { ecmaVersion: 'latest' }).body) if (n.type === 'FunctionDeclaration') top.set(n.id.name, n.end - n.start);
  const ran = new Set();
  const b = await chromium.launch();
  for (const [lang, theme, vp] of [['en', 'light', [1440, 900]], ['en', 'dark', [390, 844]], ['zh', 'dark', [1440, 900]], ['zh', 'light', [390, 844]]]) {
    const ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, colorScheme: theme, isMobile: vp[0] < 500, hasTouch: vp[0] < 500 });
    const p = await ctx.newPage();
    await p.coverage.startJSCoverage({ reportAnonymousFunctions: false });
    await p.goto(`${base}?lang=${lang}`); await p.waitForTimeout(5000);
    for (const e of await p.coverage.stopJSCoverage()) for (const f of e.functions) if (f.ranges[0]?.count > 0 && top.has(f.functionName)) ran.add(f.functionName);
    await ctx.close();
  }
  await b.close(); srv.close();
  const lazy = [...top.keys()].filter(n => !ran.has(n)).sort();
  const bytes = lazy.reduce((s, n) => s + top.get(n), 0);
  fs.writeFileSync(OUT, JSON.stringify({ note: 'Written by tools/demo/lazy-list.cjs: app functions the demo\'s first screen never runs', functions: lazy }, null, 0) + '\n');
  console.log(`${top.size} top-level functions, ${ran.size} run on the first screen, ${lazy.length} lazy (${(bytes / 1e3).toFixed(0)} kB of ${(main.length / 1e3).toFixed(0)} kB minified)`);
})();
