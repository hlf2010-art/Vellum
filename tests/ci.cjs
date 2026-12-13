#!/usr/bin/env node
/* Runs every deterministic suite in tests/ (scripted model servers, no keys, no network) and exits non-zero if any fails.
 * This is what CI runs on every pull request. Live-model evals are left out: they need a key or the local model and
 * report scores rather than pass/fail (see tests/README.md, "Model eval").
 *
 *   node tests/ci.cjs                 # all suites, one at a time
 *   node tests/ci.cjs --shard 2/4     # the second quarter (CI runs four in parallel)
 *   node tests/ci.cjs --only relations,decision-view
 *   node tests/ci.cjs --list
 */
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const DIR = __dirname;
/* not suites: live evals (need a model), shared fixtures, and screenshot-only scripts */
const SKIP = new Set(['ci', 'model-eval', 'critic-eval', 'recheck-eval', 'align-eval', 'copilot-colleague-eval', 'desk-research-eval', 'project-context-live', 'eval-boards', 'recheck-shots', 'attention-score', 'attention-cases']);
const args = process.argv.slice(2), arg = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] || true : null; };
let suites = fs.readdirSync(DIR).filter(f => f.endsWith('.cjs')).map(f => f.slice(0, -4)).filter(n => !SKIP.has(n)).sort();
if (arg('only')) { const want = String(arg('only')).split(','); suites = suites.filter(s => want.includes(s)); }
/* Shards are balanced by time, not by name: each suite (longest first) goes to the shard with the least work so far,
 * using the seconds in ci-times.json (one CI run's timings; a suite missing there counts as 30 s). A stale table only
 * balances less well: every shard computes the same split, so each suite still runs exactly once. Before this, every
 * fourth suite by name put vellum-smoke and the other long ones together: 904 s in one shard, 493-593 s in the rest. */
const shard = arg('shard');
if (shard) {
  const [k, n] = String(shard).split('/').map(Number);
  let secs = {}; try { secs = JSON.parse(fs.readFileSync(path.join(DIR, 'ci-times.json'), 'utf8')); } catch {}
  const cost = s => +secs[s] || 30, load = Array(n).fill(0), mine = new Set();
  [...suites].sort((a, b) => cost(b) - cost(a) || a.localeCompare(b)).forEach(s => { const i = load.indexOf(Math.min(...load)); load[i] += cost(s); if (i === k - 1) mine.add(s); });
  suites = suites.filter(s => mine.has(s));
}
if (arg('list')) { console.log(suites.join('\n')); process.exit(0); }
/* suites that report scores by default and need a flag to act as a gate */
const GATE_ARGS = { 'copilot-routing-eval': ['--gate', '--out', require('os').tmpdir() + '/copilot-routing-ci'], 'copilot-attention-eval': ['--gate', '--out', require('os').tmpdir() + '/copilot-attention-ci'] };
const TIMEOUT = (+arg('timeout') || 900) * 1000;
const rows = []; let failed = 0;
for (const s of suites) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(DIR, s + '.cjs'), ...(GATE_ARGS[s] || [])], { cwd: path.join(DIR, '..'), encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 64 << 20 });
  const out = (r.stdout || '') + (r.stderr || ''), secs = Math.round((Date.now() - t0) / 1000);
  const ok = r.status === 0, tally = (out.match(/(\d+)\/(\d+) passed/g) || []).pop() || '';
  rows.push(`${ok ? 'PASS' : 'FAIL'}  ${s.padEnd(22)} ${String(secs).padStart(4)}s  ${tally}`);
  if (!ok) { failed++; console.log(`\n── ${s} failed (exit ${r.status ?? r.signal}) ──\n` + out.split('\n').filter(l => /FAIL|Error|error/.test(l)).slice(0, 40).join('\n')); }
}
console.log('\n' + rows.join('\n') + `\n\n${suites.length - failed}/${suites.length} suites passed`);
process.exit(failed ? 1 : 0);
