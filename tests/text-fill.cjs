#!/usr/bin/env node
/* Text fills the line: Copilot replies and card text use the width they have.
 * A global text-wrap-style:pretty (and balance on card titles) made WebKit (the Mac app) even out every paragraph, so
 * each line wrapped well short of the right edge: Copilot replies, direction cards, stickies (Mars, 29 Nov, 6 Dec).
 * Running text and card titles now wrap greedily; dialog headings still balance. For a Copilot reply and for direction
 * cards this checks the computed wrap style, that each block spans its box, that its lines break where greedy wrapping
 * would break them, and that full Chinese lines reach the right edge. Chinese and English, light and dark.
 *
 *   node tests/text-fill.cjs              (from the repo root; SHOTS=dir saves screenshots)
 *   node tests/text-fill.cjs --webkit     (same checks in WebKit, where the bug showed, if it is installed)
 */
const fs = require('fs'), path = require('path');
const pw = require('playwright');
const FILE = 'file://' + path.resolve(__dirname, '..', 'Vellum-Lumen.html');
const SHOTS = process.env.SHOTS || '';
const ENGINE = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

const DIRECTIONS = {
  zh: [['A', '人机协同编辑模式 (Co-editing)', '默认开启‘人类在环’模式，AI 生成草稿，用户必须确认或微调关键事实点才能进入下一阶段。测试点：是否会造成工作流断裂感？'],
    ['B', '可信度可视化与分级修正 (Trust & Fix)', '在结果页面上层叠加置信度热力图或来源标注，允许用户一键标记‘存疑’区域并触发局部重生成。测试点：用户是否会因为过于密集的标注而忽略关键信息？'],
    ['C', '实时阻断式交互 (Real-time Guardrails)', '在生成过程中实时监测并拦截高风险内容，通过视觉阻断（如停止符）或即时修正建议介入，而非生成后的事后补救。测试点：用户是否愿意接受这种‘打断’？']],
  en: [['A', 'Co-editing with a human in the loop', 'AI drafts, and the person must confirm or adjust the key facts before the next stage. Test: does it feel like the workflow keeps breaking?'],
    ['B', 'Show confidence and fix by level (Trust & Fix)', 'Lay a confidence heat map or source marks over the result, and let the person flag a doubtful area to regenerate just that part. Test: do dense marks make people miss what matters?'],
    ['C', 'Real-time guardrails', 'Watch generation as it happens and stop risky content with a visual block or a suggested fix, instead of repairing it afterwards. Test: will people accept the interruption?']],
};

const REPLY = {
  zh: `这个切入点非常敏锐。Dario 指出的“事后干预”空白，恰恰是这个产品作为“事前预防与实时纠偏”工具的核心价值锚点。目前市场缺乏针对 AI 生成错误（幻觉、伦理风险、事实偏差）的即时阻断或修正交互，而你们的产品逻辑正是填补这一缺口。

- **洞察：** 将它定位为“错误拦截层”而非“结果修补层”，能直接回应 CEO 提到的行业痛点，避免陷入通用的 UI 设计内卷。
- **洞察：** 交互重点应放在“用户发现错误后的零摩擦修正”或“生成前的实时提示”，而不是生成失败后的复杂申诉流程。
- **洞察：** 现有的通用 AI UI 往往假设用户能处理所有错误，缺乏针对“不可信内容”的视觉警示机制（如微交互闪烁、置信度色块、熔断按钮）。

我会选 **“构建针对 AI 幻觉与事实错误的实时阻断式交互”** 这个方向。
主要风险是：如何在保证拦截率的同时，不严重损害用户的生成流畅度（Flow），避免工具变成“阻碍者”而非“助手”。`,
  en: `This is a sharp place to start. The gap Dario points at is intervention after the fact, and that is exactly where a tool for prevention and live correction earns its keep. Few products today stop or fix an AI error (a hallucination, an ethical slip, a wrong fact) while it is happening.

- **Insight:** Position it as the layer that catches errors, not the one that patches results, which answers the industry pain the CEO named head on.
- **Insight:** Put the weight on fixing an error with no friction once the person spots it, or a live hint before anything is generated, rather than an appeal flow afterwards.
- **Insight:** Most AI interfaces assume people can handle every error, and have no visual warning for content that should not be trusted yet.

I'd go with **live interruption of hallucinations and factual errors**.
The main risk: keeping the catch rate high without breaking the person's flow, so the tool reads as a helper rather than a blocker.`,
};

