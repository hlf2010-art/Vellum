#!/usr/bin/env node
/* Website, Chinese: no line starts with closing punctuation (，。、？！：；」』）》) at any width from 300 px to 1440 px.
 * Failing case (2026-12-11, main fd0d45b): at 300-325 px the why heading read "，也知道这个理由", and at 435-1100 px the
 * 。of 带上一件你还没想清楚的事 sat alone on its own line (keep-all + overflow-wrap: anywhere breaks wherever it must).
 *
 *   node tests/site-zh-lines.cjs        (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..', 'website');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

(async () => {
  const srv = http.createServer((q, r) => {
    let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
    const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  }).listen(0);
  const browser = await chromium.launch();
  try {
    const c = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce' });
    const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e).split('\n')[0]));
    await p.goto(`http://127.0.0.1:${srv.address().port}/?lang=zh`);
    await p.waitForFunction(() => document.documentElement.lang === 'zh-CN' && document.fonts.status === 'loaded', null, { timeout: 15000 }).catch(() => {});
    const bad = new Map(); let widths = 0;
    for (let w = 300; w <= 1440; w += (w < 500 ? 5 : 40)) {
      await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(60); widths++;
      const found = await p.evaluate(() => {
        const START = /[，。、？！：；」』）》]/, out = [], seen = new Map();
        const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
        while ((n = tw.nextNode())) {
          const pe = n.parentElement; if (!pe || pe.closest('script,style,svg') || !/[一-鿿]/.test(n.textContent)) continue;
          const cs = getComputedStyle(pe); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const blk = pe.closest('h1,h2,h3,p,li,dd,dt,figcaption,div,button'), s = seen.get(blk) || {}; seen.set(blk, s);
          const t = n.textContent, rg = document.createRange();
          for (let i = 0; i < t.length; i++) {
            if (/[​\s]/.test(t[i])) continue;
            rg.setStart(n, i); rg.setEnd(n, i + 1); const rc = rg.getClientRects()[0]; if (!rc) continue;
            if (s.top != null && rc.top > s.top + rc.height * 0.5 && START.test(t[i])) out.push((blk?.tagName || '') + ' …' + t.slice(Math.max(0, i - 6), i + 4).replace(/​/g, ''));
            s.top = rc.top;
          }
        }
        return out;
      });
      for (const x of found) { if (!bad.has(x)) bad.set(x, []); bad.get(x).push(w); }
    }
    check(`no line starts with ，or 。 (${widths} widths, 300-1440 px)`, !bad.size, [...bad].map(([k, v]) => `${k} @ ${v[0]}-${v[v.length - 1]} px`).join(' | '));
    check('no page errors', !errors.length, errors.join(' | '));
  } catch (e) {
    check('the run finished', false, String(e).split('\n')[0]);
  } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `${failures} failed` : `all ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
