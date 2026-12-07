#!/usr/bin/env node
/* Context budget: what the model reads stays small as the board grows, and still answers "why".
 * - Boards of ~30, ~150 and ~500 cards (1, 5 and 15 decisions): the Copilot board digest stays within its budget
 *   (local model 1500 tokens, cloud 4000) and grows little with the board.
 * - The decision ledger carries each decision's reason, what it rests on, what was set aside and why, with [D#] ids;
 *   on a big board the decision the question is about is in full, the rest in half a line.
 * - A block that does not fit is cut at a line and says so.
 * - End to end: asking Copilot "why" sends a system prompt that holds the designer's reason and the set-aside reason.
 *   node tests/context-budget.cjs                 (from the repo root)
 *   VELLUM_FILE=<html> MEASURE=1 node tests/context-budget.cjs   prints sizes only (for a baseline on another build)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = process.env.VELLUM_FILE ? path.resolve(process.env.VELLUM_FILE) : path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const MEASURE = !!process.env.MEASURE;
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
let systems = [];
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
      if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
        let body = ''; req.on('data', c => body += c); req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          const sys = (parsed.messages || []).filter(m => m.role === 'system').map(m => typeof m.content === 'string' ? m.content : '').join('\n');
          systems.push(sys);
          if (parsed.max_tokens === 1 && !parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: '.' } }] })); }
          const txt = 'B was chosen because it has fewer steps [D1].';
          if (!parsed.stream) { rsp.writeHead(200, { 'Content-Type': 'application/json' }); return rsp.end(JSON.stringify({ choices: [{ message: { content: txt } }] })); }
          rsp.writeHead(200, { 'Content-Type': 'text/event-stream' });
          rsp.write('data: ' + JSON.stringify({ choices: [{ delta: { content: txt } }] }) + '\n\n'); rsp.end('data: [DONE]\n\n');
        }); return;
      }
      rsp.writeHead(404); rsp.end();
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}
(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch();
  try {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
    await c.route(/wikipedia|wikimedia|openrouter|gdcvault/, r => r.abort());
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);

    /* a board of about n cards with k decisions; the first decision is the one asked about */
    const build = (n, k, docs = 0) => p.evaluate(([n, k, docs]) => {
      board = blank('Budget board ' + n); board.zoneW = ZONE_W0; renderAll();
      const words = ['latency', 'onboarding', 'pricing', 'battery', 'hinge', 'checkout', 'survey', 'retention', 'magnet', 'courier', 'invoice', 'glare', 'grip', 'quote', 'refund', 'tutorial', 'export', 'reminder', 'sensor', 'strap'];
      const w = i => words[i % words.length] + ' ' + words[(i * 7 + 3) % words.length];
      const made = [];
      for (let d = 0; d < k; d++) {
        const claim = node('idea', { kind: 'Claim', text: d === 0 ? 'Riders need to mount the phone with one hand while wearing gloves.' : `Claim ${d}: the ${w(d)} step decides whether people come back.` }, { x: 1100, y: 200 + d * 400 });
        const A = node('direction', { idea: claim.id, letter: 'A', title: d === 0 ? 'Magnetic snap mount' : `Option A for ${w(d)}`, text: 'First option.', test: 'Five riders, gloves on.', by: 'muse' }, { x: 1500, y: 100 + d * 400 });
        const B = node('direction', { idea: claim.id, letter: 'B', title: d === 0 ? 'Spring clamp with thumb lever' : `Option B for ${w(d)}`, text: 'Second option.', test: 'Five riders, gloves on.', by: 'muse' }, { x: 1500, y: 300 + d * 400 });
        edge(claim.id, A.id); edge(claim.id, B.id);
        board.adopted[claim.id] = B.id; B.adoptedAt = NOW();
        B.whyYes = d === 0 ? 'Riders with winter gloves opened the clamp in under two seconds.' : `It keeps ${w(d)} simple.`;
        A.whyNot = d === 0 ? 'Magnets interfere with the phone compass and the bike computer.' : `Too costly for ${w(d)}.`;
        const ev = node('source', { title: d === 0 ? 'Glove trial, 6 riders' : `Note on ${w(d)}`, text: d === 0 ? '5 of 6 riders opened the clamp with gloves on in under 2 seconds.' : `Observed ${w(d)} in ${d + 2} sessions.`, weight: 'observed' }, { x: 80, y: 200 + d * 400 });
        edge(ev.id, claim.id, 'src'); made.push(claim, A, B, ev);
      }
      for (let i = made.length; i < n; i++) node(i % 3 ? 'note' : 'source', { title: `Card ${i} about ${w(i)}`, text: `Card ${i}: people mentioned ${w(i)} and ${w(i + 1)} during session ${i % 40}. Some of them wanted the ${w(i + 2)} sooner.`, weight: i % 2 ? 'reported' : 'proposed' }, { x: 80 + (i % 20) * 300, y: 2000 + Math.floor(i / 20) * 260 });
      for (let i = 0; i < docs; i++) { const d = node('notepad', { title: `Rider research notes ${i}`, text: Array.from({ length: 40 }, (_, j) => `Spring clamp and magnetic mount, glove trial ${i}.${j}: riders compared the clamp and the mount, noting ${w(i + j)}.`).join(' '), weight: 'reported' }, { x: 80 + i * 700, y: 9000 }); edge(d.id, board.nodes.find(x => x.type === 'idea').id, 'src'); }
      renderAll();
      const claim = board.nodes.find(x => x.type === 'idea');
      return { cards: board.nodes.length, claimId: claim.id };
    }, [n, k, docs]);
    const tok = s => { const t = String(s || ''), cjk = (t.match(/[　-鿿＀-￯]/g) || []).length; return Math.ceil(cjk + (t.length - cjk) / 4); };
    const sizes = [];
    for (const [n, k, docs] of [[30, 1, 0], [150, 5, 0], [500, 15, 0], [500, 15, 6]]) {
      const info = await build(n, k, docs);
      const r = await p.evaluate(({ claimId }) => {
        const claim = byId(claimId), q = 'Why did we pick the spring clamp over the magnetic mount?';
        const local = boardDigestForCopilot({ query: q, ctx: [claim], ...(typeof CTX_BUDGET !== 'undefined' ? { budget: CTX_BUDGET.local } : {}) });
        const cloud = typeof CTX_BUDGET !== 'undefined' ? boardDigestForCopilot({ query: q, ctx: [claim], budget: CTX_BUDGET.cloud }) : local;
        return { local, cloud, left: typeof lastDigestBudget !== 'undefined' ? lastDigestBudget?.left : null };
      }, info);
      sizes.push({ n: info.cards, k, docs, local: tok(r.local), cloud: tok(r.cloud), d: r.local });
      if (MEASURE) continue;
      check(`${info.cards} cards: local digest within 1500 tokens`, tok(r.local) <= 1550, String(tok(r.local)));
      check(`${info.cards} cards: cloud digest within 4000 tokens`, tok(r.cloud) <= 4050, String(tok(r.cloud)));
      check(`${info.cards} cards: the reason for the choice is in the local digest`, /opened the clamp in under two seconds/.test(r.local), r.local.slice(0, 600));
      check(`${info.cards} cards: the reason for setting A aside is there`, /compass and the bike computer/.test(r.local));
      check(`${info.cards} cards: decisions carry [D#] ids`, /\[D1\]/.test(r.local));
      if (k > 3 && !docs) {
        const others = (r.local.match(/^\[D\d+\].*$/gm) || []).slice(1);
        check(`${info.cards} cards: other decisions are half a line`, others.length > 0 && others.every(l => !/\n/.test(l) && l.length < 260), JSON.stringify(others.slice(0, 2)));
      }
    }
    console.log('digest tokens (cards/decisions: local, cloud): ' + sizes.map(s => `${s.n}/${s.k}${s.docs ? '+' + s.docs + ' docs' : ''}: ${s.local}, ${s.cloud}`).join(' · '));
    if (!MEASURE) {
      check('the local digest grows little from 30 to 500 cards', sizes[2].local - sizes[0].local < 900, sizes.map(s => s.local).join(' → '));
      check('a block that did not fit says lines were left out', /left out to keep this short/.test(sizes[2].d) || sizes[2].local < 1400, String(sizes[2].local));

      /* end to end through Copilot with a stub model */
      const info = await build(150, 5);
      await p.evaluate(([url, claimId]) => { SCOUT_GROUNDING = false; apiCfg = { enabled: true, baseUrl: url + '/v1', model: 'stub', key: 'k' }; aiPref = 'api'; setApiHealth?.('ok', {}); select([claimId], { menus: false }); if (!copilotOpen) openCopilot(true); }, [base, info.claimId]);
      systems = [];
      await p.fill('#cpInput', 'Why did we pick the spring clamp over the magnetic mount?'); await p.press('#cpInput', 'Enter');
      for (let i = 0; i < 100 && await p.evaluate(() => copilotStreaming); i++) await p.waitForTimeout(150);
      const orch = systems.find(s => /Orchestrator/.test(s)) || '';
      check('Copilot receives the decision ledger', /Decisions \(the designer's own choices/.test(orch), orch.slice(0, 300) || `no orchestrator prompt among ${systems.length}`);
      check('Copilot receives the reason and the set-aside reason', /opened the clamp in under two seconds/.test(orch) && /compass and the bike computer/.test(orch));
    }
    check('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
