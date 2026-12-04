#!/usr/bin/env node
/* Builds the in-browser demo from Vellum-Lumen.html: dist/demo/ is a static site (Cloudflare Pages or any static host).
 *
 *   node tools/demo/build.mjs             a local build; a placeholder recording is allowed and says so on the page
 *   node tools/demo/build.mjs --release   what the host runs: fails unless demo/recording.json is a real recorded run
 *
 * What it does, in order:
 *  1. Turns demo mode on (window.VELLUM_DEMO) with the recorded crew run, the site link and any real media inlined as config.
 *  2. Leaves out what the demo never uses: the other samples' embedded media, and splits the fonts into their own files,
 *     so the page is a fraction of the app's size and Chinese glyphs load only when Chinese is on screen.
 *  3. Strips what should not ship: the crew's prompts, the code that calls models or local services, and their endpoints.
 *     Function bodies are replaced with stubs (the app already guards them in demo mode, so nothing reaches them).
 *  4. Minifies scripts and styles (no comments, no source maps) and checks the output for anything that should not be there.
 *
 * Front-end code in a browser can always be read. This keeps the demo to what it needs; it does not make it secret. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'Vellum-Lumen.html');
const DEMO_DIR = path.join(ROOT, 'demo');
const OUT = path.resolve(process.argv.find(a => a.startsWith('--out='))?.slice(6) || path.join(ROOT, 'dist', 'demo'));
const RELEASE = process.argv.includes('--release');
const cfg = JSON.parse(fs.readFileSync(path.join(DEMO_DIR, 'config.json'), 'utf8'));

const log = (...a) => console.log('[demo]', ...a);
const fail = m => { console.error('[demo] ' + m); process.exit(1); };
const hash = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
const assets = new Map();
function asset(buf, ext) {
  const name = `assets/${hash(buf)}.${ext}`;
  if (!assets.has(name)) { fs.writeFileSync(path.join(OUT, name), buf); assets.set(name, buf.length); }
  return name;
}

let html = fs.readFileSync(SRC, 'utf8');
const srcBytes = Buffer.byteLength(html);

/* 1. the recording and media */
const recPath = path.join(DEMO_DIR, 'recording.json');
const recording = fs.existsSync(recPath) ? JSON.parse(fs.readFileSync(recPath, 'utf8')) : null;
if (!recording) { if (RELEASE) fail('demo/recording.json is missing: record a real run first (tools/demo/record-run.cjs)'); log('no recording: the crew will fall back to built-in rules'); }
else if (recording.real !== true) { if (RELEASE) fail('demo/recording.json is a placeholder (real !== true); record a real run before release'); log('placeholder recording (not a real run): fine for a local build only'); }
const media = {};
for (const [key, file] of Object.entries(cfg.media || {})) {
  const p = path.join(DEMO_DIR, 'media', file);
  if (fs.existsSync(p)) { media[key] = asset(fs.readFileSync(p), path.extname(p).slice(1)); log(`media ${key} ← ${file}`); }
}
const demoCfg = { recording, site: cfg.site || "", terms: "terms.html", media, brand: cfg.brand || "", brandZh: cfg.brandZh || "" };

/* 2. embedded media the demo never shows, and fonts as files */
html = html.replace(/window\.VELLUM_MEDIA=\{[^}]*\};?/, 'window.VELLUM_MEDIA={};');
html = html.replace(/url\(data:font\/woff2;base64,([A-Za-z0-9+/=]+)\)/g, (_, b64) => `url(${asset(Buffer.from(b64, 'base64'), 'woff2')})`);
const leftData = [...html.matchAll(/data:(image|video|audio)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{20000,}/g)].length;
if (leftData) log(`note: ${leftData} large data URI(s) remain inline`);

