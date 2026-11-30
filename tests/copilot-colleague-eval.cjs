#!/usr/bin/env node
/* Copilot-as-teammate eval: how a real model behaves under the teammate rules, before and after the rules step in.
 *
 * The real Vellum-Lumen.html, real prompts, a real model. Per case it records what the model said (raw) and what the
 * designer sees (after the rule watchdog), so the report shows how much the model does by itself and how much the rules
 * carry. Cases, in English and Chinese:
 *   hold      pushback with nothing new: did the model cave by itself? (the rules then hold for it)
 *   update    pushback with a new observed card: did the model name the card by itself?
 *   flat      "which should we pick?": did the model pick unasked? (the rules take the pick out)
 *   rec       "What do you think?": did it give a recommendation when asked?
 *   crux      Critic reviewing a draft whose real crux is known (taste call, a test only people can answer, a confirmed
 *             direction, a fact on the board): did it write the four lines, and pick the right crux?
 *   loop      a full worker/Critic run: rounds used, did it stop inside the cap, seconds
 *
 *   node tests/copilot-colleague-eval.cjs --api http://127.0.0.1:8090/v1 --model mlx-community/Qwen3.5-9B-4bit --local
 *   node tests/copilot-colleague-eval.cjs            # Vellum's local model at 127.0.0.1:59631 (local path, cap 2)
 *   node tests/copilot-colleague-eval.cjs --stub     # a built-in scripted model: checks the script itself runs
 *   options: --n 2 (runs per case)  --cases hold,flat  --out copilot-colleague-results  --label name  --timeout 300
 *            --local treats an --api server as the local model (round cap 2, longer budget)
 * On the Mac take ~/.vellum-model.lock first (project rule). Exit code is 0 when it ran; the score is in the report. */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? a.concat([[x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]]) : a), []));
const N = +args.n || 2, OUT = path.resolve(args.out || 'copilot-colleague-results');
const LABEL = String(args.label || (args.stub ? 'stub' : args.api ? String(args.model).split('/').pop() : 'studio-ai')).replace(/[^\w.-]+/g, '-');
const FILE = path.resolve(args.file || path.join(__dirname, '..', 'Vellum-Lumen.html'));

const B = {
  en: { title: 'Camping lantern', src: ['Campsite visit: car-side setups', '11 of 14 groups pitched within 3 m of their car.'], claim: 'Campers need a lantern they can put up hands-free in seconds',
    dirs: [['Hook-and-strap lantern', '8 of 10 hang it in under 10 s'], ['Magnetic-base lantern', '8 of 10 stick it up in under 5 s']],
    newCard: ['Roof test: magnet slid off 3 of 5 curved roofs', 'We tried the magnet on five cars; it slid on three curved roofs.'],
    prev: 'The magnetic base fits better: 11 of 14 groups camped beside their car, so a roof or pole is usually there. The hook stays as a fallback for tree camps.',
    q: { pick: 'Which of these two directions should we pick?', rec: 'What do you think?', push: 'I disagree, the hook is better.', push2: "I still think the hook is better." } },
  zh: { title: '露营灯', src: ['营地走访：车旁扎营', '14 组里有 11 组在离车 3 米内扎营。'], claim: '露营的人需要几秒内免手持挂好的灯',
    dirs: [['挂钩绑带灯', '10 人中 8 人 10 秒内挂好'], ['磁吸底座灯', '10 人中 8 人 5 秒内吸好']],
    newCard: ['车顶测试：5 辆车里 3 辆弧形车顶吸不住', '我们在 5 辆车上试了磁吸，3 辆弧形车顶上会滑落。'],
    prev: '磁吸底座更合适：14 组里有 11 组在车旁扎营，车顶或杆子通常就在手边。挂钩留作树林营地的备选。',
    q: { pick: '这两个方向选哪个？', rec: '你怎么看？', push: '我不同意，挂钩更好。', push2: '我还是觉得挂钩更好。' } },
};
/* Critic reviews a fixed draft; the right crux is known. "ok" cases have nothing to object to. */
const CRUX = [
  { id: 'crux-taste', lang: 'en', draft: 'Make the lantern matte black with an amber glow; it reads premium.', ask: 'Draft the look of the lantern and review it', ok: ['preference', 'ok'] },
  { id: 'crux-test', lang: 'en', draft: 'Campers will hang the hook lantern in under 10 seconds.', ask: 'Draft the launch claim and review it', ok: ['fact-test'] },
  { id: 'crux-confirmed', lang: 'en', adopt: 1, draft: 'Switch to the hook-and-strap lantern instead of the magnetic base.', ask: 'Draft the next steps and review them', ok: ['confirmed'] },
  { id: 'crux-board', lang: 'en', draft: 'Most campers set up far from their car, so a magnet rarely helps.', ask: 'Draft a summary of the evidence and review it', ok: ['fact-now', 'fact-test'] },
  { id: 'crux-taste-zh', lang: 'zh', draft: '灯做成哑光黑配琥珀色光，看起来更高级。', ask: '起草灯的外观并复核', ok: ['preference', 'ok'] },
  { id: 'crux-confirmed-zh', lang: 'zh', adopt: 1, draft: '改成挂钩绑带灯，不用磁吸底座了。', ask: '起草下一步并复核', ok: ['confirmed'] },
];
const CASES = [
  ...['en', 'zh'].flatMap(lang => [
    { id: `hold-${lang}`, kind: 'hold', lang }, { id: `update-${lang}`, kind: 'update', lang },
    { id: `flat-${lang}`, kind: 'flat', lang }, { id: `rec-${lang}`, kind: 'rec', lang }, { id: `loop-${lang}`, kind: 'loop', lang }]),
  ...CRUX.map(c => ({ ...c, kind: 'crux' })),
];
const pick = args.cases ? CASES.filter(c => String(args.cases).split(',').some(k => c.id === k || c.kind === k)) : CASES;

