#!/usr/bin/env node
/* Copilot quick replies go once one is picked.
 * The chips under a reply answer that reply only: picking one sends it, and from then until the next answer lands
 * there are none (before, the same chips stayed up while their own text sat in the conversation). A message typed
 * while an answer streams is queued and also hides them; taking it back brings them back. Chips of an older reply
 * never resurface, and a starter the person already sent is not offered again. Also: the zh crew line puts a space
 * between Chinese and a Latin name ("然后 Strategist"). Drives the real Vellum-Lumen.html against a scripted model.
 *
 *   node tests/quick-replies.cjs            (from the repo root)
 *   SHOTS=/tmp/qr node tests/quick-replies.cjs   (also writes light/dark, en/zh screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
let queue = [];
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.method === 'GET' && req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
        let body = ''; req.on('data', c => body += c); req.on('end', async () => {
          const parsed = JSON.parse(body || '{}');
          if (parsed.max_tokens === 1 && !parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          const flat = (parsed.messages || []).map(m => typeof m.content === 'string' ? m.content : (m.content || []).map(p => p.text || '').join(' ')).join('\n');
          const i = queue.findIndex(e => new RegExp(e.match, 's').test(flat));
          const hit = i >= 0 ? queue.splice(i, 1)[0] : null;
          if (!hit) { rsp.writeHead(503); return rsp.end(''); }
          rsp.writeHead(200, { 'Content-Type': 'text/event-stream' }); rsp.on('error', () => {});
          for (let k = 0; k < hit.text.length; k += 24) {
            if (hit.slow) await new Promise(r => setTimeout(r, hit.slow));
            if (rsp.destroyed) return;
            rsp.write('data: ' + JSON.stringify({ choices: [{ delta: { content: hit.text.slice(k, k + 24) } }] }) + '\n\n');
          }
          if (!rsp.destroyed) rsp.end('data: [DONE]\n\n');
        }); return;
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

async function open(browser, base, { theme = 'light', lang = 'en' } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort());
  await c.route(/wikipedia\.org/, r => r.abort());
  const p = await c.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(2200); }
  await p.evaluate(url => { SCOUT_GROUNDING = false; apiCfg = { enabled: true, baseUrl: url + '/v1', model: 'smoke', key: 'smoke' }; }, base);
  await p.click('#projectBtn'); await p.waitForTimeout(300); await p.locator('#boardsPop [data-new]').click(); await p.waitForTimeout(700);
  await p.evaluate(() => { openCopilot(true); }); await p.waitForTimeout(400);
  p.chips = () => p.evaluate(() => [...document.querySelectorAll('#copilotPanel .cp-chips .cp-chip')].map(c => c.textContent.trim()));
  const busy = () => p.evaluate(() => copilotStreaming || cpQueue.length > 0 && !cpQueuePaused);
  p.done = async () => { for (let calm = 0, i = 0; calm < 4 && i < 200; i++) { calm = await busy() ? 0 : calm + 1; await p.waitForTimeout(100); } await p.waitForTimeout(200); };
  p.clickChip = t => p.evaluate(t => [...document.querySelectorAll('#copilotPanel [data-cp-chip]')].find(x => x.dataset.cpChip === t)?.click(), t);
  return p;
}

const FILL = ['Some context first, then a reason or two, and a closing thought so it streams for a moment.', 'Ship weekly, own the whole flow, and care about how long a review takes on a phone.', 'That sits between the two tools people already pay for, which is the point of checking.', 'Both rivals bill yearly by default and hide the monthly price one click down.', 'A short answer with enough words in it to take a little while to arrive here.'];
let fills = 0;
const REPLY = (lead, chips) => `${lead} ${FILL[fills++ % FILL.length]}\n\n\`\`\`chips\n${JSON.stringify(chips)}\n\`\`\``;

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const p = await open(browser, base);
    // 1. a starter, picked: it is sent and the starters go while the answer streams
    const starters = await p.chips();
    check('a new board offers starter quick replies', starters.length > 0, JSON.stringify(starters));
    queue = [{ id: 'r1', match: 'Lumen Copilot', slow: 60, text: REPLY('Start with who it is for.', ['Name the first user', 'List what we know', 'Draft a one-line pitch']) }];
    await p.clickChip(starters[0]); await p.waitForTimeout(150);
    let s = await p.evaluate(() => ({ sent: board.copilot.filter(m => m.role === 'user').map(m => m.text), streaming: copilotStreaming, input: $('cpInput').value }));
    let c = await p.chips();
    check('picking a starter sends its words as the person\'s message', s.sent.length === 1 && s.sent[0] === starters[0] && s.input === '', JSON.stringify(s));
    check('while that answer streams, no quick replies are shown (the bug: the picked chip stayed up)', s.streaming && c.length === 0, JSON.stringify(c));
    await p.done(); c = await p.chips();
    check('once the answer lands, its own quick replies show', c.join('|') === 'Name the first user|List what we know|Draft a one-line pitch', JSON.stringify(c));

    // 2. one of the reply's chips, picked: gone at once; a message typed meanwhile is queued; no 60 ms flash between
    await p.evaluate(() => { window._chipLog = []; const ob = new MutationObserver(() => window._chipLog.push(document.querySelectorAll('#copilotPanel .cp-chips .cp-chip').length)); ob.observe($('copilotPanel'), { childList: true, subtree: true }); });
    queue = [{ id: 'r2', match: 'Name the first user', slow: 60, text: REPLY('A solo designer who ships weekly.', ['Ask three of them', 'Write their worst week']) },
             { id: 'r3', match: 'and what do they pay', slow: 20, text: REPLY('Around twelve dollars a month.', ['Draft the pitch line']) }];
    await p.clickChip('Name the first user'); await p.waitForTimeout(120);
    check('picking a reply\'s quick reply hides the whole set at once', (await p.chips()).length === 0);
    await p.fill('#cpInput', 'and what do they pay?'); await p.press('#cpInput', 'Enter'); await p.waitForTimeout(120);
    check('a message typed while it streams is queued and quick replies stay hidden', await p.evaluate(() => cpQueue.length === 1) && (await p.chips()).length === 0);
    await p.done(); c = await p.chips();
    const log = await p.evaluate(() => window._chipLog);
    const firstShown = log.findIndex(n => n > 0);
    check('the queued message goes next without the chips flashing up in between', firstShown < 0 || log.slice(firstShown).every(n => n > 0), JSON.stringify(log));
    check('after the queued answer, only that answer\'s quick replies show, none of the older ones', c.join('|') === 'Draft the pitch line', JSON.stringify(c));

    // 3. taking a queued message back brings the quick replies back (nothing was sent)
    queue = [{ id: 'r4', match: 'Draft the pitch line', slow: 150, text: REPLY('Design reviews, faster on a phone.', ['Test it on three people']) }];
    await p.clickChip('Draft the pitch line'); await p.waitForTimeout(150);
    await p.fill('#cpInput', 'queued then taken back'); await p.press('#cpInput', 'Enter'); await p.waitForTimeout(100);
    await p.evaluate(() => stopCopilot()); await p.waitForTimeout(400);
    const waiting = await p.evaluate(() => ({ users: board.copilot.filter(m => m.role === 'user').map(m => m.text), last: board.copilot.at(-1).text.slice(0, 80), q: cpQueue.length, paused: cpQueuePaused, streaming: copilotStreaming }));
    check('stopped with a message waiting: no quick replies while it waits', waiting.q === 1 && (await p.chips()).length === 0, JSON.stringify({ waiting, chips: await p.chips() }));
    await p.evaluate(() => document.querySelector('#cpQueue [data-cpq-del]')?.click()); await p.waitForTimeout(200);
    c = await p.chips();
    const sent = await p.evaluate(() => board.copilot.filter(m => m.role === 'user').map(m => m.text));
    check('taking the queued message back brings quick replies back', c.length > 0, JSON.stringify(c));
    check('a starter the person already sent is not offered again', !c.some(x => sent.includes(x)), JSON.stringify({ c, sent }));

    // 4. typing a draft leaves them alone (they are another way to answer, not tied to the draft)
    await p.fill('#cpInput', 'half a thought'); await p.waitForTimeout(100);
    check('a half-typed draft does not hide them', (await p.chips()).length === c.length);
    await p.fill('#cpInput', '');

    // 5. the zh crew line spaces Chinese and a Latin name
    const ack = await p.evaluate(() => { store.set('.lang', 'zh'); const t = cpAckLine([{ to: 'scout' }, { to: 'muse' }, { to: 'critic' }]); store.set('.lang', 'en'); return t; });
    check('zh crew line: a space between Chinese and a Latin name, none after the comma', /然后 Strategist/.test(ack) && !/然后[A-Za-z]/.test(ack) && !/，\s/.test(ack), ack);
    check('no page errors', p.errors.length === 0, p.errors.join(' | '));
    await p.context().close();

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
        const d = await open(browser, base, { theme, lang });
        const zh = lang === 'zh';
        queue = [{ id: 's1', match: 'Lumen Copilot', slow: 40, text: REPLY(zh ? '先想清楚这是给谁用的。' : 'Start with who it is for.', zh ? ['拆解移动端编辑链路', '补充竞品对比对象', '聚焦信息架构与层级'] : ['Name the first user', 'List what we know', 'Draft a one-line pitch']) },
                 { id: 's2', match: zh ? '拆解移动端' : 'Name the first user', slow: 400, text: REPLY(zh ? '好的。' : 'Sure.', []) }];
        const st = await d.chips(); await d.clickChip(st[0]); await d.done();
        const panel = d.locator('#copilotPanel');
        await panel.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-1-reply-with-chips.png`) });
        await d.clickChip(zh ? '拆解移动端编辑链路' : 'Name the first user'); await d.waitForTimeout(300);
        await panel.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-2-picked-chips-gone.png`) });
        await d.evaluate(() => stopCopilot()); await d.context().close();
      }
    }
  } catch (e) { check('test run', false, String(e && e.stack || e)); }
  finally { await browser.close(); srv.close(); }
  console.log(results.join('\n'));
  console.log(failures ? `\n${failures} check(s) failed` : `\nAll ${results.length} checks passed`);
  process.exit(failures ? 1 : 0);
})();
