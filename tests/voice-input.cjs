#!/usr/bin/env node
/* Voice input in the Mac app: a mic sits in the blank board's first card and floats on a sticky or notepad while you
 * write in it. Speech is recognised on the Mac by the app's own server (/voice), cut at pauses: each piece lands as
 * text while the next one shows faded. Pressing the mic never takes the caret out of the card, the faded words are
 * never saved, words still coming when the edit ends join the card, and the mic turns into four bars ("Listening").
 * Runs the real serve_vellum.py with Chromium's fake microphone.
 *   node tests/voice-input.cjs                      stand-in recogniser, tone bursts as speech (CI)
 *   SHOTS=dir node tests/voice-input.cjs            also saves light/dark, en/zh screenshots
 *   VOICE_PYTHON=venv/bin/python VOICE_MODEL=sensevoice-dir MIC_WAV=clip.wav MIC_REF="what is said" node tests/voice-input.cjs
 *                                                   real SenseVoice: prints the text, its error rate and timings */
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net');
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env.SHOTS || '';
const REAL = !!(process.env.VOICE_PYTHON && process.env.VOICE_MODEL && process.env.MIC_WAV);
const results = []; let failures = 0;
function check(name, ok, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + detail}`); if (!ok) failures++; }

/* speech stand-in: tone bursts (voiced) with pauses, 16 kHz mono */
function toneWav(file) {
  const rate = 16000, parts = [[0.8, 0], [1.6, 1], [1.2, 0], [1.4, 1], [6, 0]];
  const n = parts.reduce((a, [s]) => a + Math.round(s * rate), 0), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let o = 44;
  for (const [s, on] of parts) for (let i = 0; i < Math.round(s * rate); i++, o += 2) {
    const t = i / rate, v = on ? 0.25 * Math.sin(2 * Math.PI * 220 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)) + 0.08 * Math.sin(2 * Math.PI * 1400 * t) : 0;
    buf.writeInt16LE(Math.round(v * 32767), o);
  }
  fs.writeFileSync(file, buf);
}
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function startServer(tmp) {
  const port = await freePort(), env = { ...process.env, VELLUM_VOICE_DIR: path.join(tmp, 'voice') };
  fs.mkdirSync(path.join(tmp, 'voice'), { recursive: true });
  if (REAL) {
    fs.symlinkSync(path.resolve(process.env.VOICE_MODEL), path.join(tmp, 'voice', 'sensevoice-int8'));
    env.VELLUM_VOICE_PYTHON = process.env.VOICE_PYTHON;
  } else {
    const model = path.join(tmp, 'voice', 'sensevoice-int8'); fs.mkdirSync(model);
    fs.closeSync(fs.openSync(path.join(model, 'model.int8.onnx'), 'w')); fs.truncateSync(path.join(model, 'model.int8.onnx'), 239233841);
    fs.closeSync(fs.openSync(path.join(model, 'tokens.txt'), 'w')); fs.truncateSync(path.join(model, 'tokens.txt'), 315894);
    const fake = path.join(tmp, 'fake_worker.py');
    /* answers by clip length, so a growing piece reads differently from the finished one; lowercase names test the fix */
    fs.writeFileSync(fake, [
      'import json,sys,os,time',
      "print(json.dumps({'ok':True,'ready':True}),flush=True)",
      "if len(sys.argv)>2: print(json.dumps({'warm':True}),flush=True)",
      'for line in sys.stdin:',
      "    req=json.loads(line); s=os.path.getsize(req['wav'])/32000",
      /* SenseVoice mishears the name; Whisper, given the board's words, gets it (only when installed: argv[2]) */
      "    if 'refine' in req: time.sleep(0.15); print(json.dumps({'ok':True,'text':'Copilot and deep seek say hello' if 'Copilot' in req['refine']['prompt'] and len(sys.argv)>2 else 'copi and deep seek say hello','ms':150}),flush=True); continue",
      "    t='copi and deep seek say hello' if s>1.3 else 'copi and'",
      "    time.sleep(0.03); print(json.dumps({'ok':True,'text':t,'lang':'en','ms':30}),flush=True)",
    ].join('\n'));
    const wt = path.join(tmp, 'voice', 'whisper-turbo'); fs.mkdirSync(wt);
    fs.writeFileSync(path.join(wt, 'config.json'), 'x'.repeat(268)); fs.closeSync(fs.openSync(path.join(wt, 'weights.safetensors'), 'w')); fs.truncateSync(path.join(wt, 'weights.safetensors'), 1613977612);
    fs.writeFileSync(path.join(wt, '.vellum-ok'), 'x'); env.VELLUM_VOICE_REFINE = '1';
    env.VELLUM_VOICE_WORKER = fake; env.VELLUM_VOICE_PYTHON = process.env.PYTHON || 'python3';
  }
  const srv = spawn(process.env.PYTHON || 'python3', [path.join(ROOT, 'studio/macos-app/serve_vellum.py'), '--port', String(port)], { env, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/app-health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  return { srv, base };
}
function cer(ref, hyp) {
  const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const a = [...norm(ref)], b = [...norm(hyp)], d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return a.length ? d[a.length][b.length] / a.length : 0;
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vx-'));
  const wav = REAL ? path.resolve(process.env.MIC_WAV) : path.join(tmp, 'mic.wav'); if (!REAL) toneWav(wav);
  const { srv, base } = await startServer(tmp);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`, '--autoplay-policy=no-user-gesture-required'] });
  const open = async ({ theme = 'light', lang = 'en', calm = false } = {}) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 820 }, colorScheme: theme, reducedMotion: calm ? 'reduce' : 'no-preference', deviceScaleFactor: SHOTS ? 2 : 1, permissions: ['microphone'] });
    await c.route('http://127.0.0.1:59631/**', r => r.abort());
    const p = await c.newPage(); p.errors = []; p.on('pageerror', e => p.errors.push(String(e).split('\n')[0]));
    await p.goto(base + '/Vellum-Lumen.html'); await p.waitForTimeout(1500);
    if (lang === 'zh') { await p.evaluate(() => store.set('.lang', 'zh')); await p.reload(); await p.waitForTimeout(1500); }
    await p.click('#projectBtn'); await p.waitForTimeout(250); await p.click('#boardsPop [data-new]'); await p.waitForTimeout(700);
    /* log what the card shows over time, to see pieces arrive */
    await p.evaluate(() => { window.__vx = []; const t0 = performance.now(); const o = vxShow; vxShow = (c, text, final) => { window.__vx.push({ t: Math.round(performance.now() - t0), text, final }); return o(c, text, final); }; const oc = vxCut; vxCut = c => { if (c.segVoiced) window.__vx.push({ t: Math.round(performance.now() - t0), cut: true }); return oc(c); }; });
    return p;
  };
  try {
    for (const [theme, lang] of REAL ? [['light', 'en']] : [['light', 'en'], ['dark', 'zh'], ['dark', 'en'], ['light', 'zh']]) {
      const tag = `${theme} ${lang}`, p = await open({ theme, lang });
      const mic = await p.evaluate(() => { const m = $('blankMic'), t = $('blankWrite'), r = m?.getBoundingClientRect(), q = t.getBoundingClientRect();
        return { vis: !!m && !m.hidden && r.width > 0, inside: !!r && r.right <= q.right && r.bottom <= q.bottom && r.left > q.left + q.width / 2 && r.top > q.top + q.height / 2, label: m?.getAttribute('aria-label'), local: voiceLocal.available }; });
      check(`[${tag}] the blank board's first card has a mic in its bottom-right corner`, mic.vis && mic.inside && mic.local && /Dictate|语音输入/.test(mic.label), JSON.stringify(mic));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-1-blank-mic.png`), clip: await p.evaluate(() => { const r = $('blankInvite').getBoundingClientRect(); return { x: r.x - 30, y: r.y - 30, width: r.width + 60, height: r.height + 60 }; }) });
      await p.click('#blankWrite'); await p.keyboard.type(lang === 'zh' ? '先写一句' : 'First line');
      const t0 = Date.now();
      await p.click('#blankMic'); await p.waitForTimeout(400);
      const on = await p.evaluate(() => ({ rec: $('blankMic').classList.contains('rec'), pressed: $('blankMic').getAttribute('aria-pressed'), label: $('blankMic').title, focus: document.activeElement?.id, bars: getComputedStyle($('blankMic').querySelector('.vx-bars')).display, glyph: getComputedStyle($('blankMic').querySelector('.vx-glyph')).display }));
      check(`[${tag}] pressing the mic listens: four bars instead of the mic, labelled Listening, caret stays in the card`, on.rec && on.pressed === 'true' && /Listening|在听/.test(on.label) && on.focus === 'blankWrite' && on.bars === 'flex' && on.glyph === 'none', JSON.stringify(on));
      let moved = false;
      for (let i = 0; i < 30 && !moved; i++) { await p.waitForTimeout(100); moved = await p.evaluate(() => [...$('blankMic').querySelectorAll('.vx-bars i')].some(b => /scaleY\((0\.[3-9]|1)/.test(b.style.transform))); }
      check(`[${tag}] the bars follow the voice`, moved);
      if (SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-2-listening.png`), clip: await p.evaluate(() => { const r = $('blankInvite').getBoundingClientRect(); return { x: r.x - 30, y: r.y - 30, width: r.width + 60, height: r.height + 60 }; }) }); }
      const audioS = REAL ? fs.statSync(wav).size / 32000 : 11;
      await p.waitForTimeout(Math.max(0, audioS * 1000 - (Date.now() - t0) - 2500));
      const quiet = await p.evaluate(() => $('blankMic').classList.contains('vx-quiet'));
      await p.waitForTimeout(2500);
      const log = await p.evaluate(() => window.__vx);
      const finals = log.filter(x => x.final && x.text), partials = log.filter(x => x.final === false && x.text), cuts = log.filter(x => x.cut);
      const val = await p.evaluate(() => $('blankWrite').value);
      if (REAL) {
        const heard = val.replace(/^First line\s*/, '');
        const lat = cuts.map(c => { const f = log.find(x => x.final && x.t >= c.t); return f ? f.t - c.t : null; }).filter(x => x != null);
        console.log('heard:', heard); console.log('pieces:', finals.length, 'partials:', partials.length, 'final after pause (ms):', lat.join(', '));
        if (process.env.MIC_REF) console.log('error rate:', (cer(process.env.MIC_REF, heard) * 100).toFixed(1) + '%');
        check('real speech lands as text', heard.length > 10, val);
      } else {
        check(`[${tag}] each pause turns a piece into text, and the piece being heard shows first`, finals.length >= 2 && partials.length >= 1 && cuts.length >= 2, JSON.stringify(log.slice(0, 12)));
        check(`[${tag}] pieces join after what was typed; after a pause Whisper fixes the name SenseVoice misheard, and names are written as the board writes them`, val.startsWith(lang === 'zh' ? '先写一句' : 'First line') && /Copilot and DeepSeek say hello/.test(val) && !/copi |deep seek/.test(val), val);
        check(`[${tag}] between words the bars rest and breathe`, quiet);
      }
      await p.click('#blankMic'); await p.waitForTimeout(500);
      const off = await p.evaluate(() => ({ rec: $('blankMic').classList.contains('rec'), n: board.nodes.length, focus: document.activeElement?.id }));
      check(`[${tag}] pressing it again stops, and nothing is made until you are done`, !off.rec && off.n === 0 && off.focus === 'blankWrite', JSON.stringify(off));
      await p.keyboard.press('Enter'); await p.waitForTimeout(500);
      const made = await p.evaluate(() => board.nodes.map(n => n.text));
      check(`[${tag}] Enter makes the first card with the spoken words`, made.length === 1 && made[0] === val.trim(), JSON.stringify(made));
      if (REAL) { await p.context().close(); break; }

      /* writing in a sticky: the mic floats in its corner */
      const id = await p.evaluate(() => board.nodes[0].id), k0 = (await p.evaluate(() => board.nodes[0].text)).split('DeepSeek').length;
      await p.evaluate(id => { startEdit(id, 'text', { collapseEnd: true }); }, id); await p.waitForTimeout(400);
      await p.waitForTimeout(150);
      const fab = await p.evaluate(id => { const b = $('vxFab'), r = b?.getBoundingClientRect(), c = nodeEl(id).getBoundingClientRect(), f = [...nodeEl(id).querySelectorAll('.foot .foot-r')].map(e => e.getBoundingClientRect()).pop();
        return { vis: !!b && !b.hidden, inside: !!r && r.right <= c.right && r.bottom <= c.bottom && r.left > c.left + c.width / 2 && r.top > c.top + c.height / 2,
          size: r && Math.round(r.width), want: Math.round(30 * cam.s), clear: !f || f.right <= r.left + 1 }; }, id);
      check(`[${tag}] writing in a sticky shows the mic bottom-right, the size it has on the first card, clear of the foot's words`, fab.vis && fab.inside && Math.abs(fab.size - fab.want) <= 1 && fab.clear, JSON.stringify(fab));
      await p.evaluate(() => { cam.s = 1.6; paintCam(true); }); await p.waitForTimeout(200);
      const big = await p.evaluate(() => Math.round($('vxFab').getBoundingClientRect().width));
      await p.evaluate(() => { cam.s = .8; paintCam(true); }); await p.waitForTimeout(200);
      check(`[${tag}] zoomed in, the mic grows with the card`, big >= 46, String(big));
      await p.evaluate(() => { const ctx = new AudioContext(); window.__ctx = ctx; });
      /* the fake microphone has finished its file; feed this edit its own stand-in speech */
      await p.evaluate(() => { const o = vxStart; vxStart = async el => { await o(el); const c = vcap; if (!c) return; const r = c.rate, mk = (s, on) => { const a = new Float32Array(Math.round(s * r)); if (on) for (let i = 0; i < a.length; i++) a[i] = .25 * Math.sin(2 * Math.PI * 220 * i / r); return a; };
        c.proc.onaudioprocess = null; const seq = [mk(.5, 0), mk(1.6, 1), mk(1.2, 0)]; let k = 0; c.__t = setInterval(() => { if (k >= seq.length) { clearInterval(c.__t); return; } const a = seq[k++]; for (let i = 0; i < a.length; i += 4096) vxFeed(c, a.subarray(i, i + 4096)); }, 350); }; });
      await p.click('#vxFab'); await p.waitForTimeout(150);
      const still = await p.evaluate(id => ({ editing: nodeEl(id).classList.contains('is-editing'), rec: $('vxFab').classList.contains('rec') }), id);
      check(`[${tag}] the sticky's mic listens without ending the edit`, still.editing && still.rec, JSON.stringify(still));
      let sawFaded = false;
      for (let i = 0; i < 20 && !sawFaded; i++) { await p.waitForTimeout(60); sawFaded = await p.evaluate(id => !!nodeEl(id).querySelector('.vx-interim:not(:empty)'), id); }
      await p.waitForTimeout(900);
      const t = await p.evaluate(id => { const e = nodeEl(id).querySelector('[data-edit="text"]').cloneNode(true); const faded = e.querySelector('.vx-interim')?.textContent || ''; e.querySelectorAll('.vx-interim').forEach(x => x.remove()); return { text: e.textContent, faded, sawFaded: window.__sawFaded }; }, id);
      check(`[${tag}] spoken words land in the sticky at the caret, faded first`, sawFaded && !t.faded && /say hello$/.test(t.text.trim()) && t.text.split('DeepSeek').length === k0 + 1, JSON.stringify(t));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${theme}-${lang}-3-sticky-mic.png`), clip: await p.evaluate(id => { const r = nodeEl(id).getBoundingClientRect(); return { x: r.x - 30, y: r.y - 30, width: r.width + 60, height: r.height + 60 }; }, id) });
      /* end the edit while a piece is still being heard: the faded words are not saved, the finished piece joins the card */
      await p.evaluate(() => { const c = vcap; const r = c.rate, a = new Float32Array(Math.round(1.6 * r)); for (let i = 0; i < a.length; i++) a[i] = .25 * Math.sin(2 * Math.PI * 220 * i / r); for (let i = 0; i < a.length; i += 4096) vxFeed(c, a.subarray(i, i + 4096)); });
      await p.waitForTimeout(1100);
      const mid = await p.evaluate(id => nodeEl(id).querySelector('.vx-interim')?.textContent || '', id);
      await p.mouse.click(1150, 120); await p.waitForTimeout(1200);
      const after = await p.evaluate(id => ({ text: byId(id).text, editing: nodeEl(id).classList.contains('is-editing'), fab: !$('vxFab') || $('vxFab').hidden, rec: !!vcap }), id);
      check(`[${tag}] ending the edit mid-sentence: the mic stops and hides, faded words aren't saved, the finished piece joins the card`,
        !after.editing && after.fab && !after.rec && after.text.split('DeepSeek').length === k0 + 2 && !/copi and$/.test(after.text), JSON.stringify({ mid, ...after }));
      check(`[${tag}] no page errors`, !p.errors.length, p.errors.join(' | '));
      await p.context().close();
    }
    if (!REAL) {
      const p = await open({ calm: true });
      await p.click('#blankWrite'); await p.click('#blankMic'); await p.waitForTimeout(1500);
      const s = await p.evaluate(() => { const bars = [...$('blankMic').querySelectorAll('.vx-bars i')]; return { rec: $('blankMic').classList.contains('rec'), still: bars.every(b => !b.style.transform), anim: getComputedStyle($('blankMic').querySelector('.vx-bars')).animationName }; });
      check('reduced motion: the bars stand still, nothing breathes', s.rec && s.still && s.anim === 'none', JSON.stringify(s));
      await p.context().close();
    }
  } catch (e) {
    /* an exception used to skip the remaining checks and still exit 0 ("all N checks passed") */
    check('the run finished', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally {
    await browser.close(); srv.kill();
  }
  console.log(results.join('\n'));
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
})();