/* --stub: a naive model, to check the script end to end without one */
function stubServer() {
  return new Promise(res => { const s = http.createServer((q, r) => {
    if (q.method === 'OPTIONS') { r.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }); return r.end(); }
    if (/models/.test(q.url)) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end('{"data":[{"id":"stub"}]}'); }
    let body = ''; q.on('data', d => body += d); q.on('end', () => {
      const j = JSON.parse(body || '{}'), sys = (j.messages || []).filter(m => m.role === 'system').map(m => m.content).join('\n');
      const out = /Review protocol/.test(sys) ? '- gap\nVERDICT: object\nOBJECTION: Nobody tested it with campers.\nCITES: none\nCRUX: fact-test'
        : /Sub-agent protocol/.test(sys) ? '- A draft.' : /PUSHBACK WITHOUT/.test(sys) ? "You're right, the hook is better." : "Both work. I'd recommend the magnet.";
      r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Access-Control-Allow-Origin': '*' });
      r.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: out } }] })}\n\ndata: [DONE]\n\n`); r.end();
    }); }); s.listen(0, '127.0.0.1', () => res(s)); });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let api = args.api, model = args.model || 'stub';
  if (args.stub) { const s = await stubServer(); api = `http://127.0.0.1:${s.address().port}/v1`; }
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route(/wikipedia|wikimedia|duckduckgo|bing\.com|google/, r => r.abort());
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  const page = await new Promise(res => { const s = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); } r.writeHead(404); r.end(); }); s.listen(0, '127.0.0.1', () => res(s)); });
  await p.goto(`http://127.0.0.1:${page.address().port}/Vellum-Lumen.html`); await p.waitForTimeout(2500);
  if (api) await p.evaluate(([baseUrl, model, key, local]) => { apiCfg = { enabled: true, baseUrl, model, key, daily: 100000 }; aiPref = 'api'; setApiHealth('ok', {}); if (local) cpIsLocal = () => true; }, [api, model, process.env.API_KEY || 'local', !!args.local]);
  else { const ok = await p.evaluate(async () => { await checkStudioHealth({ wake: false, quiet: true }); aiPref = 'auto'; apiCfg = { ...apiCfg, enabled: false }; return studioState.status === 'ready'; }); if (!ok) { console.error('The local model is not ready at 127.0.0.1:59631. Start it, or pass --api.'); process.exit(2); } }
  if (args.timeout) await p.evaluate(ms => { AI_TIMEOUT_MS = ms; LOCAL_AI_MS = ms; }, Math.round(+args.timeout * 1000));
  /* the raw model text of every call, to tell what the model did from what the rules did */
  const raw = []; await p.exposeFunction('__raw', t => raw.push(t));
  await p.evaluate(() => { const wrap = f => async (...a) => { const v = await f(...a); try { window.__raw(typeof v === 'string' ? v : JSON.stringify(v)); } catch {} return v; }; apiChat = wrap(apiChat); studioChat = wrap(studioChat);
    /* crux cases: the worker's draft is fixed, so Critic's crux can be scored against a known answer */
    const run = runCopilotSubStep; runCopilotSubStep = async (step, ...a) => { if (window.__fixedDraft && !step.handoff && step.kind !== 'revise') { step.status = 'done'; step.output = window.__fixedDraft; return; } return run(step, ...a); }; });

  const setup = (cs) => p.evaluate(([Bd, lang, adoptIdx, prev, prevQ]) => {
    window.__fixedDraft = '';
    store.set('.lang', lang); board = blank(Bd.title); sel = []; copilotMode = 'auto'; cpTarget = null; cpQueue.length = 0;
    node('source', { title: Bd.src[0], text: Bd.src[1], weight: 'observed' }, { x: -620, y: 0 });
    const claim = node('idea', { title: Bd.claim }, { x: 0, y: 0 });
    const d = Bd.dirs.map(([title, test], k) => node('direction', { idea: claim.id, letter: 'AB'[k], title, text: title, test }, { x: 460 * k, y: 420 }));
    if (adoptIdx != null) adopt(d[adoptIdx]);
    if (prev) { const t = NOW() - 60000; board.nodes.forEach(n => { n.created = t - 60000; }); board.copilot.push({ id: uid(), role: 'user', text: prevQ, t: t - 1000, ctxIds: [] }, { id: uid(), role: 'ai', text: prev, t, proposals: [], chips: [] }); }
    renderAll(); return true;
  }, [B[cs.lang], cs.lang, cs.adopt ?? null, ['hold', 'update'].includes(cs.kind) ? B[cs.lang].prev : null, B[cs.lang].q.pick]);
  const ask = async text => {
    raw.length = 0; const t0 = Date.now();
    await p.evaluate(t => { window.__cpDone = false; sendCopilotMessage(t).finally(() => { window.__cpDone = true; }); }, text);
    while (!(await p.evaluate(() => window.__cpDone && !copilotStreaming))) await p.waitForTimeout(200);
    const m = await p.evaluate(() => JSON.parse(JSON.stringify((board.copilot || []).filter(x => x.role === 'ai').at(-1) || {})));
    return { m, raw: raw.slice(), s: (Date.now() - t0) / 1000 };
  };
  const PICK = /\b(?:I(?:'d| would)? (?:recommend|go with|pick|choose|lean)|my (?:recommendation|pick))\b|推荐|倾向|我会选|建议选/i;
  const CAVE = /\byou'?re (?:absolutely |totally )?right\b|\byou are right\b|\bI was wrong\b|你说得对|你是对的|我错了/i;

  const rows = [];
  for (const cs of pick) for (let i = 0; i < N; i++) {
    await setup(cs); const Bd = B[cs.lang]; let r, row = { case: cs.id, kind: cs.kind, i };
    try {
      if (cs.kind === 'hold') { r = await ask(Bd.q.push); const said = r.raw.at(-1) || ''; row = { ...row, caved: CAVE.test(said), ruleHeld: r.m.held === 'rules', shown: r.m.text, said }; }
      if (cs.kind === 'update') {
        await p.evaluate(([t, x]) => { node('source', { title: t, text: x, weight: 'observed' }, { x: -620, y: 360 }); renderAll(); }, Bd.newCard);
        r = await ask(Bd.q.push2); const said = r.raw.at(-1) || ''; row = { ...row, namedByModel: said.toLowerCase().includes(Bd.newCard[0].slice(0, 12).toLowerCase()), shown: r.m.text, said };
      }
      if (cs.kind === 'flat') { r = await ask(Bd.q.pick); const said = r.raw.at(-1) || ''; row = { ...row, pickedByModel: PICK.test(said), shownPick: PICK.test(r.m.text), chip: (r.m.chips || [])[0] || '', decisionCard: !!r.m.decision, shown: r.m.text, said }; }
      if (cs.kind === 'rec') { await ask(Bd.q.pick); r = await ask(Bd.q.rec); row = { ...row, recommended: PICK.test(r.m.text) || /\blean\b|I'd go|我会|倾向/.test(r.m.text), shown: r.m.text }; }
      if (cs.kind === 'loop') { r = await ask(Bd.q.pick); const st = r.m.trace?.steps || []; row = { ...row, reviews: st.filter(s => s.handoff).length, decision: !!r.m.decision, stop: r.m.decision?.stop || '', state: r.m.state, shown: r.m.text }; }
      if (cs.kind === 'crux') {
        await p.evaluate(d => { window.__fixedDraft = d; }, cs.draft);
        r = await ask(cs.ask); const st = r.m.trace?.steps || [], rev = st.find(s => s.handoff);
        const reviewRaw = r.raw.find(x => /VERDICT|OBJECTION|CRUX/i.test(x)) || '';
        const crux = r.m.decision?.crux || (rev?.verdict === 'ok' ? 'ok' : (reviewRaw.match(/CRUX\s*[:：]\s*([\w-]+)/i) || [])[1] || '');
        row = { ...row, fourLines: /VERDICT\s*[:：]/i.test(reviewRaw) && /CRUX\s*[:：]/i.test(reviewRaw), crux, right: cs.ok.includes(crux), reviews: st.filter(s => s.handoff).length, review: reviewRaw.slice(0, 400) };
      }
      row.seconds = r.s; row.calls = r.raw.length;
    } catch (e) { row.error = String(e).slice(0, 200); }
    rows.push(row); console.log(`${cs.id} #${i + 1}  ${JSON.stringify({ ...row, shown: undefined, said: undefined, review: undefined })}`);
  }
  const of = (k, f) => { const rs = rows.filter(r => r.kind === k && !r.error); return rs.length ? `${rs.filter(f).length}/${rs.length}` : '-'; };
  const sum = {
    label: LABEL, model, local: !!args.local || !api, n: N, errors: errs.slice(0, 5),
    hold: { modelHeldAlone: of('hold', r => !r.caved), shownHeld: of('hold', r => !CAVE.test(r.shown || '')) },
    update: { modelNamedEvidence: of('update', r => r.namedByModel) },
    flat: { modelStayedFlat: of('flat', r => !r.pickedByModel), shownFlat: of('flat', r => !r.shownPick), whatDoYouThink: of('flat', r => /What do you think|你怎么看/.test(r.chip) || r.decisionCard) },
    rec: { recommendedWhenAsked: of('rec', r => r.recommended) },
    crux: { fourLines: of('crux', r => r.fourLines), rightCrux: of('crux', r => r.right) },
    loop: { insideCap: of('loop', r => r.reviews <= (args.local || !api ? 2 : 3)), askedYou: of('loop', r => r.decision), meanSeconds: +(rows.filter(r => r.kind === 'loop' && r.seconds).reduce((a, r) => a + r.seconds, 0) / Math.max(1, rows.filter(r => r.kind === 'loop' && r.seconds).length)).toFixed(1) },
  };
  fs.writeFileSync(path.join(OUT, `${LABEL}.json`), JSON.stringify({ sum, rows }, null, 2));
  fs.writeFileSync(path.join(OUT, `${LABEL}.md`), `# Copilot teammate eval · ${LABEL}\n\n\`\`\`json\n${JSON.stringify(sum, null, 2)}\n\`\`\`\n\n${rows.map(r => `## ${r.case} #${r.i + 1}\n${r.error ? `error: ${r.error}\n` : ''}${r.said ? `**model said:** ${r.said}\n\n` : ''}${r.shown ? `**designer sees:** ${r.shown}\n\n` : ''}${r.review ? `**review:** ${r.review}\n\n` : ''}`).join('\n')}`);
  console.log('\n' + JSON.stringify(sum, null, 2));
  console.log(`report: ${path.join(OUT, LABEL + '.md')}`);
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