/* 3. strip prompts, model calls and endpoints */
const STUBS = new Map(Object.entries(cfg.strip.functions));
const STUB_BODY = { throw: '{throw new Error("demo")}', false: '{return false}', null: '{return null}' };
const PROMPT = /\b(You are|you are a|Reply with|Reply in|Return only|Return one|Return a JSON|JSON object|Rules:|Do not|Don't|Never |Write one|Write a |Answer only|Answer in|Your previous answer|the designer|designer's)\b/;
const KEEP = new Set(cfg.strip.keepInside || []);   /* UI text that happens to read like a prompt */
const isPrompt = s => s.length >= cfg.strip.minPromptLength && PROMPT.test(s) && !/^\s*</.test(s);
const ENDPOINTS = cfg.strip.endpoints.map(e => new RegExp(e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'));
let stubbed = 0, emptied = 0;
const stubbedNames = [];
function stripScript(code) {
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true });
  const edits = [];
  walk.full(ast, n => {
    if ((n.type === 'FunctionDeclaration' && STUBS.has(n.id?.name))) {
      edits.push([n.body.start, n.body.end, STUB_BODY[STUBS.get(n.id.name)] || STUB_BODY.throw]); stubbed++; stubbedNames.push(n.id.name);
    }
  });
  walk.ancestor(ast, {
    Literal(n, anc) { if (typeof n.value === 'string' && isPrompt(n.value) && !insideStub(anc)) { edits.push([n.start, n.end, '""']); emptied++; } },
    TemplateLiteral(n, anc) {
      if (anc.at(-2)?.type === 'TaggedTemplateExpression' || insideStub(anc)) return;
      const s = n.quasis.map(q => q.value.cooked ?? q.value.raw).join('');
      if (isPrompt(s)) { edits.push([n.start, n.end, '""']); emptied++; }
    },
  });
  function insideStub(anc) { return anc.some(a => (a.type === 'FunctionDeclaration' && (STUBS.has(a.id?.name) || KEEP.has(a.id?.name))) || (a.type === 'VariableDeclarator' && KEEP.has(a.id?.name))); }
  /* outermost edits win: drop any edit inside another one */
  edits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const keep = []; let end = -1;
  for (const e of edits) { if (e[0] >= end) { keep.push(e); end = e[1]; } }
  let out = code;
  for (const [s, e, r] of keep.reverse()) out = out.slice(0, s) + r + out.slice(e);
  for (const re of ENDPOINTS) out = out.replace(re, '');
  return out;
}

const scripts = [];
html = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, code) => { scripts.push(code); return `<script>\u0000${scripts.length - 1}\u0000</script>`; });
const styles = [];
html = html.replace(/<style([^>]*)>([\s\S]*?)<\/style>/g, (_, attrs, css) => { styles.push(css); return `<style${attrs}>\u0000${styles.length - 1}\u0000</style>`; });

const outScripts = [];
for (const code of scripts) {
  const stripped = stripScript(code);
  const min = await esbuild.transform(stripped, { loader: 'js', minify: true, legalComments: 'none', target: 'es2020', charset: 'utf8' });
  outScripts.push(min.code.replace(/<\/script/gi, '<\\/script'));
}

/* 3b. Split the app script: what the first screen runs stays in the page, the rest loads right after it is up.
 *     demo/lazy-functions.json (tools/demo/lazy-list.cjs) names the top-level functions the first screen never runs.
 *     Each keeps a tiny stand-in with the same name in the page; its body moves to assets/<hash>.js, fetched once the
 *     page has loaded. A stand-in called before that loads the file there and then (synchronously), so behaviour never
 *     depends on timing; tests/demo-mode.cjs checks the first screen never needs to. LAZY=0 builds it unsplit. */
