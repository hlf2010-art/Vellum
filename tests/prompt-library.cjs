#!/usr/bin/env node
/* Prompt library.
 * A prompt saves with a name and its words alone. Uses are tags with stable ids that prompts point at: one prompt can
 * have several, typing finds an existing use first, Enter makes a new one, the same name never makes a second, and a
 * use can be renamed or deleted (its prompts stay). Typing / in the bar or in Copilot finds prompts by name, use (and
 * its English/Chinese words: Code Review, DB, MVP, 生图, 生视频…) and words, each prompt once. Picking one puts its
 * words in a draft and runs nothing; the model stays until the person switches. An image or video prompt with no
 * generator connected is copied instead, and no generate button appears. Old or partial records still read.
 *
 *   node tests/prompt-library.cjs                 (from the repo root)
 *   node tests/prompt-library.cjs --headed        (watch it)
 *   node tests/prompt-library.cjs --shots DIR     (also save light/dark, English/Chinese screenshots)
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const argv = process.argv, arg = k => { const i = argv.indexOf(k); return i > 0 ? argv[i + 1] : null; };
const FILE = path.resolve(arg('--file') || path.resolve(__dirname, '..', 'Vellum-Lumen.html'));
const SHOTS = arg('--shots');
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

const MIG = { name: '数据库迁移安全审查', body: '审查这次数据库迁移，指出可能造成数据丢失的操作，并检查事务处理、向后兼容性和回滚方案。' };

async function open(browser, base, { theme = 'light', zh = false, scale = 1, studio = null, media = null, seed = null, keepStore = null, builtins = false } = {}) {
  const ctx = keepStore || await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] });
  ctx.calls = ctx.calls || [];
  if (!keepStore) {
    /* the local model and the image service: absent unless a test gives them */
    await ctx.route('http://127.0.0.1:59631/**', r => {
      ctx.calls.push(r.request().method() + ' ' + r.request().url());
      if (studio && /\/studio\/health/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(studio()) });
      if (studio && /\/studio\/model$/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      return r.abort();
    });
    await ctx.route('http://127.0.0.1:59639/**', r => {
      if (media && /\/health/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(media) });
      return r.abort();
    });
    if (seed) await ctx.addInitScript(s => { if (window.top !== window) return; if (!sessionStorage.getItem('seeded')) { for (const [k, v] of Object.entries(s)) localStorage.setItem('vellum-lumen.v1' + k, JSON.stringify(v)); sessionStorage.setItem('seeded', '1'); } }, seed);
  }
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(base + '/x.html'); await p.waitForTimeout(2200);
  /* the built-in prompts are checked in T9; the other checks start from an empty library */
  if (!keepStore && !builtins) await p.evaluate(() => { store.set('.prompts', []); store.del('.uses'); });
  if (!keepStore) { await p.click('#projectBtn'); await p.waitForTimeout(300); await p.getByText('New board', { exact: true }).click(); await p.waitForTimeout(700); }
  await p.evaluate(([t, zh]) => { document.documentElement.dataset.theme = t; store.set('.lang', zh ? 'zh' : 'en'); cam = { x: 0, y: 0, s: 1 }; paintCam(); renderAll(); }, [theme, zh]);
  p.clip = () => p.evaluate(() => navigator.clipboard.readText());
  p.toast = () => p.evaluate(() => [...document.querySelectorAll('#toasts > *')].map(t => t.textContent).join(' | '));
  p.clearToasts = () => p.evaluate(() => document.querySelectorAll('#toasts > *').forEach(t => t.remove()));
  /* type into the command bar from scratch */
  p.bar = async (text) => { await p.evaluate(() => { if (lineMode) setLineMode(null); lineIn.value = ''; }); await p.click('#lineInput'); await p.keyboard.type(text, { delay: 8 }); await p.waitForTimeout(250); };
  p.rows = () => p.evaluate(() => [...document.querySelectorAll('#menu:not([hidden]) button.pr-row')].map(b => b.querySelector('.cmd').textContent));
  p.prompts = () => p.evaluate(() => promptList());
  return p;
}
/* fill the editor: name, words, then uses typed one at a time (Enter after each) */
async function fillEditor(p, { name, body, uses = [] }) {
  await p.waitForSelector('#peForm');
  if (name != null) { await p.fill('#peForm .pe-name', name); }
  if (body != null) { await p.fill('#peForm .pe-body', body); }
  for (const u of uses) { await p.click('[data-pe="uses"] .pe-in'); await p.keyboard.type(u, { delay: 10 }); await p.waitForTimeout(120); await p.keyboard.press('Enter'); await p.waitForTimeout(120); }
}
const save = async p => { await p.click('#peForm [data-pe-save]'); await p.waitForTimeout(300); };

