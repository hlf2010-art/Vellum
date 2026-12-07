#!/usr/bin/env node
/* Direction proposals in the Copilot panel (Mars, 2026-12-06).
 * - A direction's test is read in English and Chinese ("… Test: …", "…。测试点：…") and shown on its own row, so the
 *   plan and the test are told apart, and the test lands in the board card's Test field when the card is placed.
 * - No pass/fail lint on proposal cards: the old amber "No pass/fail threshold yet" line sat on every direction alike
 *   (and on every Chinese one, whose tests it could not read), so it told nobody anything and asked the person for work.
 *   The board asks what result would drop a direction when it checks one; the proposal card stays quiet.
 * Drives the real Vellum-Lumen.html against a scripted model endpoint. Light and dark, English and Chinese.
 *
 *   node tests/copilot-proposal-test.cjs            (from the repo root)
 *   SHOTS=dir node tests/copilot-proposal-test.cjs  (also save screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
let reply = '';
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.method === 'GET' && req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
        let body = ''; req.on('data', c => body += c); req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          if (parsed.max_tokens === 1 && !parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          if (!parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: reply } }] })); }
          rsp.writeHead(200, { 'Content-Type': 'text/event-stream' });
          for (let k = 0; k < reply.length; k += 32) rsp.write('data: ' + JSON.stringify({ choices: [{ delta: { content: reply.slice(k, k + 32) } }] }) + '\n\n');
          rsp.end('data: [DONE]\n\n');
        }); return;
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
async function open(browser, base, { theme = 'light', lang = 'en' } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis/, r => r.abort());
  await c.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch { } }, lang);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  await p.evaluate(url => { SCOUT_GROUNDING = false; apiCfg = { enabled: true, baseUrl: url + '/v1', model: 'smoke', key: 'smoke' }; }, base);
  return p;
}
const ZH = '三个方向，各带一个能失败的测试。\n```proposals\n' + JSON.stringify([
  { kind: 'direction', title: '实时阻断式交互', text: '在生成过程中实时监测并拦截高风险内容，而非生成后的事后补救。测试点：用户是否愿意接受这种打断？' },
  { kind: 'direction', title: '可信度可视化', text: '在结果页面叠加置信度标注，允许一键标记存疑区域并局部重生成。\n验证标准：8 人里超过 3 人忽略关键信息就算失败。' },
  { kind: 'direction', title: '人机协同编辑', text: '默认人类在环，AI 生成草稿，用户确认关键事实点才进入下一阶段。' },
]) + '\n```';
const EN = 'Three directions, each with a test it could fail.\n```proposals\n' + JSON.stringify([
  { kind: 'direction', title: 'Real-time guardrails', text: 'Catch risky output while it is generated, not after. Test: Five people try it; it fails if two turn it off.' },
  { kind: 'direction', title: 'Trust and fix', text: 'Overlay confidence on the result and let people flag a doubtful part to redo it.\n**Test:** do people still find the key fact?' },
  { kind: 'direction', title: 'Co-editing', text: 'A person confirms key facts before the next step.' },
]) + '\n```';

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  try {
    /* 1. the parser, both languages */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(([zh, en]) => [zh, en].map(t => parseCopilotBlocks(t).proposals.map(pr => ({ text: pr.text, test: pr.test, keys: Object.keys(pr) }))), [ZH, EN]);
      const [z, e] = r;
      check('zh: an inline 测试点 is split off the plan into the test', z[0]?.test === '用户是否愿意接受这种打断？' && z[0]?.text === '在生成过程中实时监测并拦截高风险内容，而非生成后的事后补救。', JSON.stringify(z[0]));
      check('zh: 验证标准 on its own line is read too', /^8 人里超过 3 人/.test(z[1]?.test || '') && !/验证标准/.test(z[1]?.text || ''), JSON.stringify(z[1]));
      check('zh: a direction with no test keeps its plan whole and gets no test', z[2]?.test === '' && /确认关键事实点/.test(z[2]?.text || ''), JSON.stringify(z[2]));
      check('en: an inline Test is split off after the sentence', e[0]?.test === 'Five people try it; it fails if two turn it off.' && e[0]?.text === 'Catch risky output while it is generated, not after.', JSON.stringify(e[0]));
      check('en: a bold **Test:** label leaves no stray asterisks', e[1]?.test === 'do people still find the key fact?' && !/\*/.test(e[1]?.text + e[1]?.test), JSON.stringify(e[1]));
      const plain = await p.evaluate(() => ['Contest: a word that ends in test', '我们需要验证：用户是否在意价格'].map(t => parseCopilotBlocks('ok\n```proposals\n' + JSON.stringify([{ kind: 'direction', title: 'X', text: t }]) + '\n```').proposals[0]));
      check('a word containing "test" or a mid-sentence 验证 is not taken for a test label', plain.every(pr => pr && pr.test === ''), JSON.stringify(plain));
      check('no pass/fail flag is computed on proposals any more', r.flat().every(pr => !pr.keys.includes('needsThreshold')), JSON.stringify(r.flat().map(x => x.keys)));
      await p.context().close();
    }
    /* 2. the panel, as a person sees it: no warning line, a Test row, and Put on board carries the test */
    for (const [theme, lang] of [['dark', 'zh'], ['light', 'en'], ['light', 'zh'], ['dark', 'en']]) {
      const tag = `${theme}-${lang}`, zh = lang === 'zh', p = await open(browser, base, { theme, lang });
      reply = zh ? ZH : EN;
      await p.click('#projectBtn'); await p.waitForTimeout(300); await p.locator('#boardsPop [data-new]').click(); await p.waitForTimeout(800);
      await p.evaluate(() => { const n = node('idea', { title: 'AI 写作的可信度', text: '人们不敢直接用 AI 写的东西' }, { x: 200, y: 200 }); n.status = 'ink'; renderAll(); persistNow(); });
      await p.evaluate(() => { if (!copilotOpen) openCopilot(true); }); await p.waitForTimeout(250);
      await p.fill('#cpInput', zh ? '给我三个方向' : 'Give me three directions'); await p.press('#cpInput', 'Enter');
      for (let i = 0; i < 100 && await p.evaluate(() => copilotStreaming); i++) await p.waitForTimeout(150);
      await p.waitForTimeout(500);
      const ui = await p.evaluate(() => {
        const cards = [...document.querySelectorAll('#cpMsgs > .cp-msg:last-child .cp-prop')];
        return {
          n: cards.length,
          warn: document.querySelectorAll('#cpMsgs .cp-prop-warn').length,
          text: document.querySelector('#cpMsgs')?.innerText || '',
          tests: cards.map(c => c.querySelector('.cp-prop-test')?.innerText.replace(/\s+/g, ' ').trim() || ''),
          bodies: cards.map(c => c.querySelector('p:not(.cp-prop-test)')?.innerText || ''),
          over: cards.some(c => c.scrollWidth > c.clientWidth + 1),
        };
      });
      check(`${tag}: three direction cards arrive`, ui.n === 3, JSON.stringify(ui));
      check(`${tag}: no pass/fail warning on any proposal`, ui.warn === 0 && !/pass\/fail|threshold|及格线/i.test(ui.text), ui.text.slice(0, 400));
      const label = zh ? '验证标准' : 'Test';
      check(`${tag}: directions with a test show it on one labelled row (${label}), the one without shows none`, ui.tests[0].startsWith(label + ' ') && ui.tests[1].startsWith(label + ' ') && ui.tests[2] === '', JSON.stringify(ui.tests));
      check(`${tag}: the plan no longer carries the test label`, !/测试点|验证标准|Test:/.test(ui.bodies.join(' ')), JSON.stringify(ui.bodies));
      check(`${tag}: nothing overflows the cards`, !ui.over);
      if (SHOTS) await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${tag}-proposals.png`) });
      await p.locator('#cpMsgs > .cp-msg:last-child .cp-prop [data-cp-place]').first().click(); await p.waitForTimeout(700);
      const placed = await p.evaluate(t => { const d = board.nodes.find(n => n.type === 'direction' && n.title === t); const el = d && document.querySelector(`.card[data-id="${d.id}"] .test`); return d && { test: d.test, text: d.text, row: el?.textContent.replace(/\s+/g, ' ').trim() || '' }; }, zh ? '实时阻断式交互' : 'Real-time guardrails');
      const want = zh ? '用户是否愿意接受这种打断？' : 'Five people try it; it fails if two turn it off.';
      check(`${tag}: Put on board puts the test in the card's Test field, not in its plan`, placed && placed.test === want && !placed.text.includes(want) && placed.row.includes(want), JSON.stringify(placed));
      check(`${tag}: no page errors`, p.errors.length === 0, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
