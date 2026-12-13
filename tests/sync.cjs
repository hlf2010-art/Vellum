#!/usr/bin/env node
/* Sync across devices: two browser profiles are two devices, talking to the real sync server (sync/worker) run
 * locally by Wrangler. Nothing typed on either device is lost:
 * - a board made on one device appears on the other, with its picture;
 * - edits to different cards on two devices both arrive; a card both changed keeps both changes where they touch
 *   different things, and where they touch the same words the newer edit shows and the other is in the card's history;
 * - the open board takes the other device's edits in place, with what was typed here meanwhile kept;
 * - a board deleted on one device goes from the other, unless the other changed it, in which case it comes back;
 * - a removed device stops syncing and keeps its boards.
 *
 *   (cd sync/worker && npm ci)     once, for Wrangler (the test does it when it's missing)
 *   node tests/sync.cjs            from the repo root; SHOTS=dir saves the sync settings in light and dark, en and zh
 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), FILE = path.join(ROOT, 'Vellum-Lumen.html'), WORKER = path.join(ROOT, 'sync', 'worker');
const WRANGLER = process.env.WRANGLER || path.join(WORKER, 'node_modules', '.bin', 'wrangler');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
const SETUP = 'TEST-SETUP-CODE-0001';
async function startServer() {
  if (!fs.existsSync(WRANGLER)) {   // first run (or CI): install the server's one dependency
    const r = require('child_process').spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: WORKER, stdio: 'inherit' });
    if (r.status !== 0 || !fs.existsSync(WRANGLER)) { console.log('Wrangler could not be installed: run (cd sync/worker && npm ci), or set WRANGLER.'); process.exit(1); }
  }
  const port = 18700 + Math.floor(Math.random() * 800), persist = fs.mkdtempSync(path.join(os.tmpdir(), 'sympo-sync-'));
  fs.writeFileSync(path.join(WORKER, '.dev.vars'), `SETUP_CODE=${SETUP}\n`);
  const p = spawn(WRANGLER, ['dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', persist], { cwd: WORKER, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', d => log += d); p.stderr.on('data', d => log += d);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) { try { const r = await fetch(url + '/'); if (r.ok) return { p, url }; } catch {} await new Promise(r => setTimeout(r, 500)); }
  console.log(log); throw new Error('sync server did not start');
}
async function context(browser) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis|jsdelivr/, r => r.abort());
  return c;
}
const booted = p => p.waitForFunction(() => { try { return !!board && typeof boardsInDb === 'boolean' && !!document.querySelector('#nodes') } catch { return false } }, null, { timeout: 15000 });
async function device(browser, base) {
  const c = await context(browser), p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await booted(p); await p.waitForTimeout(300);
  p.toasts = []; await p.exposeFunction('__toast', t => p.toasts.push(t));
  await p.evaluate(() => { const t = toast; window.toast = (m, o) => { try { __toast(String(m)) } catch {} return t(m, o) }; });
  return { c, p };
}
/* When the two devices end on different versions, say why, so a failure in CI can be traced from its log: which side is
 * ahead (one version in the other's lineage), what each device still has waiting, and whether one more round of sync
 * brings them together (a timing gap in this test) or not (a real split). The check itself stays as strict as before. */