(async () => {
  const html = fs.readFileSync(FILE, 'utf8');
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(html); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ headless: !argv.includes('--headed') });
  try {
    // T1. name and words are enough; /prompt opens the editor, Save waits for both
    {
      const p = await open(browser, base);
      await p.bar('/prompt'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
      check('/prompt opens the prompt editor', await p.evaluate(() => dlg.open && !!document.querySelector('#peForm')));
      check('Applies to starts folded on a new prompt', await p.evaluate(() => !document.querySelector('.pe-more').open));
      check('Save waits for a name and words', await p.evaluate(() => document.querySelector('[data-pe-save]').disabled));
      await fillEditor(p, { name: 'Quick summary', body: 'Summarise the selection in three lines.' });
      check('Save is ready with a name and words alone', await p.evaluate(() => !document.querySelector('[data-pe-save]').disabled));
      await save(p);
      const list = await p.prompts();
      check('a prompt saves with only a name and words', list.length === 1 && list[0].name === 'Quick summary' && !list[0].uses.length && !list[0].stages.length && !list[0].models.length && list[0].output === null && !(await p.evaluate(() => dlg.open)), JSON.stringify(list));
      // /prompt with words saves those words
      await p.bar('/prompt Find the riskiest assumption in this plan.'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
      check('/prompt with words opens the editor holding them', await p.evaluate(() => document.querySelector('#peForm .pe-body')?.value === 'Find the riskiest assumption in this plan.'));
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    // T2-T3. one prompt, two uses (one made on the spot), found every way, edited once, seen everywhere; uses managed
    {
      const p = await open(browser, base, { zh: true });
      await p.bar('/prompt'); await p.keyboard.press('Enter');
      await fillEditor(p, MIG);
      // the same name in the other language is the use you already have, not a new one
      await p.click('[data-pe="uses"] .pe-in'); await p.keyboard.type('Code review', { delay: 10 }); await p.waitForTimeout(150);
      const offers = await p.evaluate(() => [...document.querySelectorAll('[data-pe="uses"] .pe-opt')].map(o => o.textContent));
      check('a name you already have (Code review = 代码审查) is offered as that use, not as new', offers[0] === '代码审查' && !offers.some(t => /新建/.test(t)), JSON.stringify(offers));
      await p.keyboard.press('Enter'); await p.waitForTimeout(120);
      await p.keyboard.type('数据库迁移', { delay: 10 }); await p.waitForTimeout(150);
      const offers2 = await p.evaluate(() => [...document.querySelectorAll('[data-pe="uses"] .pe-opt')].map(o => o.textContent + (o.getAttribute('aria-selected') === 'true' ? '*' : '')));
      check('a name nobody has is offered as new, and Enter makes it', offers2.some(t => t === '新建「数据库迁移」*'), JSON.stringify(offers2));
      await p.keyboard.press('Enter'); await p.waitForTimeout(120);
      const chips = await p.evaluate(() => [...document.querySelectorAll('[data-pe="uses"] .pe-chip span')].map(s => s.textContent));
      check('both uses are on the prompt', JSON.stringify(chips) === JSON.stringify(['代码审查', '数据库迁移']), JSON.stringify(chips));
      await p.keyboard.type('数'); await p.waitForTimeout(150);
      await p.keyboard.press('Escape'); await p.waitForTimeout(100);
      check('Escape in the uses list closes the list, not the editor', await p.evaluate(() => dlg.open && document.querySelector('[data-pe="uses"] .pe-drop').hidden));
      await p.evaluate(() => { const i = document.querySelector('[data-pe="uses"] .pe-in'); i.value = ''; });
      await save(p);
      let list = await p.prompts(); const id = list[0]?.id;
      const uses = await p.evaluate(() => useList());
      const mig = uses.filter(u => u.name === '数据库迁移');
      check('the new use is made once, with its own id, and the prompt points at both ids', mig.length === 1 && list[0].uses.length === 2 && list[0].uses.includes('use_codeReview') && list[0].uses.includes(mig[0].id), JSON.stringify(list[0]?.uses) + JSON.stringify(mig));
      for (const q of ['数据库迁移安全审查', '代码审查', 'Code Review', '数据库迁移', 'code review']) {
        const ids = await p.evaluate(q => promptHits(q).map(x => x.id), q);
        check(`“${q}” finds the one prompt, once`, ids.length === 1 && ids[0] === id, JSON.stringify(ids));
      }
      await p.bar('/Code Review');
      check('typing /Code Review in the bar lists it once', JSON.stringify(await p.rows()) === JSON.stringify([MIG.name]), JSON.stringify(await p.rows()));
      check('a row shows the name and one line of the words, nothing else', await p.evaluate(() => { const b = document.querySelector('#menu button.pr-row'); return b && b.querySelectorAll('.cmd,.d').length === 2 && !/代码审查|数据库迁移(?!安全)/.test(b.querySelector('.d').textContent.replace('数据库迁移，', '')); }));
      // edit from the row, once
      await p.evaluate(() => document.querySelector('#menu button.pr-row').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
      await p.click('#menu button.pr-row [data-pa="edit"]', { force: true }); await p.waitForTimeout(300);
      check('the row’s edit opens that prompt', await p.evaluate(() => document.querySelector('#peForm .pe-name')?.value === '数据库迁移安全审查'));
      await p.fill('#peForm .pe-body', MIG.body + '另外列出需要停机的步骤。'); await save(p);
      for (const q of ['/代码审查', '/数据库迁移', '/Code Review', '/数据库迁移安全']) {
        await p.evaluate(() => { const i = document.getElementById('cpInput'); if (i) { i.value = ''; i.dispatchEvent(new Event('input')); } });
        await p.bar(q); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
        const v = await p.evaluate(() => document.getElementById('cpInput')?.value || '');
        check(`picked through ${q}, the draft has the latest words`, v.endsWith('另外列出需要停机的步骤。') && v.split('另外列出').length === 2, v);
      }
      check('edits change the one record, never copy it', (await p.prompts()).length === 1);
      // rename the made-up use from the list; the prompt follows
      await p.evaluate(() => openPromptEditor(promptList()[0])); await p.waitForTimeout(250);
      await p.click('[data-pe="uses"] .pe-in'); await p.keyboard.type('数据库迁'); await p.waitForTimeout(150);
      await p.evaluate(() => [...document.querySelectorAll('.pe-opt')].find(o => /数据库迁/.test(o.textContent)) || null);
      /* the use is on the prompt already, so it is not offered; rename it from another prompt's editor instead */
      await p.keyboard.press('Escape'); await p.click('[data-d="close"]'); await p.waitForTimeout(250);
      await p.bar('/prompt'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
      await p.click('[data-pe="uses"] .pe-in'); await p.keyboard.type('数据库迁'); await p.waitForTimeout(150);
      const ren = await p.$('.pe-opt [data-ren]');
      if (ren) { await ren.dispatchEvent('pointerdown'); await p.waitForTimeout(150); await p.fill('.pe-ren', 'DB 迁移'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); }
      const after = await p.evaluate(() => ({ uses: useList().filter(u => u.name === 'DB 迁移' || u.name === '数据库迁移').map(u => u.name), hits: promptHits('DB 迁移').length }));
      check('renaming a use renames it everywhere', JSON.stringify(after.uses) === '["DB 迁移"]' && after.hits === 1, JSON.stringify(after));
      // renaming onto a name that exists is refused
      const clash = await p.evaluate(() => renameUse(useList().find(u => u.name === 'DB 迁移').id, 'Code review'));
      check('a rename onto an existing name is refused', clash === false);
      // delete it: two presses, the prompt stays
      await p.evaluate(() => { const i = document.querySelector('[data-pe="uses"] .pe-in'); i.value = 'DB 迁'; i.dispatchEvent(new Event('input')); }); await p.waitForTimeout(150);
      const delB = () => p.$('.pe-opt [data-deluse]');
      await (await delB()).dispatchEvent('pointerdown'); await p.waitForTimeout(100);
      const stillThere = await p.evaluate(() => useList().some(u => u.name === 'DB 迁移'));
      await (await delB()).dispatchEvent('pointerdown'); await p.waitForTimeout(150);
      const gone = await p.evaluate(() => ({ use: useList().some(u => u.name === 'DB 迁移'), prompts: promptList().length, uses: promptList()[0].uses }));
      check('deleting a use asks once in place, then removes it from its prompts and keeps them', stillThere && !gone.use && gone.prompts === 1 && JSON.stringify(gone.uses) === '["use_codeReview"]', JSON.stringify(gone));
      await p.click('[data-d="close"]'); await p.waitForTimeout(200);
      // multi-select from the list, and persistence across a reload
      await p.evaluate(() => openPromptEditor(promptList()[0])); await p.waitForTimeout(250);
      await p.click('[data-pe="uses"] .pe-in'); await p.keyboard.type('数据库', { delay: 10 }); await p.waitForTimeout(150);
      await p.keyboard.press('Enter'); await p.waitForTimeout(100);
      check('typing the start of a use you have (数据库) and Enter picks it, not a new one', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('[data-pe="uses"] .pe-chip span')].map(s => s.textContent))) === JSON.stringify(['代码审查', '数据库构建']));
      await save(p);
      const page2 = await open(browser, base, { zh: true, keepStore: p.context() });
      const kept = await page2.evaluate(() => ({ p: promptList(), names: promptList()[0].uses.map(id => useName(useById(id))) }));
      check('prompts and uses are still there after a restart', kept.p.length === 1 && JSON.stringify(kept.names) === JSON.stringify(['代码审查', '数据库构建']), JSON.stringify(kept.names));
      check('…and DB finds it through 数据库构建', (await page2.evaluate(() => promptHits('DB').length)) === 1);
      check('nothing broke', !p.errors.length && !page2.errors.length, p.errors.concat(page2.errors).join(' | '));
      await p.context().close();
    }
    // T4-T5. engineering prompts only fill a draft; the model stays until the person switches, and context survives
    {
      let active = 'a';
      const studio = () => ({ status: 'ready', model: active === 'a' ? 'Qwen A' : 'Qwen B', modelId: active, models: [{ id: 'a', label: 'Qwen A', active: active === 'a', cached: true, vision: true }, { id: 'b', label: 'Qwen B', active: active === 'b', cached: true, vision: false }] });
      const p = await open(browser, base, { studio });
      await p.evaluate(() => checkStudioHealth({ wake: false, quiet: true })); await p.waitForTimeout(400);
      const card = await p.evaluate(() => { const n = node('note', { text: 'Checkout page: users drop at the address step.' }, { x: 200, y: 200 }); renderAll(); select([n.id]); return n.id; });
      await p.evaluate(() => {
        savePrompt(normPrompt({ name: 'Frontend pass', body: 'Rebuild this screen as a responsive component.', uses: ['use_frontend'], models: [{ key: 'manual:GPT-9', name: 'GPT-9' }, { key: 'local:b', name: 'Qwen B' }], pref: 'manual:GPT-9' }));
        savePrompt(normPrompt({ name: 'Schema check', body: 'Check this schema for missing indexes.', uses: ['use_database'] }));
      });
      const before = await p.evaluate(() => ({ msgs: (board.copilot || []).length, nodes: board.nodes.length, calls: 0 }));
      p.context().calls.length = 0;
      await p.bar('/frontend'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
      const now = await p.evaluate(() => ({ v: document.getElementById('cpInput')?.value, msgs: (board.copilot || []).length, nodes: board.nodes.length, sel: sel.slice(), ctx: ctxNodes().map(n => n.id), active: studioState.models.find(m => m.active)?.id, pref: aiPref }));
      check('a frontend prompt only fills Copilot’s draft: nothing sent, no card, no call', now.v === 'Rebuild this screen as a responsive component.' && now.msgs === before.msgs && now.nodes === before.nodes && !p.context().calls.some(c => /POST/.test(c)), JSON.stringify(now) + p.context().calls.join(','));
      check('the selected card is still the context, and the model is unchanged', now.ctx.includes(card) && now.active === 'a', JSON.stringify(now));
      const t = await p.toast();
      check('the preferred model isn’t available, so the available alternative is offered with a Switch button', /Suggested model: Qwen B/.test(t) && /Switch/.test(t) && !/GPT-9/.test(t), t);
      // keep typing, then switch
      await p.click('#cpInput'); await p.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End'); await p.keyboard.type(' Keep the brand colours.');
      await p.evaluate(() => [...document.querySelectorAll('#toasts button')].find(b => /Switch/.test(b.textContent)).click());
      active = 'b'; await p.waitForTimeout(700);
      const sw = await p.evaluate(() => ({ v: document.getElementById('cpInput')?.value, ctx: ctxNodes().map(n => n.id), msgs: (board.copilot || []).length }));
      check('switching posts the model change, only after the press', p.context().calls.some(c => /POST .*\/studio\/model$/.test(c)));
      check('after switching, the draft (with what you typed) and the card context are kept', sw.v === 'Rebuild this screen as a responsive component. Keep the brand colours.' && sw.ctx.includes(card) && sw.msgs === before.msgs, JSON.stringify(sw));
      // a database prompt from Copilot's own / menu replaces the "/…" it was found with
      await p.evaluate(() => { const i = document.getElementById('cpInput'); i.value = ''; i.dispatchEvent(new Event('input')); });
      await p.click('#cpInput'); await p.keyboard.type('/DB', { delay: 10 }); await p.waitForTimeout(200);
      check('Copilot’s / menu lists prompts under their own heading', await p.evaluate(() => { const c = document.getElementById('cpSlash'); return c && !c.hidden && /Prompts/.test(c.textContent) && c.querySelectorAll('.pr-row').length === 1; }));
      await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      check('picking it in Copilot fills the draft and sends nothing', (await p.evaluate(() => [document.getElementById('cpInput').value, (board.copilot || []).length])).join('|') === `Check this schema for missing indexes.|${before.msgs}`);
      // "/" mid-draft: prompts only, the pick lands where the "/…" was and the words around it stay
      const cpType = async (t) => { await p.evaluate(() => { const i = document.getElementById('cpInput'); i.value = ''; i.dispatchEvent(new Event('input')); }); await p.click('#cpInput'); await p.keyboard.type(t, { delay: 10 }); await p.waitForTimeout(200); };
      const cpMenu = () => p.evaluate(() => { const c = document.getElementById('cpSlash'); return c && !c.hidden ? { prompts: c.querySelectorAll('.pr-row').length, all: c.querySelectorAll('button').length } : null; });
      await cpType('研究一下 /prompt');
      const mid = await cpMenu(), total = await p.evaluate(() => promptList().length);
      check('"/prompt" mid-draft lists every prompt and no commands', mid && mid.prompts === total && mid.all === total, JSON.stringify({ mid, total }));
      await cpType('研究一下/DB');
      check('…also right after Chinese text with no space', (await cpMenu())?.prompts === 1);
      await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      check('picking mid-draft replaces only the "/…" and keeps what came before', (await p.evaluate(() => document.getElementById('cpInput').value)) === '研究一下Check this schema for missing indexes.' && (await p.evaluate(() => (board.copilot || []).length)) === before.msgs);
      await cpType('first  then'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
      await p.keyboard.type('/DB', { delay: 10 }); await p.waitForTimeout(200); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      const both = await p.evaluate(() => { const i = document.getElementById('cpInput'); return [i.value, i.selectionStart]; });
      check('…and what comes after the caret, with the caret after the prompt', both[0] === 'first Check this schema for missing indexes. then' && both[1] === 'first Check this schema for missing indexes.'.length, JSON.stringify(both));
      await cpType('see https://example.com/db and a/b');
      check('a "/" inside a link or a word opens nothing', !(await cpMenu()));
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    // T6. media prompts: found by 生图 / 生视频; copied when nothing can make them, with the suggested model as a note
    {
      const p = await open(browser, base, { zh: true });
      await p.evaluate(() => {
        savePrompt(normPrompt({ name: '产品海报', body: 'A product poster: matte ceramic lamp on travertine, soft window light, 4:5.', uses: ['use_image'], output: 'image' }));
        savePrompt(normPrompt({ name: '开场镜头', body: 'Slow dolly-in on the lamp turning on at dusk, 5 seconds.', uses: ['use_video'], output: 'video', models: [{ key: 'manual:Kling 2.1', name: 'Kling 2.1' }], pref: 'manual:Kling 2.1' }));
        savePrompt(normPrompt({ name: '分镜脚本', body: 'Write a six-shot storyboard for the lamp launch video.', uses: ['use_video'] }));
      });
      await p.evaluate(() => refreshImageService()); await p.waitForTimeout(300);
      await p.bar('/生图');
      check('生图 finds the image prompt', JSON.stringify(await p.rows()) === '["产品海报"]', JSON.stringify(await p.rows()));
      check('its row offers copy, and no generate button anywhere', await p.evaluate(() => !!document.querySelector('#menu button.pr-row [data-pa="copy"]') && ![...document.querySelectorAll('#menu button')].some(b => /生成|Generate/.test(b.textContent))));
      await p.keyboard.press('Enter'); await p.waitForTimeout(400);
      check('with no image model, picking it copies the words', (await p.clip()) === 'A product poster: matte ceramic lamp on travertine, soft window light, 4:5.');
      check('…says why, and does not open the image bar or put it in Copilot', /已复制/.test(await p.toast()) && (await p.evaluate(() => lineMode !== 'image' && !(document.getElementById('cpInput')?.value || '').includes('poster'))), await p.toast());
      await p.clearToasts();
      await p.bar('/生视频');
      check('生视频 finds both video prompts (making a video, and writing its storyboard)', JSON.stringify((await p.rows()).sort()) === JSON.stringify(['分镜脚本', '开场镜头'].sort()), JSON.stringify(await p.rows()));
      await p.keyboard.press('Escape');
      await p.evaluate(() => usePrompt(promptList().find(x => x.name === '开场镜头'), { from: 'line' })); await p.waitForTimeout(400);
      check('the video prompt is copied and names its suggested model', /Kling 2\.1/.test(await p.toast()) && (await p.clip()).startsWith('Slow dolly-in'), await p.toast());
      await p.evaluate(() => { const i = document.getElementById('cpInput'); if (i) { i.value = ''; i.dispatchEvent(new Event('input')); } });
      await p.evaluate(() => usePrompt(promptList().find(x => x.name === '分镜脚本'), { from: 'line' })); await p.waitForTimeout(400);
      check('a storyboard prompt with the video use but no video output is text: it goes to Copilot', (await p.evaluate(() => document.getElementById('cpInput')?.value)) === 'Write a six-shot storyboard for the lamp launch video.');
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
      // with an image model connected, the image prompt goes to the image bar, where the person presses Enter
      const q = await open(browser, base, { media: { connected: true, service_status: 'ready', models: [{ id: 'flux', name: 'Flux', available: true }, { id: 'sdxl', name: 'SDXL', available: true }], video_models: [] } });
      await q.evaluate(() => refreshImageService()); await q.waitForTimeout(300);
      await q.evaluate(() => { genOpts.model = 'sdxl'; savePrompt(normPrompt({ name: 'Poster', body: 'A poster of a ceramic lamp.', uses: ['use_image'], output: 'image', models: [{ key: 'img:flux', name: 'Flux' }] })); });
      await q.bar('/Image Generation'); await q.keyboard.press('Enter'); await q.waitForTimeout(400);
      const st = await q.evaluate(() => ({ mode: lineMode, v: lineIn.value, model: genOpts.model, nodes: board.nodes.length }));
      check('with an image model, the prompt waits in the image bar (nothing generated)', st.mode === 'image' && st.v === 'A poster of a ceramic lamp.' && st.nodes === 0, JSON.stringify(st));
      check('the current image model stays; the suggested one is offered', st.model === 'sdxl' && /Suggested model: Flux/.test(await q.toast()), await q.toast());
      await q.evaluate(() => [...document.querySelectorAll('#toasts button')].find(b => /Switch/.test(b.textContent)).click()); await q.waitForTimeout(200);
      check('Switch picks it for the next image', (await q.evaluate(() => genOpts.model)) === 'flux' && (await q.evaluate(() => lineIn.value)) === 'A poster of a ceramic lamp.');
      check('nothing broke', !q.errors.length, q.errors.join(' | '));
      await q.context().close();
    }
    // T7. older and partial records read, search and save without losing anything
    {
      const seed = {
        '.prompts': [{ id: 'old1', name: 'Old one', body: 'Keep this exactly.', custom: { from: 'v0' } }, { title: 'Legacy title', text: 'Legacy words here.' }, null, { id: 'x', uses: 'not-a-list', name: 'Odd', body: 'Odd fields', output: 'hologram', stages: ['explore', 'nope'] }],
        '.memory': 'Studio memory stays.'
      };
      const p = await open(browser, base, { seed, builtins: true });
      const list = (await p.prompts()).filter(x => !x.seed);
      check('old records read: missing fields are unset, unknown values dropped, unknown fields kept', list.length === 3 && list[0].custom?.from === 'v0' && list[1].name === 'Legacy title' && list[1].body === 'Legacy words here.' && list[2].output === null && JSON.stringify(list[2].stages) === '["explore"]' && !list[2].uses.length, JSON.stringify(list));
      check('a record without an id gets one that stays', (await p.evaluate(() => promptList()[1].id)) === (await p.evaluate(() => promptList()[1].id)));
      check('built-ins are added beside old records, not over them', (await p.prompts()).filter(x => x.seed).length === 12);
      check('old records are found by name and words', (await p.evaluate(() => [promptHits('Old').length, promptHits('Legacy words').length].join())) === '1,1');
      await p.evaluate(() => openPromptEditor(promptById('old1'))); await p.waitForTimeout(250);
      await p.fill('#peForm .pe-body', 'Keep this exactly, edited.'); await save(p);
      const o = await p.evaluate(() => promptById('old1'));
      check('editing an old record keeps its other fields', o.body === 'Keep this exactly, edited.' && o.custom?.from === 'v0', JSON.stringify(o));
      check('other settings are untouched', (await p.evaluate(() => store.get('.memory', ''))) === 'Studio memory stays.');
      // the command bar still does what it did: /claim waits, plain words become an idea, @ lists the crew
      await p.bar('/cl'); check('commands still come first in /', await p.evaluate(() => document.querySelector('#menu button .cmd')?.textContent.startsWith('/claim')));
      await p.keyboard.press('Escape');
      await p.bar('/image a ceramic lamp');
      check('no prompts after a command and a space', !(await p.rows()).length);
      await p.evaluate(() => { setLineMode(null); lineIn.value = ''; });
      await p.bar('@'); check('@ still lists the crew', await p.evaluate(() => /Crew/.test(document.getElementById('menu').textContent) && !document.querySelector('#menu .pr-row')));
      await p.keyboard.press('Escape');
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    // T8. built-in prompts from a seed manifest: added once, usages become uses, stage hints only where they name a stage
    {
      const p = await open(browser, base, { zh: true });
      const seed = [{ seedId: 'kit-01', name: '苏格拉底式问诊', body: '我的困惑是：【……】。先不要给建议。', usages: ['问题定义', '战略判断', '产品构建'], stageHints: ['问题探索', '信息收集', '探索方案'], outputForm: 'text', recommendedModels: [], capabilityHints: ['多轮对话'], source: { author: '某作者', attributionVerified: false } }];
      const made = await p.evaluate(seed => seedPrompts(seed), seed);
      const r = await p.evaluate(() => { const x = promptById('pr_kit-01'); return x && { uses: x.uses.map(id => useName(useById(id))), ids: x.uses, stages: x.stages, output: x.output, models: x.models.length, src: x.source?.author, n: useList().filter(u => u.name === '问题定义').length }; });
      check('a seed becomes one prompt; its usages reuse the starter uses (战略判断, 产品构建) or become new ones', made === 1 && r && JSON.stringify(r.uses) === JSON.stringify(['问题定义', '战略判断', '产品构建']) && r.ids.includes('use_judgment') && r.ids.includes('use_mvp') && r.n === 1, JSON.stringify(r));
      check('stage hints count only where they name a Sympo stage; models start empty; output and source kept', r && JSON.stringify(r.stages) === '["gather","explore"]' && r.models === 0 && r.output === 'text' && r.src === '某作者', JSON.stringify(r));
      await p.evaluate(() => openPromptEditor(promptById('pr_kit-01'))); await p.waitForTimeout(250);
      check('the editor credits the source as given, marked unverified', await p.evaluate(() => { const e = document.querySelector('.pe-src'); return !!e && /某作者/.test(e.textContent) && /未经核实/.test(e.title); }));
      await p.click('[data-d="close"]'); await p.waitForTimeout(150);
      await p.evaluate(() => removePrompt('pr_kit-01'));
      check('a built-in you deleted is not put back', (await p.evaluate(seed => seedPrompts(seed), seed)) === 0 && !(await p.evaluate(() => promptById('pr_kit-01'))));
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    // T9. a fresh install has the 12 Thinking Toolkit prompts, found by name and use, credited as given
    {
      const p = await open(browser, base, { zh: true, builtins: true });
      const r = await p.evaluate(() => ({ n: promptList().filter(x => x.seed).length, models: promptList().every(x => !x.models.length), credit: promptList().filter(x => x.seed).every(x => x.source?.author === '数字生命卡兹克' && x.source?.attributionVerified === false), dupUses: (() => { const ns = useList().map(u => normQ(useName(u))); return ns.length - new Set(ns).size; })(), judg: promptHits('战略判断', { limit: 20 }).length, socr: promptHits('苏格拉底').map(x => x.name) }));
      check('12 built-in prompts, no suggested models, credit kept as given and unverified', r.n === 12 && r.models && r.credit, JSON.stringify(r));
      check('their usages made no duplicate uses', r.dupUses === 0, JSON.stringify(r));
      check('苏格拉底 finds 苏格拉底式问诊 first (name before words); 战略判断 finds the five tagged with it', r.socr[0] === '苏格拉底式问诊' && r.judg === 5, JSON.stringify(r));
      await p.bar('/第一性'); check('/第一性 lists 第一性原理 in the bar', (await p.rows())[0] === '第一性原理', JSON.stringify(await p.rows()));
      await p.keyboard.press('Enter'); await p.waitForTimeout(350);
      const cpLay = await p.evaluate(() => {
        const box = $('cpForm')?.getBoundingClientRect(), ta = $('cpInput')?.getBoundingClientRect(), send = $('cpSendBtn')?.getBoundingClientRect();
        return { multi: $('cpForm')?.classList.contains('multi'), ratio: box && ta ? ta.width / box.width : 0, above: !!(ta && send && ta.bottom <= send.top + 2) };
      });
      check('a multi-line prompt in Copilot gives the textarea full width above the controls', cpLay.multi && cpLay.ratio >= 0.9 && cpLay.above, JSON.stringify(cpLay));
      await p.evaluate(() => { const inp = $('cpInput'); inp.value = ''; inp.dispatchEvent(new Event('input')); });
      check('clearing Copilot collapses it back to one row', await p.evaluate(() => !$('cpForm')?.classList.contains('multi')));
      await p.reload(); await p.waitForTimeout(1800);
      check('a restart does not add them again', (await p.evaluate(() => promptList().length)) === 12);
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    // screenshots: the / menu and the editor, light/dark, English/Chinese
    // T10. / puts the prompts for where you are first: the selected card's stage, else the stage in view; then the ones used most
    {
      const p = await open(browser, base, { zh: true, studio: () => ({ ok: true, models: [{ id: 'qwen3.5-9b', label: 'Qwen 3.5 9B', active: true, cached: true }] }) });
      await p.evaluate(() => {
        delete board.freeform;
        const mk = (id, x) => board.nodes.push({ id, type: 'note', text: id, x, y: 120, status: 'ink', by: 'you', created: NOW(), rev: 1 });
        mk('g1', zoneX(0) + 120); mk('e1', zoneX(1) + 120); mk('p1', zoneX(2) + 120);
        const add = (name, stages, extra = {}) => savePrompt(normPrompt({ name, body: name + ' 的正文', stages, ...extra }));
        ['收集甲', '收集乙', '收集丙'].forEach(n => add(n, ['gather']));
        ['探索甲', '探索乙', '探索丙'].forEach(n => add(n, ['explore']));
        ['原型甲', '原型乙', '原型丙'].forEach(n => add(n, ['prototype']));
        ['定稿甲', '定稿乙', '定稿丙'].forEach(n => add(n, ['snapshot']));
        add('常用无阶段', [], { useCount: 9, used: NOW() });
        add('跑模型', ['explore'], { models: [{ key: 'local:qwen3.5-9b', name: 'Qwen 3.5 9B' }, { key: 'manual:Kling 2.1', name: 'Kling 2.1' }], pref: 'local:qwen3.5-9b' });
        renderAll();
      });
      await p.waitForTimeout(600);
      const firstRows = async (stageId) => { await p.evaluate(id => { sel = id ? [id] : []; renderAll(); }, stageId); await p.bar('/'); return p.rows(); };
      for (const [id, want] of [['g1', '收集'], ['e1', '探索'], ['p1', '原型']]) {
        const r = await firstRows(id);
        check(`a card in ${want} selected: the first 3 prompts are ${want} ones`, r.slice(0, 3).every(n => n.startsWith(want) || n === '跑模型'), JSON.stringify(r));
      }
      check('they sit under the stage’s own name, the rest under 其他提示词', await p.evaluate(() => [...document.querySelectorAll('#menu .mh')].map(h => h.textContent).filter(t => t !== '命令').join('|')) === '制作原型|其他提示词', await p.evaluate(() => [...document.querySelectorAll('#menu .mh')].map(h => h.textContent).filter(t => t !== '命令').join('|')));
      check('after the stage, the most used prompt comes first', (await p.rows())[3] === '常用无阶段', JSON.stringify(await p.rows()));
      await p.evaluate(() => { lineIn.value = ''; closePalette(); sel = []; cam = { x: innerWidth / 2 - (zoneX(3) + 200) * 1, y: 0, s: 1 }; paintCam(); });
      const v = await firstRows(null);
      check('nothing selected: the stage in the middle of the view counts', v.slice(0, 3).every(n => n.startsWith('定稿')), JSON.stringify(v));
      await p.evaluate(() => { cam = { x: innerWidth / 2 - (zoneX(1) + 200), y: 0, s: 1 }; paintCam(); });
      await p.bar('/');
      const m = await p.evaluate(() => { const b = [...document.querySelectorAll('#menu button.pr-row')].find(x => x.querySelector('.cmd').textContent === '跑模型'); const k = b?.querySelector('.pr-model'); return k && { name: k.textContent, state: k.dataset.state, dot: k.querySelector('.pe-dot')?.dataset.state, tip: k.title }; });
      check('a row shows its preferred model and that Sympo can call it now', m && m.name === 'Qwen 3.5 9B' && /ready|current/.test(m.state) && m.dot === 'ready', JSON.stringify(m));
      await p.bar('/探索');
      check('typing still ranks by the words first', (await p.rows())[0].startsWith('探索'));
      await p.evaluate(() => { board.freeform = true; renderAll(); lineIn.value = ''; });
      await p.bar('/');
      check('a board without lanes has no stage: one plain 提示词 heading', await p.evaluate(() => [...document.querySelectorAll('#menu .mh')].map(h => h.textContent).filter(t => /提示词|收集|探索|原型|定稿/.test(t)).join('|')) === '提示词');
      await p.evaluate(() => { closePalette(); usePrompt(promptList().find(x => x.name === '收集甲'), { from: 'line' }); });
      await p.waitForTimeout(300);
      check('using a prompt counts it', await p.evaluate(() => promptList().find(x => x.name === '收集甲').useCount === 1));
      check('nothing broke', !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const theme of ['light', 'dark']) for (const lang of ['en', 'zh']) {
        const zh = lang === 'zh';
        const p = await open(browser, base, { theme, zh, scale: 2, studio: () => ({ status: 'ready', model: 'Qwen3-VL 8B', modelId: 'q8', models: [{ id: 'q8', label: 'Qwen3-VL 8B', active: true, cached: true, vision: true }, { id: 'q4', label: 'Qwen3 4B', cached: true, vision: false }, { id: 'q32', label: 'Qwen3-VL 32B', cached: false, vision: true }] }) });
        await p.evaluate(() => checkStudioHealth({ wake: false, quiet: true })); await p.waitForTimeout(300);
        await p.evaluate(([zh, MIGB]) => {
          const u = createUse(zh ? '数据库迁移' : 'Database migration');
          savePrompt(normPrompt({ name: zh ? '数据库迁移安全审查' : 'Migration safety review', body: zh ? MIGB : 'Review this database migration: flag anything that could lose data, and check transactions, backward compatibility and the rollback plan.', uses: ['use_codeReview', u.id], stages: ['prototype'], models: [{ key: 'manual:GPT-5.5', name: 'GPT-5.5' }, { key: 'local:q8', name: 'Qwen3-VL 8B' }], pref: 'manual:GPT-5.5' }));
          savePrompt(normPrompt({ name: zh ? '代码审查清单' : 'Code review checklist', body: zh ? '逐项检查这次改动：边界情况、错误处理、命名和测试覆盖。' : 'Go through this change: edge cases, error handling, naming and test coverage.', uses: ['use_codeReview'] }));
          savePrompt(normPrompt({ name: zh ? '产品海报' : 'Product poster', body: 'A product poster: matte ceramic lamp on travertine, soft window light, 4:5.', uses: ['use_image'], output: 'image' }));
        }, [zh, MIG.body]);
        await p.bar(zh ? '/代码审查' : '/code review');
        await p.evaluate(() => document.querySelector('#menu button.pr-row')?.setAttribute('aria-selected', 'true'));
        { const r = await p.evaluate(() => { const a = document.getElementById('line').getBoundingClientRect(), b = document.getElementById('menu').getBoundingClientRect(); return { x: Math.min(a.left, b.left) - 40, y: Math.min(a.top, b.top) - 40, r: Math.max(a.right, b.right) + 40, b: Math.max(a.bottom, b.bottom) + 40 }; }); await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-1-slash.png`), clip: { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(1440, r.r) - Math.max(0, r.x), height: Math.min(900, r.b) - Math.max(0, r.y) } }); }
        await p.keyboard.press('Escape'); await p.evaluate(() => closePalette());
        await p.evaluate(() => openPromptEditor(promptList().find(x => x.uses.length === 2))); await p.waitForTimeout(400);
        await p.click('[data-pe="uses"] .pe-in'); await p.waitForTimeout(250);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-2-editor.png`) });
        await p.keyboard.press('Escape'); await p.click('#peForm .pe-name'); await p.waitForTimeout(200);
        await p.evaluate(() => { const d = document.querySelector('.pe-more'); d.open = true; });
        await p.click('[data-pe="models"] .pe-in'); await p.keyboard.type('Qw'); await p.waitForTimeout(200);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-3-applies.png`) });
        await p.keyboard.press('Escape'); await p.click('[data-d="close"]'); await p.waitForTimeout(200);
        await p.evaluate(() => openPromptEditor()); await p.waitForTimeout(400);
        await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-4-new.png`) });
        await p.context().close();
      }
    }
  } catch (e) {
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally {
    await browser.close(); srv.close();
  }
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
