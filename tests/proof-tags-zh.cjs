#!/usr/bin/env node
/* A proof's checks count the same in either language. The Chinese sample tags its checks 通过 / 待测; the card used to
 * ignore those, read "还没测试" with two checks passed, and offered "请 Critic 检查" as the main action.
 * Failing case (2026-12-11, main b6eeee3): zh sample proof card showed 还没测试 while en showed "2 passed · 1 waiting".
 *
 *   node tests/proof-tags-zh.cjs        (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

async function open(browser, port, locale) {
  const c = await browser.newContext({ locale, viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e).split('\n')[0]));
  await p.goto('http://127.0.0.1:' + port + '/Vellum-Lumen.html');
  await p.waitForFunction(() => typeof board !== 'undefined' && board.nodes.length && typeof camAnim !== 'undefined' && !camAnim, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(400);
  const r = await p.evaluate(() => {
    const n = board.nodes.find(x => x.type === 'proof');
    return { found: !!n, res: n && proofResults(n), text: n ? (nodeEl(n.id)?.innerText || '').replace(/\s+/g, ' ') : '',
      mixed: proofResults({ spec: { items: [{ tag: '通过' }, { tag: 'Failed', title: 'a' }, { tag: '未通过', title: 'b' }, { tag: '待测' }, { tag: 'note' }] } }) };
  });
  await c.close();
  return { r, errors };
}

(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r); }).listen(0);
  const browser = await chromium.launch();
  try {
    const port = srv.address().port;
    const en = await open(browser, port, 'en-US'), zh = await open(browser, port, 'zh-CN');
    check('P0 both samples have a proof card', en.r.found && zh.r.found, JSON.stringify({ en: en.r.found, zh: zh.r.found }));
    check('P1 English counts 2 passed, 1 waiting', en.r.res && en.r.res.passed === 2 && en.r.res.waiting === 1, JSON.stringify(en.r.res));
    check('P2 Chinese counts the same checks', zh.r.res && zh.r.res.passed === en.r.res?.passed && zh.r.res.waiting === en.r.res?.waiting && zh.r.res.failed === en.r.res?.failed, JSON.stringify(zh.r.res));
    check('P3 the Chinese card no longer says it was never tested', !/还没测试/.test(zh.r.text) && /2 通过/.test(zh.r.text), zh.r.text.slice(0, 200));
    check('P4 mixed tags count by meaning, failed titles kept', JSON.stringify(zh.r.mixed) === JSON.stringify({ passed: 1, failed: 2, waiting: 1, failedTitles: ['a', 'b'] }), JSON.stringify(zh.r.mixed));
    check('P5 no page errors', !en.errors.length && !zh.errors.length, [...en.errors, ...zh.errors].join(' | '));
  } catch (e) {
    check('the run finished', false, String(e).split('\n')[0]);
  } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `${failures} failed` : `all ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
