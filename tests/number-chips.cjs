#!/usr/bin/env node
/* Numbered markers in Copilot replies (Mars, 7 Dec: "the 1 2 3 should be a more refined component").
 * Ordered lists, the numbered source list under a cited answer, and the [n] citations in its text all wear one index
 * chip: the A–D ring chip's shape, neutral, 1px ring. A citation links to the source it names and lights that source;
 * a number with no source stays text. Bullets become a small dot on the same column, so text lines up in both lists.
 * The message queue above the composer uses the same chip (and lays out as a column again). Light and dark, en and zh.
 *
 *   node tests/number-chips.cjs              (from the repo root; SHOTS=dir saves screenshots)
 */
const fs = require('fs'), path = require('path');
const pw = require('playwright');
const FILE = 'file://' + path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

const CITED = {
  en: `**What public sources say**
- Grammarly flags issues inline while you type and lets you accept a fix in one click [1].
- Microsoft's guidelines recommend making clear why the system did what it did [2][3].
- A number with no source stays as it is [9], and so does code: \`arr[1]\`.

**Sources**
1. [Grammarly: How suggestions work](https://support.grammarly.com/hc/en-us/articles/suggestions) · support.grammarly.com
2. [Guidelines for Human-AI Interaction](https://www.microsoft.com/en-us/research/project/guidelines-for-human-ai-interaction/) · microsoft.com
3. [People + AI "Guidebook" <b>trust</b>](https://pair.withgoogle.com/chapter/explainability-trust/) · pair.withgoogle.com`,
  zh: `**公开资料怎么说**
- Grammarly 在你输入时就地标出问题，一键即可接受修改 [1]。
- 微软的人机交互指南建议让用户看清系统为什么这样做这样做这样做做 [2, 3]。
- 没有来源的编号保持原样 [9]，代码也是：\`arr[1]\`。

**资料来源**
1. [Grammarly：建议是怎么工作的](https://support.grammarly.com/hc/en-us/articles/suggestions) · support.grammarly.com
2. [人机交互设计指南](https://www.microsoft.com/en-us/research/project/guidelines-for-human-ai-interaction/) · microsoft.com
3. [People + AI "Guidebook" <b>trust</b>](https://pair.withgoogle.com/chapter/explainability-trust/) · pair.withgoogle.com`,
};
const STEPS = {
  en: `Three moves, in order:

1. **Pick one error type** to catch first, wrong facts are the easiest to show on a board like this one.
2. Sketch the moment of interruption on the board, before any styling.

Then, once that holds:

3. Run it past five people who write with AI every day, and watch where they stop.

- A bullet, long enough to wrap onto a second line so the dot and the text edge can be checked.`,
  zh: `按顺序三步：

1. **先选一种错误**来拦截，错误事实最容易在这样的画板上演示出来，也最容易讲清楚。
2. 在画板上先画出被打断的那一刻，先别管样式。

这一步站住之后：

3. 找五个每天用 AI 写东西的人试一试，看他们在哪里停下来。

- 一条要点，写得够长，长到换到第二行，好检查圆点和文字的左边缘是不是对齐。`,
};

async function open(browser, { theme, lang }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch {} }, lang);
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(FILE); await p.waitForTimeout(2200);
  return { ctx, p };
}

