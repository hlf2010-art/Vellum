#!/usr/bin/env node
/* Copilot calibration from feedback (2026-12-04): a style cue shapes this answer; only a repeated or explicit one is learned,
 * as a learning card the person keeps (Remember) or ignores; "this time" is never learned; the opposite cue resets the count;
 * stakes beat brevity; small-model habits (an offer after a done task, unasked work on a read-only ask) are trimmed by rules.
 * Drives the real Vellum-Lumen.html against a scripted model endpoint.
 *
 *   node tests/copilot-calibration.cjs
 *   SHOTS=dir node tests/copilot-calibration.cjs   (also saves the learning card in light and dark, English and Chinese)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html'), SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; };
let REPLY = 'An answer.'; const prompts = [];
function serve() {
  return new Promise(res => {
    const s = http.createServer((q, r) => {
      if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); }
      if (q.url.startsWith('/v1/chat/completions')) {
        let body = ''; q.on('data', d => body += d); q.on('end', () => {
          const j = JSON.parse(body || '{}'); const sys = (j.messages || []).filter(m => m.role === 'system').map(m => String(m.content)).join('\n');
          prompts.push(sys);
          const out = /Sub-agent protocol/.test(sys) ? '- A finding.' : REPLY;
          if (j.max_tokens === 1 && !j.stream) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          if (!j.stream) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ choices: [{ message: { content: out } }] })); }
          r.writeHead(200, { 'Content-Type': 'text/event-stream' });
          r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`); r.end('data: [DONE]\n\n');
        }); return;
      }
      r.writeHead(404); r.end();
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}
(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route(/wikipedia|wikimedia|duckduckgo|bing\.com|google/, r => r.abort());
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
  await p.evaluate(u => { apiCfg = { enabled: true, baseUrl: u, model: 'stub', key: 'local', daily: 100000 }; aiPref = 'api'; setApiHealth('ok', {}); }, base + '/v1');

  /* ---- cues and scope */
  const cues = await p.evaluate(() => ['Shorter please', 'Keep it short this time', 'Always keep answers short', '以后回答简短一点', '这次简短点', 'Go deeper on this', 'I know, you already said that', 'Stop asking, just do it', 'What is this card saying?'].map(t => [t, cpStyleCue(t)]));
  const cue = t => (cues.find(x => x[0] === t) || [])[1];
  check('a bare "shorter" is a cue of unsure scope', cue('Shorter please')?.kinds.join() === 'short' && cue('Shorter please').scope === 'unsure', JSON.stringify(cue('Shorter please')));
  check('"this time" is a one-off', cue('Keep it short this time')?.scope === 'once' && cue('这次简短点')?.scope === 'once');
  check('"always" and "以后" are durable', cue('Always keep answers short')?.scope === 'always' && cue('以后回答简短一点')?.scope === 'always');
  check('deep, no-recap and just-do cues are read', cue('Go deeper on this')?.kinds[0] === 'deep' && cue('I know, you already said that')?.kinds[0] === 'norecap' && cue('Stop asking, just do it')?.kinds.includes('justdo'));
  check('an ordinary question is not a cue', cue('What is this card saying?') === null);

  /* ---- learning: once never, always at once, bare cues need 3 over 2 sittings, the opposite resets, a snooze after asking */
  const learn = await p.evaluate(() => {
    board = blank('Calibration'); const now = Date.now(), H = 3600e3, M = 60e3, out = {};
    const seed = (k, ...ago) => { store.set('.styleSeen', { [k]: ago.map(a => ({ t: now - a, b: board.id, ctx: 'quick' })) }); store.set('.styleAsked', {}); };
    const turn = (txt, work = false) => cpStyleLearn(cpStyleTurn(txt, { work }));
    seed('short'); out.once = [turn('Keep it short this time'), turn('short this time please'), turn('this time, shorter')].filter(Boolean).length;
    seed('short', 5 * M, 2 * M); out.oneSitting = turn('Shorter');
    seed('short', 3 * H, 3 * H - 5 * M); out.c3 = turn('Too long');
    out.card = out.c3 && { scope: out.c3.scope, kind: out.c3.kind, text: out.c3.text };
    out.snoozed = turn('shorter');
    seed('short', 3 * H, 2 * H); turn('Go deeper'); out.afterDeep = turn('shorter'); out.deepSeen = (store.get('.styleSeen', {}).short || []).length;
    seed('short', 3 * H, 2 * H); store.set('.styleSeen', { short: [{ t: now - 3 * H, b: 'other', ctx: 'quick' }, { t: now - 2 * H, b: board.id, ctx: 'quick' }] }); out.twoBoards = turn('tl;dr')?.scope;
    seed('short'); out.always = turn('From now on, keep answers short');
    seed('short'); out.alwaysWork = turn('Always keep answers short', true);
    return out;
  });
  check('three bare cues in one sitting offer no card', !learn.oneSitting);
  check('"this time" is never learned', learn.once === 0, JSON.stringify(learn.once));
  check('three bare cues over two sittings offer a learning card for this board', !!learn.card && learn.card.kind === 'memory' && learn.card.scope === 'board', JSON.stringify(learn.card));
  check('the card is worded for its context and keeps the stakes rule', /Quick questions/.test(learn.card?.text || '') && /could change a decision/.test(learn.card?.text || ''), learn.card?.text);
  check('once asked, the same lesson is not offered again for a while', !learn.snoozed && !learn.snoozed2);
  check('the opposite cue resets the count', !learn.afterDeep && learn.deepSeen === 1, JSON.stringify([learn.afterDeep, learn.deepSeen]));
  check('the same cue on two boards is offered for all boards', learn.twoBoards === 'studio', learn.twoBoards);
  check('"from now on" offers a card at once, for all boards', learn.always?.scope === 'studio');
  check('crew work gets its own wording', /Crew answers/.test(learn.alwaysWork?.text || ''), learn.alwaysWork?.text);

  /* ---- stakes, tidy, done turns */
  const misc = await p.evaluate(() => {
    board = blank('Lantern'); const claim = node('idea', { title: 'Hands-free', text: 'Hands-free lantern' }, { x: 0, y: 0 });
    const d = node('direction', { idea: claim.id, letter: 'A', title: 'Magnet', text: 'Magnet base', test: 'under 5 s' }, { x: 0, y: 400 });
    const noDecision = cpHighStakes('Short answer: do we order samples?'); adopt(d);
    const stakes = cpStyleTurn('Short answer: do we order samples?'), low = cpStyleTurn('What colour is the strap?');
    const m1 = { text: 'Here is the plan.\n\n1. Roof test.\n\nWould you like me to add it to the board?' }; cpAttentionTidy(m1, { ask: 'Write the test plan', delegated: true });
    const m2 = { text: 'It says hikers report slipping.', proposals: [{ kind: 'note', title: 'x', text: 'y' }], chips: ['Fork it'] }; cpAttentionTidy(m2, { ask: 'What is this card saying?' });
    const m3 = { text: 'The magnet wins on speed.\n\nLet me know if you need anything else.' }; cpAttentionTidy(m3, { ask: 'Compare them' });
    const m4 = { text: 'Should we test on aluminium first?' }; cpAttentionTidy(m4, { ask: 'Compare them' });
    return { noDecision, stakes: stakes.stakes, block: stakes.block, low: low.stakes, m1: m1.text, m2: [m2.proposals.length, m2.chips.length], m3: m3.text, m4: m4.text,
      doneEn: CP_DONE_RE.test("Thanks, that's all I needed."), doneZh: CP_DONE_RE.test('好的，就这样，谢谢。'), notDone: CP_DONE_RE.test('Thanks, but what about the poles?') };
  });
  check('no decision on the board, no stakes', misc.noDecision === false);
  check('a turn about a made decision carries the stakes rule', misc.stakes && /touches a decision/.test(misc.block) && /Keep this answer short/.test(misc.block), misc.block);
  check('a small question about a decided board is not high stakes', misc.low === false);
  check('a handed-over task loses the closing offer', misc.m1 === 'Here is the plan.\n\n1. Roof test.', JSON.stringify(misc.m1));
  check('a read-only ask loses unasked proposals and chips', misc.m2.join() === '0,0');
  check('filler closers go; a real question stays', misc.m3 === 'The magnet wins on speed.' && misc.m4 === 'Should we test on aluminium first?', JSON.stringify([misc.m3, misc.m4]));
  check('a closing thanks is a done turn; a thanks with a question is not', misc.doneEn && misc.doneZh && !misc.notDone);

  /* ---- end to end: the cue reaches the prompt; the third bare cue over two sittings shows a learning card */
  async function send(t) { await p.evaluate(t => { window.__d = false; sendCopilotMessage(t).finally(() => { window.__d = true; }); }, t); for (let k = 0; k < 200 && !(await p.evaluate(() => window.__d && !copilotStreaming)); k++) await p.waitForTimeout(100); }
  for (const lang of ['en', 'zh']) {
    await p.evaluate(lang => { store.set('.lang', lang); board = blank(lang === 'zh' ? '露营灯' : 'Camping lantern'); store.set('.styleSeen', { short: [{ t: Date.now() - 3 * 3600e3, b: board.id, ctx: 'quick' }, { t: Date.now() - 2 * 3600e3, b: board.id, ctx: 'quick' }] }); store.set('.styleAsked', {}); renderAll(); openCopilot(true); }, lang);
    prompts.length = 0; REPLY = lang === 'zh' ? '磁吸更快：5 秒对 10 秒。' : 'The magnet is faster: 5 s against 10 s.';
    await send(lang === 'zh' ? '哪个更快？简短点' : 'Which is faster? Shorter please');
    const sys = prompts.filter(x => !/Sub-agent protocol/.test(x)).at(-1) || '';
    const card = await p.evaluate(() => { const m = board.copilot.filter(x => x.role === 'ai').at(-1); return (m.proposals || []).find(x => x.learned); });
    check(`${lang}: the cue reaches this answer's prompt`, /THIS ANSWER:/.test(sys) && (lang === 'zh' ? /回答要短/.test(sys) : /Keep this answer short/.test(sys)), sys.slice(-400));
    check(`${lang}: the prompt asks it to stop when done, not to close with a question`, /STOP WHEN DONE/.test(sys) && !/exactly 1 brief, relevant follow-up question/.test(sys));
    check(`${lang}: the learning card shows with Remember`, !!card && await p.locator('.cp-place').last().isVisible(), JSON.stringify(card));
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) {
        await p.evaluate(th => setThemePref(th), theme);
        await p.waitForTimeout(300);
        await p.locator('#cpMsgs').locator('xpath=..').screenshot({ path: path.join(SHOTS, `${theme}-${lang}-learning-card.png`) });
      }
    }
    await p.locator('.cp-place').last().click(); await p.waitForTimeout(200);
    const saved = await p.evaluate(() => String(board.memory || ''));
    check(`${lang}: Remember saves it to this board's memory, where it can be edited`, /1 to 3 sentences|1 到 3 句/.test(saved), saved);
  }
  /* ---- with no model, an answer about the decision still names the counter that arrived after it */
  await p.evaluate(() => { store.set('.lang', 'en'); board = blank('Lantern'); const claim = node('idea', { title: 'Hands-free', text: 'Hands-free lantern' }, { x: 0, y: 0 });
    const d = node('direction', { idea: claim.id, letter: 'A', title: 'Magnetic-base lantern', text: 'Magnet base', test: 'under 5 s' }, { x: 0, y: 400 }); adopt(d); d.adoptedAt = NOW() - 3600e3;
    const e = node('source', { title: 'Pole check: 7 of 10 tents use aluminium poles', text: 'Magnets do not stick.', weight: 'observed' }, { x: 600, y: 400 }); makeRelation(e.id, d.id, { rel: 'conflicts' });
    apiCfg = { ...apiCfg, enabled: false }; aiPref = 'auto'; studioState.status = 'offline'; renderAll(); });
  await send('Is our decision still solid?');
  const offline = await p.evaluate(() => board.copilot.filter(x => x.role === 'ai').at(-1).text);
  check('no model: the answer still leads with the counter to the decision', /No AI model answered/.test(offline) && /Pole check: 7 of 10 tents/.test(offline), offline.slice(0, 300));
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close(); srv.close();
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
