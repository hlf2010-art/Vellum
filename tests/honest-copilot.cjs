#!/usr/bin/env node
/* Copilot never dresses up what it doesn't know (final design review, 2026-12-06).
 * The failing case: with no AI connected, "Help me think through pricing" on a board of three stickies came back with a
 * bar chart of three zeros, a "Board check takeaway" note that repeated the zero, a question about "source weights",
 * and, in Chinese, all of it in English. Asking to compare two directions drew a canned table that picked a winner
 * between the person's own directions with times nobody measured ("5–15 min creator test"); the same table was added
 * under a real model's answer whenever the question said "compare" or "vs".
 * - Without a model, the plain answer says what the board holds, once, in the interface's language.
 * - A chart appears only when asked for and only when there is something on it.
 * - The app never adds a visual of its own: no canned compare table, matrix or loop, and nothing beside a model's answer.
 * - Settings speak in sentence case and call themselves what the menu calls them; the decision record calls the options
 *   you didn't pick what their cards call them: set aside.
 * Light English and dark Chinese.
 *
 *   node tests/honest-copilot.cjs            (from the repo root)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const FILE = path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
function serve() { return new Promise(res => { const srv = http.createServer((req, rsp) => { if (req.url.startsWith('/Vellum-Lumen.html')) { rsp.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(FILE).pipe(rsp); } rsp.writeHead(404); rsp.end(); }); srv.listen(0, '127.0.0.1', () => res(srv)); }); }
async function open(browser, base, { theme = 'light', lang = 'en' } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
  await c.route('http://127.0.0.1:59631/**', r => r.abort()); await c.route('http://127.0.0.1:59639/**', r => r.abort());
  await c.route(/wikipedia\.org|wikimedia\.org|openrouter|googleapis/, r => r.abort());
  await c.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch { } }, lang);
  const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(2000);
  return p;
}
/* English words left in a Chinese reply, past the names the interface keeps in English */
const latinIn = s => (String(s).replace(/\*\*/g, '').replace(/\b(Vellum|AI|Copilot|Scout|Strategist|Wright|Critic|fork|build)\b/g, '').match(/[A-Za-z]{3,}/g) || []);