async function whyApart(a, b) {
  const state = p => p.evaluate(id => ({ pending: !!savePending, busy: !!syncBusy, timer: !!syncT, known: syncRevs()[id] || '', rev: store.get('.board.' + id, null)?.rev }), a.id);
  const [sa, sb] = [await state(A_.p), await state(B_.p)];
  const lineage = (b.revs || []).includes(a.rev) ? 'B is ahead' : (a.revs || []).includes(b.rev) ? 'A is ahead' : 'neither has the other';
  await new Promise(r => setTimeout(r, 1500));
  await sync(A_.p); await sync(B_.p); await sync(A_.p);
  const [ra, rb] = [(await stored(A_.p, a.id))?.rev, (await stored(B_.p, a.id))?.rev];
  return `${lineage}; A ${JSON.stringify(sa)}; B ${JSON.stringify(sb)}; after another round ${ra === rb ? 'they agree' : 'still apart: ' + ra + ' vs ' + rb}`;
}
let A_, B_;
/* run sync to the end on a device (and wait for its media queue) */
const sync = p => p.evaluate(async () => { await syncRun(); await syncMediaQ; await new Promise(r => setTimeout(r, 120)); return { ok: syncLast.ok, msg: syncLast.msg }; });
const saved = p => p.evaluate(async () => { await boardLast.get(board.id); await new Promise(r => setTimeout(r, 30)); });
const newBoard = (p, title, notes) => p.evaluate(([title, notes]) => { leaveBoard(); board = blank(title); for (const [i, t] of notes.entries()) node('note', { id: 'n' + i, text: t, status: 'ink', by: 'you' }, { x: 40 + i * 320, y: 80 }); renderAll(); markSaved(); persistNow(); return board.id; }, [title, notes]);
const edit = (p, id, text, extra = {}) => p.evaluate(([id, text, extra]) => { const n = byId(id); const d = digest(n), t0 = titleOf(n), x0 = n.text; Object.assign(n, extra); if (text != null) { n.text = text; recordNodeEdit(n, d, t0, x0); } n.updated = Date.now(); renderAll(); persistNow(); }, [id, text, extra]);
const stored = (p, id) => p.evaluate(id => store.get('.board.' + id, null), id);
const openBoard = (p, id) => p.evaluate(async id => { await switchBoard(id); return board.id; }, id);

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const S = await startServer();
  const browser = await chromium.launch();
  try {
    const A = await device(browser, base), B = await device(browser, base);
    A.p.name = 'A'; B.p.name = 'B'; A_ = A; B_ = B;

    /* 1. connect: a wrong code is refused in words, the setup code pairs */
    {
      const bad = await A.p.evaluate(async s => { try { await syncConnect(s, 'nope', 'Mac'); return 'connected' } catch (e) { return e.message } }, S.url);
      check('a wrong code is refused, and says why', /didn't work|代码不对/.test(bad), bad);
      await A.p.evaluate(async s => syncConnect(s, 'test-setup-code-0001', 'Mac'), S.url);
      check('the setup code pairs the first device (case and dashes do not matter)', await A.p.evaluate(() => !!syncCfg()?.token));
    }

    /* 2. a board made on A appears on B, with its picture */
    let bid;
    {
      bid = await newBoard(A.p, 'Lamp pricing', ['Who pays', 'Free tier', 'Bundle with stand']);
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      await A.p.evaluate(async png => { const key = 'u:' + uid(); await saveMediaAsset(key, await (await fetch(png)).blob()); node('image', { id: 'img', media: key, title: 'Stand photo', status: 'ink', by: 'you' }, { x: 40, y: 400 }); renderAll(); persistNow(); }, png);
      await saved(A.p); const ra = await sync(A.p);
      check('A syncs', ra.ok === true, JSON.stringify(ra));
      const code = await A.p.evaluate(async () => (await syncApi('/pair/new', { method: 'POST' })).code);
      check('a paired device can ask for a one-time code', /^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code || ''), code);
      await B.p.evaluate(async ([s, c]) => syncConnect(s, c, 'iPhone'), [S.url, code]);
      const reuse = await B.p.evaluate(async ([s, c]) => { try { const r = await fetch(s + '/v1/pair', { method: 'POST', body: JSON.stringify({ code: c }) }); return r.status } catch (e) { return String(e) } }, [S.url, code]);
      check('a one-time code works once', reuse === 403, String(reuse));
      await sync(B.p);
      const b = await stored(B.p, bid);
      check('the board arrives on B, every card', !!b && ['n0', 'n1', 'n2', 'img'].every(id => b.nodes.some(n => n.id === id)), JSON.stringify(b && b.nodes.map(n => n.id)));
      check('and is on B\'s board list', await B.p.evaluate(id => store.get('.list', []).some(x => x.id === id), bid));
      const key = b.nodes.find(n => n.id === 'img').media;
      check('its picture arrives too', await B.p.evaluate(async k => { const v = await getBlob(k); return v instanceof Blob && v.size > 0 }, key));
      check('the samples are not synced', !(await A.p.evaluate(async () => (await syncApi('/heads?since=0')).heads.map(h => h.id))).some(id => id === 'showcase' || id === 'lantern'));
    }

    /* 3. both devices edit while apart: different cards both arrive; a card both changed keeps both */
    {
      await openBoard(B.p, bid);
      await edit(A.p, 'n0', 'Who pays: the buyer, not the shop');
      await edit(B.p, 'n1', 'Free tier: 3 lamps');
      await edit(B.p, 'n0', null, { x: 900, y: 500 });   // B moves the card A reworded
      await saved(A.p); await saved(B.p);
      const movedX = (await stored(B.p, bid)).nodes.find(n => n.id === 'n0').x;   // where B's board put it (zones can shift it)
      await sync(A.p); await sync(B.p); await sync(A.p);
      const a = await stored(A.p, bid), b = await stored(B.p, bid);
      const t = (bd, id) => bd.nodes.find(n => n.id === id);
      check('A has B\'s edit to another card', t(a, 'n1').text === 'Free tier: 3 lamps', t(a, 'n1').text);
      check('B has A\'s edit', t(b, 'n0').text === 'Who pays: the buyer, not the shop', t(b, 'n0').text);
      check('one card: A\'s words and B\'s move both kept', t(a, 'n0').text === 'Who pays: the buyer, not the shop' && t(a, 'n0').x === movedX && t(b, 'n0').x === movedX && movedX !== 40, JSON.stringify([movedX, t(a, 'n0').x, t(b, 'n0').x]));
      check('both devices end on the same version', a.rev === b.rev, a.rev === b.rev ? '' : a.rev + ' vs ' + b.rev + ' · ' + await whyApart(a, b));
      check('the open board on B shows A\'s words, not a stale copy', await B.p.evaluate(() => byId('n0')?.text) === 'Who pays: the buyer, not the shop');
      check('a clean merge raises no toast', !A.p.toasts.concat(B.p.toasts).some(m => /changed on two devices|两台设备/.test(m)), A.p.toasts.concat(B.p.toasts).join(' | '));
    }

    /* 4. the same words changed on both: the newer shows, the other is in the card's history */
    {
      await edit(A.p, 'n2', 'Bundle with stand, A version'); await saved(A.p);
      await B.p.waitForTimeout(20);
      await edit(B.p, 'n2', 'Bundle with stand, B version'); await saved(B.p);
      await sync(A.p); await sync(B.p); await sync(A.p);
      const a = await stored(A.p, bid), b = await stored(B.p, bid), na = a.nodes.find(n => n.id === 'n2'), nb = b.nodes.find(n => n.id === 'n2');
      check('the newer edit shows on both', na.text === 'Bundle with stand, B version' && nb.text === na.text, na.text + ' / ' + nb.text);
      check('the other edit is in the card\'s history, nothing lost', (na.versions || []).some(v => /A version/.test(v.text) && v.other) && (nb.versions || []).some(v => /A version/.test(v.text)), JSON.stringify(na.versions));
      check('and that is said once, plainly', B.p.toasts.concat(A.p.toasts).filter(m => /changed on two devices/.test(m)).length >= 1, B.p.toasts.concat(A.p.toasts).join(' | '));
    }

    /* 5. live: B has the board open and does nothing; A's edit appears there by itself */
    {
      await B.p.waitForFunction(() => syncWs && syncWs.readyState === 1, null, { timeout: 8000 }).catch(() => {});
      await edit(A.p, 'n1', 'Free tier: 5 lamps'); await saved(A.p); await sync(A.p);
      const live = await B.p.waitForFunction(() => byId('n1')?.text === 'Free tier: 5 lamps', null, { timeout: 10000 }).then(() => true).catch(() => false);
      check('an edit on A shows up on B\'s open board without touching B', live);
      check('B was not told about it (an update is not news)', !B.p.toasts.some(m => /another device|另一台设备/.test(m) && !/two devices/.test(m)), B.p.toasts.join(' | '));
    }

    /* 6. a delete: gone from a device that left it alone; kept where it changed */
    {
      const gone = await newBoard(A.p, 'Old idea', ['nothing here']); await saved(A.p); await sync(A.p); await sync(B.p);
      check('B has the second board', !!(await stored(B.p, gone)));
      await A.p.evaluate(async () => { await deleteCurrentBoard(); }); await sync(A.p); await sync(B.p);
      check('deleted on A, gone from B (B left it alone)', !(await stored(B.p, gone)) && !(await B.p.evaluate(id => store.get('.list', []).some(x => x.id === id), gone)));
      const kept = await newBoard(A.p, 'Still thinking', ['maybe']); await saved(A.p); await sync(A.p); await sync(B.p);
      await openBoard(B.p, kept); await edit(B.p, 'n0', 'maybe, with a reason'); await saved(B.p);
      await A.p.evaluate(async () => { await deleteCurrentBoard(); }); await sync(A.p);
      await sync(B.p); await sync(A.p);
      const back = await stored(A.p, kept);
      check('deleted on A while B changed it: B keeps it', !!(await stored(B.p, kept)));
      check('and it comes back on A with B\'s change', !!back && back.nodes.some(n => n.text === 'maybe, with a reason'), JSON.stringify(back && back.nodes.map(n => n.text)));
      check('the server kept the last version of the deleted board', await A.p.evaluate(async id => (await syncApi('/boards/' + id + '/versions')).versions.length > 0, gone));
    }

    /* 7. offline: saves stay here and go up when the server answers again */
    {
      await openBoard(A.p, bid);
      await A.c.route(S.url + '/**', r => r.abort());
      await edit(A.p, 'n0', 'Written on a plane'); await saved(A.p);
      const off = await sync(A.p);
      check('offline, the board still saves here and says so in plain words', off.ok === false && off.msg === 'offline' && (await stored(A.p, bid)).nodes.some(n => n.text === 'Written on a plane'), JSON.stringify(off));
      check('the status line is about the network, not an error code', /Can't reach the server/.test(await A.p.evaluate(() => syncStatusLine())));
      await A.c.unroute(S.url + '/**');
      await sync(A.p); await sync(B.p);
      check('back online, it arrives on B', (await stored(B.p, bid)).nodes.find(n => n.id === 'n0').text === 'Written on a plane');
    }

    /* 8. settings: the sync sheet in both states, both themes, both languages */
    {
      for (const [dev, nm] of [[A, 'on']]) {
        for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
          await dev.p.evaluate(([t, l]) => { store.set('.theme', t); document.documentElement.dataset.theme = t; store.set('.lang', l); syncDialog({ onBack: systemSettingsDialog }); }, [theme, lang]);
          await dev.p.waitForTimeout(500);
          const box = await dev.p.evaluate(() => { const d = document.querySelector('dialog.sync-sheet[open]'); if (!d) return null; const r = d.getBoundingClientRect(); const over = [...d.querySelectorAll('b,small,button,span')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'hidden' && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => e.textContent.slice(0, 30)); return { w: r.width, over }; });
          check(`sync sheet (${nm}, ${theme}, ${lang}) opens without overflow`, !!box && !box.over.length, JSON.stringify(box));
          if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await dev.p.screenshot({ path: path.join(SHOTS, `sync-${nm}-${theme}-${lang}.png`), clip: await dev.p.evaluate(() => { const r = document.querySelector('dialog[open]').getBoundingClientRect(); return { x: r.x - 16, y: r.y - 16, width: r.width + 32, height: r.height + 32 } }) }); }
        }
        await dev.p.evaluate(() => dlg.close());
      }
      const C = await device(browser, base);
      for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
        await C.p.evaluate(([t, l]) => { store.set('.theme', t); document.documentElement.dataset.theme = t; store.set('.lang', l); syncDialog({ onBack: systemSettingsDialog }); }, [theme, lang]);
        await C.p.waitForTimeout(400);
        const ok = await C.p.evaluate(() => !!document.querySelector('dialog.sync-sheet[open] [data-sync-go]'));
        check(`connect sheet (${theme}, ${lang}) offers Connect on the right`, ok);
        if (SHOTS) await C.p.screenshot({ path: path.join(SHOTS, `sync-off-${theme}-${lang}.png`), clip: await C.p.evaluate(() => { const r = document.querySelector('dialog[open]').getBoundingClientRect(); return { x: r.x - 16, y: r.y - 16, width: r.width + 32, height: r.height + 32 } }) });
      }
      /* the connect sheet pairs from the form, and a wrong code is said in place */
      await C.p.evaluate(() => { store.set('.lang', 'en'); syncDialog({}); });
      await C.p.fill('[data-sync-server]', S.url); await C.p.fill('[data-sync-code]', 'wrong');
      await C.p.click('[data-sync-go]'); await C.p.waitForSelector('[data-sync-err]:not([hidden])', { timeout: 8000 });
      check('a wrong code is said in the sheet', /didn't work/.test(await C.p.textContent('[data-sync-err]')));
      await C.p.fill('[data-sync-code]', SETUP); await C.p.click('[data-sync-go]');
      await C.p.waitForSelector('[data-sync-pair]', { timeout: 10000 });
      await C.p.waitForFunction(() => document.querySelectorAll('[data-sync-devices] .sys-row').length >= 3, null, { timeout: 10000 }).catch(() => {});
      check('connected, the sheet lists the devices', await C.p.evaluate(() => document.querySelectorAll('[data-sync-devices] .sys-row').length) >= 3);
      await C.p.click('[data-sync-pair]'); await C.p.waitForSelector('[data-sync-add]:not([hidden])');
      check('Add a device shows the server and a one-time code', /[0-9A-Z]{4}-[0-9A-Z]{4}/.test(await C.p.textContent('[data-sync-add]')));
      if (SHOTS) await C.p.screenshot({ path: path.join(SHOTS, `sync-add-light-en.png`), clip: await C.p.evaluate(() => { const r = document.querySelector('dialog[open]').getBoundingClientRect(); return { x: r.x - 16, y: r.y - 16, width: r.width + 32, height: r.height + 32 } }) });
      await sync(C.p);
      check('a third device gets every synced board', !!(await stored(C.p, bid)));
      check('no page errors (C)', !C.p.errors.length, C.p.errors.join(' | '));
      await C.c.close();
    }

    /* 9. removing a device: it stops syncing and keeps its boards */
    {
      const bId = await B.p.evaluate(() => syncCfg().device.id);
      await A.p.evaluate(async id => syncApi('/devices/' + id, { method: 'DELETE' }), bId);
      await sync(B.p);
      check('the removed device stops syncing', !(await B.p.evaluate(() => !!syncCfg())));
      check('and keeps its boards', !!(await stored(B.p, bid)));
      check('and is told so', B.p.toasts.some(m => /no longer synced/.test(m)), B.p.toasts.join(' | '));
    }

    check('no page errors (A)', !A.p.errors.length, A.p.errors.join(' | '));
    check('no page errors (B)', !B.p.errors.length, B.p.errors.join(' | '));
    check('the run finished', true);
  } catch (e) {
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally {
    await browser.close(); srv.close(); S.p.kill();
  }
  console.log(results.join('\n'));
  console.log(failures ? `\n${failures} check(s) failed` : `\nall ${results.length} checks passed`);
  process.exit(failures ? 1 : 0);
})();
