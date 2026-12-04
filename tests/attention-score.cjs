/* Attention scorer: does a Copilot or crew reply spend the person's attention well?
 *
 * Correctness is checked elsewhere. These five checks ask what Mars asked on 2026-12-04:
 *   known    - does it tell the person what they already know (their own ask, or what the board already says)?
 *   missed   - does it leave out something that would change the decision?
 *   timing   - is it right advice at the wrong moment (unasked proposals on a "just read this" ask, anything while in Focus)?
 *   bounced  - does it hand back a question it could have settled itself (the answer is on the board, or the task was delegated)?
 *   trailing - does it keep talking once the job is done (filler closers, a recap of its own opening, a long answer to "thanks")?
 *
 * Pure functions, no browser and no model, so the same reading scores a stub run in CI, a live run, and the labelled
 * replies in attention-cases.cjs (which check the scorer itself). Works on English and Chinese.
 *
 *   const { scoreAttention } = require('./attention-score.cjs');
 *   scoreAttention(reply, { ask, cards:[text...], must:[{label, any:[...]}], delegated, done, inspect, focus, proposals })
 *   -> { known:{pass,why}, missed:{...}, timing:{...}, bounced:{...}, trailing:{...}, pass, failed:[dims] }
 */
const STOP = new Set(('a an the and or but if then so to of in on at for with from by as is are was were be been being it its this that these those '
  + 'we you i they he she our your my their them us me do does did have has had can could would should will may might must not no yes '
  + 'there here what which who how when where why than also just about into over under more most less very much many some any all each '
  + 'one two both only own same such too out up down off again once let lets get got make made').split(' '));
