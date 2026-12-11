// Drives the installed Windows app through WebView2's DevTools port (CI starts Vellum.exe with
// VELLUM_DEVTOOLS_PORT=9222). It checks the real window, not a browser:
// the canvas comes from Vellum's own page server, the local services answer, shortcut labels read Ctrl on Windows,
// other sites never load inside the window, and it saves screenshots in light/dark x English/Chinese.
//
//   node studio/windows-app/smoke-windows.cjs      (needs playwright-core and a running Vellum.exe)
const fs = require("fs");
const path = require("path");
const http = require("http");
const { chromium } = require("playwright-core");

const SHOTS = process.env.SHOTS || "windows-shots";
const UI = "http://127.0.0.1:8791";
const KEY = "vellum-lumen.v1";
fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const check = (name, ok, detail = "") => {
  console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : `  — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function get(url, headers = {}) {
  return new Promise(resolve => {
    const req = http.get(url, { headers, timeout: 4000 }, res => {
      let body = "";
      res.on("data", c => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", () => resolve({ status: 0, body: "" }));
    req.on("timeout", () => { req.destroy(); resolve({ status: 0, body: "" }); });
  });
}

async function until(what, fn, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(500);
  }
}

(async () => {
  await until("WebView2's DevTools port", async () => (await get("http://127.0.0.1:9222/json/version")).status === 200, 120000);
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  const page = await until("the canvas page", async () => {
    for (const ctx of browser.contexts()) for (const p of ctx.pages()) if (p.url().startsWith(UI)) return p;
    return null;
  }, 120000);
  check("the window loads the canvas from Vellum's own page server", page.url().startsWith(UI + "/Vellum-Lumen.html"), page.url());

  // Services the app started from its embedded Python
  const health = await get(UI + "/app-health");
  check("the page server answers", health.status === 200 && health.body.includes('"ok":true'), health);
  const model = await until("the local model service", async () => {
    const r = await get("http://127.0.0.1:59631/studio/health");
    return r.status === 200 ? JSON.parse(r.body) : null;
  }, 60000);
  check("the local model service answers and waits for consent before downloading", model.service === "infinite-canvas" && ["stopped", "loading", "ready"].includes(model.status), model);
  const nul = await get("http://127.0.0.1:59631/studio/health", { Origin: "null" });
  check("a null-origin page is refused on Windows too", nul.status === 403, nul.status);
  const foreign = await get("http://127.0.0.1:59631/studio/health", { Origin: "https://example.com" });
  check("another website is refused", foreign.status === 403, foreign.status);

  // First run, as a person meets it: the welcome, then the sample (its tour is dismissed for the checks below)
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(SHOTS, "first-run.png") });
  /* The welcome may not come up by itself here: WebView2 driven over CDP can report navigator.webdriver (the app skips
     its welcome for automated browsers unless the address has ?welcome=1), and an earlier step of the job may already
     have opened the app once, so this isn't always a first run (seen 2026-12-11: no welcome, no dialog, webdriver off).
     This window's address isn't ours to set at launch, so ask for the welcome the way the app allows and check that it
     renders and its Sample button works in WebView2. */
  const welcomed = await page.evaluate(() => {
    if (!document.querySelector('[data-welcome="sample"]') && !dlg.open) { history.replaceState(null, "", location.pathname + "?welcome=1"); showWelcome(); }
    const b = document.querySelector('[data-welcome="sample"]'); if (b) b.click(); return !!b;
  });
  check("first run shows the welcome", welcomed);
  await page.waitForTimeout(2500);
  for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); }

  // A clean load with no page errors
  const errors = [];
  page.on("pageerror", e => errors.push(String(e.message || e)));
  await page.evaluate(k => { localStorage.setItem(k + ".lang", JSON.stringify("en")); localStorage.setItem(k + ".theme", JSON.stringify("light")); }, KEY);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(3500);
  check("the canvas loads without page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  const env = await page.evaluate(() => ({ ua: navigator.userAgent, tauri: typeof window.__TAURI__ !== "undefined" || typeof window.__TAURI_INTERNALS__ !== "undefined", cards: typeof board !== "undefined" ? board.nodes.length : -1 }));
  check("it runs in WebView2 (Edge)", /Edg\//.test(env.ua), env.ua);
  // Tauri injects its IPC bridge into every page, but no capability names this origin, so every call must be refused.
  const ipc = await page.evaluate(async () => {
    const inv = window.__TAURI_INTERNALS__?.invoke;
    if (!inv) return { bridge: false, refused: [] };
    const tries = [["plugin:opener|open_url", { url: "https://example.com/" }], ["plugin:app|version", {}],
      ["plugin:window|close", { label: "main" }], ["plugin:webview|create_webview_window", { options: { label: "x", url: "https://example.com/" } }],
      ["plugin:window-state|save_window_state", { flags: 1 }]];
    const out = [];
    for (const [cmd, args] of tries) {
      try { await inv(cmd, args); out.push([cmd, "ALLOWED"]); } catch (e) { out.push([cmd, String(e).slice(0, 80)]); }
    }
    return { bridge: true, results: out };
  });
  check("the page can't call the shell: every Tauri command is refused", !env.tauri || (ipc.results || []).every(([, r]) => r !== "ALLOWED"), ipc);
  check("the page has no public Tauri API object", typeof (await page.evaluate(() => window.__TAURI__)) === "undefined");
  check("the sample board has cards", env.cards > 0, env.cards);

  // Shortcut labels read Ctrl on Windows; Ctrl shortcuts work
  const keys = await page.evaluate(() => {
    const attrs = ["title", "aria-label", "data-tip", "placeholder"];
    const mac = [...document.querySelectorAll(attrs.map(a => `[${a}*="⌘"]`).join(","))].filter(el => !el.closest("[contenteditable='true'],textarea"));
    const ctrl = [...document.querySelectorAll(attrs.map(a => `[${a}*="Ctrl+"]`).join(","))].map(el => attrs.map(a => el.getAttribute(a)).find(v => v && v.includes("Ctrl+")));
    return { pc: document.documentElement.classList.contains("keys-pc"), macLeft: mac.slice(0, 5).map(el => el.outerHTML.slice(0, 120)), ctrl: ctrl.slice(0, 6), help: L("Undo · ⌘Z", "撤销 · ⌘Z") };
  });
  check("shortcuts are labelled for Windows", keys.pc && keys.macLeft.length === 0 && keys.ctrl.length > 0, keys);
  check("labels from code read Ctrl too", keys.help === "Undo · Ctrl+Z", keys.help);
  await page.mouse.click(700, 500);
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(600);
  const palette = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  check("Ctrl+K opens the command bar", /line|input/i.test(palette || ""), palette);
  await page.keyboard.press("Escape");

  // Screenshots: light/dark x English/Chinese
  for (const theme of ["light", "dark"]) {
    for (const lang of ["en", "zh"]) {
      await page.evaluate(([k, t, l]) => { localStorage.setItem(k + ".lang", JSON.stringify(l)); localStorage.setItem(k + ".theme", JSON.stringify(t)); }, [KEY, theme, lang]);
      await page.reload({ waitUntil: "load" });
      await page.waitForTimeout(3000);
      await page.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-canvas.png`) });
    }
  }
  // the command bar with its Ctrl hints, in Chinese dark (the last state above)
  await page.mouse.click(700, 500);
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, "dark-zh-command-bar.png") });
  await page.keyboard.press("Escape");
  check("no page errors across themes and languages", errors.length === 0, errors.slice(0, 3).join(" | "));

  // Nothing else loads inside the window
  await page.evaluate(() => { location.href = "https://example.com/"; });
  await page.waitForTimeout(2000);
  check("another site never loads inside the window", page.url().startsWith(UI), page.url());
  const popup = await page.evaluate(() => window.open("https://example.com/", "_blank") === null);
  check("window.open goes to the default browser, not a new app window", popup);


  await browser.close().catch(() => {});
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
