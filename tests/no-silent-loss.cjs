#!/usr/bin/env node
/* Nothing the person made is lost or deleted without asking (second review, 2026-12-09).
 * - "Delete" typed in Copilot takes the Delete key's path: a card others were made from asks first, everything else
 *   comes back with Undo (it used to delete for good, locked cards too, with no question and no Undo).
 * - A deletion a model sends is only ever a suggestion, drafts included (it used to delete anything not kept, for good).
 * - The last change reaches storage when the window closes or hides, instead of after the save's short wait; a window
 *   that is hidden while zones glide still saves (a hidden window draws no frames, so the glide never ended).
 * - Polish rewrites the message you typed (it used to send only the board), and only if you have not typed since.
 * - A video job pauses on another board and picks up again on its own; a pin reply lands on the board it was asked on.
 *
 *   node tests/no-silent-loss.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
const booted = p => p.waitForFunction(() => { try { return !!board && typeof boardsInDb === 'boolean' && !camAnim } catch { return false } }, null, { timeout: 15000 });
async function open(browser, base, lang = 'en') {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis|jsdelivr/, r => r.abort());
  await c.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); localStorage.setItem('vellum-lumen.v1.seen', 'true'); } catch { } }, lang);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await booted(p); await p.waitForTimeout(300);
  return p;
}
const toasts = p => p.evaluate(() => [...document.querySelectorAll('#toasts > *')].map(t => t.textContent).join(' | '));
const fresh = (p, title) => p.evaluate(t => { leaveBoard(); board = blank(t); sel = []; undoStack = []; redoStack = []; renderAll(); markSaved(); persistNow(); return board.id; }, title);

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const p = await open(browser, base);

    /* 1. "delete" typed in Copilot */
    await fresh(p, 'Typed delete');
    const typed = await p.evaluate(async () => {
      const a = node('note', { text: 'kept note', status: 'ink', by: 'you' }, { x: 0, y: 0 }); a.locked = true; renderAll();
      select([a.id]);
      const intent = parseCanvasActionIntent('delete', [a]);
      dispatchCanvasActions(intent, { by: 'critic', engine: 'rules', userIntent: true });
      await new Promise(r => setTimeout(r, 600));
      const gone = !byId(a.id), t = [...document.querySelectorAll('#toasts > *')].map(x => x.textContent).join(' | ');
      undo(); await new Promise(r => setTimeout(r, 300));
      return { intent: intent?.[0]?.action, gone, undoOffered: /Deleted/.test(t), back: !!byId(a.id) };
    });
    check('"delete" in Copilot deletes the selected card the way the Delete key does', typed.intent === 'erase' && typed.gone && typed.undoOffered, JSON.stringify(typed));
    check('and Undo brings it back (it used to be gone for good)', typed.back, JSON.stringify(typed));
    const asked = await p.evaluate(async () => {
      const src = node('note', { text: 'the source', status: 'ink', by: 'you' }, { x: 0, y: 400 });
      const made = node('idea', { text: 'made from the source', status: 'ink', by: 'you' }, { x: 500, y: 400 });
      board.edges.push({ id: 'e-' + uid(), a: src.id, b: made.id, kind: 'derive', depType: 'live', by: 'you' }); renderAll();
      select([src.id]);
      dispatchCanvasActions(parseCanvasActionIntent('删除', [src]), { by: 'critic', engine: 'rules', userIntent: true });
      await new Promise(r => setTimeout(r, 500));
      const r = { still: !!byId(src.id), dialog: !!document.querySelector('dialog[open]') };
      document.querySelector('dialog[open]')?.close(); return r;
    });
    check('a card others were made from asks first instead of going', asked.still && asked.dialog, JSON.stringify(asked));

    /* 2. a model's deletion is a suggestion, drafts included */
    await fresh(p, 'Model delete');
    const model = await p.evaluate(async () => {
      const d = node('note', { text: 'a crew draft', status: 'sketch', by: 'scout' }, { x: 0, y: 0 });
      const k = node('note', { text: 'my kept card', status: 'ink', by: 'you' }, { x: 400, y: 0 }); renderAll();
      const r = dispatchCanvasActions([{ action: 'erase', targets: [d.id, k.id] }], { by: 'critic' });
      await new Promise(r => setTimeout(r, 400));
      return { draft: !!byId(d.id), kept: !!byId(k.id), proposed: (r.proposed || []).length, applied: (r.applied || []).length, props: openProps(d.id).length + openProps(k.id).length };
    });
    check("a model's deletion removes nothing, a draft included", model.draft && model.kept && model.applied === 0, JSON.stringify(model));
    check('each becomes a suggestion you can accept or decline', model.proposed === 2 && model.props === 2, JSON.stringify(model));

    /* 3. the last change is saved when the window closes or hides */
    const id = await fresh(p, 'Closing fast');
    await p.evaluate(() => { node('note', { text: 'typed just before closing', status: 'ink', by: 'you' }, { x: 0, y: 0 }); renderAll(); persist(); });
    await p.reload(); await booted(p);
    check('a change made just before the window closes is there after reopening', await p.evaluate(id => board.id === id && board.nodes.some(n => n.text === 'typed just before closing'), id));
    const hid = await p.evaluate(async () => {
      node('note', { text: 'made, then the window hid', status: 'ink', by: 'you' }, { x: 300, y: 0 }); renderAll(); persist();
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      const pending = savePending; await boardLast.get(board.id);
      const db = await getBoardIdb(board.id);
      return { pending, saved: db.nodes.some(n => n.text === 'made, then the window hid') };
    });
    check('hiding the window writes the waiting save at once', !hid.pending && hid.saved, JSON.stringify(hid));
    const glide = await p.evaluate(async () => {
      const n = node('note', { text: 'gliding', status: 'ink', by: 'you' }, { x: 600, y: 0 }); renderAll();
      glideZones([[n, n.x, n.x + 200]], board.zones.slice(), board.zones.map(w => w + 200), 0); persist();
      await new Promise(r => setTimeout(r, 700)); // no frames while hidden in a real window; the stub keeps rAF running, so check the guard path too
      const db = await getBoardIdb(board.id);
      return { glide: !!zoneGlide, saved: db.nodes.some(x => x.text === 'gliding') };
    });
    check('a hidden window saves even with zones still gliding', !glide.glide && glide.saved, JSON.stringify(glide));
    await p.evaluate(() => { delete document.visibilityState; delete document.hidden; });
    await p.reload(); await booted(p);
    const flushed = await p.evaluate(async () => { node('note', { text: 'flushed', status: 'ink', by: 'you' }, { x: 0, y: 300 }); renderAll(); persist(); const ok = await flushSave(); const db = await getBoardIdb(board.id); return { ok, saved: db.nodes.some(n => n.text === 'flushed'), pending: savePending }; });
    check('flushSave (what the Mac app waits on before quitting) resolves once the change is stored', flushed.ok && flushed.saved && !flushed.pending, JSON.stringify(flushed));

    /* 4. Polish sends your message */
    const pol = await p.evaluate(async () => {
      openCopilot(true); await new Promise(r => setTimeout(r, 400));
      const inp = $('cpInput'); inp.value = 'make the lantern brighter'; inp.dispatchEvent(new Event('input'));
      const real = askAI; let sent = '';
      askAI = async (o) => { sent = o.prompt; return { v: 'Make the camping lantern brighter for night hikes' } };
      await polishCopilotInput(); const after = inp.value;
      const tb = [...document.querySelectorAll('#toasts .toast, #toasts > *')].find(t => /polished/i.test(t.textContent))?.querySelector('button'); tb?.click();
      const undone = inp.value;
      inp.value = 'first words'; askAI = async () => { inp.value = 'typed more meanwhile'; return { v: 'A rewrite' } };
      await polishCopilotInput(); const kept = inp.value;
      askAI = real; inp.value = ''; inp.dispatchEvent(new Event('input')); openCopilot(false);
      return { carried: sent.includes('make the lantern brighter'), after, undone, kept };
    });
    check('Polish sends the message you typed to the model', pol.carried, JSON.stringify(pol));
    check('the rewrite replaces it, with Undo to get your words back', pol.after === 'Make the camping lantern brighter for night hikes' && pol.undone === 'make the lantern brighter', JSON.stringify(pol));
    check('words typed while it worked are never overwritten', pol.kept === 'typed more meanwhile', JSON.stringify(pol));

    /* 5. work that outlives a board switch */
    const home = await fresh(p, 'Home board');
    const vid = await p.evaluate(async () => {
      const n = node('recording', { title: 'A video', status: 'ink', by: 'wright', gen: { jobId: 'job-1', status: 'generating', prompt: 'x' } }, { x: 0, y: 0 }); renderAll(); persistNow();
      let calls = 0; const realFetch = window.fetch;
      window.fetch = async (u, o) => { if (String(u).includes('/media/jobs/')) { calls++; return new Response(JSON.stringify({ status: 'generating', progress: 0.3 }), { status: 200 }) } return realFetch(u, o) };
      pollVideoJob(n.id, 'job-1'); await new Promise(r => setTimeout(r, 300));
      const other = blank('Elsewhere'); store.set('.board.' + other.id, other); store.set('.list', [{ id: other.id, title: other.title, updated: NOW() }, ...store.get('.list', [])]);
      await switchBoard(other.id); await new Promise(r => setTimeout(r, 2000));
      const pausedCalls = calls, active = _activeVideoPolls.has('job-1'), onOther = board.nodes.length;
      await switchBoard(n.id ? store.get('.list', []).find(b => b.title === 'Home board').id : ''); await new Promise(r => setTimeout(r, 500));
      const resumed = _activeVideoPolls.has('job-1');
      window.fetch = realFetch; const cur = byId(n.id); if (cur) cur.gen.jobId = 'stop'; await new Promise(r => setTimeout(r, 1800));
      return { pausedCalls, active, onOther, resumed };
    });
    check('a video job stops watching on another board and writes nothing there', !vid.active && vid.onOther === 0, JSON.stringify(vid));
    check('and picks up again when you are back', vid.resumed, JSON.stringify(vid));
    const pin = await p.evaluate(async () => {
      const n = node('note', { text: 'card with a comment', status: 'ink', by: 'you' }, { x: 0, y: 600 }); renderAll();
      board.pins = board.pins || {}; board.pins[n.id] = [{ id: 'pin-1', agent: 'critic', note: 'Is this testable?', t: NOW() }]; persistNow();
      const homeId = board.id, real = askAI;
      let release; askAI = () => new Promise(r => { release = () => r({ v: 'Yes, with a night walk.' }) });
      const pending = replyToAdvPin(n.id, 'pin-1', 'how would we test it?'); await new Promise(r => setTimeout(r, 200));
      const other = store.get('.list', []).find(b => b.title === 'Elsewhere').id; await switchBoard(other); await new Promise(r => setTimeout(r, 200));
      release(); await pending; askAI = real; await new Promise(r => setTimeout(r, 300));
      const stored = store.get('.board.' + homeId, null), reps = stored?.pins?.[n.id]?.[0]?.replies || [];
      const here = JSON.stringify(board.pins || {});
      return { reps: reps.map(r => [r.who, r.text, !!r.typing]), elsewhere: here.includes('night walk') };
    });
    check('a pin reply finished after you moved on lands on its own board, no longer "typing"', pin.reps.length === 2 && pin.reps[1][1] === 'Yes, with a night walk.' && pin.reps[1][2] === false, JSON.stringify(pin));
    check('and never on the board you moved to', !pin.elsewhere, JSON.stringify(pin));
    check('no page errors', !p.errors.length, p.errors.join(' | '));
  } catch (e) {
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
  } finally {
    await browser.close(); srv.close();
  }
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
