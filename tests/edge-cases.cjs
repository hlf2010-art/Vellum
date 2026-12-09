#!/usr/bin/env node
/* Edge cases from the award review (30 Nov 2026): what a one-person studio or a small team will eventually do to a board.
 *  - a board file someone else made: script in a title, a letter or an id runs nothing; a malformed file changes nothing;
 *    a half-broken one opens with the unreadable cards skipped and counted
 *  - deleting the last board leaves a clean empty board (never another project), and Undo brings it back
 *  - two tabs on the same board stay in step; a browser that cannot save says so once, with Export
 *  - a direction expands in place: a second click opens it, clicks inside work on its content, Esc / another card /
 *    picking it up close it, and nothing around it moves (its resting height drives lines and snaps)
 *  - far zoom swaps contents for title + status with hysteresis (no flicker at the edge)
 *  - no thumbs-up/down anywhere; an old board that carries votes still opens
 *  - one tooltip: a tool shows its name and a keycap; a long title does not run out of its card
 *   node tests/edge-cases.cjs            (from the repo root) */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const serve = () => new Promise(res => { const s = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(FILE).pipe(r) }); s.listen(0, '127.0.0.1', () => res(s)); });
async function page(ctx) { const p = await ctx.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0])); return p; }
async function ctxOf(browser, { theme = 'light', lang = 'en' } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
  await c.route(/59631|wikipedia|gdcvault|jsdelivr|googleapis/, r => r.abort());
  if (lang === 'zh') await c.addInitScript(() => { try { localStorage.setItem('vellum-lumen.v1.lang', '"zh"') } catch {} });
  return c;
}
const importJSON = (p, obj, name = 'b.vellum.json') => p.evaluate(([txt, name]) => importBoardFile(new File([txt], name, { type: 'application/json' })), [typeof obj === 'string' ? obj : JSON.stringify(obj), name]);
const lastToast = p => p.evaluate(() => [...document.querySelectorAll('#toasts .toast, #toasts > *')].map(t => t.textContent.trim()).filter(Boolean).at(-1) || '');

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/Vellum-Lumen.html`;
  const browser = await chromium.launch();
  try {
    /* ── 1. board files from elsewhere ── */
    {
      const c = await ctxOf(browser), p = await page(c); await p.goto(base); await p.waitForTimeout(1800);
      const evil = { board: { title: 'Shared <img src=x onerror="window.__pwn=1">', nodes: [
        { id: 'a1', type: 'idea', x: 0, y: 0, title: '<img src=x onerror="window.__pwn=2">', text: '<script>window.__pwn=3</script>' },
        { id: 'd1" onmouseover="window.__pwn=4', type: 'direction', idea: 'a1', letter: '"><img src=x onerror=window.__pwn=5>', x: 400, y: 0, title: 'D', text: 't', status: 'ink', pid: '"><b onclick=window.__pwn=6>' },
        { id: 'l1', type: 'link', x: 0, y: 400, url: 'javascript:window.__pwn=7', title: 'L' },
        'not a card', null, { id: 'bad', type: 'idea', x: 'NaN', y: Infinity, title: 42 }
      ], edges: [{ id: 'e1', a: 'a1', b: 'nowhere' }, { id: 'e2', a: 'a1', b: 'a1' }] } };
      await importJSON(p, evil); await p.waitForTimeout(700);
      await p.evaluate(() => { renderAll(); document.querySelectorAll('#nodes .card').forEach(e => { e.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) }) }); await p.waitForTimeout(300);
      const r = await p.evaluate(() => ({ pwn: window.__pwn, js: [...document.querySelectorAll('a[href]')].some(a => /^javascript:/i.test(a.getAttribute('href'))), n: board.nodes.length, letters: board.nodes.filter(n => n.type === 'direction').map(n => n.letter), finite: board.nodes.every(n => Number.isFinite(n.x) && Number.isFinite(n.y)), edges: board.edges.length }));
      check('a board file with script in titles, letters, ids and links runs nothing', r.pwn === undefined && !r.js, JSON.stringify(r));
      check('the file still opens: cards kept, positions finite, broken lines dropped', r.n >= 4 && r.finite && r.edges === 0 && r.letters.every(l => /^[A-Z0-9]{0,3}$/.test(l || '')), JSON.stringify(r));
      check('it says how many unreadable cards were skipped', /2 unreadable cards skipped/.test(await lastToast(p)), await lastToast(p));
      const before = await p.evaluate(() => ({ id: board.id, n: board.nodes.length }));
      await importJSON(p, '{"nodes": [unterminated', 'x.vellum.json'); await p.waitForTimeout(400);
      check('a file that is not JSON changes nothing and says so', (await lastToast(p)).includes('not a board file') && JSON.stringify(before) === JSON.stringify(await p.evaluate(() => ({ id: board.id, n: board.nodes.length }))), await lastToast(p));
      await importJSON(p, { hello: 'world' }); await p.waitForTimeout(400);
      check('a JSON file that is not a board changes nothing', (await lastToast(p)).includes('not a board file') && (await p.evaluate(() => board.id)) === before.id, await lastToast(p));
      check('no page errors while importing', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }
    /* ── 2. deleting the last board ── */
    {
      const c = await ctxOf(browser), p = await page(c); await p.goto(base); await p.waitForTimeout(1800);
      await p.evaluate(() => { for (const b of store.get('.list', [])) if (b.id !== board.id) { store.del('.board.' + b.id) } store.set('.list', store.get('.list', []).filter(b => b.id === board.id)); });
      const title0 = await p.evaluate(() => board.title);
      await p.evaluate(() => toggleBoardsPop(true)); await p.waitForTimeout(300);
      await p.click('#boardsPop [data-del], [data-del]'); await p.waitForTimeout(150); await p.click('#boardsPop [data-del], [data-del]'); await p.waitForTimeout(600);
      const after = await p.evaluate(() => ({ title: board.title, n: board.nodes.length, list: store.get('.list', []).length }));
      check('deleting the last board leaves a clean, empty board (not another project)', after.n === 0 && !/MOD WORK|Restore/i.test(after.title), JSON.stringify(after));
      await p.click('#toasts button'); await p.waitForTimeout(800);
      check('Undo on the toast brings the deleted board back', (await p.evaluate(() => board.title)) === title0 && (await p.evaluate(() => board.nodes.length)) > 5, await p.evaluate(() => board.title));
      check('no page errors deleting and restoring', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }
    /* ── 3. two tabs, and a browser that cannot save ── */
    {
      const c = await ctxOf(browser), a = await page(c); await a.goto(base); await a.waitForTimeout(1800);
      await a.evaluate(() => persistNow()); await a.waitForTimeout(400);
      const b = await page(c); await b.goto(base); await b.waitForTimeout(1800);
      const same = await Promise.all([a, b].map(x => x.evaluate(() => board.id)));
      await a.evaluate(() => { const n = board.nodes.find(n => n.type === 'idea'); n.title = 'Edited in tab A'; n.updated = NOW(); renderAll(); persistNow(); }); await b.waitForTimeout(1800);
      const seen = await b.evaluate(() => board.nodes.some(n => n.title === 'Edited in tab A'));
      check('an edit in one tab shows up in the other tab on the same board', same[0] === same[1] && seen, JSON.stringify({ same, seen }));
      await b.evaluate(() => { const n = board.nodes.find(n => n.type === 'idea'); n.title = 'Back from tab B'; n.updated = NOW(); renderAll(); persistNow(); }); await a.waitForTimeout(1800);
      check('and back the other way', await a.evaluate(() => board.nodes.some(n => n.title === 'Back from tab B')));
      check('no page errors with two tabs', !a.errors.length && !b.errors.length, [...a.errors, ...b.errors].join(' | '));
      await c.close();
      const c2 = await ctxOf(browser);
      await c2.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).includes('.board.') && window.__fullDisk) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v) }; });
      const q = await page(c2); await q.goto(base); await q.waitForTimeout(1800);
      await q.evaluate(() => { window.__fullDisk = true; indexedDB.open = () => { throw new Error('no idb') }; idbBoardOk = false; boardDb = null; });
      await q.evaluate(() => { try { putBoardIdb = async () => { throw new Error('no idb') } } catch {} const n = board.nodes.find(n => n.type === 'idea'); n.title = 'Will not save'; n.updated = NOW(); persist(); }); await q.waitForTimeout(1200);
      const warn = await q.evaluate(() => [...document.querySelectorAll('#toasts > *')].map(t => t.textContent).join(' | '));
      check('when the browser keeps nothing, it says so once and offers Export', /isn.t keeping your changes/i.test(warn) && /Export/.test(warn), warn);
      await c2.close();
    }
    /* ── 4. a direction expanded in place ── */
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const tag = `${theme} ${lang}`, c = await ctxOf(browser, { theme, lang }), p = await page(c); await p.goto(base); await p.waitForTimeout(1800);
      const id = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'direction' && board.adopted[n.idea] === n.id); cam = { s: 1, x: 300 - n.x, y: 160 - n.y }; paintCam(); sel = []; renderAll(); return n.id; });
      await p.mouse.move(5, 450); await p.waitForTimeout(300);
      const box = () => p.evaluate(id => { const r = nodeEl(id).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }, id);
      const rest = await p.evaluate(id => ({ h: byId(id)._h, test: getComputedStyle(nodeEl(id).querySelector('.xp-more')).visibility, eyebrow: !!nodeEl(id).querySelector('.pgname'), act: getComputedStyle(nodeEl(id).querySelector('.xp-act')).visibility, others: board.nodes.filter(n => n.id !== id).map(n => [n.id, n.x, n.y]) }), id);
      check(`[${tag}] at rest a direction shows letter, name, pitch and status only`, rest.test === 'hidden' && rest.act === 'hidden' && !rest.eyebrow, JSON.stringify({ test: rest.test, act: rest.act, eyebrow: rest.eyebrow }));
      let b0 = await box(); await p.mouse.click(b0.x + b0.w / 2, b0.y + 30); await p.waitForTimeout(450);
      check(`[${tag}] one click selects without expanding`, await p.evaluate(id => sel[0] === id && xpId === null, id));
      await p.mouse.click(b0.x + b0.w / 2, b0.y + 30); await p.waitForTimeout(500);
      const open = await p.evaluate(id => ({ xp: xpId === id, h: byId(id)._h, elH: nodeEl(id).offsetHeight, vis: getComputedStyle(nodeEl(id).querySelector('.xp-more')).visibility, foot: nodeEl(id).querySelector('.foot').innerText }), id);
      check(`[${tag}] a second click expands it in place, with the test, the reason and the next step`, open.xp && open.vis === 'visible' && open.elH > rest.h + 60 && /(See proof|Prototype|看原型|做原型)/.test(open.foot), JSON.stringify(open));
      check(`[${tag}] expanding moves nothing: the layout keeps its resting height`, open.h === rest.h && JSON.stringify(await p.evaluate(id => board.nodes.filter(n => n.id !== id).map(n => [n.id, n.x, n.y]), id)) === JSON.stringify(rest.others), JSON.stringify({ h0: rest.h, h1: open.h }));
      const inside = await p.evaluate(id => { const r = nodeEl(id).querySelector('.test').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 } }, id);
      await p.mouse.click(inside.x, inside.y); await p.waitForTimeout(300);
      check(`[${tag}] a click inside an open card leaves it open`, await p.evaluate(id => xpId === id, id));
      await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      check(`[${tag}] Esc closes it and keeps it selected`, await p.evaluate(id => xpId === null && sel[0] === id, id));
      await p.evaluate(id => setXp(id), id); await p.waitForTimeout(300);
      await p.evaluate(() => select([board.nodes.find(n => n.type === 'source').id])); await p.waitForTimeout(300);
      check(`[${tag}] selecting another card closes it`, await p.evaluate(() => xpId === null));
      await p.evaluate(id => { select([id]); setXp(id) }, id); await p.waitForTimeout(350);
      /* grab the card where there are no words: in a selected card, pressing on words selects them (copy text) */
      const grip = await p.evaluate(id => { const r = nodeEl(id).querySelector('.foot .sp').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }, id);
      await p.mouse.move(grip.x, grip.y); await p.mouse.down(); await p.mouse.move(grip.x + 60, grip.y + 20, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(400);
      check(`[${tag}] picking it up closes it`, await p.evaluate(() => xpId === null));
      await p.keyboard.press('ControlOrMeta+z'); await p.waitForTimeout(300);
      const chev = await p.evaluate(id => { select([id]); const t = nodeEl(id).querySelector('.xp-tog'); const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: t.getAttribute('aria-label') } }, id); await p.waitForTimeout(300);
      await p.mouse.click(chev.x, chev.y); await p.waitForTimeout(400);
      check(`[${tag}] the chevron opens it too, and says what it does`, await p.evaluate(id => xpId === id && nodeEl(id).querySelector('.xp-tog').getAttribute('aria-expanded') === 'true', id) && !!chev.label, chev.label);
      const sketchXp = await p.evaluate(() => board.nodes.filter(n => n.status === 'sketch').some(n => nodeEl(n.id)?.classList.contains('xpable')));
      check(`[${tag}] drafts never expand (they show everything)`, !sketchXp);
      check(`[${tag}] no page errors around expanding`, !p.errors.length, p.errors.join(' | '));
      await c.close();
    }
    /* ── 5. far zoom, votes, tooltips, long titles ── */
    {
      const c = await ctxOf(browser), p = await page(c); await p.goto(base); await p.waitForTimeout(1800);
      await p.waitForFunction(() => !camAnim); // the opening shot has landed (it would carry the camera back)
      const zoom = z => p.evaluate(z => { const cx = 720, cy = 450, w = toWorld(cx, cy); cam = { s: z, x: cx - w.x * z, y: cy - w.y * z }; paintCam() }, z);
      const far = () => p.evaluate(() => world.classList.contains('far'));
      await zoom(.6); await p.waitForTimeout(200); const a = await far();
      await zoom(.39); await p.waitForTimeout(450); const b = await far();
      await zoom(.44); await p.waitForTimeout(200); const c1 = await far();
      await zoom(.47); await p.waitForTimeout(450); const d = await far();
      check('far zoom: in below 40%, out only above 46% (no flicker at the edge)', !a && b && c1 && !d, JSON.stringify([a, b, c1, d]));
      await zoom(.3); await p.waitForTimeout(700);
      const lb = await p.evaluate(() => { const n = board.nodes.find(n => n.type === 'direction' && board.adopted[n.idea] === n.id), e = nodeEl(n.id).querySelector('.far-lbl'); return { t: e?.querySelector('b')?.textContent, st: e?.querySelector('.far-st')?.textContent, op: e && getComputedStyle(e).opacity } });
      check('far out, a card is its title and where it stands', /Wrist pager/.test(lb.t || '') && lb.st === 'Adopted' && +lb.op > .95, JSON.stringify(lb));
      const lane = await p.evaluate(() => document.querySelector('.bay-head h2').getBoundingClientRect().height);
      check('lane names stay readable from far out', lane >= 20, String(lane));
      await zoom(.8); await p.waitForTimeout(450);
      await p.evaluate(() => { for (const n of board.nodes) if (n.type !== 'group') { select([n.id]) } openCopilot(true) }); await p.waitForTimeout(500);
      check('no thumbs-up or thumbs-down anywhere', !(await p.evaluate(() => document.querySelectorAll('.vote-btn,.card-votes,.cp-votes,.cp-msg-votes').length)));
      await p.evaluate(() => openCopilot(false));
      await importJSON(p, { board: { title: 'Old board with votes', nodes: [{ id: 'v1', type: 'direction', idea: 'i1', letter: 'A', title: 'Voted', text: 't', status: 'ink', vote: 'down', x: 0, y: 0 }, { id: 'i1', type: 'idea', title: 'Claim', x: -500, y: 0, vote: 'up' }], edges: [] } }); await p.waitForTimeout(600);
      check('an old board that carries votes opens, and nothing is dimmed for it', await p.evaluate(() => board.title === 'Old board with votes' && !document.querySelector('.card.disliked')));
      await p.evaluate(() => { const n = node('idea', { title: 'W'.repeat(30) + ' ' + 'A very long claim that keeps going '.repeat(12), text: '', status: 'ink', by: 'you' }, { x: 0, y: 600 }); renderAll(); cam = { s: 1, x: 300, y: -300 }; paintCam(); window.__long = n.id });
      await p.waitForTimeout(300);
      const ov = await p.evaluate(() => { const c = nodeEl(window.__long), r = c.getBoundingClientRect(); return [...c.querySelectorAll('h4,p')].map(e => e.getBoundingClientRect()).some(x => x.right > r.right + 1) });
      check('a very long title stays inside its card', !ov);
      await p.evaluate(() => { cam = { s: .8, x: 0, y: 0 }; paintCam(); select([]) });
      const t = await p.evaluate(() => { const e = [...document.querySelectorAll('.top-tools button[data-tip]')].find(e => /^Pen/.test(e.dataset.tip)); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } });
      await p.mouse.move(t.x, t.y); await p.waitForTimeout(700);
      const tip = await p.evaluate(() => { const e = document.getElementById('tipLayer'); return { on: e.classList.contains('on'), name: e.querySelector('.tl-n')?.textContent, keys: [...e.querySelectorAll('kbd')].map(k => k.textContent) } });
      check('a tool shows one short name and its keycap', tip.on && tip.name === 'Pen' && tip.keys.join('') === 'P', JSON.stringify(tip));
      check('no page errors in zoom, votes and tooltips', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }
  } finally { await browser.close(); srv.close(); }
  console.log(results.join('\n')); console.log(`\n${results.length - failures}/${results.length} passed`); process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
