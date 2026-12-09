#!/usr/bin/env node
/* The home-screen web app (tools/app): what the build ships, the offline worker, the Access guard, and the phone layout.
 *   A  build: index.html = Vellum-Lumen.html + the web-app lines only; manifest named from APP_NAME; icons at their sizes
 *   W  worker: opens offline from the kept copy; a sign-in redirect passes through instead of hiding behind the copy
 *   G  guard (functions/_middleware.js): closed without settings, 404 off its host, 403 without a valid Access token
 *   L  layout: iPhone portrait respects the notch, landscape fits every tool, the status bar takes the board's colour
 *
 *   node tests/home-screen-app.cjs        (from the repo root; SHOTS=dir saves screenshots)
 */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'tools/app');
const SHOTS = process.env.SHOTS;
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }
const pngSize = f => { const b = fs.readFileSync(f); return b.toString('ascii', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

(async () => {
  /* ── A: build ── */
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sympo-app-'));
  const b = spawnSync(process.execPath, [path.join(APP, 'build.mjs'), out], { cwd: ROOT, encoding: 'utf8' });
  check('A1 the build runs', b.status === 0, b.stderr || b.stdout);
  const src = fs.readFileSync(path.join(ROOT, 'Vellum-Lumen.html'), 'utf8');
  const page = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const appName = (src.match(/const APP_NAME="([^"]+)"/) || [])[1];
  const at = src.indexOf('</head>'), added = page.slice(at, at + page.length - src.length);
  check('A2 index.html is the app plus only the web-app lines, at the end of <head>', page === src.slice(0, at) + added + src.slice(at) && added.length < 1200, `${added.length} bytes added`);
  check('A3 manifest (with credentials), touch icon and home-screen title are linked',
    /<link rel="manifest" href="manifest.webmanifest" crossorigin="use-credentials">/.test(added) && /<link rel="apple-touch-icon" href="icons\/apple-touch-icon.png">/.test(added) && added.includes(`<meta name="apple-mobile-web-app-title" content="${appName}">`));
  const man = JSON.parse(fs.readFileSync(path.join(out, 'manifest.webmanifest'), 'utf8'));
  check('A4 the manifest takes its name from APP_NAME and opens standalone', man.name === appName && man.short_name === appName && man.display === 'standalone' && man.start_url === './' && man.scope === './', JSON.stringify(man).slice(0, 160));
  const icons = [...man.icons.map(i => [i.src, i.sizes]), ['icons/apple-touch-icon.png', '180x180']];
  const bad = icons.filter(([s, z]) => { const f = path.join(out, s); return !fs.existsSync(f) || (pngSize(f) || []).join('x') !== z; });
  check('A5 every icon exists at its stated size (180, 192, 512; 512 also maskable)', !bad.length && man.icons.some(i => i.purpose === 'maskable'), JSON.stringify(bad));
  const sw = fs.readFileSync(path.join(out, 'sw.js'), 'utf8');
  check('A6 the worker carries a content version, not the placeholder', /const VERSION = "[0-9a-f]{12}"/.test(sw));
  check('A7 the source page has no worker or manifest of its own (Mac app and demo unchanged)', !/serviceWorker\.register|rel="manifest"/.test(src));

  /* ── W: offline worker, served from 127.0.0.1 (a secure context, like https) ── */
  let signIn = false; const posted = [];
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (q.method !== 'GET') posted.push(u.pathname);
    if (u.pathname === '/login') { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<title>Sign in</title>sign in'); }
    if (signIn && q.headers['sec-fetch-mode'] === 'navigate') { r.writeHead(302, { Location: '/login' }); return r.end(); }
    const f = path.join(out, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(out) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(r);
  }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  const block = async ctx => { await ctx.route('http://127.0.0.1:59631/**', r => r.abort()); await ctx.route('http://127.0.0.1:59639/**', r => r.abort()); };
  {
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } }); await block(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(base);
    const ready = await p.evaluate(async () => { const r = await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(s => setTimeout(() => s(false), 15000))]); return r; });
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    const kept = await p.evaluate(async () => { const k = await caches.keys(); const c = k.length ? await caches.open(k[0]) : null; return { keys: k, n: c ? (await c.keys()).length : 0 }; });
    check('W1 the worker installs and keeps the page, manifest and icons', ready && kept.keys.length === 1 && kept.n >= 5, JSON.stringify(kept));
    await ctx.setOffline(true);
    await p.reload({ waitUntil: 'load' }).catch(e => errs.push('reload: ' + e.message));
    await p.waitForTimeout(1500);
    const offline = await p.evaluate(() => ({ title: document.title, cards: document.querySelectorAll('#nodes [data-id]').length }));
    check('W2 with no connection the app still opens (board and cards render)', offline.title.endsWith(appName) && offline.cards > 5, JSON.stringify(offline));
    await ctx.setOffline(false);
    signIn = true;
    await p.goto(base, { waitUntil: 'load' }).catch(() => {});
    await p.waitForTimeout(500);
    check('W3 an expired sign-in shows the sign-in page, not the kept copy', new URL(p.url()).pathname === '/login' && (await p.title()) === 'Sign in', p.url());
    signIn = false;
    check('W4 no page errors', !errs.length, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }

  /* W5: away from the Mac's own server (here: any host but 127.0.0.1/localhost) a board is never posted anywhere */
  {
    const away = await chromium.launch({ args: [`--host-resolver-rules=MAP app.test 127.0.0.1`] });
    const ctx = await away.newContext({ viewport: { width: 1180, height: 820 } }); await block(ctx);
    const p = await ctx.newPage();
    await p.goto(`http://app.test:${srv.address().port}/`); await p.waitForTimeout(1500);
    posted.length = 0;
    const r = await p.evaluate(async () => { node('note', { text: 'kept on this phone' }, { x: 0, y: 0 }); persist(); await runBackup(); return { ok: backupState.ok, local: viaLocalServer() }; });
    await p.waitForTimeout(300);
    check('W5 away from the Mac app, auto backup sends nothing (the board stays on the device)', !r.local && r.ok === false && !posted.length, JSON.stringify({ r, posted }));
    await away.close();
  }

  /* ── G: the Access guard, with a scripted team key ── */
  {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sympo-guard-'));
    fs.mkdirSync(path.join(tmp, 'functions'));
    // the guard imports ../access.config.js; give it the empty example, beside a copy (the real config never enters tests)
    fs.copyFileSync(path.join(APP, 'functions/_middleware.js'), path.join(tmp, 'functions/_middleware.js'));
    fs.copyFileSync(path.join(APP, 'access.config.example.js'), path.join(tmp, 'access.config.js'));
    fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
    const mod = await import(pathToFileURL(path.join(tmp, 'functions/_middleware.js')).href);
    const TEAM = 'myteam.cloudflareaccess.com', AUD = 'a'.repeat(64), HOST = 'app.example.com';
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
    let certCalls = 0;
    global.fetch = async url => { certCalls++; if (String(url) !== `https://${TEAM}/cdn-cgi/access/certs`) return new Response('no', { status: 404 }); return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Content-Type': 'application/json' } }); };
    const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const sign = (claims = {}, head = {}) => { const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...head }), pl = b64({ aud: [AUD], iss: `https://${TEAM}`, exp: now + 3600, iat: now, email: 'me@example.com', ...claims }); return `${h}.${pl}.${crypto.sign('sha256', Buffer.from(h + '.' + pl), privateKey).toString('base64url')}`; };
    const guard = mod.makeGuard({ teamDomain: 'https://' + TEAM + '/', aud: AUD, host: HOST });
    const call = async (g, url, headers = {}) => { let nexted = false; const res = await g({ request: new Request(url, { headers }), next: async () => { nexted = true; return new Response('app', { status: 200, headers: { 'Content-Type': 'text/html' } }); } }); return { status: res.status, nexted, cache: res.headers.get('Cache-Control'), robots: res.headers.get('X-Robots-Tag') }; };
    const H = t => ({ 'Cf-Access-Jwt-Assertion': t });
    let r = await call(mod.onRequest, `https://${HOST}/`, H(sign()));
    check('G1 with no settings (the example config) nothing is served: 503', r.status === 503 && !r.nexted, JSON.stringify(r));
    r = await call(guard, 'https://sympo-app.pages.dev/', H(sign()));
    check('G2 any other host (the pages.dev address) gets 404, even with a valid token', r.status === 404 && !r.nexted, JSON.stringify(r));
    r = await call(guard, `https://${HOST}/`);
    check('G3 no token: 403', r.status === 403 && !r.nexted && r.robots === 'noindex', JSON.stringify(r));
    r = await call(guard, `https://${HOST}/`, H(sign()));
    check('G4 a valid Access token opens the app, page revalidates every time', r.status === 200 && r.nexted && r.cache === 'no-cache', JSON.stringify(r));
    r = await call(guard, `https://${HOST}/icons/icon-192.png`, { Cookie: 'other=1; CF_Authorization=' + sign() });
    check('G5 the CF_Authorization cookie works too; icons may sit a day', r.status === 200 && /max-age=86400/.test(r.cache || ''), JSON.stringify(r));
    const denied = {
      expired: sign({ exp: now - 10 }), 'other application': sign({ aud: ['b'.repeat(64)] }), 'other team': sign({ iss: 'https://evil.cloudflareaccess.com' }),
      'not yet valid': sign({ nbf: now + 3600 }), 'alg none': sign({}, { alg: 'none' }), 'unknown key': sign({}, { kid: 'k9' }),
      tampered: (() => { const t = sign().split('.'); t[1] = b64({ aud: [AUD], iss: `https://${TEAM}`, exp: now + 99999 }); return t.join('.'); })(), garbage: 'abc.def',
    };
    const leaks = [];
    for (const [k, t] of Object.entries(denied)) { const x = await call(guard, `https://${HOST}/`, H(t)); if (x.status !== 403 || x.nexted) leaks.push(`${k}:${x.status}`); }
    check('G6 expired, other app, other team, not-yet-valid, alg none, unknown key, tampered, garbage: all 403', !leaks.length, leaks.join(', '));
    const odd = [];
    for (const u of ['/backup/board', '/voice/status', '/launch/studio-ai', '/fetch-link?url=x', '/Vellum-Lumen.html', '/icons/../sw.js.map', '/.env']) { const x = await call(guard, `https://${HOST}${u}`, H(sign())); if (x.status !== 404 || x.nexted) odd.push(`${u}:${x.status}`); }
    const post = await (async () => { let nexted = false; const res = await guard({ request: new Request(`https://${HOST}/`, { method: 'POST', body: '{}', headers: H(sign()) }), next: async () => { nexted = true; return new Response('x'); } }); return res.status === 404 && !nexted; })();
    check('G9 signed in, only what the build ships is served: Mac-server paths, other files and POST get a small 404', !odd.length && post, odd.join(', '));
    certCalls = 0; await call(guard, `https://${HOST}/`, H(sign())); await call(guard, `https://${HOST}/`, H(sign()));
    check('G7 team keys are fetched once and reused', certCalls === 0, `${certCalls} fetches`);
    global.fetch = async () => { throw new Error('offline'); };
    const g2 = mod.makeGuard({ teamDomain: 'other.cloudflareaccess.com', aud: AUD, host: HOST });
    r = await call(g2, `https://${HOST}/`, H(sign()));
    check('G8 if the team keys cannot be fetched, the answer is 403, not open', r.status === 403 && !r.nexted, JSON.stringify(r));
  }

  /* ── L: phone layout (Chromium standing in for Safari, with the notch emulated) ── */
  const P = devices['iPhone 15'];
  for (const [name, vp, ins] of [['portrait', { width: 393, height: 852 }, { top: 59, bottom: 34, left: 0, right: 0 }], ['landscape', { width: 852, height: 393 }, { top: 0, bottom: 21, left: 59, right: 59 }]]) {
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ ...P, viewport: vp, screen: vp, deviceScaleFactor: 1, colorScheme: scheme, locale: scheme === 'dark' ? 'zh-CN' : 'en-US', serviceWorkers: 'block' });
      await block(ctx);
      const p = await ctx.newPage();
      const cdp = await ctx.newCDPSession(p);
      let insets = true; try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: ins }); } catch { insets = false; }
      await p.goto(base); await p.waitForTimeout(1800);
      const L = await p.evaluate(() => {
        const R = s => { const e = document.querySelector(s); if (!e || !e.offsetParent && getComputedStyle(e).position !== 'fixed') return null; const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; };
        const tools = [...document.querySelectorAll('.top-tools button')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect());
        const hit = (a, z) => a && z && a.l < z.r && z.l < a.r && a.t < z.b && z.t < a.b;
        const rail = R('.top-tools'), top = R('.top'), zoom = R('.map-zoom'), line = R('#line');
        return { n: tools.length, inView: tools.every(r => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth), overTop: hit(rail, top), overZoom: hit(rail, zoom), overLine: hit(rail, line), padTop: getComputedStyle(document.querySelector('.top')).paddingTop, railLeft: rail && rail.l, theme: [...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.content) };
      });
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `iphone-${name}-${scheme}.png`) }); }
      const tag = `${name} ${scheme}`;
      check(`L1 ${tag}: all ${L.n} tools on screen, clear of the top bar, zoom and composer`, L.n >= 9 && L.inView && !L.overTop && !L.overZoom && !L.overLine, JSON.stringify(L));
      if (insets && name === 'portrait') check(`L2 ${tag}: the top bar starts below the notch`, L.padTop === '59px', L.padTop);
      if (insets && name === 'landscape') check(`L2 ${tag}: tools clear the side notch`, L.railLeft >= 59, String(L.railLeft));
      const want = scheme === 'dark' ? '#050608' : '#ECEDF0';
      check(`L3 ${tag}: status bar colour = board canvas`, L.theme.length === 2 && L.theme.every(c => c.toUpperCase() === want.toUpperCase()), L.theme.join(','));
      if (name === 'portrait' && scheme === 'light') {
        await p.evaluate(() => document.getElementById('themeBtn').click()); await p.waitForTimeout(200);
        const t2 = await p.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.content));
        check('L4 switching the theme in the app recolours the status bar', t2.every(c => c.toUpperCase() === '#050608'), t2.join(','));
      }
      await ctx.close();
    }
  }
  await browser.close(); srv.close();
  fs.rmSync(out, { recursive: true, force: true });
  console.log(results.join('\n'));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
