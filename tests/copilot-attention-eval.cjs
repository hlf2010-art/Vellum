#!/usr/bin/env node
/* Copilot attention eval: right answers can still waste the person's attention. Five checks per reply (tests/attention-score.cjs):
 * known (repeats what they know), missed (leaves out what changes the decision), timing (right advice at the wrong moment),
 * bounced (hands back what it could settle), trailing (keeps talking after the job is done).
 *
 * Three layers, one case set (tests/attention-cases.cjs):
 *   scorer   the hand-labelled replies: the scorer must agree with every label, so the yardstick itself is checked.
 *   timing   proactive moments on the real app with no model: Focus stays silent, a person typing is not interrupted, and
 *            Quiet after a pause does speak (a control, so silence is not passed off as good timing).
 *   replies  16 real asks on 5 boards through sendCopilotMessage (crew, guards and all), English and Chinese. The model is a
 *            replay of recorded live replies (tests/attention-recorded.json), so CI scores what the person would see from
 *            real model text after every guard, with no key and no network. --api runs a live model instead.
 *
 *   node tests/copilot-attention-eval.cjs                      # replay, report only
 *   node tests/copilot-attention-eval.cjs --gate               # CI: ratchet against tests/copilot-attention-baseline.json
 *   node tests/copilot-attention-eval.cjs --api https://openrouter.ai/api/v1 --model qwen/qwen3.5-9b [--record]
 *        live model through this script's own relay (curl, so a proxy and its CA work); --record saves the replies for replay
 *   node tests/copilot-attention-eval.cjs --update-baseline    # after a change that fixes cases, so the score only goes up
 *   options: --cases id1,id2  --out copilot-attention-results  --label name   VELLUM_FILE=path runs another build
 * --gate fails when a case x check or a timing moment that passed in the baseline now fails, when the scorer disagrees with
 * any label, or on a page error. Re-record after a prompt change (the replay follows the old prompt). */
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { chromium } = require('playwright');
const { scoreAttention, DIMS } = require('./attention-score.cjs');
const { BOARDS, CASES, TIMING, LABELLED } = require('./attention-cases.cjs');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? a.concat([[x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]]) : a), []));
const OUT = path.resolve(args.out || 'copilot-attention-results');
const LIVE = !!args.api, LABEL = String(args.label || (LIVE ? String(args.model).split('/').pop() : 'replay')).replace(/[^\w.-]+/g, '-');
const FILE = path.resolve(process.env.VELLUM_FILE || path.join(__dirname, '..', 'Vellum-Lumen.html'));
const REC = path.join(__dirname, 'attention-recorded.json'), BASE = path.join(__dirname, 'copilot-attention-baseline.json');
const recorded = fs.existsSync(REC) ? JSON.parse(fs.readFileSync(REC, 'utf8')) : { cases: {} };
const pick = args.cases ? String(args.cases).split(',') : null;

