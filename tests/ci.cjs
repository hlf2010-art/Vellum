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
const shard = arg('shard');
if (shard) { const [k, n] = String(shard).split('/').map(Number); suites = suites.filter((_, i) => i % n === k - 1); }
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