(async () => {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    for (const [theme, lang] of [['light', 'en'], ['dark', 'zh']]) {
      const tag = `${theme}-${lang}`, zh = lang === 'zh', p = await open(browser, base, { theme, lang });
      await p.evaluate(() => { store.set('.tourDone', true); createBoardFromTemplate('blank') }); await p.waitForTimeout(900);
      await p.keyboard.type(zh ? '定价到底该怎么定？' : 'How should we price the notes app?'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
      await p.evaluate(zh => { const a = board.nodes[0];
        node('note', { text: zh ? '每开一次会我们都要付转写费' : 'Every transcribed meeting costs us money' }, { x: a.x + 260, y: a.y });
        node('note', { text: zh ? '12 位内测用户里有 8 位想先试' : '8 of 12 beta users want to try it first' }, { x: a.x - 260, y: a.y + 220 }); renderAll() }, zh);

      /* 1. the plain question, no model: what the board holds, once, in the interface's language */
      const r = await p.evaluate(zh => { const x = copilotLocalReply(zh ? '帮我想想定价' : 'Help me think through pricing', []); return { text: x.text, vis: x.visuals.length, props: x.proposals.map(q => q.title) } }, zh);
      check(`[${tag}] no chart under a plain question, least of all a chart of zeros`, r.vis === 0, JSON.stringify(r));
      check(`[${tag}] no takeaway note that repeats the count`, !r.props.length, JSON.stringify(r.props));
      check(`[${tag}] the answer says how many cards the board holds`, /3/.test(r.text) && !/pressure-test|source weights/.test(r.text), r.text);
      if (zh) check('[zh] the answer is in Chinese', !latinIn(r.text).length, JSON.stringify(latinIn(r.text)) + ' ' + r.text);

      /* the same through the panel: the honest first line, then the board's count, and no bars */
      await p.evaluate(() => openCopilot(true)); await p.waitForTimeout(500);
      await p.keyboard.type(zh ? '帮我想想定价' : 'Help me think through pricing'); await p.keyboard.press('Enter'); await p.waitForTimeout(2200);
      const ui = await p.evaluate(() => ({ bars: document.querySelectorAll('.cp-ui-bar').length, last: [...document.querySelectorAll('#cpMsgs .cp-msg.ai')].map(e => e.textContent).pop() || '' }));
      check(`[${tag}] the panel shows no bars for a plain question`, ui.bars === 0, String(ui.bars));
      check(`[${tag}] the panel says no model answered`, zh ? /没有 AI 模型作答/.test(ui.last) : /No AI model answered/.test(ui.last), ui.last.slice(0, 160));
      await p.evaluate(() => openCopilot(false));

      /* 2. comparing two directions, no model: nothing that picks between them */
      const cmp = await p.evaluate(zh => { const a = board.nodes[0];
        node('direction', { idea: a.id, letter: 'A', title: zh ? '免费' : 'Free', text: '' }, { x: a.x, y: a.y + 400 });
        node('direction', { idea: a.id, letter: 'B', title: zh ? '付费' : 'Paid', text: '' }, { x: a.x + 300, y: a.y + 400 }); renderAll();
        const x = copilotLocalReply(zh ? '比较 A 和 B' : 'compare A vs B, which is better?', []);
        return { kinds: x.visuals.map(v => v.kind), rows: x.visuals.some(v => (v.rows || []).some(r => r.winner)), text: x.text } }, zh);
      check(`[${tag}] comparing two directions draws no table that picks a winner`, !cmp.rows && !cmp.kinds.includes('compare'), JSON.stringify(cmp));
      if (zh) check('[zh] the comparison answer is in Chinese', !latinIn(cmp.text).length, JSON.stringify(latinIn(cmp.text)) + ' ' + cmp.text);
      const frame = await p.evaluate(() => [copilotLocalReply('explain the feedback loop behind this, as a framework', []), copilotLocalReply('make a 2x2 priority matrix', [])].flatMap(x => x.visuals.map(v => v.kind + ':' + (v.layout || ''))));
      check(`[${tag}] no canned loop or matrix`, !frame.length, JSON.stringify(frame));

      /* 3. a model's answer keeps only what the model made */
      const enr = await p.evaluate(() => ({ none: enrichCopilotVisuals('Here is how they compare.', 'compare A vs B', [], []).length,
        mine: enrichCopilotVisuals('x', 'compare', [], [{ kind: 'chart', title: 'From the model', items: [{ label: 'a', value: 1 }] }, { kind: 'stance' }]).length }));
      check(`[${tag}] nothing is added under a model's answer`, enr.none === 0, JSON.stringify(enr));
      check(`[${tag}] the model's own visuals still come through`, enr.mine === 1, JSON.stringify(enr));

      /* 4. a chart when asked and when there is something on it */
      const ask = zh ? '证据情况怎么样？' : 'show me the evidence breakdown';
      const empty = await p.evaluate(ask => copilotLocalReply(ask, []).visuals.length, ask);
      check(`[${tag}] asked for the evidence with none on the board: no chart`, empty === 0, String(empty));
      const full = await p.evaluate(ask => { const a = board.nodes[0];
        node('source', { title: 'Interviews', text: '8 of 12', weight: 'observed' }, { x: a.x - 300, y: a.y });
        node('source', { title: 'Competitor page', text: '$12', weight: 'reported' }, { x: a.x - 300, y: a.y + 200 }); renderAll();
        const v = copilotLocalReply(ask, []).visuals[0]; return v && { title: v.title, items: (v.items || []).map(i => i.label + '=' + i.value) } }, ask);
      check(`[${tag}] asked for the evidence with some on the board: one chart of it`, !!full && full.items.some(s => /=1$/.test(s)), JSON.stringify(full));
      check(`[${tag}] the chart's title and labels are in the interface's language, in sentence case`, !!full && (zh ? full.title === '这块画板上的证据' && full.items[0].startsWith('实测') : full.title === 'Evidence on this board' && full.items[0].startsWith('Observed')), JSON.stringify(full));

      /* 2b. the card you just wrote stays selected, so a question about it goes to the card itself */
      const sel = await p.evaluate(zh => { const a = board.nodes[0], d = board.nodes.find(n => n.type === 'direction' && n.letter === 'A');
        const pr = node('source', { title: zh ? '我们的猜测' : 'Our guess', text: '30 min', weight: 'proposed' }, { x: d.x - 300, y: d.y });
        board.edges.push({ id: uid(), a: pr.id, b: d.id, kind: 'src', rel: 'supports', by: 'you', at: NOW() }); renderAll();
        const one = copilotLocalReply(zh ? '这个你怎么看？' : 'What do you make of this?', [a]), two = copilotLocalReply(zh ? '这个你怎么看？' : 'What do you make of this?', [d]);
        return { one: one.text, oneProps: one.proposals.length, two: two.text } }, zh);
      check(`[${tag}] a question about the selected card answers about that card`, sel.one.includes(zh ? '定价到底该怎么定' : 'How should we price'), sel.one);
      check(`[${tag}] a title that ends in a question mark gets no colon after it`, !/[?？]\**\s*[:：]/.test(sel.one), sel.one);
      check(`[${tag}] no reminder note that repeats the answer`, sel.oneProps === 0, String(sel.oneProps));
      check(`[${tag}] a direction resting on a guess says so`, zh ? /设想/.test(sel.two) && /没有实测/.test(sel.two) : /our own proposal/.test(sel.two) && /None of its 1 sources was observed/.test(sel.two), sel.two);
      check(`[${tag}] no old "wall" wording`, !/\bwall\b/i.test(sel.one + sel.two), sel.one);
      if (zh) check('[zh] answers about a card are in Chinese', !latinIn(sel.one + sel.two).length, JSON.stringify(latinIn(sel.one + sel.two)) + ' ' + sel.one + ' / ' + sel.two);

      /* 5. settings and the decision record say each thing by one name */
      await p.evaluate(() => systemSettingsDialog()); await p.waitForTimeout(500);
      const st = await p.evaluate(() => ({ h: document.querySelector('dialog[open] .sh-id h2')?.textContent, secs: [...document.querySelectorAll('dialog[open] .sh-sec h3')].map(e => e.textContent),
        name: (() => { const i = document.querySelector('#sysMyName'); if (!i) return null; const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(i); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return { fits: c.measureText(i.placeholder).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) <= i.clientWidth + .5 } })() }));
      check(`[${tag}] Settings is called Settings, as in the menu`, st.h === (zh ? '设置' : 'Settings'), JSON.stringify(st.h));
      if (!zh) check('[en] Settings section titles are in sentence case', st.secs.length >= 2 && st.secs.every(t => !/\s[A-Z]/.test(t.replace(/^AI\b/, ''))), JSON.stringify(st.secs));
      check(`[${tag}] the name field shows its whole placeholder`, !!st.name && st.name.fits, JSON.stringify(st.name));
      await p.keyboard.press('Escape');
      check(`[${tag}] no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    /* the sample's decision record: options you didn't pick are set aside, as their cards say */
    const p = await open(browser, base);
    await p.evaluate(() => { try { dlg.open && dlg.close() } catch { } const s = document.querySelector('.dec-stamp'); s.scrollIntoView(); s.click() }); await p.waitForTimeout(900);
    const k = await p.evaluate(() => document.querySelector('.dv-alts .dv-k')?.textContent);
    check('[en] the decision record lists the other options under Set aside', k === 'Set aside', JSON.stringify(k));
    await p.context().close();
  } finally {
    await browser.close(); srv.close();
    console.log(results.join('\n'));
    console.log(failures ? `\n${results.length - failures}/${results.length} passed` : `\nall ${results.length} checks passed`);
    process.exit(failures ? 1 : 0);
  }
})();
