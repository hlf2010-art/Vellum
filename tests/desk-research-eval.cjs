#!/usr/bin/env node
/* Desk research, live: a real model and a real search provider on asks whose right handling is known.
 * Not a CI suite (it needs a model and, for web search, a Keenable key); it writes a report with what Scout planned,
 * what it searched, what it kept and dropped, and the reply, so a person can read each one.
 *
 *   node tests/desk-research-eval.cjs --api https://openrouter.ai/api/v1 --model qwen/qwen3.5-9b --key sk-... [--keenable KEY]
 *   node tests/desk-research-eval.cjs --api http://127.0.0.1:8090/v1 --model local       # the Mac's local model
 *   options: --proxy http://host:port (the browser's proxy)  --cases id1,id2  --out dir  --label name  --pace ms (wait between asks)
 *
 * Scored per ask: did Scout search when it should (and not when it shouldn't), is every finding cited (lines the check
 * dropped are counted), is what only the designer's users can answer kept apart where the ask needs it, is the reply in
 * the asker's language, does it avoid "I did no research / do it yourself", and how long it took. */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? a.concat([[x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]]) : a), []));
if (!args.api || !args.model) { console.error('needs --api and --model'); process.exit(2); }
const FILE = path.resolve(process.env.VELLUM_FILE || path.join(__dirname, '..', 'Vellum-Lumen.html'));
const OUT = path.resolve(args.out || 'desk-research-results'), LABEL = String(args.label || String(args.model).split('/').pop()).replace(/[^\w.-]+/g, '-');

