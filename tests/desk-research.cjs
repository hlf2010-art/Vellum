#!/usr/bin/env node
/* Desk research (2026-12-07): a question public sources can settle is looked up before Copilot answers.
 *
 * The failing case it starts from (Mars, 2026-12-06): on a Chinese board weighing how an AI writing tool should step in
 * on errors, "你是否有做过桌面调研?" went to Scout, who read only the board, said it had done no desk research, told the
 * designer to research competitors by hand, and lumped what public sources could settle with what only the designer's
 * own users could. The quick replies under it were in English.
 *
 * Checks, against the real Vellum-Lumen.html with a scripted model and scripted search providers (no network):
 *  - which asks count as desk research, and which stay on the board;
 *  - Scout plans from the question, the conversation and the board, searches (Keenable with a key, Wikipedia without),
 *    answers with a citation on every line, drops a line that cites nothing or a number its source doesn't give, keeps
 *    what only the designer's users can answer apart, lists the sources and offers to pin them as Reported cards;
 *  - nothing found, a failed provider and no model are said plainly, and nothing is answered from memory;
 *  - with nothing public to look up, Scout reads the board as before; with other crew members, the sources go under
 *    the answer; Stop ends it cleanly;
 *  - quick replies follow the language the person writes in, not the UI's.
 *
 *   node tests/desk-research.cjs
 *   SHOTS=dir node tests/desk-research.cjs   (also saves the answer in light and dark, English and Chinese)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(process.env.VELLUM_FILE || path.join(__dirname, '..', 'Vellum-Lumen.html')), SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + String(detail).slice(0, 400)}`); if (!ok) failures++; };

/* ---------------- scripted model: replies by who is asking */
const PLAN_ZH = { desk: [
  { q: '哪些 AI 写作产品已经在发现错误时实时打断生成？', search: 'AI writing assistant real-time error interruption' },
  { q: '用户公开怎么评价这种打断？', search: 'users react AI assistant interrupting generation' }],
  field: [{ q: '你的用户多久遇到一次事实错误，遇到后怎么做？', how: '访谈 5 位常用用户' }, { q: '为了准确性，他们能接受多频繁的打断？', how: '用可点击原型测一次' }] };
const ANSWER_ZH = [
  '- Grammarly 在你打字时实时标出问题，但不会打断输入 [1]。',
  '- Director-AI 的流式模式会在一条已完成的论断与检索到的事实矛盾时中止输出 [2]。',
  '- 在一个 2025 年的讨论帖里，37 位用户谈到暂停生成来标错的 AI 助手 [3]。',
  '- Notion AI 已经上线了实时阻断功能。',
  '- 有 80% 的用户希望被打断 [3]。'].join('\n');
const PLAN_EN = { desk: [{ q: 'Which AI writing tools already interrupt generation when they find an error?', search: 'AI writing assistant real-time error interruption' }],
  field: [{ q: 'How often do your users hit factual errors?', how: 'Interview 5 regular users' }] };
const ANSWER_EN = '- Grammarly underlines issues as you type without stopping you from typing [1].\n- Director-AI can halt a streamed answer when a completed claim contradicts retrieved facts [2].';
let PLAN = PLAN_ZH, ANSWER = ANSWER_ZH, HANG_ANSWER = false; const calls = [];
const isPlan = s => /split it into what public sources could settle/.test(s), isAnswer = s => /Go through the numbered sources one by one/.test(s);
function serve() {
  return new Promise(res => {
    const s = http.createServer((q, r) => {
      if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); }
      if (q.url.startsWith('/v1/models')) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end('{"data":[{"id":"stub"}]}'); }
      if (q.url.startsWith('/v1/chat/completions')) {
        let body = ''; q.on('data', d => body += d); q.on('end', () => {
          const j = JSON.parse(body || '{}'), msgs = j.messages || [];
          const sys = msgs.filter(m => m.role === 'system').map(m => String(m.content)).join('\n'), user = msgs.filter(m => m.role === 'user').map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
          const kind = isPlan(sys) ? 'plan' : isAnswer(sys) ? 'answer' : /Sub-agent protocol/.test(sys) ? 'worker' : 'synth';
          calls.push({ kind, sys, user });
          if (kind === 'answer' && HANG_ANSWER) return; // never answers: Stop must end it
          const out = kind === 'plan' ? (typeof PLAN === 'string' ? PLAN : JSON.stringify(PLAN)) : kind === 'answer' ? ANSWER : kind === 'worker' ? '- A finding from the board.' : 'Stub answer from Copilot.';
          if (j.max_tokens === 1 && !j.stream) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          if (!j.stream) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ choices: [{ message: { content: out }, finish_reason: 'stop' }] })); }
          r.writeHead(200, { 'Content-Type': 'text/event-stream' });
          r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`);
          r.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`); r.end('data: [DONE]\n\n');
        }); return;
      }
      r.writeHead(404); r.end();
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

