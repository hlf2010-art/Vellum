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
      "why.l1": "Day 1", "why.l2": "Day 3", "why.l3": "Day 9",
      "why.h1": "A chat, even with memory", "why.h2": "{brand}",
      "why.a1": "The reason you chose is 200 messages up", "why.b1": "Every decision keeps why you made it",
      "why.a2": "Monday's research never meets Thursday's news", "why.b2": "New information finds the decisions it affects",
      "why.a3": "It answers whatever you ask", "why.b3": "It speaks up when something doesn't add up",
      "why.a4": "Options you dropped scroll away", "why.b4": "Options you set aside keep their reason",
      "crew.title": "It speaks up when it matters. The rest of the time, you think.",
      "crew.agency": "It can challenge your decision. Only you can make it.",
      "mode.focus": "Focus", "mode.listen": "Quiet", "mode.team": "Teamwork",
      "mode.focusd": "Nothing interrupts you. What it notices waits until you're back.",
      "sc.wait": "waiting", "sc.backK": "While you focused", "sc.backT": "3 notes waiting",
      "sc.srcK": "Quote · Editor interview", "sc.srcB": "“Most of my time goes to finding the good shots the AI cut.”",
      "sc.note": "Editing is too slow. Ship one-click final cut.",
      "sc.critic": "The interview is about good shots getting cut, not speed. One click would cut more. Let editors pick the moments first?", "sc.draftK": "Prototype · draft", "sc.draftT": "One-click flow prototype", "sc.keep": "Keep", "sc.discard": "Discard",
      "mode.listend": "It speaks up only when something doesn't add up, with the evidence and a fix.",
      "mode.teamd": "It drafts alongside you. You keep what's good.",
      "modes.label": "How much AI joins in",
      "get.title": "Bring something you haven't figured out.",
      "get.l1": "Early builds for Mac and Windows are on the way.", "get.l2": "We'll email you the day yours is ready.",
      "get.os": "Preferred system", "get.mac": "macOS", "get.win": "Windows", "get.use": "What are you trying to figure out?", "get.email": "Email",
      "get.useph": "Whether to take a big client, what to build next…", "get.step": "Request early access", "get.close": "Close", "get.join": "Join",
      "get.still": "Still needed: {list}.", "get.n.email": "email", "get.n.os": "system", "get.n.use": "your question", "get.and": " and ",
      "get.privacy": "We only use this to tell you when your build is ready, and to learn what people bring. It isn't shared or sold.",
      "get.needos": "Pick a system first.", "get.needemail": "Where should we write to?", "get.needuse": "A few words on what you're figuring out.",
      "cta.waitlist": "Join the waitlist", "cta.demo": "Try the demo", "get.dlfor": "Download for {os}",
      "get.thanks": "You're on the list.", "get.thanksos": "You're on the list for {os}.",
      "get.thanksd": "We'll email {email} the day it's ready.",
      "get.closed": "Sign-ups open soon. Nothing was sent.",
      "get.bademail": "That doesn't look like an email address.",
      "get.fail": "That didn't go through. Try again in a moment.",
      "board.label": "A made-up story on a {brand} board: a designer deciding whether to take a six-month retainer",
      "lang.label": "Language", "theme.switch": "Switch theme", "steps.label": "Story steps",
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
      "why.l1": "第 1 天", "why.l2": "第 3 天", "why.l3": "第 9 天",
      "why.h1": "聊天，哪怕有记忆", "why.h2": "{brand}",
      "why.a1": "当初为什么这么选，在两百条消息之前", "why.b1": "每个决定，都记着当时为什么",
      "why.a2": "周一的调研，碰不到周四的新消息", "why.b2": "新信息会找到它影响的决定",
      "why.a3": "你问什么，它答什么", "why.b3": "发现说不通的地方，才开口",
      "why.a4": "没选的方案，随着对话滑走", "why.b4": "没选的方案，理由也留着",
      "crew.title": "该开口时开口，​其余时间，留给你想。",
      "crew.agency": "它可以质疑你的决定，但决定只能由你来做。",
      "mode.focus": "专注模式", "mode.listen": "安静模式", "mode.team": "协作模式",
      "mode.focusd": "绝不打扰。有发现先记下，等你回来再说。",
      "sc.wait": "条待看", "sc.backK": "专注期间", "sc.backT": "记下了 3 条",
      "sc.srcK": "原话 · 剪辑师访谈", "sc.srcB": "“最花时间的，是把 AI 剪掉的好镜头一个个找回来。”",
      "sc.note": "剪辑太费时间，那就做一键成片。",
      "sc.critic": "访谈说的是好镜头被剪掉，不是剪得慢。一键成片只会剪掉更多。先让剪辑师自己挑高光？", "sc.draftK": "原型 · 草稿", "sc.draftT": "一键成片流程原型", "sc.keep": "保留", "sc.discard": "丢弃",
      "mode.listend": "平时不出声，发现说不通才开口，带着依据和改法。",
      "mode.teamd": "和你一起起草，好的留下就行。",
      "modes.label": "AI 的参与程度",
      "get.title": "带上一件你还没想清楚的事。",
      "get.l1": "Mac 和 Windows 内测版即将推出。", "get.l2": "留下邮箱，上线第一时间通知你。",
      "get.os": "常用系统", "get.mac": "macOS", "get.win": "Windows", "get.use": "你最近在想的是什么事？", "get.email": "邮箱",
      "get.useph": "比如：要不要接一个大客户、下一步做什么……", "get.step": "申请内测资格", "get.close": "关闭", "get.join": "提交",
      "get.still": "还差{list}。", "get.n.email": "邮箱", "get.n.os": "系统", "get.n.use": "你在想的事", "get.and": "和",
      "get.privacy": "这些信息只用来通知你内测版何时可用，也帮我们了解大家在想什么。不会分享或出售。",
      "get.needos": "请先选择系统。", "get.needemail": "请填写邮箱。", "get.needuse": "简单说说你在想的事。",
      "cta.waitlist": "加入内测", "cta.demo": "在线体验", "get.dlfor": "下载 {os} 版",
      "get.thanks": "你已加入内测名单。", "get.thanksos": "你已加入 {os} 版内测名单。",
      "get.thanksd": "上线后，我们会第一时间发邮件到 {email}。",
      "get.closed": "报名通道即将开放，本次信息未提交。",
      "get.bademail": "邮箱格式好像不对。",
      "get.fail": "提交失败，请稍后再试。",
      "board.label": "{brand} 白板上的虚构故事：一位设计师要不要接半年长约",
      "lang.label": "语言 Language", "theme.switch": "切换深色或浅色外观", "steps.label": "故事步骤",
      "title": "{brand}：为那些你还没有想清楚的事情"
    }
  };

  // The hero board: one person, one real-world call, before and after. A solo designer is offered a six-month
  // retainer while building their own product. Story beats only: no feature tour. Day 9 is the point: news that
  // arrives later finds the decision it affects (the app's board check on a "Reopen if" sign), which a chat can't do.
  // It is a made-up story, and the board says so; every move on it is one the app makes today.
  var BOARD = {
    en: {
      steps: ["Before", "The real question", "Options", "Decision", "Day 9"],
      captions: [
        "It starts as a knot. Nobody asks you to untangle it first.",
        "Underneath, a sharper question.",
        "Three ways out. One gets challenged, with evidence and a fix.",
        "You pick B. Why, and when to rethink it, stay with it.",
        "Day 9. The news finds the decision it affects. In a chat, it would just be the next message."
      ],
      reopened: "Reopened. Nine days of thinking, all still here.",
      held: "Still holds. Your reason now sits next to the news.",
      story: "A made-up story. Every move on this board is one the app makes today.",
      cards: {
        e1: { k: "Your words", b: "An agency wants me three days a week for six months. Good money. But my own product would stall again. Or is that an excuse?", by: "You" },
        e2: { k: "Observed", t: "Budget", b: "Savings cover seven months.", by: "You" },
        e3: { k: "Quote", t: "Lin, freelance since last year", b: "Three client days ate the other two.", by: "You" },
        j1: { k: "Judgment", t: "The real question: can the product survive the next six months?", b: "Money is how. The product is what.", by: "You" },
        dA: { k: "Option", t: "Take the retainer", b: "Three days a week. The product gets the rest.", by: "You" },
        dB: { k: "Option", t: "Smaller projects", b: "Two client days. The product keeps three.", by: "You" },
        dC: { k: "Option", t: "Product full time", b: "Live on savings. No client work.", by: "You" },
        st: { k: "Critic", b: "A assumes there’s energy left after client days. Lin’s note says there wasn’t. Ask for two days instead?" },
        dc: { k: "Decision", t: "Smaller projects. The product gets my best days.", by: "You", rests: "Rests on", aside: "Not chosen", sign: "Reopen if",
              ev: ["Seven months of savings", "“Ate the other two.”"], A: "Take the retainer", C: "Product full time", signv: "Savings drop to four months" },
        pB: { k: "Next step", t: "Send two proposals by Friday", b: "Fixed scope, two days a week each.", by: "You" },
        n1: { k: "Observed · new", t: "Day 9", b: "Neither proposal landed. Savings now cover four months.", by: "You" }
      },
      adopted: "Keeps the product alive and still pays some bills.",
      adopt: "Adopt", adoptedStamp: "Adopted",
      asideA: "<strong>Not chosen.</strong> Best money, but Lin’s note says the product stalls.",
      asideC: "<strong>Not chosen.</strong> All in, on a seven-month fuse.",
      back: "Back in play",
      flagH: "It hits a sign you said would reopen it",
      reopen: "Reopen", holds: "Still holds",
      heldNote: "Still holds. Fix: one more round of proposals first.",
      sheet: { head: ["Budget", ""], rows: [[1, "Savings", "$42k"], [2, "Spend a month", "$6k"], [3, "[[Runway]]", "[[7 mo]]"]] },
      reopenedNote: "Reopened. A is back, at two days a week.",
      supports: "supports", counters: "counters", refines: "refines"
    },
    zh: {
      steps: ["起点", "真正的问题", "选项", "决定", "第 9 天"],
      captions: [
        "一开始只是一团乱麻。不用先理清楚。",
        "理着理着，真正的问题浮了上来。",
        "三条路。其中一条被质疑，有依据，也有改法。",
        "你选了 B。为什么选、什么时候该重想，都跟着它。",
        "第 9 天。新消息自己找到了它影响的那个决定。换作聊天，它只是下一条消息。"
      ],
      reopened: "已重新考虑。九天的思路，一条没丢。",
      held: "仍然成立。你的理由和新消息放在了一起。",
      story: "虚构的故事。白板上的每一步，App 现在都做得到。",
      cards: {
        e1: { k: "你的原话", b: "有家公司想请我每周去三天，签半年。钱不少。可自己的产品又要停了。还是说，这只是借口？", by: "你" },
        e2: { k: "实测", t: "预算", b: "存款够撑七个月。", by: "你" },
        e3: { k: "原话", t: "阿林，去年开始接私活", b: "接三天活，另外两天也没了。", by: "你" },
        j1: { k: "判断", t: "真正的问题：接下来半年，产品还能不能活下去？", b: "钱是手段，产品才是目的。", by: "你" },
        dA: { k: "选项", t: "接下长约", b: "每周三天，剩下的给产品。", by: "你" },
        dB: { k: "选项", t: "接小项目", b: "客户两天，产品留三天。", by: "你" },
        dC: { k: "选项", t: "全职做产品", b: "靠存款，不接活。", by: "你" },
        st: { k: "Critic", b: "A 默认接完三天活还有精力。阿林的话说明并没有。先谈每周两天？" },
        dc: { k: "决定", t: "接小项目。最好的时间留给产品。", by: "你", rests: "依据", aside: "没选", sign: "出现这些就重开",
              ev: ["存款撑七个月", "“另外两天也没了。”"], A: "接下长约", C: "全职做产品", signv: "存款只够撑四个月" },
        pB: { k: "下一步", t: "周五前发出两份报价", b: "固定范围，每份每周两天。", by: "你" },
        n1: { k: "实测 · 新", t: "第 9 天", b: "两份报价都没成。存款只够撑四个月了。", by: "你" }
      },
      adopted: "产品不停，账单也有着落。",
      adopt: "采纳", adoptedStamp: "已采纳",
      asideA: "<strong>没选。</strong>钱最多，但阿林的经历说明产品会停。",
      asideC: "<strong>没选。</strong>全情投入，只有七个月。",
      back: "重新考虑",
      flagH: "它碰到了你写下的重开条件",
      reopen: "重新考虑", holds: "仍然成立",
      heldNote: "仍然成立。改进：先再发一轮报价。",
      sheet: { head: ["预算", ""], rows: [[1, "存款", "¥30 万"], [2, "每月开销", "¥4 万"], [3, "[[还能撑]]", "[[7 个月]]"]] },
      reopenedNote: "已重新考虑。A 回来了，改成每周两天。",
      supports: "支持", counters: "反对", refines: "细化"
    }
  };

  // A quote shows where it came from: who said it, and the recording it was transcribed from.
  var WAVE = (function () {
    var h = [5, 9, 6, 12, 8, 14, 7, 10, 13, 6, 9, 11, 5, 8, 12, 7, 10, 6], o = '<span class="wave" aria-hidden="true"><i class="pl"></i>';
    h.forEach(function (v, i) { o += '<i class="w' + (i < 7 ? " on" : "") + '" style="height:' + v + 'px"></i>'; });
    return o + "</span>";
  })();

  var lang = root.lang === "zh-CN" ? "zh" : "en";
  // A language may leave a slot empty on purpose ("" is a value, not a gap), so only a missing key falls back to English.
  function has(key) { return !!T[lang] && Object.prototype.hasOwnProperty.call(T[lang], key); }
  function t(key) { var v = has(key) ? T[lang][key] : T.en[key]; return (v == null ? "" : String(v)).replace(/\{brand\}/g, BRAND); }
  // Chinese may break between any two characters, which in a short line can split a word (剪/辑师).
  // With clauses on, each clause stays whole and lines break between clauses; a clause too long for the line still wraps.
  var ZHW = new RegExp("(一键成片|同一个人|最花时间|要保留吗|剪辑师|好镜头|一个个|找回来|被剪掉|剪得慢|挑高光|能留下|说的是|剪掉的|时间|剪辑|太费|那就|访谈|不是|只会|剪掉|更多|先让|自己|差评|其实|发的|如果|成立|粗剪|方案|原型|好了|没有|任何|证据|说明|想要)", "g");
  function setCopy(el, v, clauses) {
    // "w": Chinese breaks only between words (一键成片 stays whole), so lines still fill the card. Browsers' own word
    // segmentation is uneven, so the card copy's words are listed (longest first).
    if (lang === "zh" && clauses === "w") { el.innerHTML = esc(v).replace(ZHW, '<span class="w">$1</span>'); return; }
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
    });
    $("langSel").value = lang;
    document.title = t("title");
    $("langSel").setAttribute("aria-label", t("lang.label"));
    $("themeBtn").setAttribute("aria-label", t("theme.switch"));
    $("steps").setAttribute("aria-label", t("steps.label"));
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
  var board = (function () {
    var el = $("board"), stage = $("stage"), svg = $("lines"), stepsEl = $("steps"), caption = $("caption"), replayBtn = $("replay"), hint = $("boardHint");

    // Card positions in board units: [x, y, width]. Wide reads left to right; mid and narrow read top to bottom.
    var LAYOUT = {
      wide: { w: 1180, h: 768, loop: 18, max: 1.2, pos: {
        e1: [28, 36, 212], e2: [28, 262, 212], e3: [28, 520, 212],
        st: [312, 36, 200], j1: [300, 284, 232],
        dA: [584, 36, 236], dB: [584, 284, 244], dC: [584, 590, 236],
        dc: [880, 24, 284], pB: [880, 316, 252], n1: [880, 486, 236]
      } },
      mid: { w: 760, h: 1120, loop: 15, max: 1.1, pos: {
        e1: [20, 24, 228], e2: [266, 24, 228], e3: [512, 24, 228],
        st: [40, 254, 196], j1: [266, 262, 228],
        dA: [20, 480, 228], dB: [266, 480, 228], dC: [512, 480, 228],
        dc: [20, 790, 228], pB: [266, 790, 228], n1: [512, 790, 228]
      } },
      narrow: { w: 380, h: 1430, loop: 9, max: 1.12, pos: {
        e1: [12, 14, 172], e2: [196, 14, 172], e3: [12, 222, 172],
        j1: [196, 222, 172], st: [20, 380, 158],
        dA: [196, 420, 172], dB: [12, 664, 356],
        dC: [12, 900, 172], dc: [196, 900, 172],
        pB: [12, 1110, 172], n1: [12, 1262, 172]
      } }
    };
    var RELS = [
      { a: "e1", b: "j1", type: "refines", at: 1, tag: true },
      { a: "e2", b: "j1", type: "related", at: 1 },
      { a: "e3", b: "j1", type: "related", at: 1 },
      { a: "j1", b: "dA", type: "related", at: 2 },
      { a: "j1", b: "dB", type: "related", at: 2 },
      { a: "j1", b: "dC", type: "related", at: 2 },
      { a: "st", b: "dA", type: "counters", at: 2 },
      { a: "e3", b: "st", type: "related", at: 2 },
      { a: "dB", b: "dc", type: "related", at: 3 },
      { a: "dB", b: "pB", type: "related", at: 3 },
      { a: "pB", b: "n1", type: "related", at: 4 },
      { a: "n1", b: "dB", type: "counters", at: 4, tag: true, hit: true }
    ];
    var SHOW = { e1: 0, e2: 1, e3: 1, j1: 1, dA: 2, dB: 2, dC: 2, st: 2, dc: 3, pB: 3, n1: 4 };
    // Spotlight: each step lights only what it is about. What those cards touch stays half lit, so you still
    // see where they sit; everything else steps back but stays readable. Pointing at a card overrides it.
    var LIT = { 0: ["e1"], 1: ["e2", "e3", "j1"], 2: ["dA", "dB", "dC", "st"], 3: ["dB", "dc", "pB"], 4: ["n1", "dc"] };
    var CTX = { 3: ["dA", "dC"] };
    var litSet = {}, spotOne = null, spotT = 0;
    // While a step is being built, the light follows the card that just landed; once it is all down, the
    // whole step lights up together.
    function spotlight(id, settleAfter) {
      spotOne = id; light();
      clearTimeout(spotT);
      if (settleAfter) spotT = setTimeout(function () { spotOne = null; light(); }, settleAfter);
    }
    function light() {
      var lit = {}, ctx = {};
      (LIT[step] || []).forEach(function (id) { lit[id] = 1; });
      if (step === 4 && !holdFlag) lit.dB = 1;
      if (spotOne && lit[spotOne]) Object.keys(lit).forEach(function (k) { if (k !== spotOne) { delete lit[k]; ctx[k] = 1; } });
      (CTX[step] || []).forEach(function (id) { ctx[id] = 1; });
      RELS.forEach(function (r) { if (lit[r.a]) ctx[r.b] = 1; if (lit[r.b]) ctx[r.a] = 1; });
      litSet = lit;
      el.classList.toggle("b-back", !lit.dB);           // the marker loop belongs to B: it steps back with it
      Object.keys(cards).forEach(function (id) {
        cards[id].classList.toggle("lit", !!lit[id]);
        cards[id].classList.toggle("ctx", !lit[id] && !!ctx[id]);
      });
      svg.querySelectorAll("path[data-a]").forEach(function (p) { p.classList.toggle("lit", !!(lit[p.dataset.a] || lit[p.dataset.b])); });
      stage.querySelectorAll(".rel-tag[data-a]").forEach(function (g) { g.classList.toggle("lit", !!(lit[g.dataset.a] || lit[g.dataset.b])); });
      el.classList.add("spotlit");
    }
    var KI = { e1: "sticky", e2: "eye", e3: "quote", j1: "judge", dA: "fork", dB: "fork", dC: "fork", st: "critic", dc: "decide", pB: "check", n1: "eye" };
    var CREW = { "Scout": 1, "Strategist": 1, "Wright": 1 };
    var mode = null, scale = 1, step = -1, timer = null, playing = false, played = false, resolved = null, dragged = false;
    var cards = {}, moved = {}, paths = {}, loop = null, later = [];
    // Choreography: cards the director is still holding back, and who is on the board right now.
    var held = {}, holdDecide = false, holdAdopt = false, holdFlag = false, holdSign = false, shownAt = {}, cursors = {};
    var track = $("track"), pinned = false, stepPx = 400, pinTop = 80, decidedAt = 0;

    function L() { return BOARD[lang]; }
    function soon(fn, ms) { later.push(setTimeout(fn, ms)); }
    function clearLater() { later.forEach(clearTimeout); later = []; }

    function build() {
      Object.keys(SHOW).forEach(function (id) {
        var c = document.createElement("div");
        c.className = "vc bcard";
        if (id === "j1" || id[0] === "d") c.classList.add("ink");
        if (id === "dc") c.classList.add("dec");
        if (id === "e1") c.classList.add("sticky");
        if (id === "st") c.classList.add("crew-note");
        if (id === "e3") c.classList.add("quote");
        var pic = { e2: '<table class="xl" aria-hidden="true"></table>' }[id];
        if (pic) c.classList.add("has-media");
        c.dataset.id = id;
        c.innerHTML = (pic ? '<div class="media xl-wrap">' + pic + "</div>" : "") + '<div class="k"><svg class="ki" aria-hidden="true"><use href="#i-' + KI[id] + '"/></svg><span class="kk"></span>' + (id === "st" ? '<span class="by">' + crewAv("Critic", "") + "</span>" : (id === "dB" ? '<span class="stamp" aria-hidden="true"></span>' : "") + '<span class="by"></span>') + "</div>" +
          (id === "e3" ? '<div class="b"></div><div class="cite"><div class="t"></div>' + WAVE + "</div>" :
          // The decision record: what was decided, what it rests on, what was not chosen. Reasons stay on A and C.
          id === "dc" ? '<div class="t"></div><dl class="rec"><dt class="r1"></dt><dd class="ev"></dd><dt class="r2"></dt><dd class="ns"></dd><dt class="r3"></dt><dd class="sg"></dd></dl>' :
          (id === "st" || id === "e1" || pic ? "" : '<div class="t"></div>') + '<div class="b"></div>') +
          (id === "dA" || id === "dC" ? '<div class="veil"></div><div class="note"></div><span class="back-chip"><svg class="ki" aria-hidden="true"><use href="#i-retry"/></svg><span></span></span>' : "") +
          // The chosen card shows one line; why it was chosen and what you can do open on hover, focus or tap.
          (id === "dB" ? '<div class="flag"><div class="fh"></div></div><div class="more"><div class="mi"><div class="note"></div><div class="fb" role="group"><button type="button" class="reopen"></button><button type="button" class="holds"></button></div></div></div>' : "");
        stage.appendChild(c);
        cards[id] = c;
        drag(c);
      });
      // Touch has no hover: a tap opens the chosen card. Lines and the loop follow it as it grows.
      cards.dB.addEventListener("click", function (e) { if (!canHover && !e.target.closest("button")) cards.dB.classList.toggle("open"); });
      if (window.ResizeObserver) new ResizeObserver(function () { requestAnimationFrame(function () { drawLines(false); }); }).observe(cards.dB);
      cards.dB.querySelector(".reopen").addEventListener("click", function (e) { e.stopPropagation(); resolve("reopen"); });
      cards.dB.querySelector(".holds").addEventListener("click", function (e) { e.stopPropagation(); resolve("holds"); });
      var icons = ["sticky", "judge", "fork", "decide", "retry"];
      L().steps.forEach(function (_, i) {
        var li = document.createElement("li");
        li.innerHTML = '<button type="button"><svg class="ic" aria-hidden="true"><use href="#i-' + icons[i] + '"/></svg><span class="lbl"></span></button>';
        li.firstChild.addEventListener("click", function () {
          if (pinned) { window.scrollTo({ top: window.scrollY + track.getBoundingClientRect().top - pinTop + i * stepPx + 2, behavior: reduced ? "auto" : "smooth" }); return; }
          stop(); played = true; resolved = null; stepTo(i, true);
        });
        stepsEl.appendChild(li);
      });
      replayBtn.addEventListener("click", function () { reset(); play(); });
    }

    function relabel() {
      var l = L();
      Object.keys(cards).forEach(function (id) {
        var c = cards[id], d = l.cards[id];
        var letter = { dA: "A", dB: "B", dC: "C", dc: "B" }[id];
        c.querySelector(".kk").textContent = d.k;
        var tt = c.querySelector(".t");
        if (tt) tt.innerHTML = (letter ? '<span class="chip ' + letter + '">' + letter + "</span>" : "") + '<span class="tt">' + esc(d.t) + "</span>";
        var bb = c.querySelector(".b"); if (bb) bb.textContent = d.b;
        var by = c.querySelector(".by");
        if (by && d.by) {
          var who = d.by.split(" + ");
          by.innerHTML = who.map(function (w) {
            if (CREW[w]) return crewAv(w, "");
            return '<b class="me">' + esc(w === "你" ? "你" : w.charAt(0)) + "</b>";
          }).join("");
          by.title = d.by; by.setAttribute("role", "img"); by.setAttribute("aria-label", d.by);
        }
      });
      var dc = l.cards.dc, ek = ["eye", "quote"];
      cards.dc.querySelector(".r3").textContent = dc.sign;
      cards.dc.querySelector(".sg").innerHTML = "<span>" + esc(dc.signv) + "</span>";
      cards.dc.querySelector(".r1").textContent = dc.rests;
      cards.dc.querySelector(".r2").textContent = dc.aside;
      cards.dc.querySelector(".ev").innerHTML = dc.ev.map(function (e, i) { return '<span class="pill"><svg class="ki" aria-hidden="true"><use href="#i-' + ek[i] + '"/></svg>' + esc(e) + "</span>"; }).join("");
      cards.dc.querySelector(".ns").innerHTML = ["A", "C"].map(function (k) { return '<span class="pill off"><span class="chip ' + k + '">' + k + "</span>" + esc(dc[k]) + "</span>"; }).join("");
      cards.e2.querySelector(".xl").innerHTML = '<tr><th></th><th>' + esc(l.sheet.head[0]) + "</th><th>" + esc(l.sheet.head[1]) + "</th></tr>" +
        l.sheet.rows.map(function (r) {
          var hit = r[1].indexOf("[[") > -1, tx = esc(r[1]).replace(/\[\[(.+?)\]\]/g, "<mark>$1</mark>");
          return '<tr' + (hit ? ' class="hit"' : "") + '><td class="n">' + r[0] + '</td><td class="tx">' + tx + '</td><td class="st">' + esc(r[2]).replace(/\[\[(.+?)\]\]/g, "<mark>$1</mark>") + "</td></tr>";
        }).join("");
      cards.dB.querySelector(".fh").textContent = resolved === "holds" ? l.heldNote : resolved === "reopen" ? l.reopenedNote : l.flagH;
      cards.dB.querySelector(".reopen").textContent = l.reopen;
      cards.dB.querySelector(".holds").textContent = l.holds;
      ["dA", "dC"].forEach(function (id) { cards[id].querySelector(".back-chip span").textContent = l.back; });
      cards.dB.querySelector(".note").innerHTML = l.adopted;
      cards.dB.querySelector(".stamp").innerHTML = '<span class="s-a">' + esc(l.adopt) + '</span><span class="s-b"><svg class="ki" aria-hidden="true"><use href="#i-check"/></svg>' + esc(l.adoptedStamp) + "</span>";
      cards.dA.querySelector(".note").innerHTML = l.asideA;
      cards.dC.querySelector(".note").innerHTML = l.asideC;
      stepsEl.querySelectorAll(".lbl").forEach(function (s, i) { s.textContent = l.steps[i]; });
      stepsEl.querySelectorAll("button").forEach(function (b, i) { b.setAttribute("aria-label", (i + 1) + ". " + l.steps[i]); });
      el.setAttribute("aria-label", t("board.label"));
      $("storyNote").textContent = l.story;
      setCaption(false);
      layout();
    }

    function setCaption(animate) {
      var l = L();
      var text = step < 0 ? "" : resolved === "reopen" ? l.reopened : resolved === "holds" ? l.held : l.captions[step];
      if (caption.textContent === text) return;
      caption.textContent = text;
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
      if (canPin !== pinned) { pinned = canPin; track.classList.toggle("pinned", pinned); replayBtn.hidden = pinned || !(step === 4 && !playing); }
      stage.style.width = lay.w + "px"; stage.style.height = lay.h + "px";
      stage.style.left = Math.round((bw - lay.w * scale) / 2) + "px";
      stage.style.transform = "scale(" + scale + ")";
      el.style.height = Math.round(lay.h * scale) + "px";
      if (pinned) {
        stepPx = Math.round(Math.max(260, window.innerHeight * 0.48));
        track.style.setProperty("--pin-top", pinTop + "px");
        track.style.height = (el.parentNode.offsetHeight + stepPx * 4 + Math.round(stepPx * 2.4) + Math.round(window.innerHeight * 0.08)) + "px";
      } else track.style.height = "";
      svg.setAttribute("viewBox", "0 0 " + lay.w + " " + lay.h);
      svg.setAttribute("width", lay.w); svg.setAttribute("height", lay.h);
      Object.keys(cards).forEach(function (id) {
        var p = moved[id] || lay.pos[id], c = cards[id];
        c.style.left = p[0] + "px"; c.style.top = p[1] + "px"; c.style.width = lay.pos[id][2] + "px";
      });
      drawLines(false);
    }

    function box(id) { var c = cards[id]; return { x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight }; }

    function drawLines(animateNew) {
      RELS.forEach(function (r, i) {
        var key = "r" + i, p = paths[key];
        var seen = step >= r.at && cards[r.a].classList.contains("on") && cards[r.b].classList.contains("on");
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
          svg.appendChild(path);
          p = paths[key] = { path: path };
          if (fresh && !reduced) {
            var hit = r.hit && el.classList.contains("climax"), cls = hit ? "draw-hit" : "draw";
            path.setAttribute("pathLength", "1"); path.classList.add(cls);
            setTimeout(function () { path.removeAttribute("pathLength"); path.classList.remove(cls); }, hit ? 1450 : 800);
            if (r.type === "counters") p.pen = hit ? { type: r.type, dur: 1100, delay: 250 } : { type: r.type, dur: 750, delay: 0 };
          }
          if (r.tag && !(mode === "narrow" && r.a === "n1")) {
            var tag = document.createElement("span");
            tag.className = "rel-tag " + r.type;
            tag.dataset.a = r.a; tag.dataset.b = r.b;
            stage.appendChild(tag);
            p.tag = tag;
            requestAnimationFrame(function () { requestAnimationFrame(function () { tag.classList.add("on"); }); });
          }
        }
        p.path.setAttribute("d", g.d);
        if (p.pen) { pen(p.path, p.pen.type, p.pen.dur, p.pen.delay); p.pen = null; }
        p.path.classList.toggle("dim", step >= 3 && !resolved && r.type === "related" && r.b !== "dB");
        p.path.classList.toggle("lit", !!(litSet[r.a] || litSet[r.b]));
        if (p.tag) { p.tag.textContent = L()[r.type]; p.tag.style.left = g.m.x + "px"; p.tag.style.top = g.m.y + "px"; p.tag.classList.toggle("lit", !!(litSet[r.a] || litSet[r.b])); }
      });
      drawLoop(animateNew);
    }

    // A marker loop around the chosen card, like circling it on a whiteboard.
    function drawLoop(animate) {
      var want = step >= 3 && resolved !== "reopen" && !holdDecide;
      if (!want) { if (loop) { var lp0 = loop; loop = null; lp0.classList.add("out"); setTimeout(function () { lp0.remove(); }, 240); } return; }
      var b = box("dB"), m = LAYOUT[mode].loop, cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + m, ry = b.h / 2 + m;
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
        if (animate && !reduced) {
          loop.setAttribute("pathLength", "1"); loop.classList.add("draw-slow");
          var lp = loop; setTimeout(function () { lp.removeAttribute("pathLength"); lp.classList.remove("draw-slow"); }, 1500);
          if (cursors.you && cursors.you.classList.contains("on")) requestAnimationFrame(function () { trace(lp); });
        }
      }
      loop.setAttribute("d", d);
      loop.setAttribute("transform", "rotate(-1.4 " + cx.toFixed(1) + " " + cy.toFixed(1) + ")");
    }

    // ---- The director: who does what, when a step plays ---------------------------------------------
    var easeIO = function (k) { return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
    var PEN = { refines: "var(--label-3)", supports: "color-mix(in srgb, var(--ok) 80%, transparent)", counters: "var(--danger)", related: "var(--label-3)" };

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

    var CREWMADE = { st: 1 };   // written by AI, so it streams in; your own cards land whole
    var WHO = { you: "var(--label)", scout: "var(--crew-scout)", strategist: "var(--crew-strategist)", critic: "var(--crew-critic)", wright: "var(--crew-wright)" };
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
      if (CREWMADE[id]) { stream(c.querySelector(".t .tt"), 120); stream(c.querySelector(".b"), id === "st" ? 160 : 420); }
      requestAnimationFrame(function () { drawLines(true); });
    }

    // Your cursor circles the chosen card, the way you'd circle it with a marker.
    function trace(path) {
      var c = cursor("you"), len = path.getTotalLength(), t0 = performance.now() + 300, dur = 1150;
      c.style.setProperty("--mv", "0ms");
      (function f(now) {
        if (!c.classList.contains("on") || !path.isConnected) return;
        var k = Math.max(0, Math.min(1, (now - t0) / dur)), pt = path.getPointAtLength(easeIO(k) * len);
        var m = path.getCTM ? path.transform.baseVal.consolidate() : null, x = pt.x, y = pt.y;
        if (m) { var q = m.matrix; x = q.a * pt.x + q.c * pt.y + q.e; y = q.b * pt.x + q.d * pt.y + q.f; }
        c.style.transform = "translate(" + x + "px," + y + "px)"; c._p = [x, y];
        if (k < 1) requestAnimationFrame(f);
      })(performance.now());
    }

    // Bring the board to step n. One step forward plays its choreography; anything else just moves there.
    function stepTo(n, animate) {
      clearLater();
      clearTimeout(spotT); spotOne = null;
      held = {}; holdDecide = false; holdAdopt = false; holdFlag = false; holdSign = false;
      el.classList.remove("lull", "climax");
      var choreo = animate && !reduced && (n === step + 1 || (n === 4 && step < 4));
      if (!choreo) { leaveAll(); go(n, animate); if (n === 4) settle(); return; }
      if (n === 4 && step < 3) go(3, false); else if (step >= 0) go(step, false);   // finish whatever the last step was still doing
      leaveAll();
      ({ 0: evidence, 1: judgment, 2: directions, 3: decision, 4: news })[n]();
    }
    // Before: only your own words, put down whole. Nothing on the board answers yet.
    function evidence() {
      held = { e1: 1 }; go(0, true);
      moveTo("you", spot("e1")[0], spot("e1")[1], function () {
        press("you", function () { reveal("e1", spot("e1")); spotlight("e1", 1500); leave("you", 900); });
      });
    }
    // You add what you know, then say what it is really about.
    function judgment() {
      held = { e2: 1, e3: 1, j1: 1 }; go(1, true);
      moveTo("you", spot("e2")[0], spot("e2")[1], function () {
        press("you", function () {
          reveal("e2", spot("e2")); spotlight("e2");
          soon(function () {
            moveTo("you", spot("e3")[0], spot("e3")[1], function () {
              press("you", function () {
                reveal("e3", spot("e3")); spotlight("e3");
                soon(function () {
                  moveTo("you", spot("j1")[0], spot("j1")[1], function () { press("you", function () { reveal("j1", spot("j1")); spotlight("j1", 1400); leave("you", 900); }); });
                }, 420);
              });
            });
          }, 380);
        });
      });
    }
    // Your three options; the Critic answers the tempting one, citing what is already on the board.
    function directions() {
      held = { dA: 1, dB: 1, dC: 1, st: 1 }; go(2, true);
      var o = mid("j1");
      moveTo("you", o[0], o[1], function () {
        press("you", function () {
          ["dA", "dB", "dC"].forEach(function (id, i) { soon(function () { reveal(id, o); }, i * 120); });
          leave("you", 700);
        });
      });
      soon(function () {
        moveTo("critic", spot("st")[0], spot("st")[1], function () { press("critic", function () { reveal("st", spot("st")); spotlight("st", 2200); leave("critic", 1100); }); });
      }, 1300);
    }
    // You circle B. The decision is written down beside it, with when to rethink it, then the next step.
    function decision() {
      holdDecide = true; holdAdopt = true; held = { dc: 1, pB: 1 }; go(3, true);
      moveTo("you", spot("dB")[0], spot("dB")[1], function () {
        press("you", function () {
          holdDecide = false; go(3, true);   // circled: B is picked, not yet adopted
          soon(function () {
            var s = stampAt();
            moveTo("you", s[0], s[1], function () {
              press("you", function () {
                holdAdopt = false; go(3, true);   // adopted, on purpose
                soon(function () { reveal("dc", mid("dB")); spotlight("dc"); }, 450);
                soon(function () {
                  moveTo("you", spot("pB")[0], spot("pB")[1], function () {
                    press("you", function () { reveal("pB", spot("pB")); spotlight("pB", 1500); leave("you", 900); });
                  });
                }, 1100);
              });
            });
          }, 1650);
        });
      });
    }
    // Where the Adopt stamp sits, in board units.
    function stampAt() {
      var r = cards.dB.querySelector(".stamp").getBoundingClientRect(), o = stage.getBoundingClientRect();
      return [(r.left - o.left + r.width * 0.42) / scale, (r.top - o.top + r.height * 0.62) / scale];
    }
    function news() {
      held = { n1: 1 }; holdFlag = true; holdSign = true; go(4, true);
      el.classList.add("lull");
      soon(function () {
        el.classList.remove("lull"); el.classList.add("climax");
        moveTo("you", spot("n1")[0], spot("n1")[1], function () {
          press("you", function () {
            reveal("n1", spot("n1")); leave("you", 700);
            soon(function () { knock(); holdFlag = false; go(4, true); }, 1350);
            soon(carry, 1700);
            soon(function () { holdSign = false; go(4, true); settle(); }, 2250);
          });
        });
      }, pinned ? 450 : 900);   // pinned, your own scroll already made the pause
    }
    // B takes the hit: a small push along the line that reached it, then back.
    function knock() {
      var a = mid("n1"), b = mid("dB"), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, c = cards.dB;
      c.style.setProperty("--kx", ((b[0] - a[0]) / d * 5).toFixed(1) + "px");
      c.style.setProperty("--ky", ((b[1] - a[1]) / d * 5).toFixed(1) + "px");
      c.classList.remove("knock"); void c.offsetWidth; c.classList.add("knock");
      setTimeout(function () { c.classList.remove("knock"); }, 700);
    }
    // The hit runs on along B's line to the decision record, where it lights the sign.
    function carry() {
      var src = svg.querySelector('path[data-a="dB"][data-b="dc"]');
      if (!src) return;
      var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", src.getAttribute("d")); p.setAttribute("class", "carry"); p.setAttribute("pathLength", "1");
      svg.appendChild(p); setTimeout(function () { p.remove(); }, 800);
    }

    function go(n, animate) {
      var prev = step;
      step = n;
      if (n < 4) resolved = null;
      Object.keys(cards).forEach(function (id) {
        var c = cards[id], on = SHOW[id] <= n && !held[id];
        if (on && !c.classList.contains("on") && animate) shownAt[id] = performance.now() + stagger(id) * 90;
        c.style.transitionDelay = on && !c.classList.contains("on") && animate && !reduced ? (stagger(id) * 90) + "ms" : "0ms";
        c.classList.toggle("on", on);
      });
      var picked = n >= 3 && resolved !== "reopen" && !holdDecide, decided = picked && !holdAdopt;
      if (picked && animate && !loop) decidedAt = performance.now();
      cards.dB.classList.toggle("adopted", decided);
      cards.dB.classList.toggle("show-note", decided);
      var stamp = cards.dB.querySelector(".stamp");
      stamp.classList.toggle("offer", picked && !decided);
      stamp.classList.toggle("done", decided);
      ["dA", "dC"].forEach(function (id) {
        cards[id].classList.toggle("aside", decided);
        cards[id].classList.toggle("show-note", decided);
        cards[id].classList.toggle("back", n >= 4 && resolved === "reopen");
      });
      cards.dB.classList.toggle("show-flag", n >= 4 && !holdFlag);
      // The sign it hit lights on the decision record, until you answer it.
      cards.dc.classList.toggle("sign-hit", n >= 4 && !holdFlag && !holdSign && !resolved);
      var flag = cards.dB.querySelector(".flag");
      flag.classList.toggle("resolved", !!resolved);
      flag.classList.toggle("held", resolved === "holds");
      cards.dB.classList.toggle("resolved", !!resolved);
      if (resolved || n < 4) flag.classList.remove("waiting");
      relabel();
      setCaption(animate);
      light();
      requestAnimationFrame(function () { drawLines(animate); });   // lines need the cards' final sizes
      stepsEl.querySelectorAll("button").forEach(function (b, i) {
        b.classList.toggle("done", i < n);
        b.classList.toggle("cur", i === n);
        if (i === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
      replayBtn.hidden = !(n === 4 && !playing) || pinned;
    }
    function stagger(id) { return { e1: 0, e2: 0, e3: 1, j1: 2, dA: 0, dB: 1, dC: 2, st: 4, dc: 0, pB: 2, n1: 0 }[id] || 0; }

    function resolve(kind) {
      resolved = kind;
      clearLater(); el.classList.remove("climax");
      go(4, false);
      setCaption(true);
      if (reduced || dragged || !canHover || mode === "narrow") return;
      soon(function () {
        hint.classList.add("on");
        cards.n1.classList.remove("nudge"); void cards.n1.offsetWidth; cards.n1.classList.add("nudge");
      }, 1300);
    }

    // After the climax: a held moment, then the flag's dot asks for your answer. The rest of the board comes back
    // up, and only much later does a quiet hint say the cards can move. Nothing competes with the flag.
    function settle() {
      var teach = canHover && mode !== "narrow";
      if (reduced) { if (!dragged && teach) hint.classList.add("on"); return; }
      clearLater();
      soon(function () { if (!resolved && step === 4) cards.dB.querySelector(".flag").classList.add("waiting"); }, 1100);
      soon(function () { el.classList.remove("climax"); }, 3400);
      soon(function () { if (!dragged && teach && step === 4 && !resolved) hint.classList.add("on"); }, 5600);
    }

    var DWELL = [4300, 2900, 4400, 6400];
    function play() {
      if (playing) return;
      playing = true; played = true;
      var i = step < 0 ? 0 : step + 1;
      if (i > 4) i = 0;
      (function tick() {
        stepTo(i, true);
        progress(i);
        if (i >= 4) { playing = false; replayBtn.hidden = pinned; return; }
        timer = setTimeout(function () { i++; tick(); }, DWELL[i]);
      })();
    }
    function progress(i) {
      var b = stepsEl.querySelectorAll("button")[i];
      if (!b || reduced || i >= 4) return;
      b.style.setProperty("--p", "0%");
      var start = performance.now(), dur = DWELL[i];
      (function f(now) {
        if (!playing || step !== i) { b.style.removeProperty("--p"); return; }
        var k = Math.min(1, (now - start) / dur);
        b.style.setProperty("--p", (k * 100) + "%");
        if (k < 1) requestAnimationFrame(f);
      })(start);
    }
    function stop() { playing = false; clearTimeout(timer); clearLater(); leaveAll(); held = {}; holdDecide = false; holdAdopt = false; holdFlag = false; holdSign = false; el.classList.remove("lull", "climax"); }
    function reset() {
      stop(); moved = {}; resolved = null; step = -1;
      Object.keys(paths).forEach(function (k) { paths[k].path.remove(); if (paths[k].tag) paths[k].tag.remove(); delete paths[k]; });
      Object.keys(cards).forEach(function (id) { cards[id].classList.remove("on", "nudge", "knock"); });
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
        el.classList.add("focus"); el.classList.toggle("b-far", !near.dB);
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

    // Pinned, scrolling is the timeline: each half screen moves the story one step, and the bar under the
    // current step fills as you go. Scroll back and the board steps back with you. Nothing is taken from the
    // scroll itself; the page moves exactly as far as you do.
    function onScroll() {
      if (!pinned || step < 0 || playing) return;
      var scrolled = pinTop - track.getBoundingClientRect().top;
      var k = Math.max(0, Math.min(4, Math.floor(scrolled / stepPx + 0.5)));
      if (k !== step) { resolved = k < 4 ? null : resolved; stepTo(k, true); }
      stepsEl.querySelectorAll("button").forEach(function (x, i) { if (i !== step) x.style.removeProperty("--p"); });
      var b = stepsEl.querySelectorAll("button")[step];
      if (b) b.style.setProperty("--p", step >= 4 ? "100%" : (Math.max(0, Math.min(1, scrolled / stepPx + 0.5 - step)) * 100).toFixed(1) + "%");
    }
    var sr = 0;
    window.addEventListener("scroll", function () { if (!sr) sr = requestAnimationFrame(function () { sr = 0; onScroll(); }); }, { passive: true });

    // The story starts when the board comes into view: pinned, it then follows your scroll; otherwise it
    // plays on its own. Reduced motion shows the final state.
    if (reduced) { go(4, false); settle(); }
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
      '<article class="vc sc-card sc-src on" id="scSrc"><div class="k"><svg class="ki" aria-hidden="true"><use href="#i-quote"/></svg><span data-sc="srcK"></span></div><div class="b" data-sc="srcB"></div></article>' +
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
    if (reduced || !desc.textContent) { desc.textContent = next; return; }
    clearTimeout(desc._swap); desc.classList.add("swap");
    desc._swap = setTimeout(function () { desc.textContent = next; desc.classList.remove("swap"); }, 110);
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
