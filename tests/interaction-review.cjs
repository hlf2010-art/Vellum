/* Regression checks for the interaction-logic review of main 0de7bff (2026-12-01): copies point at copies, a
   cancelled gesture commits nothing, an input method's Enter is never a shortcut, project memory undoes, and crew
   work whose source was removed meanwhile does not land. Later rounds: board switches, two windows on one board,
   late Copilot answers, uploads and deletions that finish after you left the board.

   Run: node tests/interaction-review.cjs */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.join(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
const check = (name, ok, detail) => { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + (detail || '')}`); if (!ok) failures++; };

(async () => {
  const srv = http.createServer((q, r) => { if (q.url.startsWith('/Vellum-Lumen.html')) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(r) } r.writeHead(404); r.end() });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route(/wikipedia|wikimedia|openrouter|gdcvault|openai|googleapis|gstatic/, r => r.abort());
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2500);

  /* copies: structural references follow the copy, or are dropped when their target stayed behind */
  const cp = await p.evaluate(() => {
    board = { ...blank('Copy') }; persistNow();
    const claim = node('idea', { text: 'A claim', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const dir = node('direction', { _src: claim.id, idea: claim.id, letter: 'A', title: 'Dir', text: 'p', test: 't', status: 'ink', by: 'muse' }, { x: 500, y: 100 });
    const proof = node('proof', { _src: dir.id, dir: dir.id, ver: 1, spec: { items: [] }, status: 'ink', by: 'wright' }, { x: 900, y: 100 });
    edge(claim.id, dir.id, 'derive', 'frozen');
    adopt(dir); const adoptedBefore = board.adopted[claim.id];
    /* both copied: the copy's direction belongs to the copied claim */
    const both = insertClonedPayload(cloneNodesPayload([claim, dir]));
    const cClaim = both.find(n => n.type === 'idea'), cDir = both.find(n => n.type === 'direction');
    const cEdges = board.edges.filter(e => e.a === cClaim.id && e.b === cDir.id);
    adopt(cDir);
    /* only the direction and the proof copied: neither points at the original claim or direction */
    const lone = insertClonedPayload(cloneNodesPayload([dir]));
    const loneProof = insertClonedPayload(cloneNodesPayload([proof]))[0];
    return { idea: cDir.idea === cClaim.id, src: cDir._src === cClaim.id, edges: cEdges.length, dep: cEdges[0]?.depType, kind: cEdges[0]?.kind,
      origStays: board.adopted[claim.id] === adoptedBefore, copyAdopted: board.adopted[cClaim.id] === cDir.id,
      loneIdea: lone[0].idea || null, loneSrc: lone[0]._src, proofDir: loneProof.dir || null, proofSrc: loneProof._src };
  });
  check('a copied direction belongs to the copied claim', cp.idea && cp.src, JSON.stringify(cp));
  check('a copied origin line keeps its kind and dependency, once', cp.edges === 1 && cp.dep === 'frozen' && cp.kind === 'derive', JSON.stringify(cp));
  check('adopting a copied direction leaves the original decision alone', cp.origStays && cp.copyAdopted, JSON.stringify(cp));
  check('a direction copied without its claim belongs to none (same board keeps its origin)', cp.loneIdea === null, JSON.stringify(cp));

  const rel = await p.evaluate(() => {
    board = { ...blank('Rel') }; persistNow();
    const a = node('note', { text: 'a', status: 'ink', by: 'you' }, { x: 100, y: 100 }), bb = node('note', { text: 'b', status: 'ink', by: 'you' }, { x: 500, y: 100 });
    edge(a.id, bb.id, 'derive'); const r = makeRelation(a.id, bb.id, { via: 'wire' }); if (r.e) { r.e.rel = 'conflicts'; r.e.note = 'why'; }
    const made = insertClonedPayload(cloneNodesPayload([a, bb]));
    const [ca, cb] = [made.find(n => n.text === 'a'), made.find(n => n.text === 'b')];
    const es = board.edges.filter(e => e.a === ca.id && e.b === cb.id || e.a === cb.id && e.b === ca.id);
    return { n: es.length, rel: es.find(e => e.rel)?.rel, note: es.find(e => e.rel)?.note, origin: es.filter(e => !e.rel).length };
  });
  check('a relation and an origin on the same pair are copied apart, relation type and note kept', rel.n === 2 && rel.rel === 'conflicts' && rel.note === 'why' && rel.origin === 1, JSON.stringify(rel));

  /* cancelled gestures */
  const setup = await p.evaluate(() => {
    board = { ...blank('Gest') }; persistNow(); snapOn = false;
    const a = node('note', { text: 'drag me', status: 'ink', by: 'you' }, { x: 200, y: 200 }), t = node('note', { text: 'target', status: 'ink', by: 'you' }, { x: 700, y: 200 });
    renderAll(); cam = { x: 0, y: 0, s: 1 }; paintCam(); undoStack = []; redoStack = [];
    const r = nodeEl(a.id).getBoundingClientRect(), rt = nodeEl(t.id).getBoundingClientRect();
    return { id: a.id, tid: t.id, x: a.x, y: a.y, cx: r.left + r.width / 2, cy: r.top + 24, tx: rt.left + rt.width / 2, ty: rt.top + rt.height / 2 };
  });
  for (const how of ['Escape', 'pointercancel']) {
    await p.mouse.move(setup.cx, setup.cy); await p.mouse.down(); await p.mouse.move(setup.cx + 60, setup.cy + 40, { steps: 5 }); await p.mouse.move(setup.cx + 140, setup.cy + 90, { steps: 5 });
    if (how === 'Escape') await p.keyboard.press('Escape');
    else await p.evaluate(() => wall.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true })));
    await p.mouse.up(); await p.waitForTimeout(150);
    const r = await p.evaluate(id => { const n = byId(id); return { x: n.x, y: n.y, undo: undoStack.length, dragging: document.body.classList.contains('is-dragging-card') }; }, setup.id);
    check(`${how} during a drag puts the card back and leaves no history step`, r.x === setup.x && r.y === setup.y && r.undo === 0 && !r.dragging, JSON.stringify([setup.x, setup.y, r]));
  }
  const wire = await p.evaluate(s => {
    const a = byId(s.id); gesture = { type: 'wire' }; wireDrag = { from: a, side: 'r', role: 'out', d: '' };
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const after = { g: gesture, w: wireDrag };
    endPointer(new PointerEvent('pointerup', { pointerId: 1, clientX: s.tx, clientY: s.ty }));
    return { g: after.g, w: after.w, rels: board.edges.filter(e => e.rel).length };
  }, setup);
  check('Esc while drawing a connector drops it: no relation lands on release', wire.g === null && wire.w === null && wire.rels === 0, JSON.stringify(wire));

  /* an input method's Enter picks a candidate; it is never a submit */
  const ime = await p.evaluate(() => {
    const i = document.createElement('input'); document.body.append(i); let hits = 0; i.onkeydown = e => { if (e.key === 'Enter') hits++; };
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }));
    const composing = hits; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); const plain = hits - composing; i.remove();
    return { composing, plain };
  });
  check('Enter while an input method is composing reaches no handler; a plain Enter still does', ime.composing === 0 && ime.plain === 1, JSON.stringify(ime));

  /* project memory undoes like constraints */
  const mem = await p.evaluate(() => { board = { ...blank('Mem') }; board.memory = 'keep this'; persistNow(); undoStack = []; checkpoint(); board.memory = ''; undo(); return board.memory; });
  check('clearing project memory, then Undo, brings it back', mem === 'keep this', JSON.stringify(mem));

  /* crew work whose source was removed while it ran does not land */
  const crew = await p.evaluate(async () => {
    board = { ...blank('Crew') }; persistNow();
    const idea = node('idea', { text: 'An idea that will be deleted while the crew drafts', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const real = runAgent;
    runAgent = async () => { board.nodes = board.nodes.filter(n => n.id !== idea.id); return { v: { directions: [{ title: 'One', plan: 'p', test: 't', mode: 'story' }] }, live: true }; };
    try { await fork(idea, 1, '', { ask: false }); } finally { runAgent = real; }
    const dirs = board.nodes.filter(n => n.type === 'direction').length;
    const claim = node('idea', { text: 'Claim', status: 'ink', by: 'you' }, { x: 100, y: 500 });
    const dir = node('direction', { _src: claim.id, idea: claim.id, letter: 'A', title: 'Dir', text: 'p', test: 't', status: 'ink', by: 'muse' }, { x: 500, y: 500 });
    adopt(dir);
    runAgent = async () => { board.nodes = board.nodes.filter(n => n.id !== dir.id); return { v: { title: 'x', items: [{ title: 'i' }] }, live: true }; };
    let built; try { built = await build(dir); } finally { runAgent = real; }
    return { dirs, proofs: board.nodes.filter(n => n.type === 'proof').length, built: built || null };
  });
  check('directions are dropped when their claim was deleted while Strategist drafted', crew.dirs === 0, JSON.stringify(crew));
  check('a prototype is dropped when its direction was deleted while Wright built', crew.proofs === 0 && crew.built === null, JSON.stringify(crew));

  /* round 2 of the review */
  const r2 = await p.evaluate(async () => {
    const out = {};
    /* a direction copied without its claim can't fill a shared "no claim" adoption */
    board = { ...blank('Detached') }; persistNow();
    const claim = node('idea', { text: 'Claim', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const d = node('direction', { _src: claim.id, idea: claim.id, letter: 'A', title: 'Dir', text: 'p', test: 't', status: 'ink', by: 'muse' }, { x: 500, y: 100 });
    const payload = cloneNodesPayload([d]);
    board = { ...blank('Other') }; persistNow();
    const [cd] = insertClonedPayload(payload); adopt(cd);
    out.noUndefinedAdoption = !('undefined' in board.adopted) && !Object.values(board.adopted).includes(cd.id);
    /* dependency records follow the copy */
    board = { ...blank('Deps') }; persistNow();
    const dd = node('direction', { letter: 'A', title: 'D', text: 'p', test: 't', status: 'ink', by: 'muse' }, { x: 100, y: 100 });
    const pr = node('proof', { _src: dd.id, dir: dd.id, ver: 1, spec: { items: [] }, status: 'ink', by: 'wright', fixed: [{ id: dd.id, title: 'D' }] }, { x: 500, y: 100 });
    captureDepSnapshot(pr, [dd]);
    const pt = node('print', { _src: pr.id, proof: pr.id, dir: dd.id, ed: 1, spec: {}, fixed: [{ id: dd.id, title: 'D' }] }, { x: 900, y: 100 }); captureDepSnapshot(pt, [pr]);
    const pl = cloneNodesPayload([dd, pr, pt]); board = { ...blank('Deps2') }; persistNow();
    const made = insertClonedPayload(pl), ids = new Set(made.map(n => n.id));
    const cp = made.find(n => n.type === 'proof'), ct = made.find(n => n.type === 'print');
    out.deps = ids.has(ct.proof) && ids.has(ct.dir) && ct.fixed.every(f => ids.has(f.id)) && Object.keys(ct.depAck || {}).every(k => ids.has(k)) && Object.keys(cp.depAck || {}).every(k => ids.has(k)) && cp.fixed.every(f => ids.has(f.id));
    /* a cancelled drag keeps the redo that was there */
    board = { ...blank('Redo') }; persistNow(); undoStack = []; redoStack = [];
    const a = node('note', { text: 'one', status: 'ink', by: 'you' }, { x: 200, y: 200 }); renderAll(); cam = { x: 0, y: 0, s: 1 }; paintCam();
    checkpoint(); a.text = 'two'; undo();
    out.redoBefore = redoStack.length;
    const r = nodeEl(a.id).getBoundingClientRect(); out.rect = { x: r.left + r.width / 2, y: r.top + 24 };
    out.aid = a.id;
    return out;
  });
  check('a direction copied without its claim cannot be adopted into a shared empty slot', r2.noUndefinedAdoption, JSON.stringify(r2));
  check('copied prototypes and snapshots name the copies in proof, fixed and depAck', r2.deps, JSON.stringify(r2));
  await p.mouse.move(r2.rect.x, r2.rect.y); await p.mouse.down(); await p.mouse.move(r2.rect.x + 80, r2.rect.y + 50, { steps: 6 }); await p.keyboard.press('Escape'); await p.mouse.up(); await p.waitForTimeout(100);
  const redoAfter = await p.evaluate(() => redoStack.length);
  check('Esc during a drag keeps the redo you had', r2.redoBefore === 1 && redoAfter === 1, JSON.stringify([r2.redoBefore, redoAfter]));

  const r3 = await p.evaluate(async () => {
    const out = {};
    /* a crew run whose board changes during its last pause does not finish onto the new board */
    board = { ...blank('Pause A') }; persistNow();
    const run = runAgent('scout', { read: [], places: [], label: 'test', work: async () => ({ v: 1, live: true }) });
    await new Promise(r => setTimeout(r, 120)); board = { ...blank('Pause B') };
    out.pause = await Promise.race([run.then(() => 'finished'), new Promise(r => setTimeout(() => r('stopped'), 1500))]);
    /* Try again interrupted by a board switch puts the old drafts back on their board */
    board = { ...blank('Retry A') }; persistNow(); const A = board.id;
    const claim = node('idea', { text: 'A claim worth forking', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const pid = 'p-' + uid();
    const ds = ['A', 'B'].map((l, i) => node('direction', { _src: claim.id, idea: claim.id, letter: l, title: 'Old ' + l, text: 'p', test: 't', status: 'sketch', by: 'muse', pid }, { x: 500, y: 100 + i * 300 }));
    edge(claim.id, ds[0].id, 'derive', 'live'); persistNow();
    board = { ...blank('Retry B') }; persistNow(); const B = board.id; await switchBoard(A);
    const real = runAgent; runAgent = async () => { await switchBoard(B); return STALL(); };
    redraw(pid); await new Promise(r => setTimeout(r, 400)); runAgent = real;
    const savedA = store.get('.board.' + A, null);
    out.retry = ds.every(d => savedA.nodes.some(n => n.id === d.id)) && !(savedA.declined || []).some(r => r.kind === 'retried');
    /* commands queued on one board never run on another */
    lineQueue.push({ id: uid(), board: 'elsewhere', text: '/note should not run', ctxIds: [], extras: [], badge: '' });
    const before = board.nodes.length; await drainLineQueue(); out.queue = board.nodes.length === before;
    lineQueue = [{ id: uid(), board: board.id, text: 'x', ctxIds: [], extras: [], badge: '' }]; lineQueuePaused = true;
    await switchBoard(A); out.queueCleared = lineQueue.length === 0;
    /* another window's save merges with this window's unsaved change */
    board = { ...blank('Merge') }; persistNow();
    const saved = JSON.parse(JSON.stringify(store.get('.board.' + board.id)));
    const mineN = node('note', { text: 'typed here', status: 'ink', by: 'you' }, { x: 100, y: 100 }); clearTimeout(saveT);
    const theirs = { ...saved, nodes: [...saved.nodes, { id: 'theirs1', type: 'note', text: 'typed there', status: 'ink', by: 'you', x: 600, y: 100, created: NOW() }], updated: (saved.updated || 0) + 5000, rev: 'r-theirs1', revs: [...(saved.revs || []), 'r-theirs1'] };
    store.set('.board.' + board.id, theirs); dispatchEvent(new StorageEvent('storage', { key: KEY + '.board.' + board.id, newValue: JSON.stringify(theirs) }));
    out.merge = !!byId(mineN.id) && !!byId('theirs1');
    return out;
  });
  check('a crew run whose board changes during its last pause does not finish', r3.pause === 'stopped', JSON.stringify(r3));
  check('Try again interrupted by a board switch keeps the previous drafts on their board', r3.retry, JSON.stringify(r3));
  check('a command queued on one board does not run on another, and switching clears the queue', r3.queue && r3.queueCleared, JSON.stringify(r3));
  check("another window's save merges with this window's unsaved change", r3.merge, JSON.stringify(r3));

  /* round 3 of the review */
  const r4 = await p.evaluate(async () => {
    const out = {};
    /* New board during Try again keeps the previous drafts on their board */
    board = { ...blank('NB A') }; persistNow(); const A = board.id; await switchBoard(A);
    const claim = node('idea', { text: 'A claim worth forking', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const pid = 'p-' + uid();
    const ds = ['A', 'B'].map((l, i) => node('direction', { _src: claim.id, idea: claim.id, letter: l, title: 'Old ' + l, text: 'p', test: 't', status: 'sketch', by: 'muse', pid }, { x: 500, y: 100 + i * 300 }));
    persistNow();
    const real = runAgent; runAgent = async () => { createBoardFromTemplate('blank'); return STALL(); };
    redraw(pid); await new Promise(r => setTimeout(r, 400)); runAgent = real;
    const savedA = store.get('.board.' + A, null);
    out.newBoard = ds.every(d => savedA.nodes.some(n => n.id === d.id));
    /* overlapping saves: another window saved after this one's base; this window's save merges it in */
    board = { ...blank('Overlap') }; persistNow(); await switchBoard(board.id);
    const stored = JSON.parse(JSON.stringify(store.get('.board.' + board.id)));
    store.set('.board.' + board.id, { ...stored, nodes: [...stored.nodes, { id: 'w2card', type: 'note', text: 'from window 2', status: 'ink', by: 'you', x: 700, y: 100 }], updated: (stored.updated || 0) + 3000, rev: 'r-w2', revs: [...(stored.revs || []), 'r-w2'] });
    const mineN = node('note', { text: 'from window 1', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow();
    const after = store.get('.board.' + board.id);
    out.overlap = after.nodes.some(n => n.id === 'w2card') && after.nodes.some(n => n.id === mineN.id);
    /* a late Copilot save merges only the conversation into the board's latest version */
    board = { ...blank('Late A') }; persistNow(); const LA = board.id; await switchBoard(LA); const home = board;
    board = { ...blank('Late B') }; persistNow(); await switchBoard(board.id); await switchBoard(LA);
    const fresh = node('note', { text: 'made after coming back', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow();
    await switchBoard(store.get('.list', []).find(b => b.id !== LA).id);
    home.copilot.push({ id: 'late1', role: 'ai', text: 'late answer', t: NOW() }); await saveBoardQuiet(home);
    const la = store.get('.board.' + LA);
    out.late = la.nodes.some(n => n.id === fresh.id) && la.copilot.some(m => m.id === 'late1');
    /* conversation and adoption survive a storage merge */
    board = { ...blank('Talk') }; persistNow(); await switchBoard(board.id);
    const c = node('idea', { text: 'Claim', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const dA = node('direction', { _src: c.id, idea: c.id, letter: 'A', title: 'A', text: 'p', test: 't', status: 'ink', by: 'muse' }, { x: 500, y: 100 });
    const dB = node('direction', { _src: c.id, idea: c.id, letter: 'B', title: 'B', text: 'p', test: 't', status: 'ink', by: 'muse' }, { x: 500, y: 400 });
    board.adopted[c.id] = dA.id; persistNow();
    const base = JSON.parse(JSON.stringify(store.get('.board.' + board.id)));
    board.copilot.push({ id: 'mine1', role: 'user', text: 'asked here', t: NOW() }); board.adopted[c.id] = dB.id; clearTimeout(saveT);
    const theirs = { ...base, nodes: base.nodes.filter(n => n.id !== dB.id), copilot: [...(base.copilot || []), { id: 'their1', role: 'user', text: 'asked there', t: NOW() }], updated: (base.updated || 0) + 5000, rev: 'r-their1', revs: [...(base.revs || []), 'r-their1'] };
    store.set('.board.' + board.id, theirs); dispatchEvent(new StorageEvent('storage', { key: KEY + '.board.' + board.id, newValue: JSON.stringify(theirs) }));
    out.talk = board.copilot.some(m => m.id === 'mine1') && board.copilot.some(m => m.id === 'their1');
    out.adoption = board.adopted[c.id] === dA.id;
    /* a pasted direction connected to one claim can be adopted */
    const payload = cloneNodesPayload([dA]); board = { ...blank('Attach') }; persistNow(); await switchBoard(board.id);
    const [cd] = insertClonedPayload(payload); const c2 = node('idea', { text: 'Here', status: 'ink', by: 'you' }, { x: 100, y: 600 });
    makeRelation(c2.id, cd.id, { via: 'wire' }); adopt(cd);
    out.attach = board.adopted[c2.id] === cd.id;
    /* prototypes pasted without their directions are not versions of each other */
    const p1 = node('proof', { ver: 1, spec: { mode: 'desk', items: [] }, status: 'ink', by: 'wright' }, { x: 900, y: 100 });
    const p2 = node('proof', { ver: 2, spec: { mode: 'desk', items: [] }, status: 'ink', by: 'wright' }, { x: 900, y: 600 });
    out.versions = proofVersions(p1).length === 1 && proofVersions(p2).length === 1;
    return out;
  });
  check('New board during Try again keeps the previous drafts on their board', r4.newBoard, JSON.stringify(r4));
  check("a save merges another window's newer save instead of dropping its cards", r4.overlap, JSON.stringify(r4));
  check('a late Copilot answer merges into the board without undoing later edits', r4.late, JSON.stringify(r4));
  check('a storage merge keeps both windows’ conversation', r4.talk, JSON.stringify(r4));
  check('a merged adoption never points at a direction the other window deleted', r4.adoption, JSON.stringify(r4));
  check('a pasted direction connected to one claim can be adopted', r4.attach, JSON.stringify(r4));
  check('prototypes without a direction are not versions of each other', r4.versions, JSON.stringify(r4));

  /* round 4 of the review */
  const r5 = await p.evaluate(async () => {
    const out = {}, sleep = ms => new Promise(r => setTimeout(r, ms));
    const foreign = (extra = {}) => { const cur = JSON.parse(JSON.stringify(store.get('.board.' + board.id))); const rev = 'r-' + uid(); return { ...cur, ...extra(cur), updated: (cur.updated || 0) + 5000, rev, revs: [...(cur.revs || []), rev] }; };
    const fire = nb => { store.set('.board.' + nb.id, nb); dispatchEvent(new StorageEvent('storage', { key: KEY + '.board.' + nb.id, newValue: JSON.stringify(nb) })); };
    /* deleting a card, then switching to a copy that shares its ids, deletes it on the first board only */
    board = { ...blank('Del A') }; persistNow(); const DA = board.id; await switchBoard(DA);
    const st = node('note', { text: 'delete me', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow();
    const copy = { ...JSON.parse(JSON.stringify(board)), id: uid(), title: 'Del B', rev: undefined, revs: undefined };
    store.set('.board.' + copy.id, copy); store.set('.list', [{ id: copy.id, title: 'Del B', updated: NOW() }, ...store.get('.list', [])]);
    const del = erase([st.id]); await switchBoard(copy.id); await del; await sleep(400);
    out.delOther = board.id === copy.id && !!byId(st.id);
    out.delHome = !store.get('.board.' + DA).nodes.some(n => n.id === st.id);
    /* another window's save noticed by this window's own save during Try again: the old drafts are put back first */
    board = { ...blank('Pre A') }; persistNow(); const PA = board.id; await switchBoard(PA);
    const claim = node('idea', { text: 'A claim worth forking', status: 'ink', by: 'you' }, { x: 100, y: 100 });
    const pid = 'p-' + uid();
    const ds = ['A', 'B'].map((l, i) => node('direction', { _src: claim.id, idea: claim.id, letter: l, title: 'Old ' + l, text: 'p', test: 't', status: 'sketch', by: 'muse', pid }, { x: 500, y: 100 + i * 300 }));
    persistNow();
    const real = runAgent; runAgent = async () => { store.set('.board.' + PA, foreign(cur => ({ nodes: [...cur.nodes, { id: 'pre-w2', type: 'note', text: 'other window', status: 'ink', by: 'you', x: 900, y: 900 }] }))); persistNow(); return STALL(); };
    redraw(pid); await sleep(400); runAgent = real;
    const savedP = store.get('.board.' + PA, null);
    out.preMerge = ds.every(d => savedP.nodes.some(n => n.id === d.id)) && savedP.nodes.some(n => n.id === 'pre-w2');
    /* two saves that overlap: the other window wrote on top of the same base, overwriting this window's write */
    board = { ...blank('Race') }; persistNow(); const RA = board.id; await switchBoard(RA);
    const r0 = JSON.parse(JSON.stringify(store.get('.board.' + RA)));
    const c1 = node('note', { text: 'window 1', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow(); /* this window's write */
    const w2 = { ...r0, nodes: [...r0.nodes, { id: 'race-c2', type: 'note', text: 'window 2', status: 'ink', by: 'you', x: 600, y: 100 }], updated: NOW() + 1, rev: 'r-race2', revs: [...(r0.revs || []), 'r-race2'] };
    fire(w2); /* window 2 read r0 before window 1 wrote, and wrote last */
    persistNow(); const raced = store.get('.board.' + RA);
    out.race = raced.nodes.some(n => n.id === c1.id) && raced.nodes.some(n => n.id === 'race-c2');
    /* a video still loading when you switch boards is not added to the other board */
    board = { ...blank('Up A') }; persistNow(); const UA = board.id; await switchBoard(UA);
    board = { ...blank('Up B') }; persistNow(); const UB = board.id; await switchBoard(UA);
    const realPoster = posterOf; posterOf = () => new Promise(r => setTimeout(() => r({ poster: '', dur: 1 }), 300));
    const up = addFiles([new File(['x'], 'clip.mp4', { type: 'video/mp4' })], { x: 100, y: 100 });
    await sleep(60); await switchBoard(UB); await up; posterOf = realPoster; await sleep(100);
    out.upload = board.id === UB && !board.nodes.some(n => n.type === 'recording');
    /* a merge keeps a change made here to an existing context entry and conversation message */
    board = { ...blank('Ctx') }; board.mcpContext = [{ id: 'x1', provider: 'github', title: 'X', active: true }]; board.copilot = [{ id: 'm1', role: 'ai', text: 'hi', t: NOW() }]; persistNow(); await switchBoard(board.id);
    board.mcpContext[0].active = false; board.copilot[0].vote = 'up'; clearTimeout(saveT);
    fire(foreign(cur => ({ nodes: [...cur.nodes, { id: 'ctx-w2', type: 'note', text: 'other', status: 'ink', by: 'you', x: 600, y: 100 }] })));
    out.ctxEdit = board.mcpContext.find(x => x.id === 'x1')?.active === false && board.copilot.find(m => m.id === 'm1')?.vote === 'up' && !!byId('ctx-w2');
    /* a late Copilot answer does not bring back context detached after it started */
    board = { ...blank('Late ctx') }; board.mcpContext = [{ id: 'lx', provider: 'github', title: 'Old source', active: true }]; persistNow(); const LC = board.id; await switchBoard(LC); const home = board;
    home.copilot.push({ id: 'lq', role: 'user', text: 'pull', t: NOW() }, { id: 'la', role: 'ai', text: '', streaming: true, t: NOW() });
    await switchBoard(UB); await switchBoard(LC);
    board.mcpContext = []; persistNow(); await switchBoard(UB);
    const la = home.copilot.find(m => m.id === 'la'); la.text = 'pulled'; delete la.streaming;
    await saveBoardQuiet(home);
    const lc = store.get('.board.' + LC);
    out.lateCtx = !lc.mcpContext.some(x => x.id === 'lx') && lc.copilot.find(m => m.id === 'la')?.text === 'pulled';
    return out;
  });
  check('deleting a card, then switching to a copy with the same ids, deletes it on its own board only', r5.delOther && r5.delHome, JSON.stringify(r5));
  check("a save that merges another window's version puts Try again's drafts back first", r5.preMerge, JSON.stringify(r5));
  check("two overlapping saves keep both windows' cards", r5.race, JSON.stringify(r5));
  check('a video still loading when you switch boards is not added to the other board', r5.upload, JSON.stringify(r5));
  check('a merge keeps a change made here to an existing context entry and message', r5.ctxEdit, JSON.stringify(r5));
  check('a late Copilot answer does not bring back context detached after it started', r5.lateCtx, JSON.stringify(r5));

  /* round 5 of the review */
  const r6 = await p.evaluate(async () => {
    const out = {}, sleep = ms => new Promise(r => setTimeout(r, ms));
    const fire = nb => { store.set('.board.' + nb.id, nb); dispatchEvent(new StorageEvent('storage', { key: KEY + '.board.' + nb.id, newValue: JSON.stringify(nb) })); };
    /* another window's save that was built on an older version than this window's base keeps both of this window's saves */
    board = { ...blank('Lineage') }; persistNow(); const LI = board.id; await switchBoard(LI);
    const r0 = JSON.parse(JSON.stringify(store.get('.board.' + LI)));
    const a1 = node('note', { text: 'A1', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow();
    const a2 = node('note', { text: 'A2', status: 'ink', by: 'you' }, { x: 100, y: 400 }); persistNow(); /* confirms the first save */
    fire({ ...r0, nodes: [...r0.nodes, { id: 'lin-b', type: 'note', text: 'B', status: 'ink', by: 'you', x: 600, y: 100 }], updated: NOW() + 1, rev: 'r-lin-b', revs: [...(r0.revs || []), 'r-lin-b'] });
    persistNow(); const li = store.get('.board.' + LI);
    out.lineage = [a1.id, a2.id, 'lin-b'].every(id => li.nodes.some(n => n.id === id));
    /* permanent delete, then switching to a copy that shares its ids: only the first board loses the card */
    board = { ...blank('Perm A') }; persistNow(); const PA = board.id; await switchBoard(PA);
    const src = node('note', { text: 'gone for good', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow();
    const copy = { ...JSON.parse(JSON.stringify(board)), id: uid(), title: 'Perm B', rev: undefined, revs: undefined };
    store.set('.board.' + copy.id, copy); store.set('.list', [{ id: copy.id, title: 'Perm B', updated: NOW() }, ...store.get('.list', [])]);
    const pd = permanentlyDeleteNodes([src.id]); await switchBoard(copy.id); await pd; await sleep(300);
    out.permOther = board.id === copy.id && !!byId(src.id);
    out.permHome = !store.get('.board.' + PA).nodes.some(n => n.id === src.id && !n.tombstone);
    /* a board deleted in another window: unsaved changes here are kept as a new board, the deleted one stays deleted */
    const gone = id => { store.set('.deleted', [...store.get('.deleted', []), { id, t: NOW() }]); localStorage.removeItem(KEY + '.board.' + id); store.set('.list', store.get('.list', []).filter(b => b.id !== id)); };
    board = { ...blank('Del elsewhere') }; persistNow(); const DE = board.id; await switchBoard(DE);
    node('note', { text: 'typed after the other window deleted it', status: 'ink', by: 'you' }, { x: 100, y: 100 }); clearTimeout(saveT);
    gone(DE); dispatchEvent(new StorageEvent('storage', { key: KEY + '.board.' + DE, newValue: null })); persistNow();
    out.recovered = board.id !== DE && /recovered|恢复/.test(board.title) && !!store.get('.board.' + board.id, null) && !store.get('.board.' + DE, null) && !store.get('.list', []).some(b => b.id === DE);
    /* nothing unsaved: this window moves to another board and never writes the deleted one back */
    board = { ...blank('Clean elsewhere') }; persistNow(); const CE = board.id; await switchBoard(CE);
    gone(CE); dispatchEvent(new StorageEvent('storage', { key: KEY + '.board.' + CE, newValue: null })); await sleep(300); persistNow();
    out.moved = board.id !== CE && !store.get('.board.' + CE, null) && !store.get('.list', []).some(b => b.id === CE);
    /* the removal event was missed: the next save still does not bring the board back */
    board = { ...blank('Missed') }; persistNow(); const MI = board.id; await switchBoard(MI);
    gone(MI); node('note', { text: 'later edit', status: 'ink', by: 'you' }, { x: 100, y: 100 }); persistNow();
    out.missed = board.id !== MI && !store.get('.board.' + MI, null) && !store.get('.list', []).some(b => b.id === MI);
    return out;
  });
  check("a save built on an older version than this window's base keeps both of this window's saves", r6.lineage, JSON.stringify(r6));
  check('permanently deleting, then switching to a copy with the same ids, deletes on its own board only', r6.permOther && r6.permHome, JSON.stringify(r6));
  check('a board deleted in another window keeps unsaved changes as a new board and stays deleted', r6.recovered, JSON.stringify(r6));
  check('a board deleted in another window with nothing unsaved is left, not written back', r6.moved, JSON.stringify(r6));
  check('a missed deletion event still does not bring the board back on the next save', r6.missed, JSON.stringify(r6));

  check('no page errors', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(results.join('\n')); console.log(`\n${results.length - failures} passed, ${failures} failed`);
  await b.close(); srv.close(); process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