async function open(browser, { theme, lang }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route('http://127.0.0.1:59631/**', r => r.abort());
  await ctx.addInitScript(l => { try { localStorage.setItem('vellum-lumen.v1.lang', JSON.stringify(l)); } catch {} }, lang);
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
  await p.goto(FILE); await p.waitForTimeout(2200);
  return { ctx, p };
}

/* per block: where each line ends against the bubble's right edge, which lines may end short, and whether the lines
   match the same block laid out greedily (text-wrap-style:auto set on it for a moment) */
function measure([sel, blockSel]) {
  const bubble = document.querySelector(sel);
  if (!bubble) return null;
  const br = bubble.getBoundingClientRect(), em = parseFloat(getComputedStyle(bubble).fontSize);
  const lineEnds = el => {
    const rg = document.createRange(); rg.selectNodeContents(el);
    const lines = new Map();
    for (const q of rg.getClientRects()) { if (!q.width) continue; const k = Math.round(q.top); lines.set(k, Math.max(lines.get(k) || 0, q.right)); }
    return [...lines.keys()].sort((a, b) => a - b).map(t => ({ top: t, right: lines.get(t) }));
  };
  const blocks = [...bubble.querySelectorAll(blockSel)].map(el => {
    /* the content box it sits in (canvas cards are scaled by the camera, so padding is scaled too) */
    const host = el.matches('h4') ? el : el.parentElement, hr = host.getBoundingClientRect(), k = hr.width / (host.offsetWidth || hr.width);
    const box = { right: hr.right - parseFloat(getComputedStyle(host).paddingRight) * k };
    const cs = getComputedStyle(el), wrap = cs.textWrapStyle || cs.textWrap;
    const ends = lineEnds(el);
    const keep = el.style.textWrapStyle; el.style.textWrapStyle = 'auto';
    const greedy = lineEnds(el); el.style.textWrapStyle = keep;
    const brTops = [...el.querySelectorAll('br')].map(b => { const r = document.createRange(); r.selectNode(b); const q = r.getClientRects()[0]; return q ? Math.round(q.top) : -1; });
    const rect = el.getBoundingClientRect();
    return {
      tag: el.tagName, text: el.textContent.slice(0, 24), wrap, right: Math.round(Math.min(br.right, box.right) - rect.right),
      asGreedy: ends.length === greedy.length && ends.every((l, i) => Math.abs(l.right - greedy[i].right) < 1.5),
      lines: ends.map((l, i) => ({ gap: Math.round(rect.right - l.right), mayEndShort: i === ends.length - 1 || brTops.some(b => Math.abs(b - l.top) < 4) })),
    };
  });
  return { em, width: Math.round(br.width), blocks };
}

