/* Sympo website (the name lives in BRAND below): copy (EN / 中文), theme, the live board, the use cases, the crew switch and the waitlist. No dependencies. */
(function () {
  "use strict";

  // ---- Go-live settings -------------------------------------------------------------------
  // Fill these in to make Download real. Until a build is live, everyone joins the waitlist. Sign-ups go to
  // functions/api/waitlist.js on Cloudflare Pages; anywhere that can't take them (a local preview, or Pages with
  // no KV bound yet), Join says sign-ups aren't open and sends nothing. It never claims a sign-up it didn't make.
  var CONFIG = {
    downloads: {
      mac: "",   // e.g. "https://github.com/hlf2010-art/Vellum/releases/latest/download/Vellum-mac.dmg"
      win: ""    // e.g. "https://github.com/hlf2010-art/Vellum/releases/latest/download/Vellum-Setup.exe"
    },
    demo: "/demo/",                                   // The in-browser demo, built from the repo and published inside the site. Until it's set, the Try the demo button stays hidden.
    waitlistEndpoint: "/api/waitlist" // One POST {email, os, use, lang} as JSON; os is "mac" or "win". 404/405/501/503 = not open yet.
  };

  var root = document.documentElement;
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var canHover = window.matchMedia("(hover: hover)").matches;
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; }); }

  // What the crew writes arrives as it's written: word by word (character by character in Chinese),
  // each piece settling in from a soft blur. Layout is fixed from the start, so nothing around it moves.
  // Your own cards never stream: you put them down whole.
  function stream(el, delay, done) {
    if (!el || reduced) { if (done) done(); return 0; }
    // Clause spans (Chinese line breaks) stay in place: words stream in inside each clause.
    var orig = el.innerHTML, text = el.textContent, cls = el.querySelectorAll(".cl");
    var toks = function (s) { var parts = s.match(/[⺀-鿿＀-￯]|[^\s⺀-鿿＀-￯]+\s*|\s+/g) || [s]; return parts.map(function (p) { return '<span class="tok">' + esc(p) + "</span>"; }).join(""); };
    if (el.querySelector(".w")) {
      // Word spans (Chinese words kept whole) stay in place too: their characters stream in inside them.
      Array.prototype.slice.call(el.childNodes).forEach(function (n) {
        if (n.nodeType === 3) { var f = document.createElement("span"); f.innerHTML = toks(n.textContent); while (f.firstChild) el.insertBefore(f.firstChild, n); el.removeChild(n); }
        else n.innerHTML = toks(n.textContent);
      });
    } else Array.prototype.forEach.call(cls.length ? cls : [el], function (box) { box.innerHTML = toks(box.textContent); });
    var all = el.querySelectorAll(".tok"), cjk = /[⺀-鿿]/.test(text), step = cjk ? 34 : 62;
    all.forEach(function (t, i) { setTimeout(function () { t.classList.add("in"); }, (delay || 0) + i * step); });
    var total = (delay || 0) + all.length * step + 260;
    setTimeout(function () { if (el.querySelector(".tok")) el.innerHTML = orig; if (done) done(); }, total);
    return total;
  }

  // An AI crew member signs with its role icon, a person with their initial, so who's who reads at a glance.
  // Crew avatars match the app: the member's icon on its own pale plate, one hue each. People keep a letter.
  var CREWH = { scout: 200, strategist: 305, wright: 100, critic: 262 };
  function crewAv(name, cls) {
    var k = name.toLowerCase();
    return '<b class="' + (cls == null ? "av" : cls) + ' ai" style="--h:' + CREWH[k] + '" title="' + name + '"><svg aria-hidden="true"><use href="#i-' + k + '"/></svg></b>';
  }

  // The product name, in one place: the public name may still change.
  var BRAND = "Sympo";

  // ---- Copy -------------------------------------------------------------------------------
  // Written in each language, not translated. One idea per line; small print only where it prevents a mistake.
  var T = {
    en: {
      "skip": "Skip to content",
      "nav.uses": "Use cases", "nav.why": "Why {brand}",
      "cta.get": "Get {brand}",
      "hero.title": "For the things you haven't figured out yet.", "hero.h1": "For the things you haven't figured out yet.",
      "hero.lede": "A thinking space for complex ideas, uncertain decisions, and everything in between.",
      "board.hint": "Drag any card", "board.replay": "Play again",
      "uses.title": "Sound familiar?",
      "uses.t1": "Finding direction", "uses.q1": "I'm not sure what I want to do next.",
      "uses.t2": "Developing an idea", "uses.q2": "I have an idea, but I don't know if it's worth pursuing.",
      "uses.t3": "Making a decision", "uses.q3": "There are several good options. How do I choose?",
      "uses.t4": "Rethinking a problem", "uses.q4": "Something isn't working, and I'm not sure why.",
      "why.t1": "A chat remembers what you said.", "why.t2": "{brand} knows why you decided, and whether it still holds.",
      "why.lede": "Hard questions take more than one sitting. Each one adds a layer. None gets wiped.",
      "why.l1": "Monday", "why.l2": "Wednesday", "why.l3": "Friday",
      "why.h1": "A chat, even with memory", "why.h2": "{brand}",
      "why.a1": "The reason you chose is 200 messages up", "why.b1": "Every decision keeps why you made it",
      "why.a2": "Last month's estimate never meets this month's bill", "why.b2": "New information finds the decisions it affects",
      "why.a3": "It answers whatever you ask", "why.b3": "It speaks up when something doesn't add up",
      "why.a4": "Options you dropped scroll away", "why.b4": "Options you set aside keep their reason",
      "crew.title": "It speaks up when it matters. The rest of the time, you think.",
      "crew.agency": "It can challenge your decision. Only you can make it.",
      "mode.focus": "Focus", "mode.listen": "Quiet", "mode.team": "Teamwork",
      "mode.focusd": "Nothing interrupts you. What it notices waits until you're back.",
      "sc.wait": "waiting", "sc.backK": "While you focused", "sc.backT": "3 notes waiting",
      "sc.srcK": "Feedback · 8 of 12 beta users", "sc.srcB": "“Let me try it on real meetings first.”",
      "sc.note": "Skip the free plan. Charge $12 from day one.",
      "sc.critic": "Most beta users want to try it on real meetings before paying. Paid-only loses them at the door. Give a few meetings free?", "sc.draftK": "Page · draft", "sc.draftT": "Pricing page, two plans", "sc.keep": "Keep", "sc.discard": "Discard",
      "mode.listend": "It speaks up only when something doesn't add up, with the evidence and a fix.",
      "mode.teamd": "It drafts alongside you. You keep what's good.",
      "modes.label": "How much AI joins in",
      "get.title": "Bring something you haven't figured out.",
      "get.l1": "Early builds for Mac and Windows are on the way.", "get.l2": "We'll email you the day yours is ready.",
      "get.os": "Preferred system", "get.mac": "macOS", "get.win": "Windows", "get.use": "What are you trying to figure out?", "get.email": "Email",
      "get.useph": "How to price it, what to build next…", "get.step": "Request early access", "get.close": "Close", "get.join": "Join",
      "get.still": "Still needed: {list}.", "get.n.email": "email", "get.n.os": "system", "get.n.use": "your question", "get.and": " and ",
      "get.privacy": "We only use this to tell you when your build is ready, and to learn what people bring. It isn't shared or sold.",
      "get.needos": "Pick a system first.", "get.needemail": "Where should we write to?", "get.needuse": "A few words on what you're figuring out.",
      "cta.waitlist": "Join the waitlist", "cta.demo": "Try the demo", "get.dlfor": "Download for {os}",
      "get.thanks": "You're on the list.", "get.thanksos": "You're on the list for {os}.",
      "get.thanksd": "We'll email {email} the day it's ready.",
      "get.closed": "Sign-ups open soon. Nothing was sent.",
      "get.bademail": "That doesn't look like an email address.",
      "get.fail": "That didn't go through. Try again in a moment.",
      "board.label": "A made-up example on a {brand} board: a small team deciding how to charge for their new meeting-notes app",
      "lang.label": "Language", "theme.switch": "Switch theme", "steps.label": "When it happened",
      "title": "{brand}: for the things you haven't figured out yet"
    },
    zh: {
      "skip": "跳到正文",
      "nav.uses": "使用场景", "nav.why": "为什么选 {brand}",
      "cta.get": "抢先体验",
      "hero.title": "为那些你还没有想清楚的事情，提供一个可以持续思考的空间。",
      "hero.h1": "为那些\u200b你还没有\u200b想清楚的事情",
      "hero.lede": "提供一个可以持续思考的空间。",
      "board.hint": "试试拖动卡片", "board.replay": "重播",
      "uses.title": "是不是很熟悉？",
      "uses.t1": "找方向", "uses.q1": "接下来到底想做什么，我还没想好。",
      "uses.t2": "打磨一个想法", "uses.q2": "有个想法，但不知道值不值得做。",
      "uses.t3": "做决定", "uses.q3": "几个选项都不错，该怎么选？",
      "uses.t4": "重新想一个问题", "uses.q4": "有些事不太对劲，又说不清哪里不对。",
      "why.t1": "聊天记得你说过什么。", "why.t2": "{brand} 记得\u200b你为什么这样决定，\u200b也知道\u200b这个理由\u200b还成不成立。",
      "why.lede": "难的问题，一次想不完。每想一次，就多一层。哪一层都不会被擦掉。",
      "why.l1": "周一", "why.l2": "周三", "why.l3": "周五",
      "why.h1": "聊天，哪怕有记忆", "why.h2": "{brand}",
      "why.a1": "当初为什么这么选，在两百条消息之前", "why.b1": "每个决定，都记着当时为什么",
      "why.a2": "上个月的估算，碰不到这个月的账单", "why.b2": "新信息会找到它影响的决定",
      "why.a3": "你问什么，它答什么", "why.b3": "发现说不通的地方，才开口",
      "why.a4": "没选的方案，随着对话滑走", "why.b4": "没选的方案，理由也留着",
      "crew.title": "该开口时开口，​其余时间，留给你想。",
      "crew.agency": "它可以质疑你的决定，但决定只能由你来做。",
      "mode.focus": "专注模式", "mode.listen": "安静模式", "mode.team": "协作模式",
      "mode.focusd": "绝不打扰。有发现先记下，等你回来再说。",
      "sc.wait": "条待看", "sc.backK": "专注期间", "sc.backT": "记下了 3 条",
      "sc.srcK": "用户反馈 · 12 位内测用户中的 8 位", "sc.srcB": "“先让我拿真会议试试。”",
      "sc.note": "不做免费版，第一天就收 ¥68。",
      "sc.critic": "多数内测用户想先拿真会议试过再付钱。只收费，人在门口就走了。先送几场免费会议？", "sc.draftK": "页面 · 草稿", "sc.draftT": "定价页，两个套餐", "sc.keep": "保留", "sc.discard": "丢弃",
      "mode.listend": "平时不出声，发现说不通才开口，带着依据和改法。",
      "mode.teamd": "和你一起起草，好的留下就行。",
      "modes.label": "AI 的参与程度",
      "get.title": "带上一件\u200b你还没想\u200b清楚的事。",
      "get.l1": "Mac 和 Windows 内测版即将推出。", "get.l2": "留下邮箱，上线第一时间通知你。",
      "get.os": "常用系统", "get.mac": "macOS", "get.win": "Windows", "get.use": "你最近在想的是什么事？", "get.email": "邮箱",
      "get.useph": "比如：新产品怎么收费、下一步做什么……", "get.step": "申请内测资格", "get.close": "关闭", "get.join": "提交",
      "get.still": "还差{list}。", "get.n.email": "邮箱", "get.n.os": "系统", "get.n.use": "你在想的事", "get.and": "和",
      "get.privacy": "这些信息只用来通知你内测版何时可用，也帮我们了解大家在想什么。不会分享或出售。",
      "get.needos": "请先选择系统。", "get.needemail": "请填写邮箱。", "get.needuse": "简单说说你在想的事。",
      "cta.waitlist": "加入内测", "cta.demo": "在线体验", "get.dlfor": "下载 {os} 版",
      "get.thanks": "你已加入内测名单。", "get.thanksos": "你已加入 {os} 版内测名单。",
      "get.thanksd": "上线后，我们会第一时间发邮件到 {email}。",
      "get.closed": "报名通道即将开放，本次信息未提交。",
      "get.bademail": "邮箱格式好像不对。",
      "get.fail": "提交失败，请稍后再试。",
      "board.label": "{brand} 白板上的虚构例子：一个小团队在想，新做的会议笔记应用该怎么收费",
      "lang.label": "语言 Language", "theme.switch": "切换深色或浅色外观", "steps.label": "时间",
      "title": "{brand}：为那些你还没有想清楚的事情"
    }
  };

  // The hero board: a small team prices its new product, a meeting-notes app. One question, three ways to charge,
  // evidence that meets each one, a decision with its reasons and its reopen sign, and five weeks later the first
  // bill. Week 6 is the point: the bill only counters the estimate, yet it reaches the decision built on that
  // estimate (the app's Decision Echo and board check on a "Reopen if" sign), which a chat can't do.
  // Each row reads across: an option, then what met it. The bill lands at the end of the chosen option's row.
  // The figures add up: 5 meetings x 30 min x $0.002 = $0.30; 5 x 72 x $0.002 = $0.72; 1,840 x $0.72 = $1,325.
  // It is a made-up example, and the board says so; every move on it is one the app makes today.
  var BOARD = {
    en: {
      days: ["Mon", "Tue", "Wed", "Fri", "Week 6"],
      steps: ["Question", "Directions", "Evidence", "Decision", "The bill"],
      gap: "5 weeks",
      captions: [
        "It starts as a question you can’t answer yet.",
        "Three ways to charge. Each says what it gains, what it risks, and what has to be true.",
        "Evidence meets each option. The Critic pushes back, with numbers and a fix. The choice is still yours.",
        "You choose freemium. Why, and when to rethink it, stay with the decision.",
        "Week 6. The bill finds the decision that rests on the old estimate. In a chat, it would just be the next message."
      ],
      reopened: "Reopened. Six weeks of thinking, all still here.",
      held: "Still holds. Your reason now sits next to the bill.",
      story: "A made-up example. Every move on this board is one the app makes today.",
      cards: {
        q: { k: "Your words", b: "How should we charge for the notes app? Free gets people in, but every meeting we transcribe costs us money.", by: "You" },
        oA: { k: "Direction", t: "Free", b: "No plans, no limits.", rows: ["+ Fastest signups", "– Nothing coming in", "If funding covers a year of costs"], by: "You" },
        oB: { k: "Direction", t: "Paid", b: "$12 a month after a 14-day trial.", rows: ["+ Revenue from day one", "– Fewer people try it", "If people pay before trying it"], by: "You" },
        oC: { k: "Direction", t: "Freemium", b: "5 meetings a month free, then $12.", rows: ["+ People try it, some pay", "– Free users still cost money", "If a free user costs under $0.50 a month"], by: "You" },
        cr: { k: "Critic", b: "A has no income and a bill that grows with every user: at $0.30 each, 5,000 free users cost $1,500 a month. Fix: cap signups until you see who’d pay.", src: "cost.py" },
        iv: { k: "Feedback", b: "8 of 12 beta users want to try it on real meetings first.", by: "You" },
        es: { k: "cost.py", b: "A free user should cost about $0.30 a month.", by: "You" },
        bill: { k: "Email · new", b: "$720 for 1,000 free users: $0.72 each. People record the long meetings.", by: "You" },
        rec: { k: "Decision", t: "Freemium: 5 free meetings a month, then $12.", by: "You", rests: "Rests on", aside: "Set aside", sign: "Reopen if", fresh: "New since you decided",
               ev: ["$0.30 per free user", "“Try it on real meetings first”"], A: "Free", B: "Paid", signv: "A free user costs over $0.50 a month", newv: "$0.72 per free user" }
      },
      // Evidence arrives the way it does at work: a screenshot of the feedback inbox, the code the estimate lives in,
      // the invoice email. Each is an image card on the board, the same as pasting a screenshot into the app.
      shots: {
        iv: { app: "Feedback", tab: "Beta · pricing", rows: [["DK", "Let me try it on real meetings first.", "Try first"], ["OM", "I’d pay once it gets a real 1-hour call right.", "Try first"], ["WL", "Show me a transcript of my own meeting.", "Try first"]], foot: "12 replies · 8 tagged Try first" },
        es: { file: "cost.py", lines: ["# a free user, per month", "MEETINGS = 5", "MINUTES = [[30]]  # guess", "PER_MIN = 0.002  # speech API", "COST = MEETINGS * MINUTES * PER_MIN", "# = $0.30"] },
        bill: { from: "Speech API", subj: "Your November invoice", date: "Dec 1", rows: [["Free plan", "1,000 users"], ["Minutes", "360,000"], ["Amount due", "[[$720.00]]"]] }
      },
      adopt: "Adopt", adoptedStamp: "Adopted", trip: "Hit a reopen condition",
      asideA: "<strong>Set aside.</strong> No income, and the bill grows with every user.",
      asideB: "<strong>Set aside.</strong> 8 of 12 beta users want to try it before paying.",
      back: "Back in play",
      reopen: "Reopen", holds: "Still holds",
      heldNote: "Still holds. Fix: cap free meetings at 45 minutes.",
      reopenedNote: "Reopened. Free and Paid are back in play.",
      supports: "supports", counters: "counters", refines: "refines"
    },
    zh: {
      days: ["周一", "周二", "周三", "周五", "第 6 周"],
      steps: ["问题", "方向", "证据", "决定", "账单"],
      gap: "5 周",
      captions: [
        "一开始，只是一个还答不上来的问题。",
        "三种收费方式，各自写清：图什么、怕什么、要什么前提。",
        "证据逐一对上。Critic 带着数字和改法提出反对。选哪个，还是你说了算。",
        "你选了免费增值。为什么选、什么时候该重想，都跟着这个决定。",
        "第 6 周。账单顺着估算，找到了建立在它上面的决定。换作聊天，它只是下一条消息。"
      ],
      reopened: "已重新打开。六周的思路，一条没丢。",
      held: "仍然成立。你的理由和账单放在了一起。",
      story: "虚构的例子。白板上的每一步，App 现在都做得到。",
      cards: {
        q: { k: "你的原话", b: "会议笔记应用该怎么收费？免费能拉来人，可每转写一场会议，我们都要花钱。", by: "你" },
        oA: { k: "方向", t: "免费", b: "不设套餐，不限场次。", rows: ["+ 注册最快", "– 没有收入", "前提：资金够撑一年成本"], by: "你" },
        oB: { k: "方向", t: "付费", b: "试用 14 天，之后每月 ¥68。", rows: ["+ 第一天就有收入", "– 愿意试的人少", "前提：用户肯先付钱再试"], by: "你" },
        oC: { k: "方向", t: "免费增值", b: "每月 5 场会议免费，超出每月 ¥68。", rows: ["+ 先用起来，一部分会付费", "– 免费用户也要花钱", "前提：每个免费用户每月成本低于 ¥3.5"], by: "你" },
        cr: { k: "Critic", b: "A 没有收入，账单还跟着人数涨：每人 ¥2.1，5,000 个免费用户每月就是 ¥1 万多。改法：先限量开放，看清谁愿意付钱。", src: "cost.py" },
        iv: { k: "用户反馈", b: "12 位内测用户里，8 位想先拿真会议试试。", by: "你" },
        es: { k: "cost.py", b: "每个免费用户每月大约 ¥2.1。", by: "你" },
        bill: { k: "邮件 · 新", b: "1,000 个免费用户花了 ¥5,040，每人 ¥5.0。大家只录长会。", by: "你" },
        rec: { k: "决定", t: "免费增值：每月 5 场免费，超出每月 ¥68。", by: "你", rests: "依据", aside: "搁置的", sign: "重开条件", fresh: "决定之后新增",
               ev: ["每个免费用户 ¥2.1", "“先让我拿真会议试试”"], A: "免费", B: "付费", signv: "每个免费用户每月成本超过 ¥3.5", newv: "每个免费用户 ¥5.0" }
      },
      shots: {
        iv: { app: "用户反馈", tab: "内测 · 定价", rows: [["王", "先让我拿真会议试试。", "想先试"], ["李", "能把一小时的真会议转对，我再付钱。", "想先试"], ["陈", "先给我看看我自己会议的转写。", "想先试"]], foot: "12 条回复 · 8 条标了「想先试」" },
        es: { file: "cost.py", lines: ["# 每个免费用户每月的成本", "MEETINGS = 5", "MINUTES = [[30]]  # 猜的", "PER_MIN = 0.014  # 语音接口", "COST = MEETINGS * MINUTES * PER_MIN", "# = ¥2.1"] },
        bill: { from: "语音接口", subj: "11 月账单", date: "12月1日", rows: [["免费套餐", "1,000 人"], ["分钟数", "360,000"], ["应付金额", "[[¥5,040.00]]"]] }
      },
      adopt: "采纳", adoptedStamp: "已采纳", trip: "碰到重开条件",
      asideA: "<strong>已搁置。</strong>没有收入，账单还随人数涨。",
      asideB: "<strong>已搁置。</strong>12 位内测用户里有 8 位想先试再付钱。",
      back: "回到候选",
      reopen: "重新打开", holds: "仍然成立",
      heldNote: "仍然成立。改进：免费会议限 45 分钟。",
      reopenedNote: "已重新打开。免费和付费都回到了候选。",
      supports: "支持", counters: "反对", refines: "细化"
    }
  };

  var lang = root.lang === "zh-CN" ? "zh" : "en";
  // A language may leave a slot empty on purpose ("" is a value, not a gap), so only a missing key falls back to English.
  function has(key) { return !!T[lang] && Object.prototype.hasOwnProperty.call(T[lang], key); }
  function t(key) { var v = has(key) ? T[lang][key] : T.en[key]; return (v == null ? "" : String(v)).replace(/\{brand\}/g, BRAND); }
  // Chinese may break between any two characters, which in a short line can split a word (剪/辑师).
  // With clauses on, each clause stays whole and lines break between clauses; a clause too long for the line still wraps.
  var ZHW = new RegExp("(一键成片|同一个人|最花时间|要保留吗|剪辑师|好镜头|一个个|找回来|被剪掉|剪得慢|挑高光|能留下|说的是|剪掉的|时间|剪辑|太费|那就|访谈|不是|只会|剪掉|更多|先让|自己|差评|其实|发的|如果|成立|粗剪|方案|原型|好了|没有|任何|证据|说明|想要)", "g");
  // Chinese words stay whole at a line break (目的 never splits into 目 / 的), while lines still fill: each word of two
  // or more characters becomes an unbreakable span. The browser's dictionary finds the words; ZHW is the fallback.
  var zhSeg = window.Intl && Intl.Segmenter ? new Intl.Segmenter("zh", { granularity: "word" }) : null;
  function zhWords(root) {
    if (lang !== "zh" || !root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [], n;
    while ((n = w.nextNode())) if (/[\u4e00-\u9fff]{2}/.test(n.nodeValue) && !n.parentNode.closest(".w, .tok, svg")) nodes.push(n);
    nodes.forEach(function (node) {
      var html;
      if (zhSeg) {
        var segs = Array.from(zhSeg.segment(node.nodeValue)).map(function (g) { return { s: g.segment, w: g.isWordLike && /[\u4e00-\u9fff]/.test(g.segment) }; });
        // The paragraph's last word holds on to the one before it (and its full stop), so a line never ends a
        // paragraph with one lonely character (两天 / 天).
        var blk = node.parentNode.closest("p, div, dd, li, td, h3") || root, tail = true, m = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT), x, seen = false;
        while ((x = m.nextNode())) { if (x === node) seen = true; else if (seen && /[\u4e00-\u9fff]/.test(x.nodeValue)) tail = false; }
        var last = -1; segs.forEach(function (g, i) { if (g.w) last = i; });
        if (tail && last > 0 && segs[last].s.length < 2) {
          var from = last - 1; while (from > 0 && !segs[from].w) from--;
          if (segs[from].w) { var glued = segs.slice(from).map(function (g) { return g.s; }).join(""); segs = segs.slice(0, from).concat([{ s: glued, w: true, glue: true }]); }
        }
        html = segs.map(function (g) { return g.w && (g.glue || /[\u4e00-\u9fff]{2}/.test(g.s)) ? '<span class="w">' + esc(g.s) + "</span>" : esc(g.s); }).join("");
      } else html = esc(node.nodeValue).replace(ZHW, '<span class="w">$1</span>');
      var f = document.createElement("span"); f.innerHTML = html;
      while (f.firstChild) node.parentNode.insertBefore(f.firstChild, node);
      node.parentNode.removeChild(node);
    });
  }
  // A heading too long for its line breaks wherever it must (keep-all + overflow-wrap: anywhere), which in Chinese could
  // start a line with ，or 。 (seen at 320 px: "，也知道这个理由"). Closing punctuation holds on to the character before it.
  var CLOSE = /^[，。、？！：；」』）》]+/;
  function holdPunct(el) {
    if (lang !== "zh" || !el) return;
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [], n;
    while ((n = w.nextNode())) if (!n.parentNode.closest(".tok")) nodes.push(n);
    nodes.forEach(function (node) {
      var m = node.nodeValue.match(CLOSE), prev = node.previousSibling;
      if (m && prev && prev.nodeType === 1 && prev.classList.contains("w")) { prev.textContent += m[0]; node.nodeValue = node.nodeValue.slice(m[0].length); }
      if (node.parentNode.closest(".w") || !/[\u4e00-\u9fff][，。、？！：；」』）》]/.test(node.nodeValue)) return;
      var f = document.createElement("span");
      f.innerHTML = esc(node.nodeValue).replace(/([\u4e00-\u9fff][，。、？！：；」』）》]+)/g, '<span class="w">$1</span>');
      while (f.firstChild) node.parentNode.insertBefore(f.firstChild, node);
      node.parentNode.removeChild(node);
    });
  }
  function setCopy(el, v, clauses) {
    // "w": Chinese breaks only between words (see zhWords), so lines still fill the card.
    if (lang === "zh" && clauses === "w") { el.textContent = v; zhWords(el); return; }
    if (clauses === "w") { el.textContent = v; return; }
    if (lang === "zh" && clauses) el.innerHTML = v.replace(/([，；：])/g, "$1\u0001").split("\u0001").map(function (c) { return '<span class="cl">' + esc(c) + "</span>"; }).join("");
    else el.textContent = v;
  }
  // Shrink a wrapped block to its longest line, so a balanced paragraph leaves no empty strip on the right.
  // Works inside scaled boards: line boxes and the element are measured in the same (scaled) space.
  function snug(el) {
    el.style.width = "";
    var box = el.getBoundingClientRect();
    if (!box.width) return;
    var r = document.createRange(); r.selectNodeContents(el);
    var right = 0, rects = r.getClientRects();
    for (var i = 0; i < rects.length; i++) right = Math.max(right, rects[i].right - box.left);
    if (right > 0 && right < box.width - 1) el.style.width = Math.ceil(right * el.offsetWidth / box.width + 1) + "px";
  }

  function applyCopy(first) {
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var k = el.getAttribute("data-i18n"), v = t(k);
      if (!v && !has(k)) return;
      setCopy(el, v, el.hasAttribute("data-words") ? "w" : el.hasAttribute("data-clauses"));
      // Button labels stay in one piece so flex gap only separates icons.
      if (!/^H[12]$/.test(el.tagName) && !el.closest(".btn")) zhWords(el);
      if (el.closest("h1, h2")) holdPunct(el);
    });
    $("langSel").value = lang;
    document.title = t("title");
    $("langSel").setAttribute("aria-label", t("lang.label"));
    $("themeBtn").setAttribute("aria-label", t("theme.switch"));
    $("modes").setAttribute("aria-label", t("modes.label"));
    board.relabel();
    if (scene) scene.relabel();
    $("hero-title").setAttribute("aria-label", t("hero.title"));
    renderMode(false);
    $("useText").setAttribute("placeholder", t("get.useph"));
    renderPicks();
  }

  // ---- Theme and language ------------------------------------------------------------------
  function effectiveTheme() {
    return root.getAttribute("data-theme") || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  }
  $("themeBtn").addEventListener("click", function () {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    store.set("vellum-site-theme", next);
  });
  // Language lives at the foot of the page, like most sites: the browser's language picks it first.
  $("langSel").addEventListener("change", function () {
    lang = this.value === "zh" ? "zh" : "en";
    root.lang = lang === "zh" ? "zh-CN" : "en";
    store.set("vellum-site-lang", lang);
    applyCopy();
  });

  // While the page scrolls, things slide under a resting pointer. Anything that reacts to hover in script asks
  // this first, so a pointer that never moved can't focus, trace or dim a card. CSS hover lifts pause too.
  var lastScrollAt = 0, scrollT = 0;
  function scrollingNow() { return performance.now() - lastScrollAt < 450; }
  window.addEventListener("scroll", function () {
    lastScrollAt = performance.now();
    root.classList.add("scrolling");
    clearTimeout(scrollT); scrollT = setTimeout(function () { root.classList.remove("scrolling"); }, 200);
  }, { passive: true });

  // Hairline under the header once the page moves.
  var head = document.querySelector(".site-head");
  function onScroll() { head.classList.toggle("scrolled", window.scrollY > 4); }
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();

  // ---- The live board ---------------------------------------------------------------------
  // Time is the control, as in the app's time view: a dated track under the board. Drag it, tap a day, or (on a
  // screen tall enough to pin the board) scroll, and the board stands as it did then. Going forward plays the
  // moment; going back just shows the board as it was. Nothing on the board is ever rewritten: the bill is its
  // own card, the estimate keeps its numbers, and the decision keeps why it was made.
  var board = (function () {
    var el = $("board"), stage = $("stage"), svg = $("lines"), tl = $("tl"), caption = $("caption"), replayBtn = $("replay"), hint = $("boardHint");

    // Card positions in board units: [x, y, width]. Wide reads in rows: the question, then each option with what met
    // it, then (top right) the decision record; the bill lands at the end of the chosen option's row.
    var LAYOUT = {
      wide: { w: 1180, h: 770, loop: 15, max: 1.15, pos: {
        q: [16, 286, 200],
        oA: [256, 22, 254], oB: [256, 270, 254], oC: [256, 518, 254],
        cr: [600, 28, 238], iv: [600, 290, 238], es: [600, 518, 238],
        rec: [926, 22, 238], bill: [926, 518, 238]
      } },
      mid: { w: 760, h: 1352, loop: 13, max: 1.1, pos: {
        q: [24, 18, 420],
        oA: [24, 160, 344], cr: [400, 166, 336],
        oB: [24, 412, 344], iv: [400, 404, 336],
        oC: [24, 684, 344], es: [400, 684, 336],
        rec: [24, 930, 344], bill: [400, 930, 336]
      } },
      narrow: { w: 380, h: 1520, loop: 9, max: 1.12, pos: {
        q: [12, 12, 356],
        oA: [12, 150, 184], cr: [208, 156, 160],
        oB: [12, 434, 184], iv: [208, 440, 160],
        oC: [12, 722, 184], es: [208, 722, 160],
        rec: [12, 990, 184], bill: [208, 990, 160]
      } }
    };
    var RELS = [
      { a: "q", b: "oA", type: "related", at: 1 },
      { a: "q", b: "oB", type: "related", at: 1 },
      { a: "q", b: "oC", type: "related", at: 1 },
      { a: "cr", b: "oA", type: "counters", at: 2, tag: true },
      { a: "iv", b: "oB", type: "counters", at: 2, tag: true },
      { a: "es", b: "oC", type: "supports", at: 2, tag: true },
      { a: "bill", b: "es", type: "counters", at: 4, tag: true, drawn: true }
    ];
    var SHOW = { q: 0, oA: 1, oB: 1, oC: 1, cr: 2, iv: 2, es: 2, rec: 3, bill: 4 };
    var LAST = 4;
    // Spotlight: each moment lights only what it is about. What those cards touch stays half lit, so you still
    // see where they sit; everything else steps back but stays readable. Pointing at a card overrides it.
    var LIT = { 0: ["q"], 1: ["oA", "oB", "oC"], 2: ["cr", "iv", "es"], 3: ["oC", "rec"], 4: ["bill", "es", "oC", "rec"] };
    var litSet = {}, spotOne = null, spotT = 0;
    function spotlight(id, settleAfter) {
      spotOne = id; light();
      clearTimeout(spotT);
      if (settleAfter) spotT = setTimeout(function () { spotOne = null; light(); }, settleAfter);
    }
    function light() {
      var lit = {}, ctx = {};
      (LIT[step] || []).forEach(function (id) { lit[id] = 1; });
      if (step === 4 && resolved === "reopen") { lit.oA = 1; lit.oB = 1; }
      if (spotOne && lit[spotOne]) Object.keys(lit).forEach(function (k) { if (k !== spotOne) { delete lit[k]; ctx[k] = 1; } });
      RELS.forEach(function (r) { if (lit[r.a]) ctx[r.b] = 1; if (lit[r.b]) ctx[r.a] = 1; });
      litSet = lit;
      el.classList.toggle("b-back", !lit.oC);           // the marker loop belongs to the chosen card: it steps back with it
      Object.keys(cards).forEach(function (id) {
        cards[id].classList.toggle("lit", !!lit[id]);
        cards[id].classList.toggle("ctx", !lit[id] && !!ctx[id]);
      });
      svg.querySelectorAll("path[data-a]").forEach(function (p) { p.classList.toggle("lit", !!(lit[p.dataset.a] || lit[p.dataset.b])); });
      stage.querySelectorAll(".rel-tag[data-a]").forEach(function (g) { g.classList.toggle("lit", !!(lit[g.dataset.a] || lit[g.dataset.b])); });
      el.classList.add("spotlit");
    }
    var KI = { q: "sticky", oA: "fork", oB: "fork", oC: "fork", cr: "critic", iv: "msg", es: "code", rec: "decide", bill: "mail" };
    var LETTER = { oA: "A", oB: "B", oC: "C", rec: "C" };
    var mode = null, scale = 1, step = -1, timer = null, playing = false, played = false, resolved = null, dragged = false;
    var cards = {}, moved = {}, paths = {}, loop = null, later = [];
    // Choreography: cards the director is still holding back, and what has happened in this moment so far.
    var held = {}, holdDecide = false, holdAdopt = false, holdLink = false, holdEcho = false, holdSign = false, shownAt = {}, cursors = {};
    var track = $("track"), pinned = false, stepPx = 400, pinTop = 80, decidedAt = 0;

    function L() { return BOARD[lang]; }
    function soon(fn, ms) { later.push(setTimeout(fn, ms)); }
    function clearLater() { later.forEach(clearTimeout); later = []; }

    // The screenshots. They are pictures, so they keep their own colours in dark mode, like any pasted image.
    function mk(v) { return esc(v).replace(/\[\[(.+?)\]\]/g, "<mark>$1</mark>"); }
    function shot(id, d) {
      if (id === "iv") return '<div class="shot inbox"><div class="ib-bar"><b>' + esc(d.app) + '</b><span class="ib-tab">' + esc(d.tab) + "</span></div><ul>" +
        d.rows.map(function (r) { return '<li><i class="sav">' + esc(r[0]) + '</i><span class="tx">' + esc(r[1]) + '</span><span class="tag">' + esc(r[2]) + "</span></li>"; }).join("") +
        '</ul><div class="ib-foot">' + esc(d.foot) + "</div></div>";
      if (id === "es") return '<div class="shot code"><div class="code-bar"><i></i><i></i><i></i><span>' + esc(d.file) + "</span></div><ol>" +
        d.lines.map(function (l) {
          var hash = l.indexOf("#"), code = hash < 0 ? l : l.slice(0, hash), note = hash < 0 ? "" : l.slice(hash);
          code = mk(code).replace(/\b(\d[\d.]*)\b(?![^<]*>)/g, '<span class="nu">$1</span>').replace(/\b([A-Z_]{3,})\b/g, '<span class="id">$1</span>');
          return "<li" + (l.indexOf("[[") > -1 ? ' class="hit"' : "") + ">" + code + (note ? '<span class="cm">' + esc(note) + "</span>" : "") + "</li>";
        }).join("") + "</ol></div>";
      return '<div class="shot mail"><div class="mail-h"><i class="sav">' + esc(d.from.charAt(0)) + '</i><div class="who"><b>' + esc(d.from) + "</b><span>" + esc(d.subj) + '</span></div><span class="dt">' + esc(d.date) + '</span></div><table>' +
        d.rows.map(function (r) { return "<tr" + (r[1].indexOf("[[") > -1 ? ' class="hit"' : "") + "><td>" + esc(r[0]) + "</td><td>" + mk(r[1]) + "</td></tr>"; }).join("") + "</table></div>";
    }

    function build() {
      Object.keys(SHOW).forEach(function (id) {
        var c = document.createElement("div"), opt = id[0] === "o", pic = id === "iv" || id === "es" || id === "bill";
        c.className = "vc bcard";
        if (opt || id === "rec") c.classList.add("ink");
        if (opt) c.classList.add("opt");
        if (id === "rec") c.classList.add("dec");
        if (id === "q") c.classList.add("sticky");
        if (id === "cr") c.classList.add("crew-note");
        if (pic) c.classList.add("has-media");
        c.dataset.id = id;
        var head = '<div class="k"><svg class="ki" aria-hidden="true"><use href="#i-' + KI[id] + '"/></svg><span class="kk"></span>' +
          (id === "cr" ? '<span class="by">' + crewAv("Critic", "") + "</span>" : (id === "oC" ? '<span class="stamp" aria-hidden="true"></span>' : "") + '<span class="by"></span>') + "</div>";
        var body =
          pic ? '<div class="b"></div>' :
          id === "cr" ? '<div class="b"></div><div class="src"><svg class="ki" aria-hidden="true"><use href="#i-link"/></svg><span></span></div>' :
          id === "q" ? '<div class="b"></div>' :
          // The decision record, as the Adopted stamp opens it: what was decided, what it rests on, what was set aside,
          // when to reopen it, and anything that has arrived since. Answering it happens here.
          id === "rec" ? '<div class="t"></div><dl class="rec"><dt class="r1"></dt><dd class="ev"></dd><dt class="r2"></dt><dd class="ns"></dd><dt class="r3"></dt><dd class="sg"></dd><dt class="r4"></dt><dd class="nw"></dd></dl>' +
            '<div class="flag"><div class="fh"></div><div class="fb" role="group"><button type="button" class="reopen"></button><button type="button" class="holds"></button></div></div>' :
          '<div class="t"></div><div class="b"></div><ul class="rows"></ul>';
        c.innerHTML = (pic ? '<div class="media shot-wrap" aria-hidden="true"></div>' : "") + head + body +
          (id === "oA" || id === "oB" ? '<div class="veil"></div><div class="note"></div><span class="back-chip"><svg class="ki" aria-hidden="true"><use href="#i-retry"/></svg><span></span></span>' : "");
        stage.appendChild(c);
        cards[id] = c;
        drag(c);
      });
      cards.rec.querySelector(".reopen").addEventListener("click", function (e) { e.stopPropagation(); resolve("reopen"); });
      cards.rec.querySelector(".holds").addEventListener("click", function (e) { e.stopPropagation(); resolve("holds"); });
      if (window.ResizeObserver) new ResizeObserver(function () { requestAnimationFrame(function () { drawLines(false); }); }).observe(cards.rec);
      // The track: a day for each moment, and five weeks of nothing between the decision and the bill.
      var h = '<div class="tl-rail" aria-hidden="true"><i class="tl-fill"></i></div><ol class="tl-days">';
      L().days.forEach(function (_, i) { h += '<li style="--x:' + TX[i] + '%"><button type="button" class="tl-day" data-i="' + i + '"><i class="tl-dot" aria-hidden="true"></i><span class="d"></span><span class="lbl"></span></button></li>'; });
      h += '</ol><span class="tl-gap" aria-hidden="true"></span><span class="tl-head" aria-hidden="true"></span>';
      tl.innerHTML = h;
      tl.querySelectorAll(".tl-day").forEach(function (b) {
        b.addEventListener("click", function (e) { if (scrubbed) { e.preventDefault(); return; } pick(+b.dataset.i); });
        b.addEventListener("keydown", function (e) {
          var i = +b.dataset.i, n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? LAST : -1;
          if (n < 0 || n > LAST || n === i) return;
          e.preventDefault(); pick(n); tl.querySelectorAll(".tl-day")[n].focus();
        });
      });
      scrubber();
      replayBtn.addEventListener("click", function () { reset(); play(); });
    }
    // Where each day sits on the track (percent). The decision and the bill are five weeks apart, so they are far apart.
    var TX = [0, 16, 32, 48, 100];

    // Go to a moment from the track. Pinned, the page scrolls there (scrolling is the timeline); otherwise the board moves.
    function pick(i) {
      if (pinned) { window.scrollTo({ top: window.scrollY + track.getBoundingClientRect().top - pinTop + i * stepPx + 2, behavior: reduced ? "auto" : "smooth" }); return; }
      stop(); played = true; if (i < LAST) resolved = null;
      stepTo(i, true);
    }
    // Drag along the track and the board follows, moment by moment, the way the app's time view does.
    var scrubbed = false;
    function scrubber() {
      var active = false, x0 = 0;
      function at(e) {
        var r = tl.querySelector(".tl-rail").getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100, best = 0;
        TX.forEach(function (x, i) { if (Math.abs(x - f) < Math.abs(TX[best] - f)) best = i; });
        return { f: f, i: best };
      }
      tl.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return;
        active = true; scrubbed = false; x0 = e.clientX;
      });
      tl.addEventListener("pointermove", function (e) {
        if (!active) return;
        if (!scrubbed && Math.abs(e.clientX - x0) < 6) return;
        // Capture only once it is a drag, so a plain tap still lands on the day it was meant for.
        if (!scrubbed) { scrubbed = true; tl.classList.add("scrub"); try { tl.setPointerCapture(e.pointerId); } catch (er) {} if (!pinned) { stop(); played = true; } }
        var a = at(e);
        fill(a.f);
        if (a.i !== step) { if (pinned) pick(a.i); else { if (a.i < LAST) resolved = null; stepTo(a.i, a.i === step + 1); } }
      });
      function end() {
        if (!active) return;
        active = false; tl.classList.remove("scrub");
        if (scrubbed) { fill(null); setTimeout(function () { scrubbed = false; }, 0); }
      }
      tl.addEventListener("pointerup", end);
      tl.addEventListener("pointercancel", end);
    }
    // The fill runs from Monday to the playhead. Between moments it can sit anywhere (a drag, a scroll).
    var fillAt = null;
    function fill(f) {
      fillAt = f;
      var x = f == null ? (step < 0 ? 0 : TX[step]) : f;
      tl.style.setProperty("--at", x.toFixed(2) + "%");
    }

    function relabel() {
      var l = L();
      Object.keys(cards).forEach(function (id) {
        var c = cards[id], d = l.cards[id];
        c.querySelector(".kk").textContent = d.k;
        var tt = c.querySelector(".t");
        if (tt && d.t) tt.innerHTML = (LETTER[id] && id !== "iv" ? '<span class="chip ' + LETTER[id] + '">' + LETTER[id] + "</span>" : "") + '<span class="tt">' + esc(d.t) + "</span>";
        var bb = c.querySelector(".b"); if (bb) bb.textContent = d.b;
        var rows = c.querySelector(".rows");
        if (rows) rows.innerHTML = d.rows.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("");
        var by = c.querySelector(".by");
        if (by && d.by) {
          by.innerHTML = '<b class="me">' + esc(d.by === "你" ? "你" : d.by.charAt(0)) + "</b>";
          by.title = d.by; by.setAttribute("role", "img"); by.setAttribute("aria-label", d.by);
        }
      });
      cards.cr.querySelector(".src span").textContent = l.cards.cr.src;
      ["iv", "es", "bill"].forEach(function (id) { cards[id].querySelector(".shot-wrap").innerHTML = shot(id, l.shots[id]); });
      var r = l.cards.rec;
      cards.rec.querySelector(".r1").textContent = r.rests;
      cards.rec.querySelector(".r2").textContent = r.aside;
      cards.rec.querySelector(".r3").textContent = r.sign;
      cards.rec.querySelector(".r4").textContent = r.fresh;
      cards.rec.querySelector(".ev").innerHTML = r.ev.map(function (e, i) { return '<span class="pill"><svg class="ki" aria-hidden="true"><use href="#i-' + ["code", "msg"][i] + '"/></svg><span>' + esc(e) + "</span></span>"; }).join("");
      cards.rec.querySelector(".ns").innerHTML = ["A", "B"].map(function (k) { return '<span class="pill off"><span class="chip ' + k + '">' + k + "</span><span>" + esc(r[k]) + "</span></span>"; }).join("");
      cards.rec.querySelector(".sg").innerHTML = "<span>" + esc(r.signv) + "</span>";
      cards.rec.querySelector(".nw").innerHTML = '<span class="pill new"><svg class="ki" aria-hidden="true"><use href="#i-mail"/></svg><span>' + esc(r.newv) + "</span></span>";
      cards.rec.querySelector(".fh").innerHTML = "<span>" + esc(resolved === "holds" ? l.heldNote : resolved === "reopen" ? l.reopenedNote : l.trip) + "</span>";
      cards.rec.querySelector(".reopen").textContent = l.reopen;
      cards.rec.querySelector(".holds").textContent = l.holds;
      ["oA", "oB"].forEach(function (id) { cards[id].querySelector(".back-chip span").textContent = l.back; });
      var st = cards.oC.querySelector(".stamp");
      st.innerHTML = '<span class="s-a">' + esc(l.adopt) + '</span><span class="s-b"><svg class="ki" aria-hidden="true"><use href="#i-check"/></svg><i class="sd"></i>' + esc(l.adoptedStamp) + "</span>";
      st.title = st.classList.contains("trip") ? l.trip : "";
      cards.oA.querySelector(".note").innerHTML = l.asideA;
      cards.oB.querySelector(".note").innerHTML = l.asideB;
      Object.keys(cards).forEach(function (id) { zhWords(cards[id]); });
      tl.querySelectorAll(".tl-day").forEach(function (b, i) {
        b.querySelector(".d").textContent = l.days[i];
        b.querySelector(".lbl").textContent = l.steps[i];
        b.setAttribute("aria-label", l.days[i] + " · " + l.steps[i]);
      });
      tl.querySelector(".tl-gap").textContent = l.gap;
      tl.setAttribute("aria-label", t("steps.label"));
      el.setAttribute("aria-label", t("board.label"));
      $("storyNote").textContent = l.story; zhWords($("storyNote"));
      setCaption(false);
      layout();
    }

    function setCaption(animate) {
      var l = L();
      var text = step < 0 ? "" : resolved === "reopen" ? l.reopened : resolved === "holds" ? l.held : l.captions[step];
      if (caption.textContent === text) return;
      caption.textContent = text; zhWords(caption);
      if (animate && !reduced) { caption.classList.remove("swap"); void caption.offsetWidth; caption.classList.add("swap"); }
    }

    function layout() {
      var bw = el.clientWidth, nextMode = bw >= 920 ? "wide" : bw >= 600 ? "mid" : "narrow";
      if (nextMode !== mode) { mode = nextMode; moved = {}; el.setAttribute("data-layout", mode); }
      var lay = LAYOUT[mode];
      scale = Math.min(lay.max, bw / lay.w);
      // Pin the board while the story plays if the whole board fits on screen at a readable size.
      var head = document.querySelector(".site-head"), foot = el.parentNode.querySelector(".board-foot");
      pinTop = (head ? head.offsetHeight : 64) + 24;
      var room = window.innerHeight - pinTop - (foot ? foot.offsetHeight + 16 : 80) - 16;
      var fit = Math.min(scale, room / lay.h);
      var canPin = !reduced && mode !== "narrow" && fit >= 0.7 && fit >= scale * 0.72;
      if (canPin) scale = fit;
      if (canPin !== pinned) { pinned = canPin; track.classList.toggle("pinned", pinned); replayBtn.hidden = pinned || !(step === LAST && !playing); }
      stage.style.width = lay.w + "px"; stage.style.height = lay.h + "px";
      stage.style.left = Math.round((bw - lay.w * scale) / 2) + "px";
      stage.style.transform = "scale(" + scale + ")";
      fitHeight();
      if (pinned) {
        stepPx = Math.round(Math.max(260, window.innerHeight * 0.48));
        track.style.setProperty("--pin-top", pinTop + "px");
        track.style.height = (el.parentNode.offsetHeight + stepPx * (LAST - 1) + Math.round(stepPx * 2.6) + Math.round(window.innerHeight * 0.08)) + "px";
      } else track.style.height = "";
      svg.setAttribute("viewBox", "0 0 " + lay.w + " " + lay.h);
      svg.setAttribute("width", lay.w); svg.setAttribute("height", lay.h);
      Object.keys(cards).forEach(function (id) {
        var p = moved[id] || lay.pos[id], c = cards[id];
        c.style.left = p[0] + "px"; c.style.top = p[1] + "px"; c.style.width = lay.pos[id][2] + "px";
      });
      drawLines(false);
    }

    // Pinned, the board is a fixed window the story plays in. Unpinned (phones), it is only as tall as what
    // has happened so far, so the first moment isn't one card above a screen of empty table.
    function fitHeight() {
      var lay = LAYOUT[mode], h = lay.h;
      if (!pinned) {
        var bottom = 0;
        Object.keys(cards).forEach(function (id) {
          if (SHOW[id] > Math.max(step, 0)) return;   // cards about to land count already, so they never land clipped
          var c = cards[id], p = moved[id] || lay.pos[id];
          bottom = Math.max(bottom, p[1] + c.offsetHeight);
        });
        h = Math.min(lay.h, bottom + lay.loop + 24);
      }
      el.style.height = Math.round(h * scale) + "px";
    }

    function box(id) { var c = cards[id]; return { x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight }; }

    function drawLines(animateNew) {
      RELS.forEach(function (r, i) {
        var key = "r" + i, p = paths[key];
        var seen = step >= r.at && cards[r.a].classList.contains("on") && cards[r.b].classList.contains("on") && !(r.drawn && holdLink);
        if (!seen) {   // lines leave quickly, the way cards do
          if (p) { delete paths[key]; p.path.classList.add("out"); if (p.tag) p.tag.classList.remove("on"); (function (q) { setTimeout(function () { q.path.remove(); if (q.tag) q.tag.remove(); }, 240); })(p); }
          return;
        }
        var g = curve(box(r.a), box(r.b), true);
        // A line drawn because a card just landed is drawn by hand, even if a resize asked first.
        var fresh = animateNew || (performance.now() - Math.max(shownAt[r.a] || 0, shownAt[r.b] || 0) < 900);
        if (!p) {
          var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
          path.setAttribute("class", r.type);
          path.dataset.a = r.a; path.dataset.b = r.b;
          svg.insertBefore(path, svg.firstChild);
          p = paths[key] = { path: path };
          // A line you draw yourself (the bill to the estimate) is drawn by your cursor, not here.
          if (fresh && !reduced && !(r.drawn && linking)) {
            path.setAttribute("pathLength", "1"); path.classList.add("draw");
            setTimeout(function () { path.removeAttribute("pathLength"); path.classList.remove("draw"); }, 800);
            if (r.type === "counters") p.pen = { type: r.type, dur: 750, delay: 0 };
          }
          if (r.tag) {
            var tag = document.createElement("span");
            tag.className = "rel-tag " + r.type;
            tag.dataset.a = r.a; tag.dataset.b = r.b;
            stage.appendChild(tag);
            p.tag = tag;
            if (!(r.drawn && linking)) requestAnimationFrame(function () { requestAnimationFrame(function () { tag.classList.add("on"); }); });
          }
        }
        p.path.setAttribute("d", g.d);
        if (p.pen) { pen(p.path, p.pen.type, p.pen.dur, p.pen.delay); p.pen = null; }
        p.path.classList.toggle("dim", step >= 3 && !resolved && r.type === "related");
        p.path.classList.toggle("lit", !!(litSet[r.a] || litSet[r.b]));
        if (p.tag) { p.tag.textContent = L()[r.type]; p.tag.style.left = g.m.x + "px"; p.tag.style.top = g.m.y + "px"; p.tag.classList.toggle("lit", !!(litSet[r.a] || litSet[r.b])); }
      });
      drawLoop(animateNew);
    }
    function pathOf(a, b) { var p = svg.querySelector('path[data-a="' + a + '"][data-b="' + b + '"]:not(.out)'); return p; }

    // A marker loop around the chosen card, like circling it on a whiteboard.
    function drawLoop(animate) {
      var want = step >= 3 && resolved !== "reopen" && !holdDecide;
      if (!want) { if (loop) { var lp0 = loop; loop = null; lp0.classList.add("out"); setTimeout(function () { lp0.remove(); }, 240); } return; }
      var b = box("oC"), m = LAYOUT[mode].loop, cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + m, ry = b.h / 2 + m;
      var pts = [], N = 72, over = 6;
      for (var i = 0; i <= N + over; i++) {
        var a = -2.25 + (i / N) * Math.PI * 2;
        var wob = 1 + 0.018 * Math.sin(a * 2 + 0.6) + (i > N ? 0.035 * (i - N) / over : 0);
        var co = Math.cos(a), si = Math.sin(a), e = 0.42;
        pts.push([cx + Math.sign(co) * Math.pow(Math.abs(co), e) * rx * wob, cy + Math.sign(si) * Math.pow(Math.abs(si), e) * ry * wob]);
      }
      var d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
      for (var j = 1; j < pts.length - 1; j++) {
        var mx = (pts[j][0] + pts[j + 1][0]) / 2, my = (pts[j][1] + pts[j + 1][1]) / 2;
        d += " Q" + pts[j][0].toFixed(1) + " " + pts[j][1].toFixed(1) + " " + mx.toFixed(1) + " " + my.toFixed(1);
      }
      animate = (animate || performance.now() - decidedAt < 400) && !reduced;
      if (!loop) {
        loop = document.createElementNS("http://www.w3.org/2000/svg", "path");
        loop.setAttribute("class", "marker");
        svg.appendChild(loop);
        if (animate) {
          loop.setAttribute("pathLength", "1"); loop.classList.add("draw-slow");
          var lp = loop; setTimeout(function () { lp.removeAttribute("pathLength"); lp.classList.remove("draw-slow"); }, 1500);
          if (cursors.you && cursors.you.classList.contains("on")) requestAnimationFrame(function () { follow("you", lp, 1150, 300); });
        }
      }
      loop.setAttribute("d", d);
      loop.setAttribute("transform", "rotate(-1.2 " + cx.toFixed(1) + " " + cy.toFixed(1) + ")");
    }

    // ---- The director: who does what, when a moment plays ---------------------------------------------
    var easeIO = function (k) { return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
    // The app's Decision Echo curve: cubic-bezier(.45, 0, .2, 1), sampled.
    var easeEcho = (function () {
      function bz(t, a, b) { var u = 1 - t; return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t; }
      return function (x) { var lo = 0, hi = 1; for (var i = 0; i < 18; i++) { var m = (lo + hi) / 2; if (bz(m, .45, .2) < x) lo = m; else hi = m; } return bz((lo + hi) / 2, 0, 1); };
    })();
    var PEN = { supports: "color-mix(in srgb, var(--ok) 80%, transparent)", counters: "var(--danger)", related: "var(--label-3)" };

    // A small nib rides the tip of a line while it is being drawn, so you see which way the relation runs.
    function pen(path, type, dur, delay) {
      var dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("r", "3"); dot.setAttribute("class", "pen"); dot.style.fill = PEN[type] || PEN.related;
      svg.appendChild(dot);
      var len = path.getTotalLength(), t0 = performance.now() + (delay || 0);
      dur = dur || 750;
      (function f(now) {
        var k = Math.max(0, Math.min(1, (now - t0) / dur)), pt = path.getPointAtLength(easeIO(k) * len);
        dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
        dot.style.opacity = now < t0 ? 0 : k < .85 ? 1 : (1 - k) / .15;
        if (k < 1 && dot.isConnected) requestAnimationFrame(f); else dot.remove();
      })(t0);
    }

    var CREWMADE = { cr: 1 };   // written by AI, so it streams in; your own cards land whole
    var WHO = { you: "var(--label)", critic: "var(--crew-critic)" };
    function cursor(name) {
      if (cursors[name]) return cursors[name];
      var c = document.createElement("div");
      c.className = "cursor" + (name === "you" ? " you" : "");
      c.style.setProperty("--c", WHO[name]);
      c.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2.5 1.8 15 8.4l-5.6 1.5-2.4 5.4Z"/></svg><span class="who"></span>';
      c.setAttribute("aria-hidden", "true");
      stage.appendChild(c);
      return (cursors[name] = c);
    }
    function nameOf(name) { return name === "you" ? (lang === "zh" ? "你" : "You") : name.charAt(0).toUpperCase() + name.slice(1); }
    // Glide a cursor to a point on the board; a cursor that isn't on the board yet drifts in from nearby.
    function moveTo(name, x, y, then) {
      var c = cursor(name), p = c._p;
      c.querySelector(".who").textContent = nameOf(name);
      if (!c.classList.contains("on")) {
        p = [x + (x > LAYOUT[mode].w / 2 ? 70 : -70), y + 60];
        c.style.setProperty("--mv", "0ms"); c.style.transform = "translate(" + p[0] + "px," + p[1] + "px)";
        void c.offsetWidth; c.classList.add("on");
      }
      var d = Math.hypot(x - p[0], y - p[1]), t = Math.round(Math.max(360, Math.min(880, 260 + d * 0.75)));
      c.style.setProperty("--mv", t + "ms"); c.style.transform = "translate(" + x + "px," + y + "px)";
      c._p = [x, y];
      if (then) soon(then, t);
      return t;
    }
    function press(name, then) {
      var c = cursor(name), r = document.createElement("span");
      c.classList.add("press"); soon(function () { c.classList.remove("press"); }, 140);
      r.className = "ripple"; r.style.setProperty("--c", WHO[name]); r.style.left = c._p[0] + 3 + "px"; r.style.top = c._p[1] + 2 + "px";
      stage.appendChild(r); setTimeout(function () { r.remove(); }, 700);
      if (then) soon(then, 160);
    }
    function leave(name, ms) { soon(function () { if (cursors[name]) cursors[name].classList.remove("on"); }, ms || 0); }
    function leaveAll() { Object.keys(cursors).forEach(function (n) { cursors[n].classList.remove("on"); }); }
    // Where a hand would put a card down: a little left of centre, near the top.
    function spot(id) { var b = box(id); return [b.x + b.w * 0.46, b.y + Math.min(b.h * 0.42, 44)]; }
    function mid(id) { var b = box(id); return [b.x + b.w / 2, b.y + b.h / 2]; }

    // A card lands from the point that placed it: lifted and soft, then settled, its shadow last.
    function reveal(id, at) {
      var c = cards[id], b = box(id), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      delete held[id];
      c.style.transition = "none";
      c.style.setProperty("--ox", ((at[0] - cx) * 0.32).toFixed(1) + "px");
      c.style.setProperty("--oy", ((at[1] - cy) * 0.32).toFixed(1) + "px");
      c.style.transformOrigin = (at[0] - b.x).toFixed(0) + "px " + (at[1] - b.y).toFixed(0) + "px";
      void c.offsetWidth;
      c.style.transition = ""; c.style.transitionDelay = "0ms";
      c.classList.add("on", "landing", "landed");
      shownAt[id] = performance.now();
      setTimeout(function () { c.classList.remove("landing"); }, 360);
      setTimeout(function () { c.classList.remove("landed"); }, 1300);
      if (CREWMADE[id]) stream(c.querySelector(".b"), 160);
      requestAnimationFrame(function () { drawLines(true); });
    }

    // A cursor follows a path: your marker circling the chosen card, or your connector from the bill to the estimate.
    function follow(name, path, dur, delay, onFrame, d) {
      var c = cursor(name), t0 = performance.now() + (delay || 0);
      if (d) { var ghost = document.createElementNS("http://www.w3.org/2000/svg", "path"); ghost.setAttribute("d", d); ghost.style.display = "none"; svg.appendChild(ghost); setTimeout(function () { ghost.remove(); }, dur + (delay || 0) + 200); path = ghost; }
      var len = path.getTotalLength();
      c.style.setProperty("--mv", "0ms");
      (function f(now) {
        if (!c.classList.contains("on") || !path.isConnected) return;
        var k = Math.max(0, Math.min(1, (now - t0) / dur)), e = easeIO(k), pt = path.getPointAtLength(e * len);
        var m = path.transform && path.transform.baseVal.consolidate(), x = pt.x, y = pt.y;
        if (m) { var q = m.matrix; x = q.a * pt.x + q.c * pt.y + q.e; y = q.b * pt.x + q.d * pt.y + q.f; }
        c.style.transform = "translate(" + x + "px," + y + "px)"; c._p = [x, y];
        if (onFrame) onFrame(e);
        if (k < 1) requestAnimationFrame(f);
      })(performance.now());
    }

    // Bring the board to moment n. One moment forward plays its choreography; anything else just goes there.
    function stepTo(n, animate) {
      clearLater();
      clearTimeout(spotT); spotOne = null;
      held = {}; holdDecide = false; holdAdopt = false; holdLink = false; holdEcho = false; holdSign = false; linking = false;
      el.classList.remove("lull");
      tl.classList.remove("passing");
      svg.querySelectorAll(".echo").forEach(function (p) { p.remove(); });
      var choreo = animate && !reduced && (n === step + 1 || (n === LAST && step < LAST));
      if (!choreo) { leaveAll(); go(n, animate); if (n === LAST) settle(); return; }
      if (n === LAST && step < 3) go(3, false); else if (step >= 0) go(step, false);   // finish whatever the last moment was still doing
      leaveAll();
      ({ 0: question, 1: options, 2: evidence, 3: decision, 4: bill })[n]();
    }
    // Monday: the question, in your own words. Nothing on the board answers yet.
    function question() {
      held = { q: 1 }; go(0, true);
      moveTo("you", spot("q")[0], spot("q")[1], function () {
        press("you", function () { reveal("q", spot("q")); spotlight("q", 1500); leave("you", 900); });
      });
    }
    // Tuesday: three ways to charge grow out of the question.
    function options() {
      held = { oA: 1, oB: 1, oC: 1 }; go(1, true);
      var b = box("q"), o = mode === "wide" ? [b.x + b.w - 18, b.y + b.h / 2] : [b.x + b.w * 0.3, b.y + b.h - 14];
      moveTo("you", o[0], o[1], function () {
        press("you", function () {
          ["oA", "oB", "oC"].forEach(function (id, i) { soon(function () { reveal(id, o); }, i * 130); });
          leave("you", 700);
        });
      });
    }
    // Wednesday: you bring the estimate and the interviews; the Critic answers the option that ignores the estimate.
    function evidence() {
      held = { es: 1, iv: 1, cr: 1 }; go(2, true);
      moveTo("you", spot("es")[0], spot("es")[1], function () {
        press("you", function () {
          reveal("es", spot("es")); spotlight("es");
          soon(function () {
            moveTo("you", spot("iv")[0], spot("iv")[1], function () {
              press("you", function () { reveal("iv", spot("iv")); spotlight("iv"); leave("you", 600); });
            });
          }, 520);
        });
      });
      soon(function () {
        moveTo("critic", spot("cr")[0], spot("cr")[1], function () { press("critic", function () { reveal("cr", spot("cr")); spotlight("cr", 2400); leave("critic", 1100); }); });
      }, 2300);
    }
    // Friday: you circle C, then press Adopt. The record opens beside it.
    function decision() {
      holdDecide = true; holdAdopt = true; held = { rec: 1 }; go(3, true);
      moveTo("you", spot("oC")[0], spot("oC")[1], function () {
        press("you", function () {
          holdDecide = false; go(3, true);   // circled: C is picked, not yet adopted
          soon(function () {
            var s = stampAt();
            moveTo("you", s[0], s[1], function () {
              press("you", function () {
                holdAdopt = false; go(3, true);   // adopted, on purpose
                soon(function () { reveal("rec", s); spotlight("rec", 1600); leave("you", 600); }, 420);
              });
            });
          }, 1650);
        });
      });
    }
    // Where the Adopt stamp sits, in board units.
    function stampAt() {
      var r = cards.oC.querySelector(".stamp").getBoundingClientRect(), o = stage.getBoundingClientRect();
      return [(r.left - o.left + r.width * 0.42) / scale, (r.top - o.top + r.height * 0.62) / scale];
    }
    // Week 6. Five weeks pass on the track. The first bill lands; you link it to the estimate it contradicts. You
    // never touch the decision: the echo carries on along the line that already joins the estimate to C, and C's
    // stamp takes the state it will keep until you answer. Then the record shows which sign was hit.
    var linking = false;
    function bill() {
      held = { bill: 1 }; holdLink = true; holdEcho = true; holdSign = true; go(LAST, true);
      el.classList.add("lull");
      tl.classList.add("passing");
      var pass = pinned ? 520 : 1100;   // pinned, your own scroll already made the pause
      soon(function () {
        el.classList.remove("lull"); tl.classList.remove("passing");
        moveTo("you", spot("bill")[0], spot("bill")[1], function () {
          press("you", function () {
            reveal("bill", spot("bill")); spotlight("bill");
            soon(link, 620);
          });
        });
      }, pass);
    }
    function link() {
      var a = box("bill"), g = curve(a, box("es"), true), start = mode === "wide" ? [a.x + 2, a.y + a.h / 2] : [a.x + a.w / 2, a.y + 2];
      moveTo("you", start[0], start[1], function () {
        press("you", function () {
          linking = true; holdLink = false; drawLines(false);
          var p = pathOf("bill", "es");
          if (!p) { linking = false; return echo(); }
          // The line grows from the bill to your cursor, dashed as a counters line is, the way a connector drags out.
          var full = p.getAttribute("d"), n = full.match(/-?[\d.]+/g).map(Number);
          p.setAttribute("d", part(n, 0));
          follow("you", p, 820, 0, function (e) { if (linking) p.setAttribute("d", part(n, e)); }, full);
          soon(function () {
            p.setAttribute("d", full); linking = false;
            var tag = stage.querySelector('.rel-tag[data-a="bill"]'); if (tag) tag.classList.add("on");
            leave("you", 300);
            soon(echo, 260);
          }, 860);
        });
      });
      return g;
    }
    // The first part of a line from curve() (M p0 C c1, c2, p3), cut at t.
    function part(n, t) {
      var L = function (a, b) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
      var p0 = [n[0], n[1]], c1 = [n[2], n[3]], c2 = [n[4], n[5]], p3 = [n[6], n[7]];
      var a = L(p0, c1), b = L(c1, c2), c = L(c2, p3), d = L(a, b), e = L(b, c), f = L(d, e);
      var r = function (q) { return q[0].toFixed(1) + " " + q[1].toFixed(1); };
      return "M" + r(p0) + " C" + r(a) + "," + r(d) + "," + r(f);
    }
    // The Decision Echo, as the app draws it: neutral ink travels the lines that exist, from the new evidence hop by
    // hop to the adopted card (420 ms a line), holds a breath, fades and leaves the ordinary line. On arrival the
    // stamp's state dot lands and stays. No knock, no dimming, nothing to dismiss.
    function echo() {
      var hops = [pathOf("bill", "es"), pathOf("es", "oC")].filter(Boolean), SEG = 420;
      if (reduced || !hops.length) { arrive(); return; }
      var strokes = hops.map(function (src, i) {
        var e = document.createElementNS("http://www.w3.org/2000/svg", "path");
        e.setAttribute("d", src.getAttribute("d")); e.setAttribute("class", "echo");
        // The bill-to-estimate line runs from the bill; the estimate-to-C line runs from the estimate: both already point the way the echo goes.
        var len = src.getTotalLength(); e.style.strokeDasharray = len + " " + len; e.style.strokeDashoffset = len;
        svg.appendChild(e);
        var t0 = performance.now() + i * SEG;
        (function f(now) {
          if (!e.isConnected) return;
          var k = Math.max(0, Math.min(1, (now - t0) / SEG));
          e.style.strokeDashoffset = (len * (1 - easeEcho(k))).toFixed(1);
          if (k < 1) requestAnimationFrame(f);
        })(performance.now());
        return e;
      });
      var arriveAt = hops.length * SEG;
      soon(arrive, arriveAt);
      // Its fade belongs to the stroke, not to the moment: nothing that settles the board may cut it short.
      setTimeout(function () { strokes.forEach(function (e) { e.classList.add("fade"); }); }, arriveAt + 260);
      setTimeout(function () { strokes.forEach(function (e) { e.remove(); }); }, arriveAt + 260 + 560);
    }
    function arrive() {
      holdEcho = false; go(LAST, true);
      soon(function () { holdSign = false; go(LAST, true); settle(); }, reduced ? 0 : 620);
    }

    function go(n, animate) {
      step = n;
      if (n < LAST) resolved = null;
      Object.keys(cards).forEach(function (id) {
        var c = cards[id], on = SHOW[id] <= n && !held[id];
        if (on && !c.classList.contains("on") && animate) shownAt[id] = performance.now() + stagger(id) * 90;
        c.style.transitionDelay = on && !c.classList.contains("on") && animate && !reduced ? (stagger(id) * 90) + "ms" : "0ms";
        c.classList.toggle("on", on);
      });
      var picked = n >= 3 && resolved !== "reopen" && !holdDecide, decided = picked && !holdAdopt;
      if (picked && animate && !loop) decidedAt = performance.now();
      cards.oC.classList.toggle("adopted", decided);
      var stamp = cards.oC.querySelector(".stamp");
      stamp.classList.toggle("offer", picked && !decided);
      stamp.classList.toggle("done", decided);
      // The state the echo leaves on the stamp: hit a reopen sign, until you answer in the record.
      var trip = n >= LAST && !holdEcho && !resolved;
      if (trip && !stamp.classList.contains("trip") && animate && !reduced) { stamp.classList.add("landing"); setTimeout(function () { stamp.classList.remove("landing"); }, 700); }
      stamp.classList.toggle("trip", trip);
      stamp.classList.toggle("held", n >= LAST && resolved === "holds");
      ["oA", "oB"].forEach(function (id) {
        cards[id].classList.toggle("aside", decided);
        cards[id].classList.toggle("show-note", decided);
        cards[id].classList.toggle("back", n >= LAST && resolved === "reopen");
      });
      var signed = n >= LAST && !holdSign;
      cards.rec.classList.toggle("sign-hit", signed && !resolved);
      cards.rec.classList.toggle("has-new", signed);
      cards.rec.classList.toggle("show-flag", signed);
      cards.rec.classList.toggle("resolved", !!resolved);
      var flag = cards.rec.querySelector(".flag");
      flag.classList.toggle("held", resolved === "holds");
      if (resolved || n < LAST) flag.classList.remove("waiting");
      if (mode) fitHeight();
      relabel();
      setCaption(animate);
      light();
      requestAnimationFrame(function () { drawLines(animate); });   // lines need the cards' final sizes
      tl.querySelectorAll(".tl-day").forEach(function (b, i) {
        b.classList.toggle("done", i < n);
        b.classList.toggle("cur", i === n);
        if (i === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
        b.tabIndex = i === Math.max(0, n) ? 0 : -1;
      });
      if (fillAt == null) fill(null);
      replayBtn.hidden = !(n === LAST && !playing) || pinned;
    }
    function stagger(id) { return { oB: 1, oC: 2 }[id] || 0; }

    function resolve(kind) {
      resolved = kind;
      clearLater();
      go(LAST, false);
      setCaption(true);
      if (reduced || dragged || !canHover || mode === "narrow") return;
      soon(function () {
        hint.classList.add("on");
        cards.bill.classList.remove("nudge"); void cards.bill.offsetWidth; cards.bill.classList.add("nudge");
      }, 1300);
    }

    // After the echo: the record's waiting dot asks for your answer, twice, then rests. Much later a quiet hint says
    // the cards can move. Nothing competes with the record.
    function settle() {
      var teach = canHover && mode !== "narrow";
      if (reduced) { if (!dragged && teach) hint.classList.add("on"); return; }
      clearLater();
      soon(function () { if (!resolved && step === LAST) cards.rec.querySelector(".flag").classList.add("waiting"); }, 900);
      soon(function () { if (!dragged && teach && step === LAST && !resolved) hint.classList.add("on"); }, 5200);
    }

    var DWELL = [3400, 3200, 6200, 6000];
    function play() {
      if (playing) return;
      playing = true; played = true;
      var i = step < 0 ? 0 : step + 1;
      if (i > LAST) i = 0;
      (function tick() {
        stepTo(i, true);
        progress(i);
        if (i >= LAST) { playing = false; replayBtn.hidden = pinned; return; }
        timer = setTimeout(function () { i++; tick(); }, DWELL[i]);
      })();
    }
    // While it plays on its own, the fill creeps toward the next day, so you can see where it's going.
    function progress(i) {
      if (reduced || i >= LAST) return;
      var start = performance.now(), dur = DWELL[i];
      (function f(now) {
        if (!playing || step !== i) { if (step === i) fill(null); return; }
        var k = Math.min(1, (now - start) / dur);
        fill(TX[i] + (TX[i + 1] - TX[i]) * (i === LAST - 1 ? 0 : k * 0.35));
        if (k < 1) requestAnimationFrame(f);
      })(start);
    }
    function stop() { playing = false; clearTimeout(timer); clearLater(); leaveAll(); held = {}; holdDecide = false; holdAdopt = false; holdLink = false; holdEcho = false; holdSign = false; linking = false; el.classList.remove("lull"); tl.classList.remove("passing"); fill(null); }
    function reset() {
      stop(); moved = {}; resolved = null; step = -1;
      Object.keys(paths).forEach(function (k) { paths[k].path.remove(); if (paths[k].tag) paths[k].tag.remove(); delete paths[k]; });
      Object.keys(cards).forEach(function (id) { cards[id].classList.remove("on", "nudge"); });
      fill(null);
      layout();
    }

    // Point at a card and the board answers "what is this connected to?": its lines and neighbours stay,
    // everything else steps back. A short pause first, so passing over the board doesn't flicker.
    // Only a pointer that actually moves can focus a card. While you scroll, cards slide under a resting
    // pointer; that must not dim the story mid-step.
    var hotT = 0;
    function hot(id, on) {
      clearTimeout(hotT);
      if (on && scrollingNow()) return;
      svg.querySelectorAll("path[data-a]").forEach(function (p) { if (p.dataset.a === id || p.dataset.b === id) p.classList.toggle("hot", on); });
      stage.querySelectorAll(".rel-tag[data-a]").forEach(function (g) { if (g.dataset.a === id || g.dataset.b === id) g.classList.toggle("hot", on); });
      if (!on) { el.classList.remove("focus", "b-far"); Object.keys(cards).forEach(function (n) { cards[n].classList.remove("near"); }); return; }
      hotT = setTimeout(function () {
        if (!cards[id].matches(":hover") || cards[id].classList.contains("dragging")) return;
        var near = {}; near[id] = 1;
        svg.querySelectorAll("path[data-a]").forEach(function (p) { if (p.dataset.a === id) near[p.dataset.b] = 1; if (p.dataset.b === id) near[p.dataset.a] = 1; });
        Object.keys(cards).forEach(function (n) { cards[n].classList.toggle("near", !!near[n]); });
        el.classList.add("focus"); el.classList.toggle("b-far", !near.oC);
      }, 160);
    }

    // Cards are paper: they lift, tilt with the drag, and settle when you let go.
    function drag(c) {
      var sx, sy, ox, oy, lx, id = c.dataset.id, active = false, tilt = 0, raf = 0;
      // The card under the pointer is always at full strength, whatever the story is lighting at that moment.
      c.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") c.classList.add("hov"); hot(id, true); });
      c.addEventListener("pointermove", function (e) { if (e.pointerType === "mouse") { c.classList.add("hov"); if (!el.classList.contains("focus") && !active) hot(id, true); } });
      c.addEventListener("pointerleave", function () { c.classList.remove("hov"); if (!active) hot(id, false); });
      c.addEventListener("pointerdown", function (e) {
        if (e.button !== 0 || e.pointerType === "touch" || e.target.closest("button")) return;
        active = true; c.setPointerCapture(e.pointerId);
        sx = lx = e.clientX; sy = e.clientY; ox = c.offsetLeft; oy = c.offsetTop;
        c.classList.remove("nudge");
        c.classList.add("dragging");
        if (!dragged) { dragged = true; hint.classList.remove("on"); }
      });
      c.addEventListener("pointermove", function (e) {
        if (!active) return;
        var lay = LAYOUT[mode];
        var nx = Math.max(0, Math.min(lay.w - c.offsetWidth, ox + (e.clientX - sx) / scale));
        var ny = Math.max(0, Math.min(lay.h - c.offsetHeight, oy + (e.clientY - sy) / scale));
        c.style.left = nx + "px"; c.style.top = ny + "px";
        moved[id] = [nx, ny];
        if (!reduced) { tilt = Math.max(-4, Math.min(4, tilt * 0.7 + (e.clientX - lx) * 0.35)); lx = e.clientX; c.style.setProperty("--tilt", tilt.toFixed(2) + "deg"); }
        if (!raf) raf = requestAnimationFrame(function () { raf = 0; drawLines(false); });
      });
      function end() {
        if (!active) return;
        active = false; tilt = 0;
        c.style.setProperty("--tilt", "0deg");
        c.classList.remove("dragging");
        if (!c.matches(":hover")) hot(id, false);
      }
      c.addEventListener("pointerup", end);
      c.addEventListener("pointercancel", end);
    }

    build();
    var rz = 0;
    window.addEventListener("resize", function () { cancelAnimationFrame(rz); rz = requestAnimationFrame(layout); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { layout(); });

    // Pinned, scrolling is the timeline: each half screen moves the story one moment, and the track's fill follows
    // your scroll between days. Scroll back and the board stands as it was. Nothing is taken from the scroll itself.
    function onScroll() {
      if (!pinned || step < 0 || playing) return;
      var scrolled = pinTop - track.getBoundingClientRect().top, pos = Math.max(0, Math.min(LAST, scrolled / stepPx));
      var k = Math.max(0, Math.min(LAST, Math.floor(pos + 0.5)));
      if (k !== step) { resolved = k < LAST ? null : resolved; stepTo(k, true); }
      if (tl.classList.contains("scrub") || tl.classList.contains("passing")) return;
      var i = Math.floor(pos), f = pos - i;
      fill(i >= LAST ? 100 : TX[i] + (TX[i + 1] - TX[i]) * f);
    }
    var sr = 0;
    window.addEventListener("scroll", function () { if (!sr) sr = requestAnimationFrame(function () { sr = 0; onScroll(); }); }, { passive: true });

    // The story starts when the board comes into view: pinned, it then follows your scroll; otherwise it
    // plays on its own. Reduced motion shows the final state.
    if (reduced) { go(LAST, false); settle(); }
    else if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (en) {
          if (!en.isIntersecting || played) return;
          played = true; io.disconnect();
          setTimeout(function () {
            if (pinned) { stepTo(0, true); setTimeout(onScroll, 1800); } else { played = false; play(); }
          }, Math.max(0, 1100 - performance.now()));
        });
      }, { threshold: 0.3 });
      io.observe(el);
    } else play();

    return { relabel: relabel };
  })();

  // Shared: an S-curve from the side of A that faces B to the side of B that faces A.
  // The sliding thumb of a segmented control.
  function slide(group, btn) {
    var th = group.querySelector(".thumb");
    if (!th) { th = document.createElement("span"); th.className = "thumb"; th.setAttribute("aria-hidden", "true"); group.insertBefore(th, group.firstChild); }
    th.style.width = btn.offsetWidth + "px";
    th.style.transform = "translateX(" + btn.offsetLeft + "px)";
  }

  function curve(a, b, rows) {
    var ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    var dx = bc.x - ac.x, dy = bc.y - ac.y;
    // With rows, a narrow gutter between columns is no place for a line: go over the top instead.
    var hg = Math.max(b.x - a.x - a.w, a.x - b.x - b.w), vg = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
    var across = rows ? (hg >= 40 || hg >= vg) : Math.abs(dx) > (a.w + b.w) / 2 * 0.9;
    if (across && Math.abs(dx) > 1) {
      var s = dx > 0 ? 1 : -1;
      var p1 = { x: s > 0 ? a.x + a.w : a.x, y: ac.y }, p2 = { x: s > 0 ? b.x : b.x + b.w, y: bc.y };
      var k = Math.max(28, Math.abs(p2.x - p1.x) * 0.5);
      return { d: "M" + p1.x + " " + p1.y + " C" + (p1.x + s * k) + " " + p1.y + "," + (p2.x - s * k) + " " + p2.y + "," + p2.x + " " + p2.y, m: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } };
    }
    var v = dy > 0 ? 1 : -1;
    var q1 = { x: ac.x, y: v > 0 ? a.y + a.h : a.y }, q2 = { x: bc.x, y: v > 0 ? b.y : b.y + b.h };
    var kk = Math.max(22, Math.abs(q2.y - q1.y) * 0.5);
    return { d: "M" + q1.x + " " + q1.y + " C" + q1.x + " " + (q1.y + v * kk) + "," + q2.x + " " + (q2.y - v * kk) + "," + q2.x + " " + q2.y, m: { x: (q1.x + q2.x) / 2, y: (q1.y + q2.y) / 2 } };
  }

  // ---- The contrast table: as you scroll, each row resolves in turn ---------------------------
  // The old way gets struck through, then the new way arrives beside it. A row resolves when it is well inside
  // the screen; rows that arrive together queue up so they still go one by one. Rows already scrolled past on
  // load (a reload halfway down) just show their final state. No JS or reduced motion: the final state.
  // When the layers and the table come into view together, the layers land first and the rows follow: one thing at a time.
  var layersLandAt = 0;
  (function () {
    var table = document.querySelector(".contrast");
    if (!table || reduced || !("IntersectionObserver" in window)) return;
    var rows = Array.prototype.slice.call(table.tBodies[0].rows), queue = [], busy = false;
    table.classList.add("reveal");
    function pump() {
      if (busy || !queue.length) return;
      var wait = layersLandAt + 1000 - performance.now();
      if (wait > 0) { busy = true; setTimeout(function () { busy = false; pump(); }, wait); return; }
      busy = true;
      queue.shift().classList.add("done");
      setTimeout(function () { busy = false; pump(); }, 220);
    }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        var row = en.target;
        if (en.isIntersecting) { io.unobserve(row); queue.push(row); queue.sort(function (a, b) { return rows.indexOf(a) - rows.indexOf(b); }); setTimeout(pump, 60); }
        else if (en.boundingClientRect.bottom < 0) { io.unobserve(row); row.classList.add("done"); }
      });
    }, { rootMargin: "0px 0px -18% 0px", threshold: 1 });
    rows.forEach(function (r) { io.observe(r); });
  })();

  // ---- The layers: stacked flat until seen, then they fan out so each step shows through ----
  var layers = $("layers");
  if (reduced || !("IntersectionObserver" in window)) layers.classList.add("open");
  else {
    // Arriving: the sheets land one after another; after that, no delays, so hover answers at once.
    var lio = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { layersLandAt = performance.now(); layers.classList.add("arriving"); setTimeout(function () { layers.classList.add("open"); setTimeout(function () { layers.classList.remove("arriving"); }, 1400); }, 250); lio.disconnect(); } }); }, { threshold: 0.6 });
    lio.observe(layers);
  }
  // Point at the stack and it opens into an exploded view; leave and it settles back. On touch, a tap toggles it.
  var sheetsEl = layers.querySelector(".sheets");
  if (canHover) {
    sheetsEl.addEventListener("pointerenter", function () { layers.classList.remove("arriving"); layers.classList.add("apart"); });
    sheetsEl.addEventListener("pointerleave", function () { layers.classList.remove("apart"); layers.style.setProperty("--mx", "0"); layers.style.setProperty("--my", "0"); });
    if (!reduced) sheetsEl.addEventListener("pointermove", function (e) {
      var r = sheetsEl.getBoundingClientRect();
      layers.style.setProperty("--mx", Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width / 2))).toFixed(3));
      layers.style.setProperty("--my", Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height / 2))).toFixed(3));
    });
  } else sheetsEl.addEventListener("click", function () { layers.classList.toggle("apart"); });

  // ---- The crew scene: the same moment on a small board, played three ways --------------------------
  // You put down a direction and keep working. What the crew does about it, and when, is the whole
  // difference between the modes, so the board plays it out in time.
  var scene = (function () {
    var boxEl = $("sceneBox"), st = $("sceneStage");
    // The source is already on the board. You read it, write your take on a sticky beside it, and the crew answers that.
    // hops: where your pointer goes. The first is relative to your sticky (where you type), the rest are board points
    // in a patch the crew never uses, so name tags never sit on words or on each other.
    var W = 560, H = 252, D = 5600, L, LAY = {
      wide: { W: 560, H: 262, src: [22, 20, 236], mine: [46, 136, 214], bubble: [280, 118, 258], back: [300, 124], draft: [326, 108], tip: "bl", wr: [1.01, .2],
        hops: [[.9, .82], [318, 46], [376, 64], [344, 82], [430, 52], [398, 74]] },
      narrow: { W: 340, H: 394, src: [16, 16, 250], mine: [36, 128, 214], bubble: [40, 250, 280], back: [96, 256], draft: [116, 260], tip: "tl", wr: [.62, 1.04],
        hops: [[.9, .82], [72, 368], [150, 374], [112, 378], [222, 370], [186, 376]] } }, timers = [], seen = false, running = false;
    var TICKS = [0.06, 0.4, 0.52, 0.64, 0.76, 0.88];   // your pointer rests while you type, then keeps working
    // Each mode: what shows on the board, and when (as a share of the run).
    var PLAN = {
      focus: [{ x: 0.96, show: "back" }],
      listen: [{ x: 0.42, show: "dot" }, { x: 0.54, show: "bubble" }],
      team: [{ x: 0.4, show: "wright" }, { x: 0.5, show: "draft" }, { x: 0.74, show: "dot" }]
    };
    var av = function (c, l) { return '<b class="av" style="--c:' + c + '">' + l + "</b>"; };
    st.innerHTML =
      '<svg class="sc-lines" aria-hidden="true"><path id="scRel" pathLength="1"/></svg>' +
      '<article class="vc sc-card sc-src on" id="scSrc"><div class="k"><svg class="ki" aria-hidden="true"><use href="#i-msg"/></svg><span data-sc="srcK"></span></div><div class="b" data-sc="srcB"></div></article>' +
      // Your sticky note: you type your take on the source, and the crew answers what it says.
      '<article class="vc sc-card sc-note" id="scMine"><p data-sc="note"></p><span class="by"><b class="me" data-sc="me"></b></span></article>' +
      '<span class="sc-dot" id="scDot">' + crewAv("Critic") + "</span>" +
      '<div class="sc-bubble" id="scBubble" style="left:272px;top:44px;max-width:248px">' + crewAv("Critic") + '<p data-sc="critic"></p></div>' +
      '<article class="vc sc-card sc-back" id="scBack" style="left:300px;top:92px;width:222px"><div class="k"><svg class="ki" aria-hidden="true"><use href="#i-tray"/></svg><span data-sc="backK"></span></div><div class="t" data-sc="backT"></div>' +
        '<div class="sc-avs">' + crewAv("Scout") + crewAv("Critic") + crewAv("Wright") + "</div></article>" +
      '<article class="vc sc-card sc-draft" id="scDraft" style="left:304px;top:104px;width:206px"><div class="k"><svg class="ki" aria-hidden="true"><use href="#i-window"/></svg><span data-sc="draftK"></span><span class="by">' + crewAv("Wright", "") + '</span></div>' +
        '<div class="t"><span data-sc="draftT"></span></div><div class="sc-acts"><span data-sc="discard"></span><span class="keep" data-sc="keep"></span></div></article>';
    var mine = $("scMine"), bubble = $("scBubble"), back = $("scBack"), draft = $("scDraft"), dot = $("scDot"), src = $("scSrc"), rel = $("scRel"), relSvg = st.querySelector(".sc-lines");
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { snug(bubble.querySelector("p")); });

    var cur = {};
    function cursorEl(name, color) {
      if (cur[name]) return cur[name];
      var c = document.createElement("div");
      c.className = "cursor" + (name === "you" ? " you" : "");
      c.style.setProperty("--c", color);
      c.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2.5 1.8 15 8.4l-5.6 1.5-2.4 5.4Z"/></svg><span class="who"></span>';
      st.appendChild(c);
      return (cur[name] = c);
    }
    function glide(c, x, y, ms) {
      if (!c.classList.contains("on")) { c.style.setProperty("--mv", "0ms"); c.style.transform = "translate(" + (x + 50) + "px," + (y + 50) + "px)"; void c.offsetWidth; c.classList.add("on"); }
      c.style.setProperty("--mv", (ms || 600) + "ms"); c.style.transform = "translate(" + x + "px," + y + "px)";
    }
    function land(card, ox, oy) {
      var b = { x: card.offsetLeft, y: card.offsetTop, w: card.offsetWidth, h: card.offsetHeight };
      card.style.transition = "none";
      card.style.setProperty("--ox", ((ox - b.x - b.w / 2) * 0.32).toFixed(1) + "px");
      card.style.setProperty("--oy", ((oy - b.y - b.h / 2) * 0.32).toFixed(1) + "px");
      card.style.transformOrigin = (ox - b.x) + "px " + (oy - b.y) + "px";
      void card.offsetWidth; card.style.transition = "";
      card.classList.add("on");
    }
    function relabel() {
      var txt = { me: lang === "zh" ? "你" : "Y" };
      st.querySelectorAll("[data-sc]").forEach(function (e) { var k = e.getAttribute("data-sc"); if (k === "note" && typing) return; setCopy(e, txt[k] != null ? txt[k] : t("sc." + k), k === "critic" || k === "note" || k === "srcB" ? "w" : false); });
      requestAnimationFrame(link);
      snug(bubble.querySelector("p"));
      if (cur.you) cur.you.querySelector(".who").textContent = lang === "zh" ? "你" : "You";
      if (cur.wright) cur.wright.querySelector(".who").textContent = "Wright";
    }
    function mbox() { return { x: mine.offsetLeft, y: mine.offsetTop, w: mine.offsetWidth, h: mine.offsetHeight }; }
    // Two layouts: side by side when there's room, stacked on a phone so the cards stay readable.
    function fit() {
      L = LAY[boxEl.clientWidth < 480 ? "narrow" : "wide"];
      W = L.W; H = L.H;
      boxEl.style.aspectRatio = W + " / " + H;
      st.style.width = W + "px"; st.style.height = H + "px";
      var put = function (e, p) { e.style.left = p[0] + "px"; e.style.top = p[1] + "px"; if (p[2]) e.style.width = p[2] + "px"; };
      put(src, L.src); put(mine, L.mine); put(bubble, L.bubble.slice(0, 2)); bubble.style.maxWidth = L.bubble[2] + "px"; snug(bubble.querySelector("p")); put(back, L.back); put(draft, L.draft);
      // The Critic's pin sits exactly where its note's avatar will be, so the note opens out of it.
      put(dot, [L.bubble[0] + 2, L.bubble[1] + 3]); dot.setAttribute("data-tip", L.tip);
      relSvg.setAttribute("viewBox", "0 0 " + W + " " + H); relSvg.setAttribute("width", W); relSvg.setAttribute("height", H);
      st.style.transform = "scale(" + (boxEl.clientWidth / W) + ")";
      link();
    }
    // The line from the source to your sticky: drawn once the sticky is down.
    function link(draw) {
      var a = { x: src.offsetLeft, y: src.offsetTop, w: src.offsetWidth, h: src.offsetHeight }, b = mbox();
      // From under the source to the top of the sticky, a little in from their left edges.
      var x1 = a.x + 44, y1 = a.y + a.h, x2 = b.x + 34, y2 = b.y, k = Math.max(14, (y2 - y1) * 0.55);
      rel.setAttribute("d", "M" + x1 + " " + y1 + " C" + x1 + " " + (y1 + k) + "," + x2 + " " + (y2 - k) + "," + x2 + " " + y2);
      if (draw && !reduced) { rel.classList.remove("draw"); void rel.getBoundingClientRect(); rel.classList.add("draw"); }
    }

    // Typing into the sticky, one character at a time, with a caret; the finished line keeps its clause breaks.
    var typing = false, noteP = mine.querySelector("p");
    function type(startMs) {
      var full = t("sc.note"), chars = Array.from(full), step = lang === "zh" ? 85 : 34;
      typing = true; noteP.textContent = ""; mine.classList.add("typing");
      chars.forEach(function (c, i) { at(startMs + i * step, function () { noteP.textContent = chars.slice(0, i + 1).join(""); }); });
      at(startMs + chars.length * step + 380, function () { typing = false; mine.classList.remove("typing"); setCopy(noteP, full, "w"); });
    }
    function reset() {
      timers.forEach(clearTimeout); timers = [];
      if (typing) { typing = false; mine.classList.remove("typing"); setCopy(noteP, t("sc.note"), "w"); }
      [mine, bubble, back, draft, dot].forEach(function (e) { e.classList.remove("on"); });
      relSvg.classList.remove("on");
      Object.keys(cur).forEach(function (n) { cur[n].classList.remove("on"); });
    }
    function at(ms, fn) { timers.push(setTimeout(fn, ms)); }
    function show(what, instant) {
      if (what === "dot") dot.classList.add("on");
      if (what === "bubble") { bubble.classList.add("on"); if (!instant) stream(bubble.querySelector("p"), 180); }
      if (what === "back") instant ? back.classList.add("on") : land(back, W - 30, H - 30);
      if (what === "draft") { var mb = mbox(); if (instant) draft.classList.add("on"); else { land(draft, mb.x + mb.w * L.wr[0], mb.y + mb.h * L.wr[1]); stream(draft.querySelector(".t span"), 260); } }
      if (what === "wright" && !instant) {
        var w = cursorEl("wright", "var(--crew-wright)"), m = mbox(); relabel();
        glide(w, m.x + m.w * L.wr[0], m.y + m.h * L.wr[1], 520);
        at(1250, function () { w.classList.remove("on"); });
      }
    }
    // The end state of a mode, all at once: for reduced motion, and while the board is off screen.
    function still(mode) {
      reset(); mine.classList.add("on"); relSvg.classList.add("on"); rel.classList.remove("draw");
      PLAN[mode].forEach(function (e) { show(e.show, true); });
    }
    function play(mode) {
      if (reduced || !seen) { still(mode); return; }
      reset(); running = true; relabel();
      var you = cursorEl("you", "var(--label)"); relabel();
      var m = mbox(), P = function (fx, fy) { return [m.x + m.w * fx, m.y + m.h * fy]; };
      // You put the card down from its corner, then keep working on the empty board beside it: one small move
      // per tick, in a patch the crew never uses, so name tags never sit on words or on each other.
      var hops = L.hops.map(function (h, i) { return i ? h : P(h[0], h[1]); });
      glide(you, hops[0][0], hops[0][1], 0);
      noteP.textContent = ""; typing = true;
      at(240, function () { land(mine, hops[0][0], hops[0][1]); });
      at(420, function () { relSvg.classList.add("on"); link(true); });
      type(620);
      TICKS.forEach(function (x, i) {
        if (i) at(x * D, function () { glide(you, hops[i][0], hops[i][1], 420); });
      });
      PLAN[mode].forEach(function (e) { at(e.x * D, function () { show(e.show); }); });
      at(D + 300, function () { you.classList.remove("on"); running = false; });
    }

    fit(); relabel(); still("listen");
    window.addEventListener("resize", fit);
    boxEl.addEventListener("click", function () { play(crewMode); });
    if ("IntersectionObserver" in window && !reduced) {
      var sio = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting && !seen) { seen = true; sio.disconnect(); setTimeout(function () { play(crewMode); }, 300); } }); }, { threshold: 0.6 });
      sio.observe(boxEl);
    }
    return { play: play, relabel: relabel, idle: function () { return !running; } };
  })();

  // ---- Crew participation: the switch replays the small board it sits on ------------------------
  var crewMode = "listen", modesEl = $("modes"), modeBtns = Array.prototype.slice.call(modesEl.querySelectorAll("button"));
  function renderMode(focus) {
    modeBtns.forEach(function (b) {
      var on = b.dataset.mode === crewMode;
      b.setAttribute("aria-checked", on ? "true" : "false"); b.tabIndex = on ? 0 : -1;
      if (on) { slide(modesEl, b); if (focus) b.focus(); }
    });
    var desc = $("modeDesc"), next = t({ focus: "mode.focusd", listen: "mode.listend", team: "mode.teamd" }[crewMode]);
    if (desc.textContent === next) return;
    if (reduced || !desc.textContent) { desc.textContent = next; zhWords(desc); return; }
    clearTimeout(desc._swap); desc.classList.add("swap");
    desc._swap = setTimeout(function () { desc.textContent = next; zhWords(desc); desc.classList.remove("swap"); }, 110);
  }
  modeBtns.forEach(function (b, i) {
    b.addEventListener("click", function () { var was = crewMode; crewMode = b.dataset.mode; renderMode(false); if (was !== crewMode || scene.idle()) scene.play(crewMode); });
    b.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!d) return;
      e.preventDefault(); crewMode = modeBtns[(i + d + modeBtns.length) % modeBtns.length].dataset.mode; renderMode(true); scene.play(crewMode);
    });
  });
  window.addEventListener("resize", function () { renderMode(false); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { renderMode(false); });

  // ---- Get the app: one button, then a short form ---------------------------------------------------------
  // "Join the waitlist" opens a small dialog: email, which system (picked for you from the browser; a phone or
  // tablet can't tell, so nothing is picked there) and, in their own words, what it's for. All three are needed.
  // The ×, Esc or a click outside closes it without joining and keeps what was typed. Once a build is live for
  // the visitor's system, the button becomes its download.
  var form = $("waitlist"), email = $("email"), dlGo = $("dlGo"), openBtn = $("joinOpen");
  var dlg = $("more"), moreForm = $("moreForm"), useText = $("useText"), moreMsg = $("moreMsg"), osChips = $("osChips");
  var joinBtn = moreForm.querySelector("button[value=join]");
  if (CONFIG.demo) { $("demoGo").href = CONFIG.demo; $("demoGo").hidden = false; }
  var pick = { os: guessOS() }, sent = null, need = "";
  function guessOS() {
    var ua = navigator.userAgent || "", pf = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    if (/iPhone|iPad|iPod|Android/i.test(ua) || (/Mac/i.test(pf) && navigator.maxTouchPoints > 1)) return "";
    return /Mac/i.test(pf) ? "mac" : /Win/i.test(pf) ? "win" : "";
  }
  function renderPicks() {
    dlg.querySelectorAll(".pick").forEach(function (b) {
      var on = b.dataset.os === pick.os;
      b.setAttribute("aria-checked", on ? "true" : "false"); b.tabIndex = on || !pick.os && b.dataset.os === "mac" ? 0 : -1;
    });
    var url = pick.os && CONFIG.downloads[pick.os];
    form.classList.toggle("live", !!url && !sent);
    dlGo.hidden = !url || !!sent;
    if (url) { dlGo.href = url; dlGo.textContent = t("get.dlfor").replace("{os}", t("get." + pick.os)); }
    if (sent) {
      $("doneText").textContent = t("get.thanksos").replace("{os}", t("get." + sent.os));
      $("doneNote").textContent = t(sent.note).replace("{email}", sent.email);
    }
    $("emailHint").textContent = need === "get.bademail" || need === "get.needemail" ? t(need) : "";
    $("osHint").textContent = need === "get.needos" ? t(need) : "";
    $("useHint").textContent = need === "get.needuse" ? t(need) : "";
    moreMsg.textContent = need === "get.fail" || need === "get.closed" ? t(need) : "";
    moreMsg.classList.toggle("info", need === "get.closed");
    $("moreClose").setAttribute("aria-label", t("get.close"));
    ready();
  }
  function setNeed(key) {
    need = key;
    osChips.toggleAttribute("aria-invalid", key === "get.needos");
    if (key === "get.needuse") useText.setAttribute("aria-invalid", "true"); else useText.removeAttribute("aria-invalid");
    if (key === "get.bademail" || key === "get.needemail") email.setAttribute("aria-invalid", "true"); else email.removeAttribute("aria-invalid");
    renderPicks();
  }
  function post(data) {
    return fetch(CONFIG.waitlistEndpoint, { method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { if (!r.ok) throw new Error(r.status === 404 || r.status === 405 || r.status === 501 || r.status === 503 ? "closed" : r.status); });
  }
  var osBtns = Array.prototype.slice.call(dlg.querySelectorAll(".pick"));
  osBtns.forEach(function (b, i) {
    b.addEventListener("click", function () { pick.os = b.dataset.os; if (need === "get.needos") setNeed(""); renderPicks(); });
    b.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!d) return;
      e.preventDefault(); var n = osBtns[(i + d + osBtns.length) % osBtns.length]; pick.os = n.dataset.os; if (need === "get.needos") setNeed(""); renderPicks(); n.focus();
    });
  });
  // Join stays off until all three are there: a real-looking email, a system, and what it's for.
  function okEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
  // While Join is off, the line beside it says what's still missing, so a grey button is never a riddle.
  function ready() {
    var miss = [];
    if (!okEmail(email.value.trim())) miss.push(t("get.n.email"));
    if (!pick.os) miss.push(t("get.n.os"));
    if (!useText.value.trim()) miss.push(t("get.n.use"));
    joinBtn.disabled = busy || miss.length > 0;
    var sep = lang === "zh" ? "、" : ", ";
    var list = miss.length > 1 ? miss.slice(0, -1).join(sep) + t("get.and") + miss[miss.length - 1] : miss.join("");
    $("joinNeed").textContent = miss.length && !busy ? t("get.still").replace("{list}", list) : "";
  }
  var busy = false;
  email.addEventListener("input", function () { if ((need === "get.bademail" && okEmail(email.value.trim())) || need === "get.needemail") setNeed(""); ready(); });
  // A typo is pointed out when you leave the field, not while you're still typing.
  email.addEventListener("blur", function () { var v = email.value.trim(); if (v && !okEmail(v)) setNeed("get.bademail"); });
  useText.addEventListener("input", function () { if (need === "get.needuse" && useText.value.trim()) setNeed(""); ready(); });
  $("moreClose").addEventListener("click", function () { dlg.close("back"); });
  openBtn.addEventListener("click", function () {
    if (typeof dlg.showModal !== "function") return;
    setNeed(""); dlg.returnValue = ""; dlg.showModal(); email.focus();
  });
  // Join checks all three answers again, then signs up. The × in the corner, Esc or a click outside just close.
  moreForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (joinBtn.disabled) return;
    var use = useText.value.trim(), v = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setNeed(v ? "get.bademail" : "get.needemail"); email.focus(); return; }
    if (!pick.os) { setNeed("get.needos"); (osBtns[0]).focus(); return; }
    if (!use) { setNeed("get.needuse"); useText.focus(); return; }
    setNeed("");
    function joined(note) { sent = { os: pick.os, email: v, note: note }; dlg.close("join"); form.classList.add("sent"); renderPicks(); }
    if (!CONFIG.waitlistEndpoint) { setNeed("get.closed"); return; }
    busy = true; ready();
    post({ email: v, os: pick.os, use: use, lang: lang })
      .then(function () { joined("get.thanksd"); })
      .catch(function (err) { setNeed(err && err.message === "closed" ? "get.closed" : "get.fail"); })
      .then(function () { busy = false; ready(); });
  });
  dlg.addEventListener("close", function () { if (!sent) setNeed(""); });
  // Enter in a text field means Join, once Join is on.
  [email, useText].forEach(function (f) { f.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!joinBtn.disabled) moreForm.requestSubmit(joinBtn); } }); });
  dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close("back"); });

  applyCopy(true);
})();