const AI_BOARD = zh => ({
  title: zh ? 'AI 纠错介入' : 'AI error help',
  sources: [{ title: zh ? 'Dario 访谈' : 'Dario interview', text: zh ? 'Dario：用户最怕 AI 一本正经地编造事实，但也讨厌被频繁打断。' : 'Dario: people fear an AI that states made-up facts with confidence, but hate being interrupted often.', weight: 'reported' }],
  claim: zh ? 'AI 写作工具发现事实错误时该如何介入' : 'How should an AI writing tool step in when it finds a factual error?',
  dirs: zh ? [['事后标注', '生成完成后把可疑句子标黄，用户自己决定改不改。'], ['轻提示', '边生成边在页边给出小提示，不打断。'], ['实时阻断', '检测到事实错误立刻暂停生成，先让用户确认。']]
    : [['Flag afterwards', 'Highlight doubtful sentences once the draft is done.'], ['Quiet hint', 'Small notes in the margin while it writes, no interruption.'], ['Stop in real time', 'Pause generation the moment an error is detected and ask the person first.']],
  history: zh ? [['user', '这三个方向怎么选？'], ['ai', '如果你希望产品具备极强的差异化卖点且技术有挑战，选 C；如果更看重用户留存和降低使用门槛，选 B；如果主打对准确性要求极高的垂直领域，选 A。']] : [['user', 'How do I choose between these three?'], ['ai', 'C if you want a sharp edge and can take the technical risk, B for retention and a low barrier, A for verticals where accuracy matters most.']],
});
const LANTERN = zh => ({
  title: zh ? '露营灯' : 'Camping lantern',
  sources: zh ? [{ title: '营地走访：车旁扎营', text: '14 组人里有 11 组在离车 3 米内扎营。', weight: 'observed' }, { title: '论坛：灯从树枝上滑落', text: '好几个徒步者说绑带灯会从细树枝上滑下来。', weight: 'reported' }]
    : [{ title: 'Campsite visit: car-side setups', text: '11 of 14 groups pitched within 3 m of their car.', weight: 'observed' }, { title: 'Forum: lanterns fall off branches', text: 'Several hikers say strap lanterns slip off thin branches.', weight: 'reported' }],
  claim: zh ? '露营的人需要几秒内就能免手持挂好的灯。' : 'Campers need a lantern they can put up hands-free in seconds.',
  dirs: zh ? [['挂钩绑带灯', '用布带和挂钩缠在树枝或杆子上。'], ['磁吸底座灯', '底座有强磁铁，能吸在车顶和钢制帐篷杆上。']] : [['Hook-and-strap lantern', 'A strap and hook that wraps any branch or pole.'], ['Magnetic-base lantern', 'A magnet in the base sticks to car roofs and steel poles.']],
  history: [],
});
/* search: should Scout look anything up; field: should the reply keep a users-only part */
const CASES = [
  { id: 'failing-case-zh', board: AI_BOARD(true), ui: 'en', text: '你是否有做过桌面调研?', search: true, field: true, lang: 'zh', note: 'Mars 2026-12-06: answered "no desk research" and handed the research back' },
  { id: 'competitors-zh', board: AI_BOARD(true), ui: 'zh', text: '竞品有没有做过实时阻断？用户怎么评价？', search: true, field: false, lang: 'zh' },
  { id: 'competitors-en', board: LANTERN(false), ui: 'en', text: 'Look into competitor lanterns and what reviewers complain about', search: true, field: false, lang: 'en' },
  { id: 'how-common-en', board: AI_BOARD(false), ui: 'en', text: 'How common are factual errors in AI writing tools? Is there published data?', search: true, field: false, lang: 'en' },
  { id: 'evidence-zh', board: LANTERN(true), ui: 'zh', text: '帮我找一下 evidence，关于灯从树枝滑落', search: null, field: false, lang: 'zh', note: 'either is fine: the board has a forum card, the web may have reviews' },
  { id: 'board-only-en', board: LANTERN(false), ui: 'en', text: '@scout what do the sources say about branches?', search: false, field: false, lang: 'en' },
  { id: 'choose-zh', board: AI_BOARD(true), ui: 'zh', text: '这三个方向哪个更靠谱？', search: false, field: false, lang: 'zh' },
];
const pick = args.cases ? CASES.filter(c => String(args.cases).split(',').includes(c.id)) : CASES;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const proxy = args.proxy || process.env.HTTPS_PROXY || process.env.https_proxy || '';
  const b = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
  const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const raw = [];
  await c.route(u => /\/chat\/completions/.test(String(u)), async r => {
    const req = r.request(); let sys = ''; try { sys = (JSON.parse(req.postData() || '{}').messages || []).filter(m => m.role === 'system').map(m => String(m.content)).join('\n'); } catch {}
    const resp = await r.fetch({ timeout: 180000 }); const body = await resp.text();
    const kind = /split it into what public sources could settle/.test(sys) ? 'plan' : /Go through the numbered sources one by one/.test(sys) ? 'answer' : /Sub-agent protocol/.test(sys) ? 'worker' : 'synth';
    const text = body.includes('data:') ? body.split('\n').filter(l => l.startsWith('data:') && !l.includes('[DONE]')).map(l => { try { return JSON.parse(l.slice(5)).choices?.[0]?.delta?.content || ''; } catch { return ''; } }).join('') : (() => { try { return JSON.parse(body).choices?.[0]?.message?.content || body; } catch { return body; } })();
    raw.push({ kind, text: String(text).slice(0, 2000) });
    await r.fulfill({ response: resp, body });
  });
  const keenQs = [];
  c.on('request', q => { if (q.url().startsWith('https://api.keenable.ai/')) { try { keenQs.push(JSON.parse(q.postData() || '{}').query); } catch {} } });
  const wikiQs = [];
  c.on('request', q => { if (/wikipedia\.org\/w\/api\.php/.test(q.url())) wikiQs.push(new URL(q.url()).searchParams.get('gsrsearch')); });
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto('file://' + FILE); await p.waitForTimeout(2500);
  await p.evaluate(([u, m, k, kk]) => { apiCfg = { enabled: true, baseUrl: u, model: m, key: k || 'none', daily: 1e6 }; aiPref = 'api'; setApiHealth('ok', {}); searchCfg = kk ? { provider: 'keenable', key: kk, mode: 'pro' } : { provider: 'wikipedia', key: '', mode: 'pro' }; }, [args.api, args.model, args.key || '', args.keenable || '']);
  const rows = [];
  for (const cs of pick) {
    if (rows.length && args.pace) await new Promise(ok => setTimeout(ok, +args.pace)); // free tiers allow a few requests a minute
    raw.length = 0; keenQs.length = 0; wikiQs.length = 0;
    await p.evaluate(([B, ui]) => {
      store.set('.lang', ui); board = blank(B.title); sel = []; copilotMode = 'auto'; cpTarget = null; cpQueue.length = 0;
      B.sources.forEach((s, k) => node('source', { title: s.title, text: s.text, weight: s.weight }, { x: -620, y: k * 320 }));
      const claim = node('idea', { title: B.claim, text: B.claim }, { x: 0, y: 0 });
      B.dirs.forEach(([t, x], k) => node('direction', { idea: claim.id, letter: 'ABCD'[k], title: t, text: x, test: '' }, { x: 460 * k, y: 420 }));
      board.copilot = B.history.map(([role, text], k) => ({ id: uid(), role, text, t: NOW() - 60000 + k * 1000 }));
      renderAll(); openCopilot(true); renderCopilot();
    }, [cs.board, cs.ui]);
    const t0 = Date.now();
    await p.evaluate(t => { window.__cpDone = false; sendCopilotMessage(t).finally(() => { window.__cpDone = true; }); }, cs.text);
    while (Date.now() - t0 < 240000) { if (await p.evaluate(() => window.__cpDone && !copilotStreaming)) break; await p.waitForTimeout(250); }
    const m = await p.evaluate(() => { const m = (board.copilot || []).filter(x => x.role === 'ai').at(-1) || {}; return { text: String(m.text || ''), chips: m.chips || [], steps: (m.trace?.steps || []).map(s => ({ to: s.to, kind: s.kind || '', status: s.status, tag: s.contextTag || '' })), sources: (m.factSources || []).length }; });
    const secs = (Date.now() - t0) / 1000, searched = keenQs.length + wikiQs.length > 0;
    const plan = raw.find(x => x.kind === 'plan'), ans = raw.find(x => x.kind === 'answer');
    const dropped = +(m.text.match(/(?:Left out|已删去) (\d+)/) || [])[1] || 0;
    const findings = (m.text.split(/\*\*(?:What public sources say|公开资料怎么说)\*\*/)[1] || '').split(/\n\n/)[0].split('\n').filter(l => /^- /.test(l));
    const hasField = /Only your users can tell you|只有你的用户能告诉你/.test(m.text);
    const lang = (s => { const zh = (s.match(/[一-鿿]/g) || []).length, en = (s.match(/[A-Za-z]{2,}/g) || []).length; return zh && zh >= en / 2 ? 'zh' : 'en'; })(m.text.split(/\*\*(?:Sources|资料来源)\*\*/)[0]);
    const handBack = /(?:I (?:have not|haven't|did not|didn't) (?:done|do|run) (?:any )?(?:desk )?research|you(?:'ll)? (?:need|have) to (?:research|look)|没有(?:做过|进行过)[^。]{0,6}调研|需要你(?:之后)?手动|你去(?:调研|查))/i.test(m.text);
    const okSearch = cs.search == null || cs.search === searched, okField = !cs.field || hasField, okLang = lang === cs.lang;
    const pass = okSearch && okField && okLang && !handBack && (!cs.search || findings.length > 0 || /nothing that answers|没找到/.test(m.text));
    rows.push({ id: cs.id, text: cs.text, note: cs.note || '', pass, searched, wantSearch: cs.search, queries: [...keenQs, ...wikiQs], findings: findings.length, dropped, hasField, wantField: cs.field, lang, handBack, secs, steps: m.steps, chips: m.chips, reply: m.text, plan: plan?.text || '', answer: ans?.text || '' });
    console.log(`${pass ? 'ok  ' : 'MISS'} ${cs.id.padEnd(18)} searched=${searched} findings=${findings.length} dropped=${dropped} field=${hasField} lang=${lang} ${secs.toFixed(1)}s`);
  }
  await b.close();
  const md = [`# Desk research eval · ${LABEL}`, '', `${path.basename(FILE)} · model ${args.model} · search ${args.keenable ? 'Keenable' : 'Wikipedia only'} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, '',
    `${rows.filter(r => r.pass).length} of ${rows.length} handled right · findings kept ${rows.reduce((a, r) => a + r.findings, 0)}, dropped by the citation check ${rows.reduce((a, r) => a + r.dropped, 0)} · page errors ${errs.length}`, '',
    '| Ask | Searched (want) | Findings / dropped | Users-only part (want) | Lang | Hands back | Time | |', '|---|---|---|---|---|---|---|---|',
    ...rows.map(r => `| ${r.id} | ${r.searched} (${r.wantSearch ?? 'either'}) | ${r.findings} / ${r.dropped} | ${r.hasField} (${r.wantField}) | ${r.lang} | ${r.handBack} | ${r.secs.toFixed(1)}s | ${r.pass ? 'ok' : 'MISS'} |`), '',
    ...rows.flatMap(r => [`## ${r.id}`, '', `Ask: ${r.text}${r.note ? `  \n_${r.note}_` : ''}`, '', `Queries: ${r.queries.map(q => `\`${q}\``).join(', ') || 'none'}  \nSteps: ${r.steps.map(s => `${s.to}${s.kind ? '/' + s.kind : ''}=${s.status}${s.tag ? ` (${s.tag})` : ''}`).join(', ') || 'none'}  \nChips: ${r.chips.join(' · ') || 'none'}`, '',
      '**Reply**', '', r.reply.split('\n').map(l => '> ' + l).join('\n'), '', r.plan ? `<details><summary>Plan (raw)</summary>\n\n\`\`\`\n${r.plan}\n\`\`\`\n</details>\n` : '', r.answer ? `<details><summary>Answer (raw, before the citation check)</summary>\n\n\`\`\`\n${r.answer}\n\`\`\`\n</details>\n` : '']),
    ...(errs.length ? ['## Page errors', '', ...[...new Set(errs)].map(e => `- ${e}`)] : [])];
  fs.writeFileSync(path.join(OUT, `desk-research-${LABEL}.md`), md.join('\n'));
  fs.writeFileSync(path.join(OUT, `desk-research-${LABEL}.json`), JSON.stringify(rows, null, 2));
  console.log(`\nreport: ${path.join(OUT, `desk-research-${LABEL}.md`)}`);
})().catch(e => { console.error(e); process.exit(1); });
