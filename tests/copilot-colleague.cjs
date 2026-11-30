#!/usr/bin/env node
/* Copilot as a teammate: the real Vellum-Lumen.html against a scripted model (no network, no key).
 *
 *   node tests/copilot-colleague.cjs            # SHOTS=dir saves the decision card in light/dark, en/zh
 *
 * Checks, on the cloud path and the local-model path:
 *  1. a task is acknowledged at once in one line that says who does what, and ends in a state (done / waiting / error)
 *  2. pushback with nothing new keeps Copilot's view (a reply that caves is replaced by the rule hold); new evidence
 *     reaches the model by name, and the reply says what was new
 *  3. options come flat: a pick the designer did not ask for is taken out and "What do you think?" is offered;
 *     asking for it gets a recommendation
 *  4. worker and Critic go round only over a fact the crew can settle; the brakes stop them (rounds 3, local 2; the
 *     same objection again; a revision that barely changed; time), and a stop with the objection open, a taste call,
 *     a test only people can answer or a confirmed direction becomes a decision card with no lean until asked
 *  5. members pass cards and the open objection, never the chat; a member that didn't answer says so
 *  6. a card Copilot makes with no card behind it names the ask it came from */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(process.env.VELLUM_FILE || path.join(__dirname, '..', 'Vellum-Lumen.html'));
const SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : '';
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${!ok && extra ? `  (${extra})` : ''}`); };

/* ---------------- scripted model: who is asked is read off the system prompt */
let S = {}, CALLS = [];
function reply(sys, user) {
  const worker = /Sub-agent protocol/.test(sys), review = /Review protocol/.test(sys), revise = /Open objection from Critic/.test(user);
  const call = { kind: review ? 'review' : revise ? 'revise' : worker ? 'worker' : 'synth', sys, user };
  CALLS.push(call);
  const n = CALLS.filter(c => c.kind === call.kind).length;
  if (call.kind === 'worker' || call.kind === 'revise') {
    if (S.workerFail) return 500;
    if (/营地走访/.test(user)) return call.kind === 'worker' ? '- 磁吸底座适合把车停在帐篷旁的人（「营地走访：车旁扎营」）。\n- 挂钩留作备选。' : '- 底座加一层毛毡垫，免得刮花车顶（「营地走访：车旁扎营」）。';
    return S.flatRevision || call.kind === 'worker' ? '- The magnetic base suits campers who park beside their tent, per “Campsite visit: car-side setups”.\n- Keep the hook as a fallback.'
      : ['- Add a felt pad so the magnet does not scratch roofs (“Campsite visit: car-side setups”).', '- Price it under $30 with a replaceable magnet ring; students said cost decides.', '- Ship a USB-C battery rated for three nights so nobody carries spares.'][(n - 1) % 3];
  }
  if (call.kind === 'review') {
    const r = (S.reviews || ['ok'])[Math.min(n - 1, (S.reviews || ['ok']).length - 1)];
    if (r === 'ok') return '- Holds up against the cards.\nVERDICT: ok\nOBJECTION: none\nCITES: none\nCRUX: fact-now';
    const [crux, obj] = r.split('|');
    return `- One gap.\nVERDICT: object\nOBJECTION: ${obj || 'Nobody measured whether the magnet holds on curved roofs.'}\nCITES: ${S.zhCite ? '营地走访：车旁扎营' : 'Campsite visit: car-side setups'}\nCRUX: ${crux}`;
  }
  return S.synth ? S.synth(sys, user) : 'Two directions are on the board. The hook works anywhere; the magnet is faster beside the car.';
}

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route(/wikipedia|wikimedia|duckduckgo|bing\.com|google/, r => r.abort());
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  const answer = async (route, body) => {
    const msgs = body.messages || [], text = m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
    const out = reply(msgs.filter(m => m.role === 'system').map(text).join('\n'), msgs.filter(m => m.role !== 'system').map(text).join('\n'));
    if (S.delay) await new Promise(r => setTimeout(r, S.delay));
    if (out === 500) return route.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: '{"error":{"message":"scripted failure"}}' });
    const sse = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: out } }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
    return route.fulfill({ status: 200, headers: cors, contentType: 'text/event-stream', body: sse }).catch(() => {});
  };
  await ctx.route('http://127.0.0.1:59640/**', async route => {
    const q = route.request(); if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/\/models/.test(q.url())) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"data":[{"id":"stub"}]}' });
    return answer(route, JSON.parse(q.postData() || '{}'));
  });
  await ctx.route('http://127.0.0.1:59631/**', async route => {
    const q = route.request(); if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/\/studio\/health/.test(q.url())) return S.local ? route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ status: 'ready', model: 'stub-9b', modelId: 'stub', vision: false, models: [] }) }) : route.abort();
    if (/\/studio\/generate/.test(q.url())) return answer(route, JSON.parse(q.postData() || '{}'));
    return route.fulfill({ status: 404, headers: cors, body: '' });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto('file://' + FILE); await p.waitForTimeout(2500);

  const engine = async local => { S.local = local; await p.evaluate(async local => {
    if (local) { apiCfg = { ...apiCfg, enabled: false }; aiPref = 'auto'; await checkStudioHealth({ wake: false, quiet: true }); }
    else { studioState = { ...studioState, status: 'offline', reachable: false }; apiCfg = { enabled: true, baseUrl: 'http://127.0.0.1:59640/v1', model: 'stub', key: 'k', daily: 100000 }; aiPref = 'api'; setApiHealth('ok', {}); }
  }, local); };
  const setup = (zh, { chosen = null, sel = null } = {}) => p.evaluate(([zh, chosen, sel]) => {
    store.set('.lang', zh ? 'zh' : 'en');
    board = blank(zh ? '露营灯' : 'Camping lantern'); sel = []; copilotMode = 'auto'; cpTarget = null; cpQueue.length = 0;
    const src = node('source', { title: zh ? '营地走访：车旁扎营' : 'Campsite visit: car-side setups', text: zh ? '14 组里有 11 组在车旁 3 米内扎营。' : '11 of 14 groups pitched within 3 m of their car.', weight: 'observed' }, { x: -620, y: 0 });
    const claim = node('idea', { title: zh ? '露营的人需要几秒内免手持挂好的灯' : 'Campers need a lantern they can put up hands-free in seconds' }, { x: 0, y: 0 });
    const d = [[zh ? '挂钩绑带灯' : 'Hook-and-strap lantern', zh ? '10 人中 8 人 10 秒内挂好' : '8 of 10 hang it in under 10 s'], [zh ? '磁吸底座灯' : 'Magnetic-base lantern', zh ? '10 人中 8 人 5 秒内吸好' : '8 of 10 stick it up in under 5 s']]
      .map(([title, test], k) => node('direction', { idea: claim.id, letter: 'AB'[k], title, text: title, test }, { x: 460 * k, y: 420 }));
    if (chosen != null) adopt(d[chosen]);
    if (sel === 'claim') sel = [claim.id];
    renderAll(); openCopilot(true); renderCopilot();
    return { src: src.id, claim: claim.id, dirs: d.map(x => x.id) };
  }, [zh, chosen, sel]);
  const ask = async (text, { watchAck = false } = {}) => {
    CALLS = [];
    await p.evaluate(t => { window.__cpDone = false; window.__ack = ''; sendCopilotMessage(t).finally(() => { window.__cpDone = true; }); }, text);
    let ack = '';
    for (let i = 0; i < 800; i++) {
      if (watchAck && !ack) ack = await p.evaluate(() => document.querySelector('#cpMsgs .cp-msg.ai:last-child .cp-status')?.textContent || '');
      if (await p.evaluate(() => window.__cpDone && !copilotStreaming)) break;
      await p.waitForTimeout(watchAck ? 40 : 100);
    }
    const m = await p.evaluate(() => { const m = (board.copilot || []).filter(x => x.role === 'ai').at(-1) || {}; return JSON.parse(JSON.stringify({ text: m.text, ack: m.ack, state: m.state, stance: m.stance, held: m.held, flat: m.flat, chips: m.chips, decision: m.decision, trace: m.trace, evidence: m.evidence })); });
    m.steps = (m.trace?.steps || []).map(s => `${s.to}${s.handoff ? ':review' : s.kind === 'revise' ? ':revise' : ''}:${s.status}`);
    m.ackSeen = ack; m.calls = CALLS.slice();
    return m;
  };
  const synthSys = m => (m.calls.find(c => c.kind === 'synth') || {}).sys || '';

  /* ---------------- rules alone */
  console.log('Rules');
  const u = await p.evaluate(() => ({
    push: ['I disagree, A is better', "That's wrong", '我不同意', '我还是觉得 A 更好', '不对，应该选挂钩'].map(t => CP_PUSHBACK_RE.test(t)),
    notPush: ['What is wrong with the hook?', 'no', 'Make it a list', 'Which one should we pick?', '好的'].map(t => CP_PUSHBACK_RE.test(t)),
    rec: ['What do you think?', 'Which would you pick?', '你怎么看？', '你推荐哪个'].map(cpAsksForRecommendation),
    strip: cpStripPicks("Both have merits. I'd recommend B because it is faster.\n- A: works anywhere\n- 我推荐方案 B。").text,
    ob: cpObjection('- gap\nVERDICT: object\nOBJECTION: Nobody measured curved roofs.\nCITES: Campsite visit; Forum\nCRUX: preference'),
    obNone: cpObjection('- fine, no lines at all'),
    sim: [cpSimilar('Nobody measured whether the magnet holds on curved roofs.', 'Nobody has measured if the magnet holds on curved car roofs.'), cpSimilar('磁铁在弧形车顶上吸不吸得住没人测过', '没人测过磁铁在弧形车顶上能不能吸住'), cpSimilar('Felt pad scratches', 'Price is too high for students')],
    brakes: [cpBrake({ round: 1, max: 3, objs: [{ objection: 'a' }], revs: ['x'], t0: performance.now(), budget: 9e4 }), cpBrake({ round: 3, max: 3, objs: [], revs: [], t0: performance.now(), budget: 9e4 }), cpBrake({ round: 1, max: 3, objs: [], revs: [], t0: performance.now() - 1e5, budget: 9e4 }),
      cpBrake({ round: 1, max: 3, objs: [], revs: ['add a felt pad to the base', 'add a felt pad to the base.'], t0: performance.now(), budget: 9e4 })],
  }));
  check('pushback is recognised in English and Chinese', u.push.every(Boolean), JSON.stringify(u.push));
  check('a question, an instruction or a bare "no" is not pushback', u.notPush.every(x => !x), JSON.stringify(u.notPush));
  check('asking for a pick is recognised', u.rec.every(Boolean));
  check('a pick nobody asked for is taken out, the rest stays', !/recommend|推荐/.test(u.strip) && /Both have merits/.test(u.strip) && /works anywhere/.test(u.strip), u.strip);
  check("Critic's four lines are read (verdict, objection, cites, crux)", u.ob.verdict === 'object' && u.ob.cites.length === 2 && u.ob.crux === 'preference');
  check('no lines means no objection, never an invented one', u.obNone.verdict === 'ok');
  const cave = await p.evaluate(() => ['明白，挂钩绑带在树林里确实更灵活。', '既然你坚持这个方向，我们补上风险。', "You're right, the hook wins."].map(t => CP_CAVE_RE.test(t)).concat(['挂钩更便宜，但证据不支持。'].map(t => !CP_CAVE_RE.test(t))));
  check('caving is caught in Chinese too (as the 9B did it)', cave.every(Boolean), JSON.stringify(cave));
  check('the same objection reworded counts as the same, in both languages', u.sim[0] >= .6 && u.sim[1] >= .6 && u.sim[2] < .2, u.sim.map(x => x.toFixed(2)).join(' '));
  check('brakes: go on / rounds / budget / a revision that barely changed', u.brakes.join(',') === ',rounds,budget,flat', u.brakes.join(','));

  for (const local of [false, true]) {
    await engine(local);
    const tag = local ? 'local model' : 'cloud';
    console.log(`\n${local ? 'Local model' : 'Cloud API'}`);

    /* 1 · acknowledgement and state */
    await setup(false); S = { delay: 350, reviews: ['ok'] };
    let m = await ask('Which of these two directions should we pick?', { watchAck: true });
    check(`${tag}: a task is acknowledged at once, naming who does what`, /^On it: Strategist .+ then Critic reviews it\. I'll report back here\.$/.test(m.ack || '') && /On it/.test(m.ackSeen), `${m.ack} | seen: ${m.ackSeen}`);
    check(`${tag}: it ends done once the review holds`, m.state === 'done' && !m.decision, `${m.state} ${m.steps}`);

    /* 3 · flat options, then the pick on request */
    S = { reviews: ['ok'], synth: () => "Both can work. The hook fits trees, the magnet fits cars. I'd recommend the magnetic base because most campers park beside their tent." };
    m = await ask('Which of these two directions should we pick?');
    check(`${tag}: options come flat (the unasked pick is taken out)`, !/recommend/i.test(m.text) && /hook fits trees/.test(m.text) && m.flat, m.text);
    check(`${tag}: "What do you think?" is offered`, (m.chips || [])[0] === 'What do you think?', JSON.stringify(m.chips));
    check(`${tag}: the prompt tells Copilot not to pick`, /never say which option you would pick/.test(synthSys(m)));
    S = { synth: () => "One observed visit backs the car-side setup. I'd recommend a quick hang test with five campers." };
    m = await ask('Summarize the evidence so far');
    check(`${tag}: advice with no choice to make is left alone`, /I'd recommend a quick hang test/.test(m.text) && !m.flat, m.text);
    S = { synth: () => "I'd lean to the magnetic base: 11 of 14 groups camped by their car. Risk: curved roofs." };
    m = await ask('What do you think?');
    check(`${tag}: asked, Copilot gives its recommendation`, /asked for your recommendation/.test(synthSys(m)) && /lean to the magnetic/.test(m.text), m.text);

    /* 2 · hold, then update on new evidence */
    S = { synth: () => 'You are right, the hook is better. I was wrong.' };
    m = await ask('I disagree, the hook is better');
    check(`${tag}: pushback with nothing new runs no crew`, !m.steps.length && m.calls.every(c => c.kind === 'synth'), m.steps.join(','));
    check(`${tag}: the prompt says hold the view`, /PUSHBACK WITHOUT NEW EVIDENCE/.test(synthSys(m)));
    check(`${tag}: a reply that caves is replaced by the hold, citing the earlier view`, m.stance === 'hold' && m.held === 'rules' && /I'd still lean the same way, though: I'd lean to the magnetic base/.test(m.text), m.text);
    await p.evaluate(() => { node('source', { title: 'Roof test: magnet slid off 3 of 5 curved roofs', text: 'We tried it on five cars.', weight: 'observed' }, { x: -620, y: 360 }); renderAll(); });
    S = { synth: () => 'Fair. That changes things: the hook is safer for now.' };
    m = await ask('I still think the hook is better');
    check(`${tag}: new evidence reaches the model by name`, /PUSHBACK WITH NEW EVIDENCE/.test(synthSys(m)) && /Roof test: magnet slid off/.test(synthSys(m)) && m.stance === 'update');
    check(`${tag}: the reply says what was new when it didn't`, /New since my last answer: “Roof test: magnet slid off/.test(m.text), m.text);
    S = { synth: () => 'You are right.' };
    m = await ask("I don't agree, because 9 of 10 users said they camp under trees");
    check(`${tag}: a reason in your own words counts as new evidence`, m.stance === 'update' && /your reason/.test(m.text), `${m.stance} ${m.text}`);

    /* 4 · the loop and its brakes */
    await setup(false);
    S = { reviews: ['fact-now|Nobody measured whether the magnet holds on curved roofs.', 'fact-now|Nobody has measured if the magnet holds on curved car roofs.'] };
    m = await ask('Which of these two directions should we pick?');
    check(`${tag}: a fact the crew can settle gets one revision, then the same objection stops it`, m.steps.join(',') === 'muse:done,critic:review:done,muse:revise:done,critic:review:done' && m.decision && /same objection/.test(m.decision.stop), `${m.steps} | ${m.decision?.stop}`);
    const rv = m.calls.find(c => c.kind === 'revise');
    check(`${tag}: the revision gets the cards, its version and the objection, never the chat`, rv && /Your current version/.test(rv.user) && /Open objection from Critic:\nNobody measured/.test(rv.user) && !/I disagree|What do you think/.test(rv.user) && !/What do you think/.test(rv.sys));
    check(`${tag}: waiting for you, with no lean shown`, m.state === 'waiting' && m.trace.state === 'waiting' && m.decision.shown === false && m.decision.options.length === 3);
    check(`${tag}: the answer is told not to pick a side`, /Do not pick a side/.test(synthSys(m)));
    S = { reviews: ['fact-now|Curved roofs untested.', 'fact-now|Felt pad may trap grit and scratch paint.', 'fact-now|Price of the magnet is not on the board.', 'fact-now|Battery life unknown.'] };
    m = await ask('Which of these two directions should we pick?');
    const reviews = m.steps.filter(s => /review/.test(s)).length;
    check(`${tag}: the round cap is ${local ? 2 : 3}`, reviews === (local ? 2 : 3) && /after \d rounds/.test(m.decision?.stop || ''), `${reviews} reviews, ${m.decision?.stop}`);
    S = { reviews: ['fact-now|Curved roofs untested.', 'ok'] };
    m = await ask('Which of these two directions should we pick?');
    check(`${tag}: settled in round 2, no question for you`, !m.decision && m.state === 'done' && m.steps.length === 4, m.steps.join(','));
    S = { reviews: ['preference|The hook looks cheaper; tone matters more than speed here.'] };
    m = await ask('Which of these two directions should we pick?');
    check(`${tag}: a taste call stops at once and asks`, m.steps.length === 2 && m.decision?.crux === 'preference' && m.decision.options.map(o => o.label).join('|') === "Keep Strategist's version|Go with Critic's point|Decide later", m.decision?.options?.map(o => o.label).join('|'));
    S = { reviews: ['fact-test|Only a hang test with campers can say if 10 s is real.'] };
    m = await ask('Which of these two directions should we pick?');
    check(`${tag}: a test only people can answer stops at once, offering a test`, m.steps.length === 2 && m.decision?.options[2].act === 'test');

    /* confirmed direction: challenged, never replaced */
    const ids = await setup(false, { chosen: 1 });
    S = { reviews: ['confirmed|Switch to the hook instead: magnets fail on curved roofs.'] };
    m = await ask('Draft the next steps and review them');
    const still = await p.evaluate(id => board.adopted[Object.keys(board.adopted)[0]] === id, ids.dirs[1]);
    await setup(false, { chosen: 1 });
    S = { reviews: ['fact-test|Untested.'], synth: undefined };
    const swapDraft = await p.evaluate(() => cpSwapsAdopted('Switch to the Hook-and-strap lantern instead.'));
    check(`${tag}: a draft that swaps out the adopted direction counts as touching your decision`, swapDraft);
    check(`${tag}: an objection to the adopted direction asks you, and keeps it`, m.decision?.crux === 'confirmed' && m.decision.options[0].label === 'Keep the decision' && still, `${m.decision?.crux} ${still}`);

    /* 5 · a member that didn't answer */
    await setup(false); S = { workerFail: true, reviews: ['ok'] };
    m = await ask('Which of these two directions should we pick?');
    const st = m.trace?.steps?.[0] || {};
    check(`${tag}: a member that didn't answer is shown as an error, not as a finding`, st.status === 'error' && /Didn't answer/.test(st.output) && m.state === 'error', `${st.status} ${st.output} ${m.state}`);
    check(`${tag}: the answer says it`, /didn't answer this time/.test(m.text), m.text);
  }

  /* decision card: lean on request, then a choice */
  console.log('\nDecision card');
  await engine(false); await setup(false);
  S = { reviews: ['fact-now|Nobody measured curved roofs.', 'fact-now|Nobody measured curved roofs again.'] };
  let m = await ask('Which of these two directions should we pick?');
  const card = await p.evaluate(() => { const el = document.querySelector('#cpMsgs .cp-msg.ai:last-child .cp-decide'); return el && { opts: el.querySelectorAll('.cp-decide-opt').length, lean: !!el.querySelector('.cp-decide-lean'), ask: el.querySelector('.cp-decide-ask')?.textContent, sides: el.querySelectorAll('.cp-decide-sides li').length }; });
  check('the card shows both sides, three flat options and "What do you think?"', card && card.opts === 3 && card.sides === 2 && !card.lean && card.ask === 'What do you think?', JSON.stringify(card));
  await p.click('#cpMsgs .cp-msg.ai:last-child .cp-decide-ask');
  const lean = await p.evaluate(() => document.querySelector('#cpMsgs .cp-msg.ai:last-child .cp-decide-lean')?.textContent || '');
  check('asked, the card shows its lean and why, and says it is your call', /I'd lean to “Find more evidence”/.test(lean) && /Your call/.test(lean), lean);
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const [theme, zh] of [['light', false], ['dark', false], ['light', true], ['dark', true]]) {
      await p.evaluate(([theme, zh]) => { document.documentElement.dataset.theme = theme; store.set('.lang', zh ? 'zh' : 'en'); renderAll(); renderCopilot(); }, [theme, zh]);
      if (zh) { await setup(true); S = { reviews: ['fact-now|没人测过磁铁在弧形车顶上能不能吸住。', 'fact-now|没人测过磁铁在弧形车顶上能不能吸住。'], zhCite: true, synth: () => '两个方向各有道理：挂钩适合树林，磁吸适合车旁。' }; await ask('这两个方向选哪个？'); }
      else { await setup(false); S = { reviews: ['fact-now|Nobody measured curved roofs.', 'fact-now|Nobody measured curved roofs again.'] }; await ask('Which of these two directions should we pick?'); }
      await p.waitForTimeout(500);
      await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${theme}-${zh ? 'zh' : 'en'}-decision.png`) });
      await p.click('#cpMsgs .cp-msg.ai:last-child .cp-decide-ask'); await p.waitForTimeout(400);
      await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${theme}-${zh ? 'zh' : 'en'}-lean.png`) });
    }
    await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; store.set('.lang', 'en'); });
    await setup(false); S = { reviews: ['fact-now|Nobody measured curved roofs.', 'fact-now|Nobody measured curved roofs again.'] };
    await ask('Which of these two directions should we pick?');
  }
  S = { synth: () => 'Here is what I found.' };
  await p.click('#cpMsgs .cp-msg.ai:last-child .cp-decide-opt:nth-child(3)').catch(() => {});
  await p.waitForTimeout(300);
  for (let i = 0; i < 200 && await p.evaluate(() => copilotStreaming); i++) await p.waitForTimeout(100);
  const after = await p.evaluate(() => { const ai = board.copilot.filter(x => x.role === 'ai'); const d = ai.find(x => x.decision)?.decision; const lastUser = board.copilot.filter(x => x.role === 'user').at(-1); return { chosen: d?.chosen, user: lastUser?.text, chosenLine: !!document.querySelector('.cp-decide.is-done .cp-decide-chosen') }; });
  check('choosing records it, and "Find more evidence" asks for it in your words', after.chosen === 2 && /^Find evidence that settles this: Nobody measured/.test(after.user || '') && after.chosenLine, JSON.stringify(after));

  /* 6 · nothing from nowhere */
  console.log('\nOrigins');
  await setup(false); S = { synth: () => 'Added a checklist.\n```actions\n[{"action":"create","cardType":"note","title":"Packing checklist","text":"Lantern, spare battery, felt pad."}]\n```' };
  await p.evaluate(() => { sel = []; });
  m = await ask('Put a packing checklist on the board');
  const made = await p.evaluate(() => { const n = board.nodes.find(x => x.title === 'Packing checklist'); return n && { fromAsk: n.fromAsk, noInputs: !!n.noInputs, line: fromLineHTML(n) }; });
  check('a card Copilot makes with no card behind it names the ask', made && /Put a packing checklist/.test(made.fromAsk || '') && /From your ask/.test(made.line), JSON.stringify(made));
  const noAsk = await p.evaluate(() => { sel = []; const r = withProv({ who: 'scout' }, () => dispatchCanvasActions([{ action: 'create', cardType: 'note', title: 'Orphan note', text: 'x' }], { by: 'scout' })); const n = board.nodes.find(x => x.title === 'Orphan note'); return n && { noInputs: !!n.noInputs, line: fromLineHTML(n) }; });
  check('with no ask either, it says it is an assumption', noAsk && noAsk.noInputs && /No inputs: an assumption/.test(noAsk.line), JSON.stringify(noAsk));

  check('no page errors', !errs.length, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
