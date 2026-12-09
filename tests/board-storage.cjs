#!/usr/bin/env node
/* Boards live in IndexedDB; localStorage keeps only the list of boards, which one is open, and settings.
 * - Before: every board was saved to localStorage (about 5 MB for the whole site) with the database as a second copy.
 *   Once localStorage was full, a new board was kept only in the database, its line on the board list was never
 *   written, and nothing said so: the board was there, but nowhere to be found.
 * - A save goes to the database. A board left in localStorage (saved by an earlier version) moves in when the page
 *   opens: written, read back, and its old copy removed only when what was read back matches. A board the list lost
 *   goes back on it. Without a database (some private windows), boards stay in localStorage as before.
 * - Two windows on one board still see each other's saves: a small "saved" note in localStorage tells the other window,
 *   which reads the board from the database and merges it. A save that finds the other window's version still on its
 *   way waits for it, so neither window's work is dropped.
 *
 *   node tests/board-storage.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
const K = 'vellum-lumen.v1';
async function context(browser, init) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis|jsdelivr/, r => r.abort());
  if (init) await c.addInitScript(init.fn, init.arg);
  return c;
}
const booted = p => p.waitForFunction(() => { try { return !!board && typeof boardsInDb === 'boolean' && !!document.querySelector('#nodes') } catch { return false } }, null, { timeout: 15000 });
async function page(c, base, url = '/Vellum-Lumen.html') {
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + url); await booted(p); await p.waitForTimeout(400);
  return p;
}
const reload = async p => { await p.reload(); await booted(p); await p.waitForTimeout(400); };
/* every key localStorage holds for boards, and the database's copy of one */
const lsBoards = p => p.evaluate(k => Object.keys(localStorage).filter(x => x.startsWith(k + '.board.')).map(x => x.slice(k.length + 7)), K);
const dbBoard = (p, id) => p.evaluate(id => getBoardIdb(id), id);
const saved = p => p.evaluate(async () => { const id = board.id; await boardLast.get(id); await new Promise(r => setTimeout(r, 50)); return id; });
/* a board as an earlier version saved it */
function oldBoard(id, title, n, updated) {
  const nodes = []; for (let i = 0; i < n; i++) nodes.push({ id: id + '-n' + i, type: 'note', text: `${title} note ${i}`, x: 40 + i * 280, y: 60, status: 'ink', by: 'you', created: updated - 1000, rev: 1 });
  return { id, title, speak: 'matters', memory: '', mcpContext: [], nodes, edges: [], adopted: {}, threads: {}, pins: {}, copilot: [], log: [], proposals: [], changes: [], cam: null, zoneW: 1200, zones: [880, 880, 880, 880], created: updated - 5000, updated, rev: 'r-' + id, revs: ['r-' + id] };
}

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    /* 1. a new board is saved to the database, not localStorage */
    {
      const c = await context(browser), p = await page(c, base);
      check('the database holds the boards', await p.evaluate(() => boardsInDb && !!boardDb));
      await p.evaluate(() => { leaveBoard(); board = blank('Stored board'); node('note', { text: 'kept in the database', status: 'ink', by: 'you' }, { x: 0, y: 0 }); renderAll(); markSaved(); persistNow(); });
      const id = await saved(p);
      const db = await dbBoard(p, id), ls = await lsBoards(p);
      const head = await p.evaluate(id => ({ head: store.get('.head.' + id, null), rev: board.rev, list: store.get('.list', []).some(b => b.id === id), ok: storageOk }), id);
      check('a save lands in the database', !!db && db.nodes.some(n => n.text === 'kept in the database'), JSON.stringify(db && db.nodes.length));
      check('localStorage keeps no board', !ls.length, JSON.stringify(ls));
      check('the list, and a small saved note for other windows, are in localStorage', head.list && head.head && head.head.rev === head.rev, JSON.stringify(head));
      check('the save says Saved', head.ok === true);
      await reload(p);
      check('it reopens after a reload', await p.evaluate(id => board.id === id && board.nodes.some(n => n.text === 'kept in the database'), id));
      check('no page errors (new board)', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }

    /* 2. boards an earlier version kept in localStorage move in, and nothing is lost on the way */
    {
      const T = Date.now() - 3600e3, A = oldBoard('old-a', 'Lantern', 3, T), B = oldBoard('old-b', 'Desk fan', 2, T - 60e3);
      const c = await context(browser, { fn: ([k, A, B]) => { if (localStorage.getItem('__seeded')) return; localStorage.setItem('__seeded', '1');
        localStorage.setItem(k + '.board.' + A.id, JSON.stringify(A)); localStorage.setItem(k + '.board.' + B.id, JSON.stringify(B));
        localStorage.setItem(k + '.list', JSON.stringify([{ id: A.id, title: A.title, updated: A.updated }, { id: B.id, title: B.title, updated: B.updated }]));
        localStorage.setItem(k + '.active', JSON.stringify(A.id)); localStorage.setItem(k + '.seen', 'true'); }, arg: [K, A, B] });
      const p = await page(c, base);
      const st = await p.evaluate(() => ({ id: board.id, n: board.nodes.length, list: store.get('.list', []).map(b => b.id) }));
      check('the board that was open opens, with its cards', st.id === 'old-a' && st.n === 3, JSON.stringify(st));
      const dbA = await dbBoard(p, 'old-a'), dbB = await dbBoard(p, 'old-b');
      check('both boards are in the database, word for word', JSON.stringify(dbA) === JSON.stringify(A) && JSON.stringify(dbB) === JSON.stringify(B));
      check('their old copies left localStorage', !(await lsBoards(p)).length, JSON.stringify(await lsBoards(p)));
      check('the list is as it was', JSON.stringify(st.list) === JSON.stringify(['old-a', 'old-b']), JSON.stringify(st.list));
      check('another board reads through the store as before', await p.evaluate(() => store.get('.board.old-b', null)?.nodes?.length === 2));
      /* an older copy left behind (a save the database took but localStorage did not) gives way to the database's */
      await p.evaluate(([k, B]) => localStorage.setItem(k + '.board.old-b', JSON.stringify({ ...B, title: 'stale copy', updated: B.updated - 1000 })), [K, B]);
      await reload(p);
      check('an older copy in localStorage is dropped for the newer one in the database', (await dbBoard(p, 'old-b')).title === 'Desk fan' && !(await lsBoards(p)).length && await p.evaluate(() => store.get('.board.old-b', null).title === 'Desk fan'));
      /* a newer copy (a save the database refused, or an older version still open) wins */
      await p.evaluate(([k, B]) => localStorage.setItem(k + '.board.old-b', JSON.stringify({ ...B, title: 'newer copy', updated: B.updated + 1000 })), [K, B]);
      await reload(p);
      check('a newer copy in localStorage moves in over the older one', (await dbBoard(p, 'old-b')).title === 'newer copy' && !(await lsBoards(p)).length);
      await p.evaluate(() => switchBoard('old-b')); await p.waitForTimeout(300);
      check('switching to it opens that version', await p.evaluate(() => board.id === 'old-b' && board.title === 'newer copy'));
      check('no page errors (moving in)', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }

    /* 3. a copy that does not read back the same stays in localStorage */
    {
      const T = Date.now() - 7200e3, V = oldBoard('vb', 'Kept as it was', 2, T);
      const c = await context(browser, { fn: ([k, V]) => {
        const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, key) { if (key === 'vb' && v && v.title) v = { ...v, title: 'garbled' }; return put.call(this, v, key); };
        if (localStorage.getItem('__seeded')) return; localStorage.setItem('__seeded', '1');
        localStorage.setItem(k + '.board.vb', JSON.stringify(V)); localStorage.setItem(k + '.list', JSON.stringify([{ id: 'vb', title: V.title, updated: V.updated }]));
        localStorage.setItem(k + '.active', JSON.stringify('vb')); localStorage.setItem(k + '.seen', 'true'); }, arg: [K, V] });
      const p = await page(c, base);
      check('a copy the database does not read back the same is kept in localStorage', JSON.stringify(await lsBoards(p)) === '["vb"]', JSON.stringify(await lsBoards(p)));
      check('and the board still reads as it was', await p.evaluate(() => board.id === 'vb' && board.title === 'Kept as it was' && store.get('.board.vb', null).title === 'Kept as it was'));
      await reload(p);
      check('and again after a reload', await p.evaluate(() => board.id === 'vb' && board.title === 'Kept as it was') && JSON.stringify(await lsBoards(p)) === '["vb"]');
      check('no page errors (read back)', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }

    /* 4. localStorage full: a new board is still kept, and is on the list */
    {
      const c = await context(browser), p = await page(c, base);
      const fill = await p.evaluate(() => { let n = 0; for (const size of [1 << 20, 1 << 16, 1 << 12, 1 << 8, 16]) { const chunk = 'x'.repeat(size); for (;;) { try { localStorage.setItem('__fill' + n++, chunk) } catch { break } } } let full = false; try { localStorage.setItem('__probe', 'x'.repeat(64)) } catch { full = true } return { n, full }; });
      check('(localStorage is full)', fill.full, JSON.stringify(fill));
      await p.evaluate(() => { leaveBoard(); board = blank('Made with storage full'); node('note', { text: 'written while full', status: 'ink', by: 'you' }, { x: 0, y: 0 }); renderAll(); markSaved(); persistNow(); });
      const id = await saved(p);
      const st = await p.evaluate(() => ({ ok: storageOk, toasts: [...document.querySelectorAll('#toasts > *')].map(t => t.textContent).join(' | ') }));
      check('the new board is in the database', !!(await dbBoard(p, id)));
      check('the save says Saved, with no warning', st.ok === true && !/isn.t keeping/i.test(st.toasts), JSON.stringify(st));
      await reload(p);
      const back = await p.evaluate(id => ({ onList: store.get('.list', []).some(b => b.id === id), title: store.get('.board.' + id, null)?.title }), id);
      check('after a reload it is on the board list (it used to go missing)', back.onList && back.title === 'Made with storage full', JSON.stringify(back));
      await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('__fill') || k === '__probe') localStorage.removeItem(k) });
      await c.close();
    }

    /* 5. a board bigger than localStorage could ever hold */
    {
      const c = await context(browser), p = await page(c, base);
      await p.evaluate(() => { leaveBoard(); board = blank('Big board'); const words = 'a long note that goes on and on. '.repeat(3000); for (let i = 0; i < 120; i++) board.nodes.push({ id: 'big' + i, type: 'note', text: i + ' ' + words, x: (i % 12) * 300, y: Math.floor(i / 12) * 300, status: 'ink', by: 'you', created: NOW(), rev: 1 }); renderAll(); markSaved(); persistNow(); });
      const id = await saved(p);
      const size = await p.evaluate(id => boardMem.get(id).length, id);
      await reload(p);
      check(`a ${Math.round(size / 1e6)} MB board reopens whole after a reload`, size > 10e6 && await p.evaluate(id => board.id === id && board.nodes.length === 120, id), String(size));
      check('no page errors (big board)', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }

    /* 6. two windows on one board */
    {
      const c = await context(browser), a = await page(c, base);
      await a.evaluate(() => { leaveBoard(); board = blank('Two windows'); node('note', { text: 'first card', status: 'ink', by: 'you' }, { x: 0, y: 0 }); renderAll(); markSaved(); persistNow(); });
      const id = await saved(a);
      const b = await page(c, base);
      check('(both windows are on the same board)', await b.evaluate(id => board.id === id, id));
      await a.evaluate(() => { node('note', { text: 'from window A', status: 'ink', by: 'you' }, { x: 300, y: 0 }); renderAll(); persistNow(); }); await b.waitForTimeout(1200);
      check("a save in one window shows in the other", await b.evaluate(() => board.nodes.some(n => n.text === 'from window A')));
      await b.evaluate(() => { node('note', { text: 'from window B', status: 'ink', by: 'you' }, { x: 600, y: 0 }); renderAll(); persistNow(); }); await a.waitForTimeout(1200);
      check('and back the other way, keeping both', await a.evaluate(() => ['first card', 'from window A', 'from window B'].every(t => board.nodes.some(n => n.text === t))));
      /* another window's save still on its way when this window saves: the save waits for it and merges */
      const merged = await a.evaluate(async k => {
        const cur = store.get('.board.' + board.id, null), rev = 'r-other-' + uid();
        const theirs = { ...cur, nodes: [...cur.nodes, { id: 'w2', type: 'note', text: 'saved by another window', status: 'ink', by: 'you', x: 0, y: 400, created: NOW(), rev: 1 }], rev, revs: [...(cur.revs || []), rev], updated: NOW() + 5 };
        await putBoardIdb(theirs); localStorage.setItem(k + '.head.' + board.id, JSON.stringify({ rev, updated: theirs.updated }));
        node('note', { text: 'typed here meanwhile', status: 'ink', by: 'you' }, { x: 300, y: 400 }); renderAll(); persist();
        await new Promise(r => setTimeout(r, 900)); await boardLast.get(board.id);
        const db = await getBoardIdb(board.id);
        return { here: ['saved by another window', 'typed here meanwhile'].every(t => board.nodes.some(n => n.text === t)), db: ['saved by another window', 'typed here meanwhile'].every(t => db.nodes.some(n => n.text === t)) };
      }, K);
      check("a save that finds another window's newer version waits for it and keeps both", merged.here && merged.db, JSON.stringify(merged));
      /* deleted in one window: the other moves off it and never writes it back */
      await a.evaluate(() => { const o = blank('Somewhere else'); store.set('.board.' + o.id, o); store.set('.list', [{ id: o.id, title: o.title, updated: NOW() - 1 }, ...store.get('.list', [])]); });
      await a.waitForTimeout(600); await b.evaluate(() => clearTimeout(saveT));
      await a.evaluate(() => deleteCurrentBoard()); await b.waitForTimeout(1200);
      const gone = await b.evaluate(async id => ({ moved: board.id !== id, mem: boardMem.has(id), db: !!(await getBoardIdb(id)), list: store.get('.list', []).some(x => x.id === id) }), id);
      check('a board deleted in one window: the other moves off it, and it is gone everywhere', gone.moved && !gone.mem && !gone.db && !gone.list, JSON.stringify(gone));
      await b.evaluate(() => persistNow()); await b.waitForTimeout(300);
      check('and nothing writes it back', !(await dbBoard(a, id)) && !(await a.evaluate(id => store.get('.list', []).some(x => x.id === id), id)));
      check('no page errors (two windows)', !a.errors.length && !b.errors.length, [...a.errors, ...b.errors].join(' | '));
      await c.close();
    }

    /* 7. no database: boards stay in localStorage, as before */
    {
      const c = await context(browser, { fn: () => { IDBFactory.prototype.open = function () { throw new Error('blocked') } } }), p = await page(c, base);
      check('without a database the page still opens', await p.evaluate(() => !boardsInDb && !!board));
      await p.evaluate(() => { leaveBoard(); board = blank('No database'); node('note', { text: 'kept in localStorage', status: 'ink', by: 'you' }, { x: 0, y: 0 }); renderAll(); markSaved(); persistNow(); });
      const id = await p.evaluate(() => board.id); await p.waitForTimeout(300);
      check('the board is kept in localStorage', (await lsBoards(p)).includes(id) && await p.evaluate(() => storageOk));
      await reload(p);
      check('and reopens after a reload', await p.evaluate(id => board.id === id && board.nodes.some(n => n.text === 'kept in localStorage'), id));
      check('no page errors (no database)', !p.errors.length, p.errors.join(' | '));
      await c.close();
    }
  } catch (e) {
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
  } finally {
    await browser.close(); srv.close();
  }
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