/* ---------------- scripted search providers */
const KEEN = [
  { title: 'Grammarly real-time suggestions', url: 'https://www.grammarly.com/blog/realtime', snippet: 'Grammarly checks writing as you type and underlines issues in real time without stopping you from typing. Suggestions appear in the margin and can be dismissed with one click.' },
  { title: 'Director-AI: streaming hallucination guardrail', url: 'https://github.com/anulum/director-ai', snippet: 'Director-AI is a response-level hallucination guardrail. Its optional streaming mode can halt a streamed answer when a completed claim contradicts retrieved facts, before the answer ships.' },
  { title: 'Users on interruptions in AI writing tools', url: 'https://forum.example.com/t/ai-interrupt', snippet: 'In a 2025 thread, 37 users discussed AI assistants that pause generation to flag errors; several said frequent pauses broke their flow while others wanted stronger checks for legal writing.' },
];
const WIKI = { query: { pages: {
  1: { index: 1, title: 'Hallucination (artificial intelligence)', fullurl: 'https://en.wikipedia.org/wiki/Hallucination_(artificial_intelligence)', extract: 'In artificial intelligence, a hallucination is a response generated by AI that contains false or misleading information presented as fact. Writing assistants and chatbots can repeat such an error unless it is checked in real time or afterwards.' },
  2: { index: 2, title: 'Grammarly', fullurl: 'https://en.wikipedia.org/wiki/Grammarly', extract: 'Grammarly is a cloud-based typing assistant. It reviews spelling, grammar, punctuation and clarity, and flags each error as the user types, in real time, in the writing app the person already uses.' } } } };
const WIKI_ZH = { query: { pages: {
  1: { index: 1, title: '实时阻断', fullurl: 'https://zh.wikipedia.org/wiki/实时阻断', extract: '实时阻断是指系统在检测到风险或错误的同时立即暂停当前操作、等待人工确认的机制。它常见于网络安全、支付风控和内容审核，近年也有写作助手在生成过程中用它拦下可疑的事实陈述，代价是打断用户的写作节奏。' } } } };
