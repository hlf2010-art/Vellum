#!/usr/bin/env node
/* Ordinary canvas actions never change a judgment (Mars, 2026-12-06).
 * - Display and validity are independent: covering or archiving evidence keeps it counting behind a decision, and a
 *   covered or archived decision is still watched. Deleting is the act that stops evidence counting, and its toast names
 *   the decision that rested on it.
 * - A plain "related" relation is not backing: only a relation the person typed as supports (or refines) is.
 * - Relations have no strength: no Strong toggle, no 5 key, no hold-to-tighten.
 * - A blank board opens ready to write: the cursor waits in an empty card, typing (keys or an input method) lands in it,
 *   letters are not shortcuts there, and Enter turns it into the first card in the same place.
 * Light and dark, English and Chinese.
 *
 *   node tests/judgment-safety.cjs            (from the repo root)
 *   SHOTS=dir node tests/judgment-safety.cjs  (also save screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
async function open(browser, base, { theme = 'light', lang = 'en' } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis/, r => r.abort());
  await c.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch { } }, lang);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2200);
  return p;
}
const toastText = p => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    /* 1. display never changes validity */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const tag = `${theme}-${lang}`, p = await open(browser, base, { theme, lang });
      const r = await p.evaluate(() => {
        const did = Object.values(board.adopted)[0], dir = byId(did), g0 = groundOf(dir);
        const ev = g0.sup.filter(x => ['observed', 'reported'].includes(x.weight)).map(x => x.id);
        archiveNodes(ev); const g1 = groundOf(dir); const archivedStill = decisionsNow().length;
        restoreNodes(ev); coverNodes(ev); const g2 = groundOf(dir);
        uncoverNodes(ev); coverNodes([did]); const coveredDecision = decisionsNow().some(d => d.dir.id === did); uncoverNodes([did]);
        archiveNodes([did]); const archivedDecision = decisionsNow().some(d => d.dir.id === did); restoreNodes([did]);
        return { did, ev: ev.length, k0: g0.k, n0: g0.sup.length, k1: g1.k, n1: g1.sup.length, k2: g2.k, n2: g2.sup.length, archivedStill, coveredDecision, archivedDecision };
      });
      check(`[${tag}] archiving the evidence behind a decision leaves what it rests on unchanged`, r.ev >= 3 && r.k1 === r.k0 && r.n1 === r.n0, JSON.stringify(r));
      check(`[${tag}] covering it leaves it unchanged too`, r.k2 === r.k0 && r.n2 === r.n0, JSON.stringify(r));
      check(`[${tag}] a covered or archived decision is still watched`, r.coveredDecision && r.archivedDecision, JSON.stringify(r));
      // new counter-evidence for a covered decision still becomes a board check
      const watched = await p.evaluate(did => {
        coverNodes([did]); runBoardChecks();
        const src = node('source', { title: 'Late playtest', text: 'Players still miss the pager in rain', weight: 'observed' }, { x: 200, y: 3200 });
        const rel = makeRelation(src.id, did, { via: 'wire', rel: 'conflicts' }); if (rel.e) { rel.e.rel = 'conflicts'; rel.e.by = 'you'; rel.e.at = NOW() + 1; }
        const added = runBoardChecks(); uncoverNodes([did]);
        return added.some(o => o.kind === 'revisit' && o.target === did && o.rel === 'conflicts');
      }, r.did);
      check(`[${tag}] new counter-evidence on a covered decision is still noticed`, watched);
      // the archive list says archived cards still count
      await p.evaluate(ids => archiveNodes(ids), [await p.evaluate(() => board.nodes.find(n => n.type === 'source' && !n.hidden && !n.archived && !n.tombstone).id)]);
      await p.evaluate(() => archiveDialog()); await p.waitForTimeout(300);
      const lbl = await p.evaluate(() => [...document.querySelectorAll('dialog[open] .arch-sec-lbl')].map(e => e.textContent).join(' | '));
      check(`[${tag}] the archive list says archived cards still count`, lang === 'en' ? /still counted/.test(lbl) : /照常计入/.test(lbl), lbl);
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      // deleting is the act that stops evidence counting, and it says which decision rested on it
      const before = await p.evaluate(did => groundOf(byId(did)).sup.length, r.did);
      const victim = await p.evaluate(did => groundOf(byId(did)).sup.find(x => !x.archived && !computeUpstreamImpact([x.id], { skipRelations: true }).transitiveIds.size)?.id, r.did);
      await p.evaluate(id => erase([id]), victim); await p.waitForTimeout(900);
      const after = await p.evaluate(did => groundOf(byId(did)).sup.length, r.did), t = await toastText(p);
      check(`[${tag}] deleting evidence stops it counting`, after === before - 1, JSON.stringify({ before, after }));
      check(`[${tag}] and the toast names the decision that rested on it`, lang === 'en' ? /rested on it/.test(t) : /以它为依据/.test(t), t);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${tag}-delete-toast.png`), clip: { x: 360, y: 80, width: 720, height: 110 } });
      check(`[${tag}] no page errors (display)`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }

    /* 2. a plain "related" relation is not backing; relations have no strength */
    {
      const p = await open(browser, base);
      const r = await p.evaluate(() => {
        const idea = node('idea', { title: 'Let people buy without signing up', text: 'Lower the first-purchase barrier.' }, { x: 200, y: 3000 });
        const src = node('source', { title: '62% leave at the signup wall', text: 'Funnel export', weight: 'observed' }, { x: 700, y: 3000 });
        const g0 = groundOf(idea); const e = makeRelation(src.id, idea.id, { via: 'wire' }).e; renderAll(); const g1 = groundOf(idea);
        setRelType(e.id, 'supports'); const g2 = groundOf(idea);
        setRelType(e.id, 'related'); const g3 = groundOf(idea);
        return { k0: g0.k, rel: e.rel, k1: g1.k, k2: g2.k, k3: g3.k, eid: e.id };
      });
      check('a plain related link does not make a claim grounded', r.k0 === 'none' && r.k1 === 'none', JSON.stringify(r));
      check('saying it supports does', r.k2 === 'grounded', JSON.stringify(r));
      check('back to related, it stops counting again', r.k3 === 'none', JSON.stringify(r));
      await p.evaluate(id => { openRelPick(id); }, r.eid); await p.waitForTimeout(250);
      const ui = await p.evaluate(() => ({ pick: !!document.querySelector('#relPick [data-reltie]'), fn: typeof setRelStrength, strongText: /Strong|紧密/.test(document.getElementById('relPick')?.textContent || '') }));
      check('the relation picker has no Strong toggle', !ui.pick && ui.fn === 'undefined' && !ui.strongText, JSON.stringify(ui));
      await p.keyboard.press('5'); await p.waitForTimeout(150);
      check('5 does not make a relation strong', await p.evaluate(id => !board.edges.find(e => e.id === id).strength, r.eid));
      check('no page errors (relations)', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }

    /* 3. a blank board opens ready to write */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'zh'], ['dark', 'zh']]) {
      const tag = `${theme}-${lang}`, p = await open(browser, base, { theme, lang });
      await p.click('#projectBtn'); await p.waitForTimeout(300); await p.click('#boardsPop [data-new]'); await p.waitForTimeout(1200);
      const s0 = await p.evaluate(() => { const inv = document.getElementById('blankInvite'), ta = document.getElementById('blankWrite'); return { shown: !inv.hidden, focus: document.activeElement?.id, q: inv.querySelector('b')?.textContent, ph: ta?.placeholder, sub: [...inv.querySelectorAll('span')].some(s => !s.closest('button')), dbl: /double|双击/i.test(inv.textContent) }; });
      check(`[${tag}] the question and an empty card show, with the cursor in the card`, s0.shown && s0.focus === 'blankWrite' && (lang === 'en' ? s0.q === "What's on your mind?" && s0.ph === 'Write a thought…' : s0.q === '在想什么？' && s0.ph === '写下一个想法…'), JSON.stringify(s0));
      check(`[${tag}] no subtitle and no gesture to learn`, !s0.sub && !s0.dbl, JSON.stringify(s0));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${tag}-blank.png`) });
      const text = lang === 'en' ? 'Lower the first purchase barrier' : '降低首次购买门槛';
      if (lang === 'en') { await p.mouse.click(1100, 720); await p.waitForTimeout(150); } // focus lost on purpose: keys still land in the card
      await p.keyboard.type(text); await p.waitForTimeout(150);
      const mid = await p.evaluate(() => ({ v: document.getElementById('blankWrite').value, tool, ledger: !document.getElementById('ledger').hidden, toasts: document.querySelectorAll('.toast').length }));
      check(`[${tag}] what you type lands in the card`, mid.v === text, JSON.stringify(mid));
      check(`[${tag}] letters are not shortcuts on a blank board (no tool change, no panel, no toast)`, mid.tool === 'select' && !mid.ledger && !mid.toasts, JSON.stringify(mid));
      const box = await p.evaluate(() => { const r = document.getElementById('blankWrite').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
      await p.keyboard.press('Enter'); await p.waitForTimeout(700);
      const s1 = await p.evaluate(() => { const n = board.nodes.find(x => !x.tombstone), r = n && nodeEl(n.id).getBoundingClientRect(); return { n: board.nodes.length, type: n?.type, text: n?.text, sel: sel.join() === n?.id, x: r?.x, y: r?.y, w: r?.width, lanes: !document.getElementById('bays').hidden }; });
      check(`[${tag}] Enter makes it the first card, selected`, s1.n === 1 && s1.type === 'note' && s1.text === text && s1.sel, JSON.stringify(s1));
      check(`[${tag}] in the same place and size as the card you wrote in`, Math.abs(s1.x - box.x) < 3 && Math.abs(s1.y - box.y) < 3 && Math.abs(s1.w - box.w) < 3, JSON.stringify({ box, s1 }));
      check(`[${tag}] lanes stay away for a first thought`, !s1.lanes, JSON.stringify(s1));
      await p.waitForTimeout(400);
      check(`[${tag}] the question fades once the first card is there`, await p.evaluate(() => document.getElementById('blankInvite').hidden));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${tag}-first-card.png`) });
      await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(600);
      check(`[${tag}] Undo takes the card back and the empty card returns`, await p.evaluate(() => !board.nodes.filter(n => !n.tombstone).length && !document.getElementById('blankInvite').hidden));
      check(`[${tag}] no page errors (blank board)`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `\n${results.length - failures}/${results.length} passed` : `\nall ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