(async () => {
  const browser = await pw.chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    for (const lang of ['en', 'zh']) for (const theme of ['light', 'dark']) {
      const tag = `${theme}-${lang}`;
      const { ctx, p } = await open(browser, { theme, lang });
      await p.evaluate(([a, b]) => {
        board.copilot = [{ id: 'n-u1', role: 'user', text: 'Has anyone built this?' }, { id: 'n-a1', role: 'ai', text: a }, { id: 'n-u2', role: 'user', text: 'Next?' }, { id: 'n-a2', role: 'ai', text: b }];
        if (!copilotOpen) openCopilot(true); renderCopilot();
      }, [CITED[lang], STEPS[lang]]);
      await p.waitForTimeout(700);

      /* citations */
      const c = await p.evaluate(() => {
        const b = document.querySelector('[data-cp-msg-id="n-a1"] .cp-bubble');
        const cites = [...b.querySelectorAll('a.cp-cite')];
        const groups = [...b.querySelectorAll('.cp-cites')].map(g => [...g.querySelectorAll('.cp-cite')].map(x => x.textContent).join(','));
        const srcs = [...b.querySelectorAll('ol.cp-srcs>li')].map(li => ({ n: li.dataset.n, marker: getComputedStyle(li, '::before').content, href: li.querySelector('a')?.getAttribute('href') || '', title: li.querySelector('a')?.textContent || '', host: li.querySelector('.cp-src-host')?.textContent || '' }));
        const text = b.textContent, prose = [...b.childNodes].map(n => { const c = n.cloneNode(true); c.querySelectorAll?.('code').forEach(x => x.remove()); return c.textContent; }).join('');
        /* each chip group sits on the same line as the character before it */
        const glued = [...b.querySelectorAll('.cp-cite-k')].map(k => { const r = document.createRange(); r.setStart(k.firstChild, 0); r.setEnd(k.firstChild, 1); const ch = r.getBoundingClientRect(), g = k.querySelector('.cp-cites').getBoundingClientRect(); return Math.abs((ch.top + ch.bottom) / 2 - (g.top + g.bottom) / 2) < 6; });
        /* the chip's middle sits near the middle of the text's x-height to cap height, not hanging below the line */
        const li = cites[0].closest('li'), lr = document.createRange(); lr.selectNodeContents(li); const lines = [...lr.getClientRects()].filter(q => q.width > 2);
        const cr = cites[0].getBoundingClientRect(), line = lines.find(q => cr.top >= q.top - 4 && cr.bottom <= q.bottom + 6) || lines.at(-1);
        return {
          n: cites.length, groups, srcs, glued,
          hrefs: cites.map(x => x.getAttribute('href')), tips: cites.map(x => x.getAttribute('title') || x.getAttribute('data-tip') || ''), labels: cites.map(x => x.getAttribute('aria-label')),
          injected: !!b.querySelector('.cp-srcs b, .cp-cite b'), stray9: /\[9\]/.test(text), code: b.querySelector('code')?.textContent,
          size: [Math.round(cr.width), Math.round(cr.height)], ring: getComputedStyle(cites[0]).boxShadow,
          drop: Math.round((line.bottom - cr.bottom) - (cr.top - line.top)),
          bracketsLeft: /\[[123]\]|\[2, 3\]/.test(prose), chipR: getComputedStyle(document.documentElement).getPropertyValue('--radius-chip').trim(),
        };
      });
      check(`${tag} three citation chips in two groups ([1] and [2][3])`, c.n === 3 && c.groups.join('|') === '1|2,3', `${c.n} chips, groups ${c.groups.join('|')}`);
      check(`${tag} no bracketed source number is left as text`, !c.bracketsLeft, 'a [n] with a source stayed text');
      check(`${tag} each citation links to the source with that number`, c.hrefs[0]?.includes('grammarly') && c.hrefs[1]?.includes('microsoft') && c.hrefs[2]?.includes('pair.withgoogle'), c.hrefs.join(' '));
      check(`${tag} a citation names its source (tooltip and accessible name)`, c.tips[1]?.includes('microsoft.com') && /Guidelines|人机交互/.test(c.tips[1]) && /2/.test(c.labels[1] || ''), `${c.tips[1]} / ${c.labels[1]}`);
      check(`${tag} a number with no source stays text, and code is untouched`, c.stray9 && c.code === 'arr[1]', `[9] kept: ${c.stray9}, code: ${c.code}`);
      check(`${tag} source fields are escaped, nothing injected`, !c.injected && /<b>trust<\/b>/.test(c.srcs[2]?.title || '') && /<b>trust<\/b>/.test(c.tips[2] || ''), `${c.srcs[2]?.title} / ${c.tips[2]}`);
      check(`${tag} the source list wears the same numbered chip`, c.srcs.length === 3 && c.srcs.every((s, i) => s.n === String(i + 1) && s.marker === `"${i + 1}"`), JSON.stringify(c.srcs.map(s => [s.n, s.marker])));
      check(`${tag} each source is a title link with its host under it`, c.srcs.every(s => s.href.startsWith('https://') && s.title && s.host), JSON.stringify(c.srcs.map(s => [s.title, s.host])));
      check(`${tag} citation chips are 16px with a 1px ring`, c.size[1] === 16 && c.size[0] >= 16 && /inset/.test(c.ring) && /0px 0px 0px 1px/.test(c.ring), `${c.size} ${c.ring}`);
      check(`${tag} a citation sits on the line, not hanging below it`, Math.abs(c.drop) <= 6, `bottom gap minus top gap ${c.drop}px`);
      check(`${tag} a citation never starts a line on its own`, c.glued.length >= 2 && c.glued.every(Boolean), JSON.stringify(c.glued));

      /* pointing at a citation lights its source, and lets go */
      await p.locator('[data-cp-msg-id="n-a1"] a.cp-cite').nth(1).hover(); await p.waitForTimeout(250);
      const lit = await p.evaluate(() => [...document.querySelectorAll('[data-cp-msg-id="n-a1"] .cp-srcs>li')].map(li => li.classList.contains('lit')));
      if (SHOTS) await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${tag}-cited-hover.png`) });
      await p.mouse.move(5, 5); await p.waitForTimeout(150);
      const unlit = await p.evaluate(() => document.querySelectorAll('[data-cp-msg-id="n-a1"] .cp-srcs>li.lit').length);
      check(`${tag} pointing at [2] lights source 2 only, and leaving clears it`, lit.join() === 'false,true,false' && unlit === 0, `${lit} / ${unlit} left lit`);

      /* numbered and bulleted lists */
      const l = await p.evaluate(() => {
        const b = document.querySelector('[data-cp-msg-id="n-a2"] .cp-bubble');
        const ols = [...b.querySelectorAll('ol.cp-ol')], items = [...b.querySelectorAll('ol.cp-ol>li')], bullet = b.querySelector('ul>li');
        const firstLine = el => { const r = document.createRange(); r.selectNodeContents(el); const q = [...r.getClientRects()].filter(x => x.width > 2); return q[0]; };
        const textLeft = el => firstLine(el).left;
        const mk = items.map(li => {
          const s = getComputedStyle(li, '::before'), r = li.getBoundingClientRect(), fl = firstLine(li);
          const top = r.top + parseFloat(s.top), h = parseFloat(s.height);
          return { n: li.dataset.n, content: s.content, w: parseFloat(s.width), h, radius: s.borderTopLeftRadius, ring: s.boxShadow, bg: s.backgroundColor, off: Math.round(((top + h / 2) - (fl.top + fl.bottom) / 2) * 10) / 10, gap: Math.round(textLeft(li) - (r.left + parseFloat(s.left) + parseFloat(s.width))), style: getComputedStyle(li).listStyleType };
        });
        const ds = getComputedStyle(bullet, '::before'), br = bullet.getBoundingClientRect(), bf = firstLine(bullet);
        const dotMid = br.top + parseFloat(ds.top) + parseFloat(ds.height) / 2;
        return { chipR: getComputedStyle(document.documentElement).getPropertyValue('--radius-chip').trim(), lists: ols.length, mk, textEdges: [...items.map(textLeft), textLeft(bullet)].map(Math.round), dot: { w: parseFloat(ds.width), off: Math.round((dotMid - (bf.top + bf.bottom) / 2) * 10) / 10, col: Math.round(br.left + parseFloat(ds.left) + parseFloat(ds.width) / 2 - (items[0].getBoundingClientRect().left + 9)) }, markers: getComputedStyle(bullet).listStyleType };
      });
      check(`${tag} a list that resumes after a paragraph keeps its number (3, not 1)`, l.lists === 2 && l.mk.map(m => m.n).join() === '1,2,3' && l.mk.map(m => m.content).join() === '"1","2","3"', `${l.lists} lists, ${l.mk.map(m => m.content).join()}`);
      check(`${tag} numbers are an 18px chip with a 1px ring, no fill, no browser marker`, l.mk.every(m => m.w === 18 && m.h === 18 && m.radius === l.chipR && /0px 0px 0px 1px/.test(m.ring) && /rgba\(0, 0, 0, 0\)|transparent/.test(m.bg) && m.style === 'none'), JSON.stringify(l.mk[0]));
      check(`${tag} each chip is centred on its item's first line`, l.mk.every(m => Math.abs(m.off) <= 1), l.mk.map(m => m.off).join('/'));
      check(`${tag} text starts 8px after the chip`, l.mk.every(m => Math.abs(m.gap - 8) <= 1), l.mk.map(m => m.gap).join('/'));
      check(`${tag} numbered and bulleted text start at the same edge`, new Set(l.textEdges).size === 1, l.textEdges.join('/'));
      check(`${tag} a bullet is a 4px dot on the chip column, centred on the first line`, l.markers === 'none' && l.dot.w === 4 && Math.abs(l.dot.off) <= 1 && Math.abs(l.dot.col) <= 1, JSON.stringify(l.dot));
      if (SHOTS) await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${tag}-copilot.png`) });

      /* the message queue: a column of rows with the same chip */
      const q = await p.evaluate(() => {
        cpQueue = [{ id: 'q1', text: 'Write one risk line for each direction' }, { id: 'q2', text: '再找两个竞品' }]; renderCopilotQueue();
        const host = document.getElementById('cpQueue'), rows = [...host.querySelectorAll('.q-item')], nums = [...host.querySelectorAll('.q-num')];
        const quota = document.getElementById('cpQuota');
        return { display: getComputedStyle(host).display, stacked: rows.length === 2 && rows[1].getBoundingClientRect().top >= rows[0].getBoundingClientRect().bottom, chipR: getComputedStyle(document.documentElement).getPropertyValue('--radius-chip').trim(), nums: nums.map(n => { const s = getComputedStyle(n); return [n.offsetHeight, s.borderTopLeftRadius, /0px 0px 0px 1px/.test(s.boxShadow), n.textContent]; }), quota: quota ? getComputedStyle(quota).display : 'inline-flex' };
      });
      check(`${tag} the message queue is a column of rows again`, q.display === 'grid' && q.stacked, `${q.display}, stacked ${q.stacked}`);
      check(`${tag} queue numbers use the same 18px ring chip`, q.nums.length === 2 && q.nums.every(n => n[0] === 18 && n[1] === q.chipR && n[2]), JSON.stringify(q.nums));
      check(`${tag} the quota meter still lays out inline`, q.quota === 'inline-flex', q.quota);
      if (SHOTS) await p.locator('#cpQueue').screenshot({ path: path.join(SHOTS, `${tag}-queue.png`) });

      check(`${tag} no page errors`, !p.errors.length, p.errors.join(' | '));
      await ctx.close();
    }
    /* the full-breakdown dialog renders the same markers */
    const { ctx, p } = await open(browser, { theme: 'light', lang: 'en' });
    const dlg = await p.evaluate(t => { board.copilot = [{ id: 'n-big', role: 'ai', text: t }]; openCopilotFullMsgModal('n-big'); const d = document.querySelector('dialog[open] .cp-bubble') || document.querySelector('.cp-bubble'); return { cites: d.querySelectorAll('a.cp-cite').length, srcs: d.querySelectorAll('.cp-srcs>li').length }; }, CITED.en);
    check('the full-breakdown dialog shows the same chips', dlg.cites === 3 && dlg.srcs === 3, JSON.stringify(dlg));
    await ctx.close();
  } finally { await browser.close(); }
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