(async () => {
  const browser = await pw[ENGINE].launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    for (const lang of ['zh', 'en']) for (const theme of ['light', 'dark']) {
      const tag = `${theme}-${lang}`;
      const { ctx, p } = await open(browser, { theme, lang });
      if (lang === 'zh' && theme === 'light') {
        /* on the sample board, before anything is replaced: every card's title and text fills its line */
        const even = await p.evaluate(() => [...document.querySelectorAll('.card *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim().length > 12)).map(e => ({ k: e.closest('.card').dataset.type || e.closest('.card').className.split(' ')[1], t: e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0], w: getComputedStyle(e).textWrapStyle })).filter(x => /pretty|balance/.test(x.w)).map(x => `${x.k} ${x.t} ${x.w}`));
        check('no card text on the sample board is pretty or balanced (stickies included)', !even.length, [...new Set(even)].join(', '));
      }
      await p.evaluate(t => {
        board.copilot = [{ id: 'w-user', role: 'user', text: 'What do you think? 你怎么想？' }, { id: 'w-ai', role: 'ai', text: t }];
        if (!copilotOpen) openCopilot(true); renderCopilot();
      }, REPLY[lang]);
      await p.waitForTimeout(700);
      const m = await p.evaluate(measure, ['[data-cp-msg-id="w-ai"] .cp-bubble', 'p,li']);
      check(`${tag} the reply renders as paragraphs and a list`, !!m && m.blocks.filter(b => b.tag === 'LI').length === 3 && m.blocks.filter(b => b.tag === 'P').length >= 2, JSON.stringify(m && m.blocks.map(b => b.tag)));
      if (m) {
        const notEven = m.blocks.filter(b => /pretty|balance/.test(b.wrap));
        check(`${tag} reply text wraps greedily (not pretty or balance)`, !notEven.length, notEven.map(b => `${b.tag} ${b.wrap}`).join(', '));
        const narrow = m.blocks.filter(b => b.right > 3);
        check(`${tag} every block spans to the bubble's right edge (no reading measure cut)`, !narrow.length, narrow.map(b => `${b.tag} "${b.text}…" stops ${b.right}px short`).join('; '));
        const uneven = m.blocks.filter(b => !b.asGreedy);
        check(`${tag} lines break where greedy wrapping breaks them`, !uneven.length, uneven.map(b => `${b.tag} "${b.text}…" gaps ${b.lines.map(l => l.gap).join('/')}`).join('; '));
        if (lang === 'zh') {
          /* Chinese can break after any character, so a full line ends within a character or two (a quote travels with its 字) */
          const short = [];
          for (const b of m.blocks) b.lines.forEach((l, i) => { if (!l.mayEndShort && l.gap > m.em * 2.2) short.push(`${b.tag} "${b.text}…" line ${i + 1} ends ${l.gap}px short`); });
          check(`${tag} every full Chinese line reaches the right edge`, !short.length, short.join('; '));
        }
        const multi = m.blocks.filter(b => b.lines.length > 1).length;
        check(`${tag} the reply really wraps (the check above is not vacuous)`, multi >= 3, `${multi} multi-line blocks at ${m.width}px`);
      }
      if (SHOTS) await p.locator('#copilotPanel').screenshot({ path: path.join(SHOTS, `${tag}-copilot-reply.png`) });

      /* direction cards: title and body */
      await p.evaluate(ds => {
        if (copilotOpen) openCopilot(false);
        board.nodes = [{ id: 'w-i', type: 'idea', title: 'Catch AI errors before they land', text: '', x: -520, y: 4000, w: 320, status: 'ink' },
          ...ds.map(([letter, title, text], i) => ({ id: 'w-d' + letter, type: 'direction', idea: 'w-i', letter, title, text, x: 0, y: 3700 + i * 300, status: 'ink' }))];
        board.edges = []; renderAll(); focusNodes(board.nodes.filter(n => n.type === 'direction'), 1);
      }, DIRECTIONS[lang]);
      await p.waitForTimeout(800);
      const cardIssues = { style: [], narrow: [], uneven: [], short: [] }; let cardMulti = 0, seen = 0;
      for (const letter of ['A', 'B', 'C']) {
        const c = await p.evaluate(measure, [`.card[data-id="w-d${letter}"]`, 'h4,p']);
        if (!c) continue; seen++;
        for (const b of c.blocks) {
          if (/pretty|balance/.test(b.wrap)) cardIssues.style.push(`${letter} ${b.tag} ${b.wrap}`);
          if (b.right > 3) cardIssues.narrow.push(`${letter} ${b.tag} stops ${b.right}px short`);
          if (!b.asGreedy) cardIssues.uneven.push(`${letter} ${b.tag} gaps ${b.lines.map(l => l.gap).join('/')}`);
          if (b.lines.length > 1) cardMulti++;
          if (lang === 'zh' && b.tag === 'P') b.lines.forEach((l, i) => { if (!l.mayEndShort && l.gap > c.em * 2.2) cardIssues.short.push(`${letter} ${b.tag} line ${i + 1} ends ${l.gap}px short`); });
        }
      }
      check(`${tag} three direction cards render`, seen === 3, `${seen}`);
      check(`${tag} direction card titles and text wrap greedily (not pretty or balance)`, !cardIssues.style.length, cardIssues.style.join('; '));
      check(`${tag} direction card text spans the card`, !cardIssues.narrow.length, cardIssues.narrow.join('; '));
      check(`${tag} direction card lines break where greedy wrapping breaks them`, !cardIssues.uneven.length, cardIssues.uneven.join('; '));
      if (lang === 'zh') check(`${tag} every full Chinese line on a direction card reaches the right edge`, !cardIssues.short.length, cardIssues.short.join('; '));
      check(`${tag} direction cards really wrap (the checks above are not vacuous)`, cardMulti >= 3, `${cardMulti} multi-line blocks`);
      if (SHOTS) {
        const box = await p.evaluate(() => { const r = ['A', 'C'].map(l => document.querySelector(`.card[data-id="w-d${l}"]`).getBoundingClientRect()); return { x: r[0].left - 24, y: r[0].top - 24, width: r[0].width + 48, height: r[1].bottom - r[0].top + 48 }; });
        await p.screenshot({ path: path.join(SHOTS, `${tag}-direction-cards.png`), clip: box });
      }
      if (lang === 'zh' && theme === 'light') {
        const heading = await p.evaluate(() => { const h = document.createElement('h2'); document.body.append(h); const s = getComputedStyle(h).textWrapStyle; h.remove(); return s; });
        check('headings still balance', heading === 'balance', heading);
      }
      check(`${tag} no page errors`, !p.errors.length, p.errors.join(' | '));
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed (${ENGINE})`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