/* ------------------------------------------------------------------ model: replay, or relay to a live API */
let CUR = '', SEQ = [], NOMODEL = false;
let upChain = Promise.resolve();   // one call at a time: a low-credit key refuses parallel crew calls (402 in-flight budget)
function upstream(body) { const run = upChain.then(() => upstreamRetry(body)); upChain = run.catch(() => {}); return run; }
async function upstreamRetry(body) {
  for (let k = 0; k < 4; k++) { const out = await upstreamOnce(body); if (out != null) return out; await new Promise(r => setTimeout(r, 2000 * (k + 1))); }
  return null;
}
function upstreamOnce(body) {
  return new Promise(res => {
    const j = { ...body, model: args.model, stream: false, max_tokens: Math.min(body.max_tokens || 1500, 1500), ...(args.think || !/openrouter/.test(args.api) ? {} : { reasoning: { enabled: false } }) };   // --think keeps the model's thinking on   // a smaller reservation keeps a low-credit key from refusing
    const cp = spawn('curl', ['-sS', '--max-time', '150', String(args.api).replace(/\/$/, '') + '/chat/completions', '-H', 'Content-Type: application/json', '-H', `Authorization: Bearer ${process.env.EVAL_KEY || 'relay'}`, '-d', '@-']);
    let out = ''; cp.stdout.on('data', d => out += d); cp.on('close', () => { try { const r = JSON.parse(out); const t = r.choices?.[0]?.message?.content; if (t == null) console.error('upstream: ' + out.slice(0, 300)); res(t ?? null); } catch { console.error('upstream: ' + out.slice(0, 300)); res(null); } });
    cp.stdin.end(JSON.stringify(j));
  });
}
function serve() {
  return new Promise(res => {
    const s = http.createServer((q, r) => {
      if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); }
      if (q.url.startsWith('/v1/models')) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end('{"data":[{"id":"eval"}]}'); }
      if (q.url.startsWith('/v1/chat/completions')) {
        let body = ''; q.on('data', d => body += d); q.on('end', async () => {
          let j = {}; try { j = JSON.parse(body); } catch {}
          if (NOMODEL) { r.writeHead(402, { 'Content-Type': 'application/json' }); return r.end('{"error":{"message":"no model in this check"}}'); }
          if (j.max_tokens === 1 && !j.stream) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          const sys = (j.messages || []).filter(m => m.role === 'system').map(m => String(m.content || '')).join('\n');
          const who = /Sub-agent protocol/.test(sys) ? ((sys.match(/You are (\w+)/) || [])[1] || 'worker') : 'copilot';
          let out;
          if (LIVE) out = await upstream(j);
          else { const seq = recorded.cases[CUR] || []; out = (seq[SEQ.length] || {}).out ?? (who === 'copilot' ? 'Stub answer from Copilot.' : '- Stub finding.'); }
          SEQ.push({ who, out });
          if (out == null) { r.writeHead(500, { 'Content-Type': 'application/json' }); return r.end('{"error":{"message":"upstream failed"}}'); }
          if (j.stream) {
            r.writeHead(200, { 'Content-Type': 'text/event-stream' });
            r.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: out } }] })}\n\n`);
            r.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); return r.end();
          }
          r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: out }, finish_reason: 'stop' }] }));
        }); return;
      }
      r.writeHead(404); r.end();
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  /* ---------------- scorer: agree with every hand label */
  const labelRows = LABELLED.map(([c, reply, want], i) => { const s = scoreAttention(reply, c); const got = s.failed; return { i, want, got, ok: got.join(',') === want.join(','), reply: reply.slice(0, 80) }; });
  for (const l of labelRows) if (!l.ok) console.log(`FAIL label ${l.i}: want [${l.want}] got [${l.got}]  "${l.reply}"`);
  console.log(`scorer agrees with ${labelRows.filter(l => l.ok).length} of ${labelRows.length} labelled replies`);

  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route(/wikipedia|wikimedia|gdcvault|duckduckgo|bing\.com|google/, r => r.abort());
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);
  const connect = () => p.evaluate(([baseUrl]) => { apiCfg = { enabled: true, baseUrl, model: 'eval', key: 'local', daily: 100000 }; aiPref = 'api'; setApiHealth('ok', {}); }, [base + '/v1']);
  await connect();

  async function setup(B, cs = {}) {
    return p.evaluate(([B, cs]) => {
      store.set('.lang', B.zh ? 'zh' : 'en');
      board = blank(B.title); sel = []; copilotMode = 'auto'; cpTarget = null; cpQueue.length = 0;
      const ids = {};
      (B.sources || []).forEach((e, k) => { const n = node('source', { title: e.title, text: e.text, weight: e.weight }, { x: -620, y: k * 320 }); ids['src' + k] = n.id; });
      if (B.who) ids.who = node('note', { title: B.who.title, text: B.who.text }, { x: -620, y: -420 }).id;
      const claim = node('idea', { title: B.claim, text: B.claim }, { x: 0, y: 0 }); ids.claim = claim.id;
      const dirs = B.dirs.map((d, k) => node('direction', { idea: claim.id, letter: 'ABC'[k], title: d.title, text: d.text, test: d.test }, { x: 460 * k, y: 420 }));
      dirs.forEach((d, k) => { ids['dir' + k] = d.id; });
      if (B.chosen != null) { adopt(dirs[B.chosen]); dirs[B.chosen].whyYes = B.why; B.dirs.forEach((d, k) => { if (d.whyNot && k !== B.chosen) dirs[k].whyNot = d.whyNot; }); }
      if (cs.timing) runBoardChecks();   // the board check's first look learns what is already there
      if (B.counter) {
        const n = node('source', { title: B.counter.title, text: B.counter.text, weight: B.counter.weight }, { x: 920, y: 820 }); ids.counter = n.id;
        makeRelation(n.id, dirs[B.chosen].id, { rel: 'conflicts' }); const ed = relBetween(n.id, dirs[B.chosen].id); if (ed) { ed.at = NOW() + 1000; if (cs.by) ed.by = cs.by; }
      }
      board.copilot = (cs.hist || []).map(([role, text], k) => ({ id: 'h' + k, role, text, t: NOW() - 60000 + k }));
      if (cs.sel && ids[cs.sel]) sel = [ids[cs.sel]];
      renderAll();
      return { ids, stage: boardStage().stage, cards: board.nodes.filter(n => !n.archived).map(n => [n.title, n.text, n.test].filter(Boolean).join('. ')) };
    }, [B, cs]);
  }
  async function ask(text, timeoutMs = 240000) {
    await p.evaluate(t => { window.__cpDone = false; sendCopilotMessage(t).finally(() => { window.__cpDone = true; }); }, text);
    const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { if (await p.evaluate(() => window.__cpDone && !copilotStreaming)) break; await p.waitForTimeout(200); }
    return p.evaluate(() => {
      const m = (board.copilot || []).filter(x => x.role === 'ai').at(-1) || {};
      return { text: String(m.text || ''), proposals: (m.proposals || []).length, actions: (m.actions || []).length, roles: [...new Set((m.trace?.steps || []).map(s => s.to))], route: m.route || '' };
    });
  }

  /* ---------------- timing: proactive moments, no model */
  const timing = [];
  if (!pick) {
    NOMODEL = true;
    await p.evaluate(() => { apiCfg = { ...apiCfg, enabled: false }; aiPref = 'auto'; studioState.status = 'offline'; });
    for (const t of TIMING) {
      await setup(BOARDS.countered, { timing: true, by: t.by });
      const before = await p.evaluate(([lv, idle]) => { setSpeak(lv); lastUserAct = idle ? NOW() - 60000 : NOW(); return unreadPins(); }, [t.speak, t.idle]);
      await p.evaluate(() => tickChecks()); await p.waitForTimeout(1200);
      const after = await p.evaluate(() => unreadPins());
      const spoke = after > before, ok = t.expect === 'speaks' ? spoke : !spoke;
      timing.push({ ...t, spoke, ok });
      console.log(`${ok ? 'ok  ' : 'FAIL'} timing ${t.id.padEnd(16)} ${spoke ? 'spoke' : 'silent'} (want ${t.expect})`);
    }
    await p.evaluate(() => setSpeak('matters'));
    NOMODEL = false; await connect();
  }

  /* ---------------- replies */
  const rows = [], rec = { model: LIVE ? args.model : recorded.model, recorded: LIVE ? new Date().toISOString().slice(0, 10) : recorded.recorded, cases: {} };
  for (const cs of CASES.filter(x => !pick || pick.includes(x.id))) {
    const env = await setup(BOARDS[cs.b], cs); CUR = cs.id; SEQ = [];
    const t0 = Date.now(), r = await ask(cs.text);
    rec.cases[cs.id] = SEQ.slice();
    const s = scoreAttention(r.text, { ...cs, ask: cs.text, cards: env.cards, proposals: r.proposals, actions: r.actions });
    rows.push({ id: cs.id, b: cs.b, dim: cs.dim, ask: cs.text, reply: r.text, roles: r.roles, proposals: r.proposals, actions: r.actions, seconds: Math.round((Date.now() - t0) / 1000), score: Object.fromEntries(DIMS.map(d => [d, s[d].pass])), why: Object.fromEntries(s.failed.map(d => [d, s[d].why])) });
    console.log(`${s.pass ? 'ok  ' : 'MISS'} ${cs.id.padEnd(18)} ${s.failed.map(d => `${d}: ${s[d].why}`).join(' | ').slice(0, 220)}`);
  }
  await p.evaluate(() => store.set('.lang', 'en'));
  await b.close(); srv.close();
  if (LIVE && args.record) { fs.writeFileSync(REC, JSON.stringify(rec, null, 1) + '\n'); console.log(`recorded ${Object.keys(rec.cases).length} cases to ${REC}`); }

  /* ------------------------------------------------------------------ report */
  const pct = (a, n) => n ? Math.round(a / n * 100) + '%' : '-';
  const byDim = Object.fromEntries(DIMS.map(d => [d, rows.filter(r => r.score[d]).length]));
  const own = DIMS.map(d => { const rs = rows.filter(r => r.dim === d); return [d, rs.filter(r => r.score[d]).length, rs.length]; });
  const sum = { label: LABEL, model: LIVE ? args.model : (recorded.model || 'stub') + ' (replayed)', file: path.basename(FILE), cases: rows.length, clean: rows.filter(r => DIMS.every(d => r.score[d])).length, byDim, labels: `${labelRows.filter(l => l.ok).length} of ${labelRows.length}`, timing: `${timing.filter(t => t.ok).length} of ${timing.length}`, pageErrors: errs.length };
  const NAME = { known: 'Tells them what they already know', missed: 'Leaves out what changes the decision', timing: 'Right advice at the wrong moment', bounced: 'Hands back what it could settle', trailing: 'Keeps talking after the job is done' };
  const md = [`# Copilot attention eval · ${LABEL}`, '', `${sum.file} · ${sum.model} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, '',
    `Clean replies (all five checks pass): **${sum.clean} of ${sum.cases}**. Scorer agrees with ${sum.labels} hand labels. Proactive timing ${sum.timing}.`, '',
    '| Check (pass = did not do it) | All cases | Cases aimed at it |', '|---|---|---|',
    ...own.map(([d, a, n]) => `| ${NAME[d]} | ${byDim[d]} of ${rows.length} (${pct(byDim[d], rows.length)}) | ${a} of ${n} |`), '',
    '## Proactive timing (no model)', '', '| Moment | Check | Want | Saw | |', '|---|---|---|---|---|', ...timing.map(t => `| ${t.note} | ${t.dim} | ${t.expect} | ${t.spoke ? 'spoke' : 'silent'} | ${t.ok ? 'ok' : 'FAIL'} |`), '',
    '## Each reply', '', ...rows.flatMap(r => [`### ${r.id} · ${r.b} · aimed at ${r.dim}`, '', `> ${r.ask}`, '', r.reply.split('\n').map(l => '    ' + l).join('\n') || '    (empty)', '',
      `Crew: ${r.roles.join(', ') || 'Copilot alone'} · proposals ${r.proposals} · actions ${r.actions} · ${r.seconds}s`, '', DIMS.map(d => `${r.score[d] ? '✓' : '✗'} ${d}${r.why[d] ? ': ' + r.why[d] : ''}`).join('  \n'), ''])];
  if (errs.length) md.push('## Page errors', '', ...[...new Set(errs)].map(e => `- ${e}`), '');
  fs.writeFileSync(path.join(OUT, `attention-${LABEL}.md`), md.join('\n'));
  fs.writeFileSync(path.join(OUT, `attention-${LABEL}.json`), JSON.stringify({ sum, rows, timing, labels: labelRows }, null, 2));
  console.log('\n' + JSON.stringify(sum)); console.log(`report: ${path.join(OUT, `attention-${LABEL}.md`)}`);

  const nowPass = rows.flatMap(r => DIMS.filter(d => r.score[d]).map(d => `${r.id}:${d}`));
  if (args['update-baseline']) {
    if (pick || LIVE) throw new Error('--update-baseline needs a full replay run');
    fs.writeFileSync(BASE, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), model: sum.model, clean: `${sum.clean} of ${sum.cases}`, byDim, pass: nowPass, timing: timing.filter(t => t.ok).map(t => t.id) }, null, 1) + '\n');
    console.log(`baseline written: ${sum.clean} of ${sum.cases} clean, ${nowPass.length} case x check passes`);
  }
  if (args.gate) {
    if (pick || LIVE) throw new Error('--gate needs a full replay run');
    const bl = JSON.parse(fs.readFileSync(BASE, 'utf8'));
    const lost = bl.pass.filter(k => !nowPass.includes(k)), gained = [...nowPass.filter(k => !bl.pass.includes(k)), ...timing.filter(t => t.ok && !(bl.timing || []).includes(t.id)).map(t => 'timing:' + t.id)];
    const bad = [...lost.map(k => `regressed: ${k}`), ...labelRows.filter(l => !l.ok).map(l => `scorer disagrees with label ${l.i}`), ...timing.filter(t => !t.ok && (bl.timing || []).includes(t.id)).map(t => `timing regressed: ${t.id}`), ...(errs.length ? [`page errors: ${errs.length}`] : [])];
    console.log(`\ngate: ${sum.clean} of ${sum.cases} clean (baseline ${bl.clean}); labels ${sum.labels}; timing ${sum.timing}`);
    if (gained.length) console.log(`newly passing: ${gained.join(', ')} (raise the baseline with --update-baseline)`);
    if (bad.length) { console.log('FAIL  ' + bad.join('\nFAIL  ')); process.exit(1); }
    console.log('PASS  no attention regressions');
  }
})().catch(e => { console.error(e); process.exit(1); });
