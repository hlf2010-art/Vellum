#!/usr/bin/env node
/* Project context against a real model: the two acceptance scenarios on the "Inventory sync" sample, with a live
 * OpenAI-compatible API doing both the reading of each email and the answers. Writes a report (what each email was read
 * as, each question, each reply and exactly what context it was sent) and screenshots.
 *   node tests/project-context-live.cjs --api https://openrouter.ai/api/v1 --model anthropic/claude-sonnet-4.5 [--key K] [--lang zh] [--out dir]
 * Behind an HTTPS proxy the browser's API calls are relayed through curl (which honours HTTPS_PROXY).
 */
const http = require('http'), fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const { chromium } = require('playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const API = arg('api', 'https://openrouter.ai/api/v1'), MODEL = arg('model', 'anthropic/claude-sonnet-4.5'), KEY = arg('key', 'proxy'), LANG = arg('lang', 'zh'), OUT = arg('out', 'project-context-live');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const zh = LANG === 'zh', T = (e, z) => zh ? z : e;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r); } r.writeHead(404); r.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort());
  const calls = [];
  if (process.env.HTTPS_PROXY || process.env.https_proxy) await c.route(API.replace(/\/v1.*$/, '') + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
    const body = req.postData() || '', t0 = Date.now();
    let out = '';
    let status = 200;
    // a busy provider (429/5xx) is retried with backoff, so a live run measures the app, not the provider's queue
    for (let tryN = 0; tryN < 6; tryN++) {
      out = ''; status = 200;
      out = await new Promise(ok => { const ch = execFile('curl', ['-sS', '-N', '-w', '\n%{http_code}', '-X', req.method(), req.url(), '-H', 'Content-Type: application/json', '-H', 'Authorization: Bearer ' + KEY, ...(body ? ['--data-binary', '@-'] : [])], { maxBuffer: 64e6, timeout: 180000 }, (e, so) => ok(String(so || ''))); ch.stdin.end(body); });
      { const k = out.lastIndexOf('\n'); const code = +out.slice(k + 1); if (code) { status = code; out = out.slice(0, k); } }
      if (status !== 429 && status < 500) break;
      await new Promise(r => setTimeout(r, 4000 * 2 ** tryN));
    }
    if (process.env.DUMP) fs.appendFileSync(process.env.DUMP, '\n=====' + req.url() + '\n' + body.slice(0, 300) + '\n-----\n' + out.slice(0, 1500));
    const j = body ? JSON.parse(body) : {}; calls.push({ kind: /You read one piece of project material/.test(JSON.stringify(j.messages || [])) ? 'read' : 'other', ms: Date.now() - t0, status });
    return route.fulfill({ status, contentType: status === 200 && j.stream ? 'text/event-stream' : 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: out });
  });
  await c.addInitScript(([lang, api, model, key]) => { if (!sessionStorage.getItem('live')) { sessionStorage.setItem('live', 1); localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(lang)); localStorage.setItem('vellum-lumen.v1.api', JSON.stringify({ enabled: true, baseUrl: api, model, key })); localStorage.setItem('vellum-lumen.v1.aiPref', JSON.stringify('api')); } }, [LANG, API, MODEL, KEY]);
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html?sample=launch'); await p.waitForTimeout(2500);
  await p.evaluate(() => { AI_TIMEOUT_MS = 420000 }); // retries on a busy provider can outlast the app's normal limit
  const rep = [`# Project context, live run`, ``, `Model: ${MODEL} via ${API} · ${new Date().toISOString()} · ${LANG}`, ``];
  const waitIdle = async (max = 480000) => { const t0 = Date.now(); await p.waitForTimeout(800); while (Date.now() - t0 < max) { if (await p.evaluate(() => !pcReading.size && !copilotStreaming)) return; await p.waitForTimeout(500); } };
  const state = () => p.evaluate(() => ({ items: pcItems().map(i => pcTitle(i) + (i.note ? ` (${i.note})` : '')), open: pctx().changes.filter(c => c.kind === 'open' && c.status === 'open').map(c => c.to.quote + ` [${c.by}]`), applied: pctx().changes.filter(c => c.status === 'applied').map(c => `${c.from ? pcTitle(c.from) + ' → ' : ''}${pcTitle(c.to)} [${c.by}]`), clashes: pcClashes(pcItems()).map(x => x.why), review: board.nodes.find(n => n.letter === 'B').review?.change || null }));
  const addEmail = (title, text, y) => p.evaluate(([t, x, y]) => { node('source', { kind: 'Email', weight: 'reported', title: t, text: x }, { x: 60, y }); renderAll(); persist(); }, [title, text, y]);
  const ask = async q => { await p.evaluate(() => openCopilot(true)); await p.evaluate(q => sendCopilotMessage(q), q); await waitIdle(); return p.evaluate(() => board.copilot.at(-1)); };
  const refMd = r => !r ? '(no context sent)' : [`- Constraints: ${r.items.map((i, k) => `${k + 1}. ${i.title}${i.was ? ` (was ${i.was})` : ''}`).join('; ')}`, r.clashes.length ? `- Clashes: ${r.clashes.join(' ')}` : '', r.pending.length ? `- Unclear, sent as said: ${r.pending.map(x => `"${x.quote}"`).join('; ')}` : '', `- Decisions: ${r.decisions.map(d => `${d.letter} ${d.title}${d.review ? ` (review: ${d.review.from} → ${d.review.to})` : ''}; why: "${d.why}"`).join(' | ')}`, `- Evidence: ${r.evidence.map(e => `${e.title}: "${e.quote}"`).join(' | ')}`].filter(Boolean).join('\n');

  const Q = T('Can B still make the launch?', 'B 还赶得上正式上线吗？');
  rep.push('## Scenario 1', '');
  await addEmail(T('Client email (Monday)', '客户邮件（周一）'), T('We would like to see the flow in week 8, mock data is fine.', '第 8 周想看看操作流程，用模拟数据就行。'), 1000); await waitIdle();
  if (process.env.DUMP) console.log('DIAG', JSON.stringify(await p.evaluate(() => ({ plan: autoPlan('light'), health: apiHealthNow(), cloud: cloudState(), pref: aiPref, has: hasApi(), toasts: [...document.querySelectorAll('.toast, [class*=toast]')].map(e => e.textContent).slice(-5) }))));
  let st = await state(); rep.push(`Email 1 read as: open lines ${JSON.stringify(st.open)}; applied ${JSON.stringify(st.applied)}; constraints ${JSON.stringify(st.items)}`, '');
  let m = await ask(Q);
  if (m.pcAsk) { rep.push(`Q: ${Q}`, '', `Copilot asked first (no model call): ${m.text.replace(/\n+/g, ' ')}`, '', `→ answered: ${T('a demo', '演示')}`, '');
    await p.screenshot({ path: path.join(OUT, `${LANG}-1-asks.png`) });
    await p.click('.cp-pcas [data-cp-pcas$=":demo"]'); await waitIdle(); m = await p.evaluate(() => board.copilot.at(-1)); }
  rep.push(`A1 (${m.route || ''}): ${m.text}`, '', `What A1 was sent:`, refMd(m.ctxRef), '');
  await p.evaluate(() => { const d = [...document.querySelectorAll('.cp-ref')].at(-1); if (d) d.open = true; }); await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(OUT, `${LANG}-2-answer1.png`) });
  rep.push('## Scenario 2', '');
  await addEmail(T('Client email (Thursday)', '客户邮件（周四）'), T('The launch moves to week 8 too, and on the day it must sync live stock automatically.', '正式上线也提前到第 8 周，当天必须自动同步真实库存。'), 1300); await waitIdle();
  st = await state(); rep.push(`Email 2 read as: applied ${JSON.stringify(st.applied)}; constraints ${JSON.stringify(st.items)}; clashes ${JSON.stringify(st.clashes)}; B flagged: ${JSON.stringify(st.review)}`, '');
  await p.evaluate(() => { openCopilot(false); pcSetOpen(false) }); await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(OUT, `${LANG}-3-flag.png`) });
  m = await ask(Q);
  rep.push(`A2 (${m.route || ''}): ${m.text}`, '', `What A2 was sent:`, refMd(m.ctxRef), '');
  await p.evaluate(() => { const d = [...document.querySelectorAll('.cp-ref')].at(-1); if (d) d.open = true; }); await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(OUT, `${LANG}-4-answer2.png`) });
  rep.push(`Model calls: ${calls.length} (${calls.filter(x => x.kind === 'read').length} readings, ${calls.filter(x => x.status !== 200).length} failed), page errors: ${errs.length ? errs.join(' | ') : 'none'}`);
  fs.writeFileSync(path.join(OUT, `report-${LANG}.md`), rep.join('\n') + '\n');
  console.log(rep.join('\n'));
  await b.close(); srv.close();
})();
