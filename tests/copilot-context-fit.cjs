#!/usr/bin/env node
/* The whole Copilot request fits the model's window, and a follow-up handed to the crew says what it refers to
 * (Mars, 2026-12-14, G2 + G3 of the AI failure/state/context audit).
 * G2: a long Chinese conversation with a long selected card on a local-window model is cut to fit: the current ask,
 *     Project Memory and the decision ledger stay; earlier answers go first; the reply's model line says what was
 *     shortened. A short conversation is sent whole.
 * G3: "@critic 那第二个呢？" reaches Critic with the earlier ask and an excerpt of the earlier answer; a standalone
 *     ask carries neither.
 *   node tests/copilot-context-fit.cjs
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const requests = []; const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const estTok = s => { s = String(s || ''); const cjk = (s.match(/[　-鿿＀-￯]/g) || []).length; return Math.ceil(cjk + (s.length - cjk) / 4); };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.method === 'GET' && req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
        let body = ''; req.on('data', c => body += c); req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          if (parsed.max_tokens === 1 && !parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          requests.push(parsed);
          const sys = (parsed.messages || [])[0]?.content || '';
          const text = /Sub-agent protocol/.test(sys) ? '- 第二个方向的风险：夜里亮度不够。\nVERDICT: ok' : '好的，已回答。';
          rsp.writeHead(200, { 'Content-Type': 'text/event-stream' });
          rsp.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\n');
          rsp.end('data: [DONE]\n\n');
        }); return;
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
const flat = m => typeof m.content === 'string' ? m.content : (m.content || []).map(p => p.text || '').join(' ');

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route(/wikipedia\.org/, r => r.abort());
    const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
    await p.evaluate(url => { SCOUT_GROUNDING = false; apiCfg = { enabled: true, baseUrl: url + '/v1', model: 'smoke', key: 'smoke' }; }, base);
    const ask = async text => {
      await p.evaluate(() => { if (!copilotOpen) openCopilot(true); }); await p.waitForTimeout(200);
      await p.fill('#cpInput', text); await p.press('#cpInput', 'Enter');
      for (let i = 0; i < 120 && await p.evaluate(() => copilotStreaming); i++) await p.waitForTimeout(150); await p.waitForTimeout(300);
    };
    await p.click('#projectBtn'); await p.waitForTimeout(300); await p.locator('#boardsPop [data-new]').click(); await p.waitForTimeout(700);

    // G2a. a short conversation goes whole
    await p.evaluate(() => {
      board.title = '露营灯'; board.memory = '- MEMORY-KEEP 预算不超过 200 元';
      const n = node('note', { text: '续航 40 小时的说法需要验证' }, { x: 120, y: 120 }); n.status = 'ink';
      const t = Date.now() - 60000;
      board.copilot = [{ id: 'u0', role: 'user', text: '先测什么？', t }, { id: 'a0', role: 'ai', text: 'SHORT-ANSWER 先测续航。', t: t + 1 }];
      renderAll(); persistNow();
    });
    requests.length = 0; await ask('为什么先测续航？');
    let r = requests.find(x => /Lumen Copilot/.test(flat(x.messages[0])));
    check('a short conversation is sent whole, nothing marked as shortened', r && r.messages.some(m => /SHORT-ANSWER/.test(flat(m))) && !/TO FIT THE MODEL'S WINDOW/.test(flat(r.messages[0])), r ? JSON.stringify(r.messages.map(m => m.role)) : 'no request');
    const shortRoute = await p.evaluate(() => board.copilot.at(-1).route || '');
    check('and its model line says nothing about shortening', !/shortened|精简/.test(shortRoute), shortRoute);

    // G2b. a long Chinese conversation + a long selected card on a 16k-window model
    const id = await p.evaluate(() => {
      const big = k => (k + '这是一段很长的中文回答，用来把上下文撑满。').repeat(260); // ~5,700 CJK characters each
      const t = Date.now() - 60000;
      board.copilot = [
        { id: 'u1', role: 'user', text: 'OLD-ASK-1 给我三个方向', t }, { id: 'a1', role: 'ai', text: big('OLD-ANSWER-1'), t: t + 1 },
        { id: 'u2', role: 'user', text: 'OLD-ASK-2 再展开第二个', t: t + 2 }, { id: 'a2', role: 'ai', text: big('OLD-ANSWER-2'), t: t + 3 },
      ];
      const n = node('note', { text: '长卡片'.repeat(1500) }, { x: 400, y: 120 }); n.status = 'ink';
      renderAll(); select([n.id]); persistNow(); return n.id;
    });
    requests.length = 0; await ask('CURRENT-ASK 那现在最该先验证哪一点？');
    r = requests.find(x => /Lumen Copilot/.test(flat(x.messages[0])));
    const tok = r ? r.messages.reduce((a, m) => a + estTok(flat(m)) + 4, 0) : 0;
    check('the request fits a 16k window with room for the reply', r && tok + 3000 <= 16384, `${tok} tokens in`);
    check('the current ask is sent word for word', r && flat(r.messages.at(-1)).includes('CURRENT-ASK 那现在最该先验证哪一点？'), r && flat(r.messages.at(-1)).slice(0, 80));
    check('Project Memory stays', r && /MEMORY-KEEP/.test(flat(r.messages[0])));
    check('the model is told what was shortened', r && /TO FIT THE MODEL'S WINDOW[^\n]*conversation/.test(flat(r.messages[0])), r && (flat(r.messages[0]).match(/TO FIT[^\n]*/) || [''])[0]);
    check('earlier answers were cut before anything else went', r && !r.messages.slice(1, -1).some(m => estTok(flat(m)) > 420), r && JSON.stringify(r.messages.slice(1).map(m => [m.role, estTok(flat(m))])));
    const route = await p.evaluate(() => board.copilot.at(-1).route || '');
    check('the reply\'s model line says what was shortened', /shortened to fit: earlier conversation|为装下已精简：较早的对话/.test(route), route);

    // G3. a follow-up to Critic carries what it refers to; a standalone ask does not
    await p.evaluate(nid => {
      const t = Date.now() - 60000;
      board.copilot = [{ id: 'u3', role: 'user', text: 'PREV-ASK 给我三个露营灯方向', t }, { id: 'a3', role: 'ai', text: '1. 太阳能折叠灯\n2. PREV-SECOND 磁吸帐篷灯\n3. 手摇应急灯', t: t + 1 }];
      select([]); persistNow();
    }, id);
    requests.length = 0; await ask('@critic 那第二个呢？');
    let cr = requests.find(x => /Sub-agent protocol/.test(flat(x.messages[0])));
    const crText = cr ? cr.messages.map(flat).join('\n') : '';
    check('a follow-up handed to Critic carries the earlier ask and answer', /Earlier ask: PREV-ASK/.test(crText) && /Earlier answer \(excerpt\):[\s\S]*PREV-SECOND/.test(crText), crText.slice(0, 400));
    check('and says the earlier answer is a suggestion, not a decision', /a suggestion, not a fact or a decision/.test(crText));
    const saved = await p.evaluate(() => (board.copilot.at(-1).trace?.steps || []).some(s => s.follow));
    check('the saved trace keeps no copy of it', !saved);
    requests.length = 0; await ask('@critic 检查电池续航的证据是否可靠');
    cr = requests.find(x => /Sub-agent protocol/.test(flat(x.messages[0])));
    const cr2 = cr ? cr.messages.map(flat).join('\n') : '';
    check('a standalone ask to Critic carries no earlier conversation', cr && !/Earlier ask|PREV-ASK|PREV-SECOND/.test(cr2), cr2.slice(0, 300));

    // helpers alone
    const unit = await p.evaluate(() => ({
      zh: !!CP_FOLLOW_RE.test('那第二个呢？'), en: !!CP_FOLLOW_RE.test('what about the second one?'), why: !!CP_FOLLOW_RE.test('why?'),
      solo: !!CP_FOLLOW_RE.test('检查电池续航的证据是否可靠'), soloEn: !!CP_FOLLOW_RE.test('Check the battery evidence'),
      lim: cpInputLimit(['api']), limCloud: (() => { const b = apiCfg.baseUrl; apiCfg.baseUrl = 'https://api.example.com/v1'; const v = cpInputLimit(['api']); apiCfg.baseUrl = b; return v; })(), limLocal: cpInputLimit(['studio', 'api']),
    }));
    check('follow-up words are recognised in Chinese and English; standalone asks are not', unit.zh && unit.en && unit.why && !unit.solo && !unit.soloEn, JSON.stringify(unit));
    check('a local server or local model gets the 16k window, a cloud host the larger one', unit.lim === 16384 && unit.limLocal === 16384 && unit.limCloud === 64000, JSON.stringify(unit));
    check('no page errors', !errors.length, errors.join(' | '));
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(failures ? `\n${failures} of ${results.length} checks failed` : `\nAll ${results.length} checks passed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