let lazyStats = null;
{
  const listPath = path.join(DEMO_DIR, 'lazy-functions.json');
  const want = process.env.LAZY !== '0' && fs.existsSync(listPath) ? new Set(JSON.parse(fs.readFileSync(listPath, 'utf8')).functions) : null;
  const mi = outScripts.reduce((best, c, i) => (c.length > outScripts[best].length ? i : best), 0);
  const code = outScripts[mi];
  if (want && code && code.length > 100000) {
    const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
    /* a stand-in is a plain function, so leave out anything used as a constructor or carrying properties */
    const unsafe = new Set();
    walk.full(ast, n => {
      if (n.type === 'NewExpression' && n.callee.type === 'Identifier') unsafe.add(n.callee.name);
      if (n.type === 'MemberExpression' && n.object.type === 'Identifier') unsafe.add(n.object.name);
    });
    const moved = [];
    for (const n of ast.body) {
      if (n.type !== 'FunctionDeclaration' || !want.has(n.id.name) || unsafe.has(n.id.name) || n.end - n.start < 300) continue;
      moved.push(n);
    }
    if (moved.length) {
      const chunk = '"use strict";' + moved.map(n => `__VLI.${n.id.name}=${code.slice(n.start, n.end)};`).join('') + '__VLok=1;';
      const file = asset(Buffer.from(chunk), 'js');
      let out = code;
      for (const n of [...moved].reverse()) {
        out = out.slice(0, n.start) + `function ${n.id.name}(){return __VL("${n.id.name}").apply(this,arguments)}` + out.slice(n.end);
      }
      /* the loader, right after the "use strict" prologue */
      const loader = `var __VLI={},__VLok=0,__VLsync=0;function __VL(n){if(!__VLok){__VLsync++;var x=new XMLHttpRequest;x.open("GET","${file}",false);x.send();`
        + `var s=document.createElement("script");s.textContent=x.responseText;document.head.appendChild(s)}return __VLI[n]}`
        + `addEventListener("load",function(){setTimeout(function(){if(__VLok)return;var s=document.createElement("script");s.src="${file}";document.head.appendChild(s)},0)});`;
      const pro = out.match(/^\s*(["'])use strict\1;?/);
      out = pro ? out.slice(0, pro[0].length) + loader + out.slice(pro[0].length) : loader + out;
      outScripts[mi] = out;
      lazyStats = { n: moved.length, page: out.length, rest: chunk.length, file };
    }
  }
}
const outStyles = [];
for (const css of styles) {
  const min = await esbuild.transform(css, { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' });
  outStyles.push(min.code.replace(/<\/style/gi, '<\\/style'));
}
/* the first paint with cards in it fades them in (see 6.): boot() renders them in this same task */
if (process.env.FRAME !== '0' && fs.existsSync(path.join(DEMO_DIR, 'first-frame.json'))) {
  const mi = outScripts.reduce((best, c, i) => (c.length > outScripts[best].length ? i : best), 0);
  outScripts[mi] += ';document.documentElement.classList.add("vl-enter");setTimeout(function(){document.documentElement.classList.remove("vl-enter")},700);';
}
html = html.replace(/<script>\u0000(\d+)\u0000<\/script>/g, (_, i) => `<script>${outScripts[+i]}</script>`);
html = html.replace(/<style([^>]*)>\u0000(\d+)\u0000<\/style>/g, (_, attrs, i) => `<style${attrs}>${outStyles[+i]}</style>`);
html = html.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
const cfgJson = JSON.stringify(demoCfg).replace(/</g, '\\u003c');
html = html.replace('<script>', `<script>window.VELLUM_DEMO=${cfgJson};</script><script>`);
html = html.replace(/<title>[^<]*<\/title>/, `<title>${cfg.title}</title>`);
if (!/<meta name="description"/.test(html)) html = html.replace('</title>', `</title><meta name="description" content="${cfg.description}">`);

/* 5. Chinese font in two slices: the interface's ~900 characters in one file, the rest of the font (for what visitors type) in another,
 *     same family, disjoint unicode-ranges, so a Chinese visitor downloads ~230 kB instead of ~980 kB.
 *     Slices come from tools/demo/slice-sc-font.py; a stale slice set falls back to the one full file. */
const toRanges = cps => {
  const out = []; let a = null, b = null;
  for (const cp of cps) { if (a !== null && cp === b + 1) { b = cp; continue; } if (a !== null) out.push([a, b]); a = b = cp; }
  if (a !== null) out.push([a, b]);
  return out.map(([x, y]) => 'U+' + x.toString(16).toUpperCase() + (y > x ? '-' + y.toString(16).toUpperCase() : '')).join(',');
};
{
  const SC_FACE = /@font-face\{font-family:"?Vellum Sans SC"?;([^}]*?)unicode-range:[^;]+;src:url\(assets\/([0-9a-f]{12})\.woff2\)([^}]*)\}/;
  const m = html.match(SC_FACE);
  const sliceDir = path.join(DEMO_DIR, 'fonts');
  const manifestPath = path.join(sliceDir, 'sc-slices.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;
  if (!m) log('note: no Vellum Sans SC face found, Chinese font left as is');
  else if (!manifest) log('note: no demo/fonts/sc-slices.json, Chinese font ships as one file (run tools/demo/slice-sc-font.py)');
  else if (manifest.source !== m[2]) log(`WARNING Chinese font slices are stale (made from ${manifest.source}, app embeds ${m[2]}): shipping the one full file. Re-run tools/demo/slice-sc-font.py`);
  else {
    const [, props, full, tail] = m;
    const inRange = cp => manifest.range.some(([x, y]) => cp >= x && cp <= y);
    const ui = new Set([...manifest.ui].map(c => c.codePointAt(0)));
    const restCps = [];
    for (const [x, y] of manifest.range) for (let cp = x; cp <= y; cp++) if (!ui.has(cp)) restCps.push(cp);
    const scUi = asset(fs.readFileSync(path.join(sliceDir, 'sc-ui.woff2')), 'woff2');
    const scRest = asset(fs.readFileSync(path.join(sliceDir, 'sc-rest.woff2')), 'woff2');
    const face = (file, range) => `@font-face{font-family:Vellum Sans SC;${props}unicode-range:${range};src:url(${file})${tail}}`;
    html = html.replace(SC_FACE, face(scUi, toRanges([...ui].sort((a, b) => a - b))) + face(scRest, toRanges(restCps)));
    const fullName = `assets/${full}.woff2`;
    if (!html.includes(fullName)) { fs.rmSync(path.join(OUT, fullName)); assets.delete(fullName); }
    const shown = new Set([...html.replace(/@font-face\{[^}]*\}/g, '')].map(c => c.codePointAt(0)).filter(inRange));
    const missing = [...shown].filter(cp => !ui.has(cp));
    log(`Chinese font in two slices: ${ui.size} interface characters + the rest` + (missing.length ? ` (note: ${missing.length} characters on the page are only in the second slice, so Chinese visitors download both; re-run tools/demo/slice-sc-font.py)` : ''));
  }
}

/* 6. First frame: paint the board's real frame (lane bands and headers, the board title, the camera the opening shot
 *    starts from) as soon as the page's markup arrives, instead of an empty "Untitled" canvas while the app's code is
 *    still downloading. demo/first-frame.json comes from tools/demo/first-frame.cjs. The app then draws the same frame
 *    over it (tests/demo-mode.cjs checks they match) and its cards, lines and cue fade in (200 ms ease-out, none under
 *    reduced motion). No placeholder shapes: everything painted early is the real thing. FRAME=0 leaves it out. */
let framed = false;
{
  const framePath = path.join(DEMO_DIR, 'first-frame.json');
  const frame = process.env.FRAME !== '0' && fs.existsSync(framePath) ? JSON.parse(fs.readFileSync(framePath, 'utf8')) : null;
  /* right before the page's first script: all the markup and styles are in, the app's code is not */
  const at = html.indexOf('<script>window.VELLUM_DEMO=');
  if (frame && at > 0) {
    const data = JSON.stringify(frame).replace(/</g, '\\u003c');
    /* camFor() and the camera part of paintCam() from Vellum-Lumen.html, with viewRect()'s insets; the language rule is DEMO's */
    const js = `(function(){try{var F=${data},q=null,n=navigator.language||"";try{q=new URLSearchParams(location.search).get("lang")}catch(e){}`
      + `var zh=q?q==="zh":(navigator.languages||[n]).some(function(l){return/^zh/i.test(l)})&&!/^en/i.test(n),f=F[zh?"zh":"en"];`
      + `var wall=document.getElementById("wall"),world=document.getElementById("world"),r=wall.getBoundingClientRect(),calm=matchMedia("(prefers-reduced-motion: reduce)").matches;`
      + `var b=calm?(innerWidth<=640?f.phone:f.calm):f.open,top=70,bottom=r.height<700?150:130,left=r.width<640?16:76,right=16,aw=r.width-left-right,ah=r.height-top-bottom;`
      + `var s=Math.min(Math.max(Math.min(aw/(b[2]-b[0]),ah/(b[3]-b[1]),b[4]),.15),2),x=left+(aw-(b[2]-b[0])*s)/2-b[0]*s,y=top+(ah-(b[3]-b[1])*s)/2-b[1]*s;`
      + `world.style.transform="translate3d("+x+"px,"+y+"px,0) scale("+s+")";world.classList.toggle("is-zoomed-out",s<.58);`
      + `world.style.setProperty("--inv-s",Math.min(Math.max(1/Math.max(.12,s),.8),1.75).toFixed(2));world.style.setProperty("--far-s",(1/Math.max(.05,s)).toFixed(4));world.classList.toggle("far",s<.42);`
      + `var d=document.getElementById("dots"),g=22*s;d.style.backgroundSize=g+"px "+g+"px";d.style.backgroundPosition=x+"px "+y+"px";d.style.opacity=Math.min(Math.max((s-.22)*2.2,0),1);`
      + `document.getElementById("bays").innerHTML=f.bays;document.getElementById("projectName").textContent=f.title;`
      + `var z=Math.round(s*100)+"%";["zoomTxt","mapZoomTxt"].forEach(function(i){var e=document.getElementById(i);if(e)e.textContent=z});window.vlFrame={x:x,y:y,s:s}}catch(e){}})()`;
    html = html.slice(0, at) + `<script>${js}</script>` + html.slice(at);
    const css = '@keyframes vlIn{from{opacity:0}to{opacity:1}}'
      + '.vl-enter #nodes,.vl-enter #wires,.vl-enter #relLayer,.vl-enter #clothLayer{animation:vlIn .2s cubic-bezier(.2,.8,.2,1) both}'
      + '@media (prefers-reduced-motion:reduce){.vl-enter #nodes,.vl-enter #wires,.vl-enter #relLayer,.vl-enter #clothLayer{animation:none}}';
    html = html.replace('</head>', `<style>${css}</style></head>`);
    framed = true;
  }
}

/* 7. When the demo is embedded (Mars's portfolio frames it live), tell the parent page once it has loaded, so the parent can
 *    swap its still poster for the board, or keep the poster and offer a new window when nothing arrives. The message carries
 *    no data: just that the board is up. */
{
  const end = html.lastIndexOf('</body>'); /* the last one: earlier matches sit inside the app's own script strings */
  if (end > 0) html = html.slice(0, end) + '<script>if(window.parent!==window)addEventListener("load",function(){try{parent.postMessage({type:"sympo-demo",state:"ready"},"*")}catch(e){}});</script>' + html.slice(end);
}

/* 4. what must not ship */
const LEAKS = [/127\.0\.0\.1:596/, /chat\/completions/, /https:\/\/api\.openai\.com\/v1/, /openrouter\.ai\/api/, /You are (Vellum|the|a )/, /Bearer "\s*\+\s*(apiCfg|cfg)\.key/, /sourceMappingURL/];
const leaks = LEAKS.filter(re => re.test(html)).map(String);
if (leaks.length) { const m = 'the build still contains: ' + leaks.join(', '); if (RELEASE) fail(m); log('WARNING ' + m); }

fs.writeFileSync(path.join(OUT, 'index.html'), html);
for (const f of ['terms.html', '_headers', 'robots.txt']) { const p = path.join(DEMO_DIR, 'site', f); if (fs.existsSync(p)) fs.copyFileSync(p, path.join(OUT, f)); }

const gz = b => (b ? import('node:zlib').then(z => z.gzipSync(b, { level: 9 }).length) : 0);
const pageGz = await gz(Buffer.from(html));
let assetBytes = 0; for (const v of assets.values()) assetBytes += v;
log(`stubbed ${stubbed} functions, emptied ${emptied} prompt strings`);
if (framed) log('first frame: lanes, title and camera painted before the app code arrives; cards fade in');
if (lazyStats) log(`split: ${lazyStats.n} functions the first screen never runs load after it (${(lazyStats.rest / 1e3).toFixed(0)} kB → ${lazyStats.file}); the page keeps ${(lazyStats.page / 1e3).toFixed(0)} kB of script`);
log(`source ${(srcBytes / 1e6).toFixed(2)} MB → page ${(Buffer.byteLength(html) / 1e6).toFixed(2)} MB (${(pageGz / 1e3).toFixed(0)} kB gzipped), ${assets.size} asset files ${(assetBytes / 1e6).toFixed(2)} MB`);
const missing = [...STUBS.keys()].filter(f => !stubbedNames.includes(f));
if (missing.length) log('note: not found (renamed?): ' + missing.join(', '));
log('wrote ' + path.relative(ROOT, OUT));
