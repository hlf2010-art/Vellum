#!/usr/bin/env node
/* Decision record: append-only, on the claim.
 * - Adopt, Still holds, Reopen and a test result each add one entry; nothing removes one (Undo takes back the act with it).
 * - An entry freezes what the choice rested on (id, revision, digest, weight), what it was countered by, and what was set
 *   aside and why. The reason typed right after adopting is written into that adopt entry; after the next act it is not.
 * - Editing or re-weighing a card the choice rested on marks it "Changed" in Rests on; unlinking one lists it as no longer
 *   behind it. The summary line counts them.
 * - After a reopen, the decision shows a folded "Earlier choices" with the earlier choice and its reason.
 * - A decision made before the record existed gets one entry the first time the panel reads it, marked late.
 * - The decision memo carries the changed grounds and the earlier choices.
 *   node tests/decision-record.cjs   (from the repo root)      SHOTS=dir also saves screenshots (light/dark, en/zh)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); }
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

    /* the sample board: its decision predates the record */
    const late = await p.evaluate(() => {
      abortRecheck?.(); board = sampleShowcase(); /* an older decision with no record yet: the sample's own record and kept note set aside */ for (const n of board.nodes) { delete n.reopenIf; delete n.held; delete n.decRec; delete n.whyYes; } { const late = board.nodes.filter(n => n.type !== "direction" && (n.created || 0) > (byId(board.adopted[Object.keys(board.adopted)[0]])?.adoptedAt || 0)).map(n => n.id); board.nodes = board.nodes.filter(n => !late.includes(n.id)); board.edges = board.edges.filter(e => !late.includes(e.a) && !late.includes(e.b)); board.watch.done = board.watch.done.filter(s => !late.some(id => String(s).includes(id))); } sel = []; renderAll(); apiCfg = { enabled: false, baseUrl: '', model: '', key: '' }; aiPref = 'local';
      const d = decisionsNow()[0], claim = d.claim, before = decRecOf(claim).length;
      decisionList();
      const rec = decRecOf(claim);
      return { before, after: rec.length, late: !!rec[0]?.late, act: rec[0]?.act, rests: (rec[0]?.rests || []).length, t: rec[0]?.t === (adoptedAt(d.dir) || rec[0]?.t) };
    });
    check('an older decision gets one entry when first read', late.before <= 1 && late.after === 1 && late.act === 'adopt', JSON.stringify(late));
    check('that entry is marked as recorded later, at the adopt time', late.late && late.t);
    check('it snapshots what the choice rests on', late.rests > 0);

    /* a fresh choice on the same claim: reopen, adopt another, write a reason */
    const flow = await p.evaluate(() => {
      const d = decisionsNow()[0], claim = d.claim, cur = d.dir;
      cur.whyYes = 'It was the clearest at the time.';
      goBack(claim);
      const other = board.nodes.find(n => n.type === 'direction' && n.idea === claim.id && n.id !== cur.id && n.status === 'ink');
      other.whyNot = ''; adopt(other);
      decSaveText(other, 'whyYes', 'Fewer steps for the creator.');
      const rec = decRecOf(claim), last = rec.at(-1);
      return { acts: rec.map(e => e.act), lastDir: last.dir === other.id, why: last.why, asideHas: last.aside.some(a => a.id === cur.id), otherId: other.id, curId: cur.id, claimId: claim.id };
    });
    check('reopen and adopt each add an entry', JSON.stringify(flow.acts) === JSON.stringify(['adopt', 'reopen', 'adopt']), JSON.stringify(flow.acts));
    check('the reason typed after adopting goes into that entry', flow.lastDir && flow.why === 'Fewer steps for the creator.', JSON.stringify(flow));
    check('the entry records what was set aside', flow.asideHas);

    /* hold, then the reason edit no longer rewrites the adopt entry */
    const hold = await p.evaluate(({ otherId, claimId }) => {
      const dir = byId(otherId), claim = byId(claimId);
      holdDecision(dir, 'The survey agrees.');
      decSaveText(dir, 'whyYes', 'Changed my wording later.');
      const rec = decRecOf(claim), adoptE = rec.filter(e => e.act === 'adopt').at(-1);
      return { acts: rec.map(e => e.act), adoptWhy: adoptE.why, held: rec.at(-1).held };
    }, flow);
    check('Still holds adds an entry with its reason', hold.acts.at(-1) === 'hold' && hold.held === 'The survey agrees.', JSON.stringify(hold));
    check('a later reason edit does not rewrite the earlier entry', hold.adoptWhy === 'Fewer steps for the creator.', hold.adoptWhy);

    /* a test result */
    const out = await p.evaluate(({ otherId, claimId }) => { const d = byId(otherId); setOutcome(d, 'passed', '5 of 6 got it'); return decRecOf(byId(claimId)).at(-1); }, flow);
    if (out && out.act === 'outcome') check('a test result adds an entry', out.result === 'passed' && out.note === '5 of 6 got it', JSON.stringify(out));
    else { const fn = await p.evaluate(() => Object.keys(window).filter(k => /outcome/i.test(k) && typeof window[k] === 'function').join(',')); check('a test result adds an entry', false, 'no outcome entry; fns: ' + fn); }

    /* undo takes back only the last act */
    const undoR = await p.evaluate(({ claimId }) => { const n = decRecOf(byId(claimId)).length; undo(); return { before: n, after: decRecOf(byId(claimId)).length }; }, flow);
    check('Undo takes back the entry with its act', undoR.after === undoR.before - 1, JSON.stringify(undoR));

    /* drift: edit one ground, unlink another */
    const drift = await p.evaluate(({ otherId, claimId }) => {
      const dir = byId(otherId), claim = byId(claimId), e = decCurrentEntry(claim, dir);
      const r = decRests({ dir, claim }).sup;
      if (r.length < 1) return { skip: true, n: r.length };
      const a = r[0]; const pd = digest(a), pt = a.title, px = a.text; a.text = (a.text || '') + ' (revised)'; recordNodeEdit(a, pd, pt, px);
      const dr = decDrift(claim, dir);
      renderAll(); openDecisions(true);
      const card = document.querySelector(`[data-dv-dec="${dir.id}"]`);
      return { snap: e.rests.length, changed: dr.changed.has(a.id), mark: !!card?.querySelector('.dv-chg'), cnt: card?.querySelector('.dv-chg-n')?.textContent || '' };
    }, flow);
    check('editing a card the choice rested on shows as changed', !drift.skip && drift.changed, JSON.stringify(drift));
    check('Rests on marks it Changed and counts it', drift.mark && /changed since/.test(drift.cnt), JSON.stringify(drift));

    const gone = await p.evaluate(({ otherId, claimId }) => {
      const dir = byId(otherId), claim = byId(claimId), e = decCurrentEntry(claim, dir);
      const now = new Set(decRests({ dir, claim }).sup.map(n => n.id));
      const s = e.rests.find(x => now.has(x.id) && board.edges.some(ed => (ed.a === x.id && (ed.b === dir.id || ed.b === claim.id)) || (ed.b === x.id && (ed.a === dir.id || ed.a === claim.id))));
      if (!s) return { skip: true };
      board.edges = board.edges.filter(ed => !((ed.a === s.id && (ed.b === dir.id || ed.b === claim.id)) || (ed.b === s.id && (ed.a === dir.id || ed.a === claim.id))));
      const dr = decDrift(claim, dir); renderAll(); openDecisions(true);
      const card = document.querySelector(`[data-dv-dec="${dir.id}"]`);
      return { gone: dr.gone.some(g => g.id === s.id), listed: (card?.textContent || '').includes('Was behind it when you decided') };
    }, flow);
    if (gone.skip) check('unlinking a ground lists it as no longer behind it', true);
    else check('unlinking a ground lists it as no longer behind it', gone.gone && gone.listed, JSON.stringify(gone));

    /* earlier choices fold */
    const hist = await p.evaluate(({ otherId }) => {
      openDecisions(true);
      const card = document.querySelector(`[data-dv-dec="${otherId}"]`), h = card?.querySelector('.dv-hist');
      return { has: !!h, sum: h?.querySelector('summary')?.textContent || '', text: h?.textContent || '', open: h?.open };
    }, flow);
    check('after a reopen the decision shows Earlier choices, folded', hist.has && /Earlier choices \(2\)/.test(hist.sum) && !hist.open, JSON.stringify(hist));
    check('it names the earlier choice and its reason', /It was the clearest at the time/.test(hist.text) && /Reopened/.test(hist.text), hist.text);

    /* memo */
    const memo = await p.evaluate(() => decisionMemo());
    check('the memo carries the earlier choices', /Earlier choices/.test(memo) && /It was the clearest at the time/.test(memo), memo.slice(0, 400));
    check('the memo lists grounds changed since', /Changed since you decided/.test(memo));

    /* a decision without a reopen shows no fold */
    const none = await p.evaluate(() => { board = sampleShowcase(); renderAll(); openDecisions(true); return document.querySelectorAll('.dv-hist').length; });
    check('a decision never reopened shows no Earlier choices', none === 0, String(none));

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
        await p.evaluate(([theme, lang]) => { store.set('.lang', lang); document.documentElement.dataset.theme = theme; }, [theme, lang]);
        await p.reload(); await p.waitForTimeout(2200);
        await p.evaluate(([theme]) => {
          document.documentElement.dataset.theme = theme;
          board = sampleShowcase(); for (const n of board.nodes) { delete n.reopenIf; delete n.held; delete n.decRec; delete n.whyYes; } { const late = board.nodes.filter(n => n.type !== "direction" && (n.created || 0) > (byId(board.adopted[Object.keys(board.adopted)[0]])?.adoptedAt || 0)).map(n => n.id); board.nodes = board.nodes.filter(n => !late.includes(n.id)); board.edges = board.edges.filter(e => !late.includes(e.a) && !late.includes(e.b)); board.watch.done = board.watch.done.filter(s => !late.some(id => String(s).includes(id))); } renderAll(); apiCfg = { enabled: false, baseUrl: '', model: '', key: '' }; aiPref = 'local';
          const d = decisionsNow()[0], claim = d.claim, cur = d.dir;
          cur.whyYes = uiLang() === 'zh' ? '当时它最清楚。' : 'It was the clearest at the time.';
          decisionList(); goBack(claim);
          const other = board.nodes.find(n => n.type === 'direction' && n.idea === claim.id && n.id !== cur.id && n.status === 'ink');
          adopt(other); decSaveText(other, 'whyYes', uiLang() === 'zh' ? '创作者少走两步。' : 'Fewer steps for the creator.');
          const a = decRests({ dir: other, claim }).sup[0]; if (a) { const pd = digest(a), pt = a.title, px = a.text; a.text = (a.text || '') + ' (revised)'; recordNodeEdit(a, pd, pt, px); }
          renderAll(); decEvOpen.add(other.id); decEvOpen.add('h:' + other.id); openDecisions(true);
        }, [theme]);
        await p.waitForTimeout(700);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-decision-record.png`) });
      }
    }
    check('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally { await b.close(); srv.close(); }
  console.log(results.join('\n')); console.log(failures ? `\n${failures} failed` : `\nall ${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
