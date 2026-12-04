#!/usr/bin/env node
/* Project context: what the AI is told about a board, kept where you can check and fix it.
 * Runs the two acceptance scenarios on the "Inventory sync" sample (old schedule: launch in week 16, option B chosen,
 * vendor API opens week 12 at the earliest, two weeks to integrate), against a scripted Cloud API so it is deterministic.
 * 1. "We'd like to see the flow in week 8, mock data is fine": the words are kept, nothing changes, the launch stays
 *    week 16 (even when the model calls it a launch). A reading that was wrong is corrected from "launch" to "demo",
 *    which puts the launch back. Asking "can B still make the launch?" turns on that line, so Copilot asks once: demo or
 *    launch? Answering "demo" adds the demo; the question is then answered with the context it was sent (checked in the
 *    request and in the reply's "What this answer used").
 * 2. "The launch moves to week 8 too, with live stock on the day": applied at once, old value kept, the clash with the API
 *    date is shown, B is flagged on its card and in Decisions with the reason and grounds it was decided on. The same
 *    question again: the two replies each keep their own schedule, reasons and evidence. Undo puts it all back.
 * Also: one line on the canvas, per-board storage across a reload and a board switch, light/dark, English/Chinese.
 *   node tests/project-context.cjs        SHOTS=dir node tests/project-context.cjs  (saves screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const sse = t => String(t || ' ').match(/[\s\S]{1,40}/g).map(c => 'data: ' + JSON.stringify({ choices: [{ delta: { content: c } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

async function run(b, base, { lang, theme }) {
  const zh = lang === 'zh', T = (e, z) => zh ? z : e;
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
  const sent = []; let readAs = null;
  await c.route('https://mock.api/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/\/models/.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ data: [{ id: 'mock' }] }) });
    const body = JSON.parse(req.postData() || '{}'), sys = (body.messages || []).find(m => m.role === 'system')?.content || '';
    if (/You read one piece of project material/.test(sys)) {
      const u = JSON.stringify(body.messages);
      /* the model reads the vague line as a launch: the guard must keep it vague */
      const items = readAs && u.includes(readAs.match) ? readAs.items : [];
      return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: cors, body: sse(JSON.stringify({ items })) });
    }
    if (!/You are Lumen Copilot/.test(sys)) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: cors, body: sse('{}') });
    sent.push(sys);
    const reply = T(sys.includes('NEEDS REVIEW') ? 'No. The launch is now week 8, and the API opens in week 12 at the earliest.' : 'Yes. The API is ready by week 14, before the week 16 launch; the week 8 demo can use mock data.',
      sys.includes('NEEDS REVIEW') ? '赶不上。正式上线现在是第 8 周，而接口最早第 12 周才开放。' : '赶得上。接口第 14 周就绪，早于第 16 周上线；第 8 周的演示可以用模拟数据。');
    return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: cors, body: sse(reply) });
  });
  await c.addInitScript(([lang, theme]) => { try { if (!sessionStorage.getItem('pc-init')) { sessionStorage.setItem('pc-init', '1'); localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(lang)); localStorage.setItem('vellum-lumen.v1.theme', JSON.stringify(theme)); localStorage.setItem('vellum-lumen.v1.api', JSON.stringify({ enabled: true, baseUrl: 'https://mock.api/v1', model: 'mock', key: 'k' })); localStorage.setItem('vellum-lumen.v1.aiPref', JSON.stringify('api')); } } catch {} }, [lang, theme]);
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html?sample=launch'); await p.waitForTimeout(2200);
  const tag = `${theme}-${lang}`, shot = async n => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${tag}-${n}.png`) }); };
  const btn = () => p.evaluate(() => { const b = $('pcBtn'), d = $('decBtn'), r = b.getBoundingClientRect(), rd = d.getBoundingClientRect(); return { shown: !b.hidden, dot: !!b.querySelector('.pc-bd:not([hidden])'), label: b.getAttribute('aria-label') || '', tip: b.title, w: Math.round(r.width), left: r.left, afterDec: r.left >= rd.right - 1 && Math.abs(r.top - rd.top) < 4, open: !$('pcPanel').hidden }; });
  const wait = ms => p.waitForTimeout(ms);

  let b0 = await btn();
  check(`[${tag}] the entry is one icon beside Decisions on the left, named by its tooltip, closed, no dot`, b0.shown && b0.w <= 34 && b0.afterDec && b0.left < 600 && b0.tip === T('Project context', '项目上下文') && !b0.dot && !b0.open, JSON.stringify(b0));
  await shot('0-line');

  /* ── scenario 1 ── */
  readAs = { match: zh ? '想看看' : 'like to see', items: [{ type: 'launch', week: 8, quote: zh ? '第 8 周想看看操作流程' : 'we would like to see the flow in week 8' }] };
  await p.evaluate(t => { const n = node('source', { kind: t.k, weight: 'reported', title: t.title, text: t.text }, { x: 60, y: 1000 }); renderAll(); persist(); },
    { k: T('Email', '邮件'), title: T('Client email (Monday)', '客户邮件（周一）'), text: T('We would like to see the flow in week 8, mock data is fine.', '第 8 周想看看操作流程，用模拟数据就行。') });
  await wait(2200);
  const s1 = await p.evaluate(() => { const P = pctx(); return { open: P.changes.filter(c => c.kind === 'open' && c.status === 'open').map(c => ({ w: c.to.week, q: c.to.quote, lean: c.to.lean })), launch: pcItems().find(i => i.type === 'launch')?.week }; });
  check(`[${tag}] a vague "see it in week 8" changes nothing: its words are kept, the launch stays week 16 (the model's "launch" is overruled)`, s1.open.length === 1 && s1.open[0].w === 8 && s1.launch === 16 && s1.open[0].lean === 'demo', JSON.stringify(s1));
  b0 = await btn();
  check(`[${tag}] the icon quietly gets a dot; its label says one line is unclear`, b0.dot && /1/.test(b0.label) && !b0.open, JSON.stringify(b0));
  await p.click('#pcBtn'); await wait(450);
  const pan = await p.evaluate(() => ({ secs: [...document.querySelectorAll('#pcPanel .pc-sec>.dv-k')].map(x => x.textContent), said: document.querySelector('#pcPanel .pc-ch.open .pc-said')?.textContent, keep: document.querySelector('#pcPanel .pc-ch.open .pc-keep')?.textContent, items: [...document.querySelectorAll('#pcPanel .pc-it .pc-tt')].map(x => x.textContent), head: document.querySelector('#pcPanel .pc-head').innerText.trim(), nums: document.querySelectorAll('#pcPanel .pc-n').length, decs: document.querySelectorAll('#pcPanel .pc-drow').length, dot: !!$('pcBtn').querySelector('.pc-bd:not([hidden])'), at: Math.round($('pcPanel').getBoundingClientRect().left) }));
  check(`[${tag}] open under the icon on the left: constraints, then changes; no subtitle, no numbers, no copy of the decisions`, pan.secs.length === 2 && pan.items.length === 3 && pan.items[0] === T('Launch in week 16', '第 16 周正式上线') && pan.head === T('Project context', '项目上下文') && !pan.nums && !pan.decs && pan.at < 40, JSON.stringify(pan));
  check(`[${tag}] the line kept as said still waits for you, so the dot stays while it is open`, pan.dot, JSON.stringify(pan));
  check(`[${tag}] the unclear line shows as said, and that the launch stays week 16`, pan.said === T('We would like to see the flow in week 8, mock data is fine.', '第 8 周想看看操作流程，用模拟数据就行。') && /16/.test(pan.keep || ''), JSON.stringify(pan));
  check(`[${tag}] the unclear line's source goes to its card instead of repeating its words`, await p.evaluate(() => { const ch = document.querySelector('#pcPanel .pc-ch.open'); return !ch.querySelector('[data-pc-src]') && !!ch.querySelector('[data-dv-go]'); }));
  await p.click('#pcPanel .pc-it [data-pc-src]'); await wait(300);
  check(`[${tag}] the source's own words open in place, the quoted part marked`, await p.evaluate(() => !!document.querySelector('#pcPanel .pc-quote mark')));
  await shot('1-panel-unclear');

  /* a reading that was wrong: "launch" corrected to "demo" puts the launch back and adds the demo */
  const mis = await p.evaluate(() => { const e = board.nodes.find(n => /客户邮件|Client email/.test(n.title)); pcIngest(e, [{ type: 'launch', week: 8, quote: e.text.split(/[，,]/)[0], moved: true }], 'model'); renderAll(); return { launch: pcItems().find(i => i.type === 'launch').week, id: pctx().changes.filter(c => c.status === 'applied').at(-1).id, flag: board.nodes.find(n => n.letter === 'B').review?.change?.to }; });
  check(`[${tag}] (a misread, injected) applied at once with B flagged, so it can be corrected`, mis.launch === 8 && /8/.test(mis.flag || ''), JSON.stringify(mis));
  await p.click(`#pcPanel [data-pc-ch="${mis.id}"] [data-pc-fix]`); await wait(300);
  await p.selectOption(`#pcPanel [data-pc-ch="${mis.id}"] [data-pc-f="type"]`, 'demo'); await wait(300);
  await shot('2-correct-form');
  await p.click('#pcPanel [data-pc-save]'); await wait(500);
  const fx = await p.evaluate(() => ({ launch: pcItems().find(i => i.type === 'launch')?.week, demo: pcItems().find(i => i.type === 'demo')?.week, review: board.nodes.find(n => n.letter === 'B').review || null, kind: [...document.querySelectorAll('#pcPanel .pc-ch .pc-kind')].map(x => x.textContent) }));
  check(`[${tag}] corrected to demo: launch back to week 16, demo in week 8, B no longer flagged`, fx.launch === 16 && fx.demo === 8 && !fx.review, JSON.stringify(fx));
  /* take the correction back to run the question flow from the unclear line */
  await p.evaluate(() => { const P = pctx(); const c = P.changes.filter(x => x.status === 'applied' && x.corrected).at(-1); pcUndo(c.id, { quiet: true }); const o = P.changes.find(x => x.kind === 'open'); o.status = 'open'; delete o.skipAsk; renderAll(); });
  check(`[${tag}] (reset) back to the unclear line, demo gone`, await p.evaluate(() => !pcItems().some(i => i.type === 'demo') && pcItems().find(i => i.type === 'launch').week === 16));

  /* Copilot: the question turns on the unclear line, so it asks once */
  await p.evaluate(() => openCopilot(true)); await wait(400);
  const Q = T('Can B still make the launch?', 'B 还赶得上正式上线吗？');
  await p.evaluate(q => sendCopilotMessage(q), Q); await wait(700);
  const ask = await p.evaluate(() => { const m = board.copilot.at(-1); return { ask: !!m.pcAsk, text: m.text, btns: [...document.querySelectorAll('.cp-pcas .dv-act')].map(x => x.textContent) }; });
  check(`[${tag}] the answer turns on the unclear line: Copilot asks "demo or launch?" with both readings, no model call`, ask.ask && sent.length === 0 && ask.btns.length === 3 && /8/.test(ask.text) && /16/.test(ask.text) && /12/.test(ask.text), JSON.stringify({ ...ask, sent: sent.length }));
  await shot('3-copilot-asks');
  await p.click('.cp-pcas [data-cp-pcas$=":demo"]'); await wait(2500);
  const a1 = await p.evaluate(() => { const m = board.copilot.at(-1); return { text: m.text, ref: m.ctxRef, users: board.copilot.filter(x => x.role === 'user').length, demo: pcItems().find(i => i.type === 'demo')?.week }; });
  check(`[${tag}] "demo" adds the demo and the question is answered (asked once, not twice)`, a1.demo === 8 && sent.length === 1 && a1.users === 1 && /16/.test(a1.text), JSON.stringify({ t: a1.text, u: a1.users, d: a1.demo, s: sent.length }));
  const req1 = sent[0] || '';
  check(`[${tag}] the request carries the context first: launch week 16, demo week 8, API week 12, 2 weeks, B and why`, req1.indexOf('PROJECT CONTEXT') > 0 && req1.indexOf('PROJECT CONTEXT') < req1.indexOf('Selected cards') && req1.includes(T('Launch in week 16', '第 16 周正式上线')) && req1.includes(T('Demo in week 8', '第 8 周演示')) && /12/.test(req1) && req1.includes(T('chosen because', 'chosen because')), req1.slice(0, 600));
  check(`[${tag}] the constraints are not sent twice (memory block skips them when the context is there)`, (req1.match(/Hard constraints for this project/g) || []).length === 0);
  check(`[${tag}] the reply keeps what it used: constraints in order, decision, evidence with quotes`, a1.ref && a1.ref.items[0].title === T('Launch in week 16', '第 16 周正式上线') && a1.ref.items.some(i => i.title === T('Demo in week 8', '第 8 周演示')) && a1.ref.decisions[0]?.letter === 'B' && !a1.ref.decisions[0].review && a1.ref.evidence.some(e => /12/.test(e.quote)), JSON.stringify(a1.ref || {}).slice(0, 400));
  await p.evaluate(() => { const d = [...document.querySelectorAll('.cp-ref')].at(-1); d.open = true; d.scrollIntoView({ block: 'nearest' }); }); await wait(400);
  check(`[${tag}] "What this answer used" opens under the reply`, await p.evaluate(() => [...document.querySelectorAll('.cp-ref')].at(-1)?.querySelectorAll('.cp-ref-l li').length >= 4));
  await shot('4-answer-1-used');

  /* ── scenario 2 ── */
  await p.evaluate(() => { openCopilot(false); pcSetOpen(false); }); await wait(400);
  await p.evaluate(t => { node('source', { kind: t.k, weight: 'reported', title: t.title, text: t.text }, { x: 60, y: 1300 }); renderAll(); persist(); },
    { k: T('Email', '邮件'), title: T('Client email (Thursday)', '客户邮件（周四）'), text: T('The launch moves to week 8 too, and on the day it must sync live stock automatically.', '正式上线也提前到第 8 周，当天必须自动同步真实库存。') });
  await wait(2200);
  const s2 = await p.evaluate(() => { const B = board.nodes.find(n => n.letter === 'B'); return { launch: pcItems().find(i => i.type === 'launch'), req: pcItems().find(i => i.type === 'requirement'), clash: pcClashes(pcItems()).map(c => c.why), review: B.review, flag: nodeEl(B.id).querySelector('.pc-cflag')?.textContent || '', line: document.querySelector('#pcPanel .pc-ft b')?.textContent }; });
  check(`[${tag}] the plain change is applied at once: launch week 8, old value kept, a new must-have`, s2.launch.week === 8 && s2.launch.hist.at(-1).week === 16 && s2.req?.week === 8 && s2.req.real, JSON.stringify(s2.launch));
  check(`[${tag}] the clash with the API date is named: week 12 plus 2 weeks, week 14 at the earliest`, s2.clash.length >= 1 && /14/.test(s2.clash[0]), JSON.stringify(s2.clash));
  check(`[${tag}] B is flagged on its card with what changed, nothing about B changed on its own`, /16/.test(s2.flag) && /8/.test(s2.flag) && await p.evaluate(() => board.adopted[board.nodes.find(n => n.type === 'idea').id] === board.nodes.find(n => n.letter === 'B').id), s2.flag);
  check(`[${tag}] B's review keeps the reason and the context it was decided in`, s2.review && /14/.test(s2.review.why) && s2.review.ctx.some(x => x.title === T('Launch in week 16', '第 16 周正式上线')) && s2.review.rests.length >= 2, JSON.stringify(s2.review || {}).slice(0, 300));
  b0 = await btn();
  check(`[${tag}] the icon gets a dot and says 2 updates; the panel stays closed`, b0.dot && /2/.test(b0.label) && !b0.open, JSON.stringify(b0));
  await shot('5-line-updated-flag');
  await p.click('#pcBtn'); await wait(450);
  const top = await p.evaluate(() => { const two = [...document.querySelectorAll('#pcPanel .pc-ch')].slice(0, 2); return { ft: two.find(c => c.querySelector('.pc-from'))?.querySelector('.pc-ft').innerText || '', aff: two.every(c => c.querySelector('.pc-dec')), kinds: two.filter(c => c.querySelector('.pc-kind')).length, clashLines: document.querySelectorAll('#pcPanel .pc-clash').length, dot: !!$('pcBtn').querySelector('.pc-bd:not([hidden])') }; });
  check(`[${tag}] opened: the changes say old → new once, name B, carry no label the body already says; one clash line; the dot clears`, /16/.test(top.ft) && /8/.test(top.ft) && top.aff && top.kinds === 0 && top.clashLines === 1 && !top.dot, JSON.stringify(top));
  await shot('6-panel-after');
  await p.click('#pcPanel .pc-ch .pc-dec'); await wait(600);
  check(`[${tag}] B on a change opens Decisions in the same place; the context panel steps away`, await p.evaluate(() => decOpen && !pcOpen && $('pcPanel').hidden));
  const dv = await p.evaluate(() => ({ st: document.querySelector('.dv-dec .dv-st')?.textContent, rv: document.querySelector('.dv-dec .pc-rv')?.textContent || '', btn: $('decBtn').title }));
  check(`[${tag}] Decisions: B reads Review needed, with what changed, why it was chosen, the context and grounds then`, dv.st === T('Review needed', '待复核') && /16/.test(dv.rv) && /14/.test(dv.rv) && dv.rv.includes(T('Why you chose it then', '当初为什么选它')), JSON.stringify(dv));
  await shot('7-decision-review');
  await p.click('#pcBtn'); await wait(400);
  check(`[${tag}] and the other way round: the context icon closes Decisions; Esc closes the panel`, await p.evaluate(() => pcOpen && !decOpen) && (await p.keyboard.press('Escape'), await wait(350), await p.evaluate(() => !pcOpen && $('pcPanel').hidden && !$('app').classList.contains('dv-on'))));

  await p.evaluate(() => openCopilot(true)); await wait(300);
  await p.evaluate(q => sendCopilotMessage(q), Q); await wait(2500);
  const a2 = await p.evaluate(() => { const ai = board.copilot.filter(m => m.role === 'ai' && m.ctxRef); return { n: ai.length, r1: ai[0].ctxRef, r2: ai.at(-1).ctxRef, t2: ai.at(-1).text }; });
  const req2 = sent.at(-1) || '';
  check(`[${tag}] asked again: no question this time, the request carries week 8, the clash and B's review`, sent.length === 2 && req2.includes(T('Launch in week 8', '第 8 周正式上线')) && req2.includes('NEEDS REVIEW') && /Clashes/.test(req2), req2.slice(0, 500));
  check(`[${tag}] the two replies keep their own schedule, reasons and evidence`, a2.n === 2 && a2.r1.items[0].title === T('Launch in week 16', '第 16 周正式上线') && a2.r2.items[0].title === T('Launch in week 8', '第 8 周正式上线') && a2.r2.items[0].was === T('Launch in week 16', '第 16 周正式上线') && !a2.r1.decisions[0].review && !!a2.r2.decisions[0].review && a2.r2.clashes.length && a2.r1.decisions[0].why === a2.r2.decisions[0].why, JSON.stringify({ r1: a2.r1.items.map(i => i.title), r2: a2.r2.items.map(i => i.title) }));
  await p.evaluate(() => { const d = [...document.querySelectorAll('.cp-ref')].at(-1); d.open = true; document.querySelector('#cpMsgs').scrollTop = 1e6; }); await wait(400);
  await shot('8-answer-2-used');
  await p.evaluate(() => openCopilot(false)); await wait(300);

  /* persists per board: a reload, then a board switch and back */
  await p.reload(); await wait(2200);
  check(`[${tag}] after a reload the context is restored: launch week 8 with its history, B still flagged`, await p.evaluate(() => pcItems().find(i => i.type === 'launch').week === 8 && pcItems().find(i => i.type === 'launch').hist.length >= 1 && !!board.nodes.find(n => n.letter === 'B').review && board.copilot.filter(m => m.ctxRef).length === 2));
  const sw = await p.evaluate(async () => { const id = board.id; const nb = blank('Other'); store.set('.board.' + nb.id, nb); const l = store.get('.list', []); l.unshift({ id: nb.id, title: 'Other', updated: NOW() }); store.set('.list', l); await switchBoard(nb.id); await new Promise(r => setTimeout(r, 400));
    const other = { items: pcItems().length, hidden: $('pcBtn').hidden }; await switchBoard(id); await new Promise(r => setTimeout(r, 400)); return { other, back: pcItems().find(i => i.type === 'launch')?.week }; });
  check(`[${tag}] another board has its own (empty) context, and with nothing to read no icon; switching back restores this one`, sw.other.items === 0 && sw.other.hidden && sw.back === 8, JSON.stringify(sw));

  /* undo puts it all back */
  const un = await p.evaluate(() => { const P = pctx(); for (const c of P.changes.filter(x => x.status === 'applied' && x.src?.title && /周四|Thursday/.test(x.src.title)).reverse()) pcUndo(c.id, { quiet: true }); renderAll(); const B = board.nodes.find(n => n.letter === 'B'); return { launch: pcItems().find(i => i.type === 'launch').week, req: pcItems().some(i => i.type === 'requirement'), review: !!B.review }; });
  check(`[${tag}] Undo takes the change back: launch week 16, no new must-have, B no longer flagged`, un.launch === 16 && !un.req && !un.review, JSON.stringify(un));
  /* editing and priority */
  const ed = await p.evaluate(() => { const it = pcItems()[1]; pcMove(it.id, -1); const first = pcItems()[0].id === it.id; pcMove(it.id, 1); return first && pcItems()[1].id === it.id; });
  check(`[${tag}] priority moves up and down`, ed);
  /* a crew card never changes the context by itself: it becomes a suggestion the person applies or dismisses */
  await p.evaluate(t => { const n = node('note', { by: 'critic', title: t.title, text: t.text }, { x: 60, y: 1400 }); n.prov = { ...(n.prov || {}), author: 'critic' }; renderAll(); persist(); },
    { title: T('Crew note', '团队成员便签'), text: T('The launch moves to week 9.', '正式上线改到第 9 周。') });
  await wait(2200);
  const cr = await p.evaluate(() => { const B = board.nodes.find(n => n.type === 'direction' && n.letter === 'B'); return { launch: pcItems().find(i => i.type === 'launch')?.week, prop: pcProposed().map(c => [c.to.type, c.to.week]), review: !!(B?.review && !B.review.done) }; });
  check(`[${tag}] a crew note saying "launch moves to week 9" changes nothing: it waits as a suggestion`, cr.launch === 16 && cr.prop.length === 1 && cr.prop[0][0] === 'launch' && cr.prop[0][1] === 9 && !cr.review, JSON.stringify(cr));
  const req = await p.evaluate(() => pcForRequest('can B make it?', [])?.text || '');
  check(`[${tag}] the model is told it is a suggestion, not a constraint`, /Suggested by the crew, not applied/.test(req) && !/^\d+\. Launch in week 9/m.test(req), req.slice(0, 300));
  await p.evaluate(() => pcSetOpen(true)); await wait(300);
  const btns = await p.evaluate(() => { const a = document.querySelector('#pcPanel .pc-ch.propose .dv-acts'); return a ? [...a.querySelectorAll('button')].map(b => b.dataset.pcApply ? 'apply' : b.dataset.pcDismiss ? 'dismiss' : '?') : []; });
  check(`[${tag}] the suggestion shows Dismiss, then Apply on the right`, btns.join() === 'dismiss,apply', JSON.stringify(btns));
  await shot('7-crew-suggestion');
  await p.click('#pcPanel [data-pc-apply]'); await wait(400);
  const ap = await p.evaluate(() => ({ launch: pcItems().find(i => i.type === 'launch')?.week, by: pctx().changes.filter(c => c.status === 'applied').at(-1)?.by, prop: pcProposed().length }));
  check(`[${tag}] Apply makes it a change by the person`, ap.launch === 9 && ap.by === 'you' && ap.prop === 0, JSON.stringify(ap));
  const ud = await p.evaluate(() => { const c = pctx().changes.filter(c => c.status === 'applied').at(-1); pcUndo(c.id, { quiet: true }); return { launch: pcItems().find(i => i.type === 'launch')?.week, prop: pcProposed().length }; });
  check(`[${tag}] Undo puts it back as a suggestion`, ud.launch === 16 && ud.prop === 1, JSON.stringify(ud));
  await p.evaluate(() => renderPctx(true)); await p.click('#pcPanel [data-pc-dismiss]'); await wait(300);
  check(`[${tag}] Dismiss sets it aside`, await p.evaluate(() => pcProposed().length === 0 && pcItems().find(i => i.type === 'launch')?.week === 16));
  await p.evaluate(() => pcSetOpen(false));
  check(`[${tag}] no page errors`, errs.length === 0, errs.join(' | '));
  await c.close();
}
(async () => {
  const srv = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); } r.writeHead(404); r.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch();
  try {
    const combos = process.env.ALL || SHOTS ? [['zh', 'light'], ['en', 'light'], ['zh', 'dark'], ['en', 'dark']] : [['zh', 'light'], ['en', 'dark']];
    for (const [lang, theme] of combos) await run(b, base, { lang, theme });
    /* reading: rules alone */
    const p = await (await b.newContext()).newPage(); await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(1500);
    const ex = await p.evaluate(() => ({ a: pcExtract('原定第 16 周正式上线。第 15 周内部验收。'), b: pcExtract('库存接口最早第 12 周开放，开放前只能提供测试文档。'), c: pcExtract('接口开放后还需两周对接和联调。'), d: pcExtract('正式上线也提前到第 8 周，当天必须自动同步真实库存。'), e: pcExtract('第 8 周想看看操作流程，用模拟数据就行。'), f: pcExtract('Launch planned for week 16. We want a demo in week 6.'), g: pcExtract('今天天气不错，第 3 周我们聚餐。') }));
    check('rules: launch week 16; an unnamed week 15 is left alone', ex.a.length === 1 && ex.a[0].type === 'launch' && ex.a[0].week === 16, JSON.stringify(ex.a));
    check('rules: the API opens in week 12 at the earliest', ex.b.length === 1 && ex.b[0].type === 'dependency' && ex.b[0].week === 12 && ex.b[0].earliest, JSON.stringify(ex.b));
    check('rules: two weeks to integrate', ex.c.length === 1 && ex.c[0].type === 'effort' && ex.c[0].dur === 2, JSON.stringify(ex.c));
    check('rules: launch moved to week 8, plus a must-have on that day needing real data', ex.d.length === 2 && ex.d[0].type === 'launch' && ex.d[0].week === 8 && ex.d[0].moved && ex.d[1].type === 'requirement' && ex.d[1].week === 8 && ex.d[1].real, JSON.stringify(ex.d));
    check('rules: "want to see it in week 8" is unclear, kept as said', ex.e.length === 1 && ex.e[0].type === 'open' && ex.e[0].week === 8, JSON.stringify(ex.e));
    check('rules: English launch and demo', ex.f.length === 2 && ex.f[0].type === 'launch' && ex.f[1].type === 'demo' && ex.f[1].week === 6, JSON.stringify(ex.f));
    check('rules: a dinner in week 3 is not a constraint', ex.g.length === 0, JSON.stringify(ex.g));
    const mc = await p.evaluate(() => pcCheckModel([{ type: 'launch', week: 8, quote: '第 8 周想看看操作流程' }, { type: 'launch', week: 9, quote: '正式上线也提前到第 8 周' }, { type: 'demo', week: 8, quote: '不存在的话' }], '第 8 周想看看操作流程，用模拟数据就行。正式上线也提前到第 8 周'));
    check('model guard: a vague line stays unclear, a week not in its quote and a made-up quote are dropped', mc.ok.length === 1 && mc.ok[0].type === 'open' && mc.probs.length === 2, JSON.stringify(mc));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})();