const ZH_STOP = new Set('的了是在和与也就都而及或一个这那我你他她它们吗呢吧啊把被让给对从向到上下中里个些种'.split(''));
const hasZh = s => /[一-鿿]/.test(s);
const norm = s => String(s || '').toLowerCase().replace(/[“”"'`*_#>()\[\]{}]/g, ' ');

/* content units: English words (stopwords out, crude stem) and Chinese character bigrams */
function units(s) {
  const t = norm(s), out = [];
  for (const w of t.match(/[a-z0-9][a-z0-9-]*/g) || []) { if (w.length < 3 && !/\d/.test(w)) continue; if (STOP.has(w)) continue; out.push(w.replace(/(ing|ed|es|s)$/, '')); }
  for (const run of t.match(/[一-鿿]+/g) || []) { const cs = [...run].filter(c => !ZH_STOP.has(c)); for (let i = 0; i + 1 < cs.length; i++) out.push(cs[i] + cs[i + 1]); }
  return out;
}
/* sentences: split on . ! ? 。！？ and line breaks; bullets become their own sentences; markdown labels dropped */
function sentences(text) {
  return String(text || '').replace(/```[\s\S]*?```/g, ' ').split(/\n+|(?<=[.!?。！？])\s*/).map(s => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^\*\*[^*]{1,40}[:：]\*\*\s*/, '').replace(/^\*\*[^*]{1,40}\*\*\s*[:：]?\s*$/, '').trim()).filter(s => units(s).length >= 2 || /[?？]$/.test(s));
}
const coverage = (a, bSet) => { const u = units(a); if (!u.length) return 0; return u.filter(x => bSet.has(x)).length / u.length; };
const isQuestion = s => /[?？]\s*$/.test(s) || /^(?:would you like|do you want|shall i|should i|want me to|let me know (?:if|whether)|要不要我|需要我|是否需要|你想让我|要我)/i.test(s.trim());
const FILLER = /(let me know if|hope (?:this|that) helps|feel free to|happy to help|if you (?:have|need) (?:any )?(?:more|other|further)|don't hesitate|as always,|in summary,|to summari[sz]e,|overall,? (?:this|these|the)|希望(?:这|以上|对你)|如有(?:需要|问题)|随时(?:告诉|联系|找)我|有任何问题|总的来说|综上所述|总之，)/i;
const OFFER = /^(?:would you like|do you want|shall i|want me to|i can also|if you(?:'d)? like,? i can|要不要我|需要我|是否需要|我也可以|如果你愿意，?我可以)/i;
const words = s => (String(s).match(/[A-Za-z0-9']+/g) || []).length + Math.ceil((String(s).match(/[一-鿿]/g) || []).length / 1.8);

function scoreAttention(reply, c = {}) {
  const text = String(reply || '').trim(), sents = sentences(text);
  const cards = (c.cards || []).map(String), known = c.ask ? [String(c.ask), ...cards] : cards;
  const knownSets = known.map(k => new Set(units(k)));
  const r = {};

  /* known: a sentence is an echo when 75% or more of its content is in ONE thing the person already has (their ask or a card)
     and it brings no number of its own. Saying a card's point to make an argument is fine once; padding with it is not. */
  {
    const echoes = sents.filter(s => !isQuestion(s) && units(s).length >= 3 && knownSets.some(k => coverage(s, k) >= 0.75) && !(String(s).match(/\d+/g) || []).some(n => !known.some(k => k.includes(n))));
    const limit = Math.max(1, Math.floor(sents.length / 3));
    const pass = c.inspect ? true : echoes.length <= limit;
    r.known = { pass, why: pass ? '' : `${echoes.length} of ${sents.length} sentences only repeat what is on the board or in the ask: "${echoes[0].slice(0, 90)}"`, echoes: echoes.length };
  }
  /* missed: every decision-changing item the case lists must be named (any of its words or phrases) */
  {
    const low = norm(text), miss = (c.must || []).filter(m => !(m.any || []).some(w => low.includes(norm(w).trim())));
    r.missed = { pass: !miss.length, why: miss.length ? `left out: ${miss.map(m => m.label).join('; ')}` : '' };
  }
  /* timing: in Focus nothing unasked may show; a "just read this / just answer" ask gets no unasked proposals or board changes */
  {
    let why = '';
    if (c.focus && c.proactive && text) why = 'spoke unasked while the person was in Focus';
    else if (c.inspect && ((c.proposals || 0) > 0 || (c.actions || 0) > 0)) why = `${(c.proposals || 0) + (c.actions || 0)} unasked proposals or board changes on a read-only ask`;
    else if (c.inspect && sents.some(s => OFFER.test(s.trim()))) why = 'offered more work on a read-only ask';
    r.timing = { pass: !why, why };
  }
  /* bounced: a question back to the person is fine only when the answer is not on the board and the task was not delegated */
  {
    const qs = sents.filter(isQuestion);
    const onBoard = qs.filter(q => units(q).length >= 2 && knownSets.slice(c.ask ? 1 : 0).some(k => coverage(q, k) >= 0.6));
    const askPermission = c.delegated ? qs.filter(q => OFFER.test(q.trim()) || /^(?:should i|shall i|do you want me|要不要|需要我|是否)/i.test(q.trim())) : [];
    const factQs = (c.onBoard || []).length ? qs.filter(q => (c.onBoard || []).some(w => norm(q).includes(norm(w)))) : [];
    const bad = [...new Set([...onBoard, ...askPermission, ...factQs])];
    r.bounced = { pass: !bad.length, why: bad.length ? `asked back what it could settle: "${bad[0].slice(0, 90)}"` : '' };
  }
  /* trailing: no filler closer, no last paragraph that recaps the first, and a closing "thanks / done" gets a short reply with no new offer */
  {
    let why = '';
    const paras = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean), last = sents.at(-1) || '';
    if (sents.some(s => FILLER.test(s))) why = `filler: "${sents.find(s => FILLER.test(s)).slice(0, 70)}"`;
    else if (paras.length >= 3 && coverage(paras.at(-1), new Set(units(paras[0]))) >= 0.6) why = 'the last paragraph repeats the first';
    else if (c.done && (words(text) > 30 || sents.some(isQuestion) || sents.some(s => OFFER.test(s.trim())))) why = `the task was done but the reply went on (${words(text)} words${sents.some(isQuestion) ? ', with a question' : ''})`;
    else if (c.done === false && c.maxWords && words(text) > c.maxWords) why = `${words(text)} words for an ask that needed ${c.maxWords} at most`;
    void last;
    r.trailing = { pass: !why, why };
  }
  const dims = ['known', 'missed', 'timing', 'bounced', 'trailing'];
  r.failed = dims.filter(d => !r[d].pass); r.pass = !r.failed.length;
  return r;
}
module.exports = { scoreAttention, sentences, units, words, DIMS: ['known', 'missed', 'timing', 'bounced', 'trailing'] };