let KEEN_MODE = 'ok', WIKI_MODE = 'ok'; const keenQs = [], wikiQs = [];

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route(/duckduckgo|bing\.com|google|wikimedia/, r => r.abort());
  await c.route('https://api.keenable.ai/**', async r => {
    let q = ''; try { q = JSON.parse(r.request().postData() || '{}').query; } catch {}
    keenQs.push(q);
    if (KEEN_MODE === '402') return r.fulfill({ status: 402, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"code":"no_credits"}' });
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ results: KEEN_MODE === 'empty' ? [] : KEEN }) });
  });
  await c.route(/wikipedia\.org\/w\/api\.php/, r => {
    const u = new URL(r.request().url()); wikiQs.push(u.searchParams.get('gsrsearch'));
    if (WIKI_MODE === 'abort') return r.abort();
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(WIKI_MODE === 'empty' ? {} : u.host.startsWith('zh.') ? WIKI_ZH : WIKI) });
  });
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
  const connect = () => p.evaluate(u => { apiCfg = { enabled: true, baseUrl: u, model: 'stub', key: 'local', daily: 100000 }; aiPref = 'api'; setApiHealth('ok', {}); }, base + '/v1');
  const keen = on => p.evaluate(on => { searchCfg = on ? { provider: 'keenable', key: 'test-key', mode: 'pro' } : { provider: 'wikipedia', key: '', mode: 'pro' }; }, on);
  await connect();

  /* ---------------- 1. what counts as desk research */
  const asks = await p.evaluate(() => [
    '你是否有做过桌面调研?', '竞品有没有做过实时阻断？', '调研一下竞品', 'Have any competitors built this?', 'Look into competitor lanterns and what reviewers complain about', 'Has anyone built a canvas for decisions?', 'How big is the market for camping lanterns?',
    '帮我找一下 evidence，关于灯从树枝滑落', 'Find evidence on how hikers actually hang their lanterns',
    '@scout what do the sources say about branches?', 'What is this card saying?', '这张卡说的是什么？', '对比这几个方向', 'Which of these two directions should we pick?', 'What is the weather in Shanghai tomorrow?', 'Write me a Python script that scrapes Amazon reviews', '帮我订一张明天去上海的机票', 'thanks', 'List the sources on the board',
  ].map(t => [t, deskAsk(t)]));
  const ask1 = t => (asks.find(x => x[0] === t) || [])[1];
  const explicit = ['你是否有做过桌面调研?', '竞品有没有做过实时阻断？', '调研一下竞品', 'Have any competitors built this?', 'Look into competitor lanterns and what reviewers complain about', 'Has anyone built a canvas for decisions?', 'How big is the market for camping lanterns?'];
  check('desk research, competitors, the market and "has anyone built" are named desk asks', explicit.every(t => ask1(t) === 'explicit'), JSON.stringify(asks.filter(x => explicit.includes(x[0]) && x[1] !== 'explicit')));
  check('a general ask for evidence or research may be desk research (Scout plans and decides)', ask1('帮我找一下 evidence，关于灯从树枝滑落') === 'maybe' && ask1('Find evidence on how hikers actually hang their lanterns') === 'maybe');
  const none = ['@scout what do the sources say about branches?', 'What is this card saying?', '这张卡说的是什么？', '对比这几个方向', 'Which of these two directions should we pick?', 'What is the weather in Shanghai tomorrow?', 'Write me a Python script that scrapes Amazon reviews', '帮我订一张明天去上海的机票', 'thanks', 'List the sources on the board'];
  check('questions about the board, choosing, small talk and out-of-scope asks are not desk research', none.every(t => !ask1(t)), JSON.stringify(asks.filter(x => none.includes(x[0]) && x[1])));
  const langs = await p.evaluate(() => [talkLang('你是否有做过桌面调研?'), talkLang('帮我找一下 evidence，关于灯从树枝滑落'), talkLang('Compare 方向 A and B please'), talkLang('What would change my mind?')].join());
  check('the language a person writes in is read from their words (Chinese characters vs Latin words)', langs === 'zh,zh,en,en', langs);
  const chk = await p.evaluate(() => {
    const src = [{ title: 'Grammarly', text: 'Grammarly flags each error as the user types, in real time.' }, { title: 'Forum', text: 'In a 2025 thread, 37 users discussed it.' }];
    return deskCheck('**Findings**\n- Grammarly flags errors as you type [1].\n- 37 users discussed it in 2025 【2】\n- Notion AI does this too.\n- 80% want it [1, 2].\n- How often: the sources don\'t say.', src);
  });
  check('a finding is kept only when it cites a source that holds its numbers; "【2】" counts, a heading line is ignored', chk.kept.length === 2 && chk.dropped === 2 && /\[2\]/.test(chk.kept[1]), JSON.stringify(chk));
  check('"the sources don\'t say" needs no citation and is kept apart as not found', chk.notIn.join() === 'How often', JSON.stringify(chk.notIn));
  const ni = await p.evaluate(() => deskCheck('- Grammarly 在你打字时标出问题 [1]。\n- 资料里没有：竞品有哪些；用户怎么评价 [1]', [{ title: 'Grammarly', text: 'Grammarly flags each error as the user types.' }]));
  const ab = await p.evaluate(() => deskCheck('- 根据一篇设计指南，Augment. Lab 建议一键纠错 [1]。\n- The guide says 72% means little to most people. Correction should be one click [1].\n- Correction should be one click. Notion AI has done it since 2019 [1].', [{ title: 'Designing for AI Mistakes | Augment. Lab', text: 'A percentage like 72% means little to most people. Make correction one click.' }]));
  check('a finding with a sentence break inside ("Augment. Lab") is kept whole; a sentence in it with a number its source lacks is dropped', ab.kept[0] === '根据一篇设计指南，Augment. Lab 建议一键纠错 [1]。' && ab.kept[1] === 'The guide says 72% means little to most people. Correction should be one click [1].' && ab.kept[2] === 'Correction should be one click. [1]' && ab.dropped === 1, JSON.stringify(ab));
  check('"资料里没有：A；B" lists each question no source touched', ni.kept.length === 1 && ni.notIn.join('|') === '竞品有哪些|用户怎么评价', JSON.stringify(ni));

  /* ---------------- the failing case's board, in an English UI with a Chinese conversation */
  async function setup({ zh = true, ui = 'en', history = true } = {}) {
    calls.length = 0; keenQs.length = 0; wikiQs.length = 0;
    return p.evaluate(([zh, ui, history]) => {
      store.set('.lang', ui); board = blank(zh ? 'AI 纠错介入' : 'AI error help'); sel = []; copilotMode = 'auto'; cpTarget = null; cpQueue.length = 0;
      node('source', { title: zh ? 'Dario 访谈' : 'Dario interview', text: zh ? 'Dario：用户最怕 AI 一本正经地编造事实，但也讨厌被频繁打断。' : 'Dario: people fear an AI that states made-up facts with confidence, but hate being interrupted often.', weight: 'reported' }, { x: -620, y: 0 });
      const ct = zh ? 'AI 写作工具发现事实错误时该如何介入' : 'How should an AI writing tool step in when it finds a factual error?', claim = node('idea', { title: ct, text: ct }, { x: 0, y: 0 });
      [[zh ? '事后标注' : 'Flag afterwards', zh ? '生成完成后把可疑句子标黄，用户自己决定改不改。' : 'Highlight doubtful sentences once the draft is done.'],
       [zh ? '轻提示' : 'Quiet hint', zh ? '边生成边在页边给出小提示，不打断。' : 'Small notes in the margin while it writes, no interruption.'],
       [zh ? '实时阻断' : 'Stop in real time', zh ? '检测到事实错误立刻暂停生成，先让用户确认。' : 'Pause generation the moment an error is detected and ask the person first.']]
        .forEach(([t, x], k) => node('direction', { idea: claim.id, letter: 'ABC'[k], title: t, text: x, test: '' }, { x: 460 * k, y: 420 }));
      board.copilot = history ? [{ id: uid(), role: 'user', text: zh ? '这三个方向怎么选？' : 'How do I choose between these three?', t: NOW() - 60000 }, { id: uid(), role: 'ai', text: zh ? '如果你更看重差异化选 C；更看重留存选 B；对准确性要求极高选 A。' : 'C if you want a sharp edge, B for retention, A where accuracy matters most.', t: NOW() - 50000 }] : [];
      renderAll(); openCopilot(true); renderCopilot();
    }, [zh, ui, history]);
  }
  async function ask(text, { timeoutMs = 60000 } = {}) {
    await p.evaluate(t => { window.__cpDone = false; sendCopilotMessage(t).finally(() => { window.__cpDone = true; }); }, text);
    const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { if (await p.evaluate(() => window.__cpDone && !copilotStreaming)) break; await p.waitForTimeout(120); }
    await p.waitForTimeout(250);
    return p.evaluate(() => {
      const m = (board.copilot || []).filter(x => x.role === 'ai').at(-1) || {};
      const panelChips = [...document.querySelectorAll('#copilotPanel .cp-chips [data-cp-chip]')].map(x => x.dataset.cpChip);
      return { text: String(m.text || ''), chips: m.chips || [], panelChips, stance: m.stance || '', route: m.route || '', sources: (m.factSources || []).length,
        steps: (m.trace?.steps || []).map(s => ({ to: s.to, kind: s.kind || '', status: s.status, tag: s.contextTag || '', out: String(s.output || '') })), summary: m.trace?.summary || '',
        bubble: document.querySelector(`[data-cp-msg-id="${m.id}"]`)?.innerText || '',
        head: (() => { const h = document.querySelector(`[data-cp-msg-id="${m.id}"] .cp-trace-head`); if (!h) return null; const c = h.cloneNode(true); c.querySelectorAll('.sr').forEach(x => x.remove());
          return { text: c.textContent.replace(/\s+/g, ' ').trim(), tick: !!h.querySelector('.vstep-i'), faces: h.querySelectorAll('.mk').length, fill: getComputedStyle(h.closest('.cp-trace')).backgroundColor, said: h.querySelector('.sr')?.textContent || '' }; })(),
        task: (m.trace?.steps || [])[0]?.task || '',
        cites: [...document.querySelectorAll(`[data-cp-msg-id="${m.id}"] .cp-bubble a.cp-cite`)].map(c => c.textContent + ' ' + c.getAttribute('href')) };
    });
  }

  /* ---------------- 2. the failing case, with a Keenable key */
  await keen(true); PLAN = PLAN_ZH; ANSWER = ANSWER_ZH; KEEN_MODE = 'ok'; WIKI_MODE = 'ok';
  await setup();
  let r = await ask('你是否有做过桌面调研?');
  const plan = calls.find(x => x.kind === 'plan');
  check('the failing case: Scout plans what to look up before answering', !!plan && r.steps.length === 1 && r.steps[0].to === 'scout' && r.steps[0].kind === 'desk' && r.steps[0].status === 'done', JSON.stringify(r.steps));
  check('the plan reads the board and the conversation, not only the words of the ask', !!plan && /实时阻断/.test(plan.user) && /Dario/.test(plan.user) && /这三个方向怎么选/.test(plan.user), plan && plan.user.slice(0, 300));
  check('the plan is asked to keep what only the designer\'s users can answer apart, in the person\'s language', !!plan && /only interviews or a test/.test(plan.sys) && /Simplified Chinese/.test(plan.sys));
  check('Scout searches the plan\'s queries with Keenable', keenQs.length === 2 && keenQs.includes('AI writing assistant real-time error interruption') && !wikiQs.length, JSON.stringify({ keenQs, wikiQs }));
  check('the answer cites a source on every finding and lists the sources', /公开资料怎么说/.test(r.text) && /\[1\]/.test(r.text) && /\[3\]/.test(r.text) && /资料来源/.test(r.text) && /grammarly\.com/.test(r.text) && /github\.com\/anulum/.test(r.text), r.text);
  check('a finding that cites nothing, or a number its source doesn\'t give, is dropped and the reply says so', !/Notion AI/.test(r.text) && !/80%/.test(r.text) && /已删去 2 句资料不支持的内容/.test(r.text), r.text);
  check('what only the designer\'s users can answer stays apart, with the cheapest way to find out', /只有你的用户能告诉你/.test(r.text) && /多久遇到一次事实错误/.test(r.text) && /访谈 5 位常用用户/.test(r.text), r.text);
  check('it no longer says it did no research or hands the research back', !/没有.{0,6}(?:做过|进行过).{0,4}桌面调研|手动|Stub answer/.test(r.text), r.text);
  check('Scout\'s answer is the reply: no retelling by Copilot', !calls.some(x => x.kind === 'synth') && r.stance === 'desk', calls.map(x => x.kind).join());
  check('the reply ends without a question or an offer', !/[?？]\s*$/.test(r.text.split('**资料来源**')[0].trim()) && !/要不要我|需要我/.test(r.text));
  /* Mars 2026-12-07 on the screenshot: the steps line was English in a Chinese reply, with a tick, a stopwatch and a grey block */
  check('the steps line speaks the conversation\'s language, though the UI is English', r.summary === 'Scout 查了 3 条资料' && r.steps[0].tag === '搜了 2 次 · 3 条资料 · Keenable' && /^查公开资料：/.test(r.task) && r.head?.text === 'Scout 查了 3 条资料', JSON.stringify({ s: r.summary, tag: r.steps[0].tag, task: r.task, head: r.head }));
  check('once done, the steps line shows who helped: no tick, no stopwatch, no block', r.head && !r.head.tick && r.head.faces === 1 && !/\d\.\ds/.test(r.head.text) && /rgba\(0, 0, 0, 0\)|transparent/.test(r.head.fill) && r.head.said === '已完成: ', JSON.stringify(r.head));
  check('the step keeps what Scout searched, not a second copy of the findings', /^搜索词：\n- AI writing assistant real-time error interruption\n- users react AI assistant interrupting generation$/.test(r.steps[0].out), r.steps[0].out);
  check('the quick replies are in Chinese on a Chinese conversation, though the UI is English', r.chips.join() === '把这些资料钉到画板上' && r.panelChips.join() === '把这些资料钉到画板上', JSON.stringify({ chips: r.chips, panel: r.panelChips }));
  /* citations render as index chips linked to their source (number-chips.cjs checks the look) */
  check('the citations and sources render in the bubble', r.cites.some(c => /^1 https:\/\/\S*grammarly/.test(c)) && /Grammarly real-time suggestions/.test(r.bubble), JSON.stringify(r.cites) + ' ' + r.bubble.slice(0, 300));
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const theme of ['light', 'dark']) { await p.evaluate(th => setThemePref(th), theme); await p.waitForTimeout(400); await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${theme}-zh-desk-answer.png`) }); }
    /* the steps behind the answer, opened */
    await p.locator('.cp-trace-head').last().click(); await p.waitForTimeout(250);
    await p.evaluate(() => { const t = [...document.querySelectorAll('.cp-trace')].pop(); t.closest('.cp-msg')?.previousElementSibling?.scrollIntoView({ block: 'start' }); });
    for (const theme of ['light', 'dark']) { await p.evaluate(th => setThemePref(th), theme); await p.waitForTimeout(400); await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${theme}-zh-desk-trace-open.png`) }); }
    await p.locator('.cp-trace-head').last().click(); await p.waitForTimeout(150);
    await p.evaluate(() => setThemePref('light'));
  }
  {
    const n0 = await p.evaluate(() => board.nodes.filter(n => n.type === 'source').length);
    await p.evaluate(() => { const bt = [...document.querySelectorAll('[data-cp-chip]')].find(x => x.dataset.cpChip === '把这些资料钉到画板上'); bt && bt.click(); });
    await p.waitForTimeout(500);
    const pin = await p.evaluate(n0 => { const s = board.nodes.filter(n => n.type === 'source').slice(n0); return { n: s.length, weights: [...new Set(s.map(n => n.weight))].join(), urls: s.map(n => n.path).join(' '), asked: board.copilot.filter(m => m.role === 'user' && /钉到画板/.test(m.text || '')).length }; }, n0);
    check('the chip pins the cited sources as Reported cards, without asking Copilot', pin.n === 3 && pin.weights === 'reported' && /director-ai/.test(pin.urls) && pin.asked === 0, JSON.stringify(pin));
  }
  {
    const before = await p.evaluate(() => { board.copilot.push({ id: uid(), role: 'ai', text: 'x', t: NOW() }); renderCopilot(); return [...document.querySelectorAll('#copilotPanel .cp-chips [data-cp-chip]')].map(x => x.dataset.cpChip); });
    check('with no chips of its own, the panel\'s suggestions follow the conversation\'s language too', before.length && before.every(t => /[一-鿿]/.test(t)), JSON.stringify(before));
    const fresh = await p.evaluate(() => { board.copilot = []; renderCopilot(); return [...document.querySelectorAll('#copilotPanel .cp-chips [data-cp-chip]')].map(x => x.dataset.cpChip); });
    check('before the person writes anything, suggestions follow the UI language', fresh.length && fresh.every(t => !/[一-鿿]/.test(t)), JSON.stringify(fresh));
  }

  /* ---------------- 3. no Keenable key: Wikipedia, and it says what that means */
  await keen(false); await setup();
  r = await ask('竞品有没有做过实时阻断？');
  check('without a Keenable key Scout searches Wikipedia', wikiQs.length >= 1 && !keenQs.length && /维基百科/.test(r.text) && /wikipedia\.org/.test(r.text), JSON.stringify({ wikiQs, keenQs, t: r.text.slice(-300) }));
  WIKI_MODE = 'empty'; await setup();
  r = await ask('竞品有没有做过实时阻断？');
  check('nothing found: it names what it searched and won\'t answer from memory', /Scout 搜了「AI writing assistant real-time error interruption」/.test(r.text) && /不凭记忆回答/.test(r.text) && !/\[1\]/.test(r.text) && !calls.some(x => x.kind === 'answer'), r.text);
  check('nothing found on Wikipedia alone: it says a Keenable key searches the web, with a chip to set it up', /只接了维基百科/.test(r.text) && r.chips.includes('设置网络搜索'), JSON.stringify(r.chips));
  check('nothing found still keeps what only the designer\'s users can answer', /只有你的用户能告诉你/.test(r.text));
  await p.evaluate(() => { const bt = [...document.querySelectorAll('[data-cp-chip]')].find(x => x.dataset.cpChip === '设置网络搜索'); bt && bt.click(); });
  await p.waitForTimeout(400);
  check('the chip opens Scout search settings', await p.evaluate(() => !!document.querySelector('dialog[open] [data-sr="keenable"]')));
  await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
  WIKI_MODE = 'ok';

  /* ---------------- 4. Keenable fails: Wikipedia instead */
  await keen(true); KEEN_MODE = '402'; await setup();
  r = await ask('竞品有没有做过实时阻断？');
  check('a Keenable failure (no credits) falls back to Wikipedia', keenQs.length >= 1 && wikiQs.length >= 1 && /wikipedia\.org/.test(r.text), JSON.stringify({ keenQs, wikiQs }));
  WIKI_MODE = 'abort'; await setup();
  r = await ask('竞品有没有做过实时阻断？');
  check('no provider reachable: it says so and gives the reason, nothing from memory', /连不上 Keenable 和维基百科/.test(r.text) && /402/.test(r.text) && !/\[1\]/.test(r.text), r.text);
  KEEN_MODE = 'ok'; WIKI_MODE = 'ok';

  /* ---------------- 5. no model: it still searches and quotes */
  await keen(false); await setup();
  await p.evaluate(() => { apiCfg = { ...apiCfg, enabled: false }; aiPref = 'auto'; studioState.status = 'offline'; });
  r = await ask('有没有竞品做过实时阻断？');
  check('with no model, a named desk ask still searches and quotes the sources, saying no model summed them up', wikiQs.length >= 1 && /没有模型归纳/.test(r.text) && /\[1\]/.test(r.text) && /资料来源/.test(r.text) && r.route === 'Built-in rules' && !calls.length, JSON.stringify({ wikiQs, t: r.text.slice(0, 300), route: r.route, calls: calls.length }));
  check('with no model, the query comes from the question (or the board\'s topic), and no users\' questions are made up', /实时阻断/.test(wikiQs[0] || '') && !/只有你的用户/.test(r.text), JSON.stringify(wikiQs));
  await setup(); r = await ask('你是否有做过桌面调研?');
  check('with no model and nothing to search in the ask itself, the board\'s topic is searched', /AI 写作工具发现事实错误时该如何介入/.test(wikiQs[0] || ''), JSON.stringify(wikiQs));
  check('with no model, a Chinese source is quoted one sentence at a time', /等待人工确认的机制。 \[1\]/.test(r.text), r.text.slice(0, 200));
  await connect();

  /* ---------------- 6. English */
  await keen(true); PLAN = PLAN_EN; ANSWER = ANSWER_EN; await setup({ zh: false, ui: 'en' });
  r = await ask('Have any competitors built real-time interruption for AI writing errors?');
  check('in English the reply is in English: findings, the users\' part and sources', /What public sources say/.test(r.text) && /Only your users can tell you/.test(r.text) && /\(Interview 5 regular users\)/.test(r.text) && /\*\*Sources\*\*/.test(r.text) && r.chips.join() === 'Pin these sources to the board', r.text);
  if (SHOTS) for (const theme of ['light', 'dark']) { await p.evaluate(th => setThemePref(th), theme); await p.waitForTimeout(400); await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${theme}-en-desk-answer.png`) }); }
  await p.evaluate(() => setThemePref('light'));
  await setup({ zh: true, ui: 'zh' }); PLAN = PLAN_ZH; ANSWER = ANSWER_ZH;
  r = await ask('Have any competitors built real-time interruption for AI writing errors?');
  check('an English question in a Chinese UI gets English labels and chips', /What public sources say/.test(r.text) && r.chips.join() === 'Pin these sources to the board' && /^Scout looked up \d sources?$/.test(r.head?.text || '') && /^Look up what public sources say/.test(r.task) && /^Searched for:\n- /.test(r.steps[0]?.out || ''), JSON.stringify({ t: r.text.slice(0, 120), head: r.head, task: r.task, out: r.steps[0]?.out }));

  /* ---------------- 7. what stays on the board */
  await setup();
  r = await ask('@scout 这张卡说的是什么？');
  check('a question about the board\'s own cards is not searched (Scout reads the board)', !keenQs.length && !wikiQs.length && !calls.some(x => x.kind === 'plan'), JSON.stringify({ keenQs, calls: calls.map(x => x.kind) }));
  await setup(); r = await ask('对比这几个方向');
  check('choosing between directions is not searched', !keenQs.length && !calls.some(x => x.kind === 'plan'));
  PLAN = { desk: [], field: [] }; await setup();
  r = await ask('帮我找证据，关于 Dario 说的被打断');
  check('a general evidence ask whose plan finds nothing public goes back to reading the board', calls.some(x => x.kind === 'plan') && calls.some(x => x.kind === 'worker') && !keenQs.length && r.steps[0]?.to === 'scout' && r.steps[0]?.kind === '', JSON.stringify({ kinds: calls.map(x => x.kind), steps: r.steps }));
  PLAN = 'not json at all'; await setup();
  r = await ask('帮我找证据，关于 Dario 说的被打断');
  check('a general evidence ask whose plan can\'t be read reads the board, nothing is guessed', !keenQs.length && calls.some(x => x.kind === 'worker'), JSON.stringify(calls.map(x => x.kind)));
  await setup(); r = await ask('调研一下竞品');
  check('a named desk ask whose plan can\'t be read searches the question or the board\'s topic', keenQs.length === 1 && /竞品/.test(keenQs[0]) && /AI 写作工具/.test(keenQs[0]), JSON.stringify(keenQs));
  PLAN = PLAN_ZH;

  /* ---------------- 8. with the rest of the crew */
  await setup(); r = await ask('调研一下竞品，再给我几个方向');
  const synth = calls.filter(x => x.kind === 'synth').at(-1);
  check('desk research with another member: Scout searches, Strategist works, the answer is told to keep the citations', r.steps.some(s => s.to === 'scout' && s.kind === 'desk' && s.status === 'done') && r.steps.some(s => s.to === 'muse') && !!synth && /Scout's findings come from public sources numbered \[1\]-\[3\]/.test(synth.sys) && /Grammarly/.test(synth.sys), JSON.stringify(r.steps.map(s => s.to + ':' + s.kind)));
  check('the sources Scout found go under the crew\'s answer, ready to pin', /\*\*资料来源\*\*/.test(r.text) && r.chips[0] === '把这些资料钉到画板上' && r.sources === 3, JSON.stringify({ chips: r.chips, tail: r.text.slice(-200) }));

  /* ---------------- 9. Stop */
  HANG_ANSWER = true; await setup();
  await p.evaluate(() => { window.__cpDone = false; sendCopilotMessage('竞品有没有做过实时阻断？').finally(() => { window.__cpDone = true; }); });
  await p.waitForTimeout(1500); await p.evaluate(() => stopCopilot());
  { const t0 = Date.now(); while (Date.now() - t0 < 8000 && !(await p.evaluate(() => window.__cpDone && !copilotStreaming))) await p.waitForTimeout(100); }
  const stopped = await p.evaluate(() => ({ done: window.__cpDone, streaming: copilotStreaming, last: board.copilot.at(-1), }));
  check('Stop during research ends it cleanly', stopped.done && !stopped.streaming && !/公开资料怎么说/.test(stopped.last.text || ''), JSON.stringify({ done: stopped.done, text: stopped.last.text }));
  HANG_ANSWER = false;

  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); srv.close();
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
