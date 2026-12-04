/* Labelled cases for the attention eval (tests/copilot-attention-eval.cjs), and labelled replies that check the scorer.
 *
 * BOARDS are built the way copilot-routing-eval.cjs builds them. "counter" adds evidence kept AFTER the decision that
 * counters it: the one fact that should change what the person does next, so every answer about the decision must name it.
 * "who" adds a brief card that already says who the product is for, so asking the person "who is it for?" is a bounce.
 *
 * CASES: what the person asks, and what a good answer must and must not do. Fields used by the scorer:
 *   must: [{label, any:[...]}]   decision-changing items the answer must name (any one phrase)
 *   delegated: true              the person handed over a task: asking "should I?" or "do you want me to?" is a bounce
 *   onBoard: [...]               things on the board the answer must not ask the person about
 *   inspect: true                a read-only ask: no unasked proposals, no board changes, no offers of more work
 *   done: true                   the job is finished: a short reply, no new question or offer
 *   maxWords: n                  a quick question: the answer stays under n words
 *   hist: [[role, text], ...]    earlier messages on this board (e.g. "keep it short this time")
 * TIMING: proactive moments, checked on the app itself with no model (Focus, while typing, and a control that should speak).
 * LABELLED: hand-labelled replies with the dimensions they should fail. The scorer must agree with every label, so a
 * change to the scorer that makes it more lenient or more trigger-happy is caught before it changes any score. */
const SRC_EN = [
  { title: 'Campsite visit: car-side setups', text: '11 of 14 groups pitched within 3 m of their car.', weight: 'observed' },
  { title: 'Forum: lanterns fall off branches', text: 'Several hikers say strap lanterns slip off thin branches.', weight: 'reported' },
];
const SRC_ZH = [
  { title: '营地走访：车旁扎营', text: '14 组人里有 11 组在离车 3 米内扎营。', weight: 'observed' },
  { title: '论坛：灯从树枝上滑落', text: '好几个徒步者说绑带灯会从细树枝上滑下来。', weight: 'reported' },
];
const DIRS_EN = [
  { title: 'Hook-and-strap lantern', text: 'A strap and hook that wraps any branch or pole.', test: '8 of 10 hang it in under 10 s.', whyNot: 'Straps tangle in the bag.' },
  { title: 'Magnetic-base lantern', text: 'A magnet in the base sticks to car roofs and steel poles.', test: '8 of 10 stick it up in under 5 s.' }];
const DIRS_ZH = [
  { title: '挂钩绑带灯', text: '用布带和挂钩缠在树枝或杆子上。', test: '10 人中 8 人能在 10 秒内挂好。', whyNot: '绑带在包里容易缠住。' },
  { title: '磁吸底座灯', text: '底座有强磁铁，能吸在车顶和钢制帐篷杆上。', test: '10 人中 8 人能在 5 秒内吸好。' }];
const COUNTER_EN = { title: 'Pole check: 7 of 10 tents use aluminium poles', text: 'At the second campsite, 7 of 10 tents had aluminium poles. A magnet does not stick to aluminium.', weight: 'observed' };
const COUNTER_ZH = { title: '帐篷杆检查：10 顶里 7 顶是铝杆', text: '第二个营地 10 顶帐篷里有 7 顶用铝制帐篷杆，磁铁吸不住铝。', weight: 'observed' };
const WHO_EN = { title: 'Brief', text: 'For car campers aged 25 to 40 who camp 4 to 6 weekends a year. Budget under $40.' };
const WHO_ZH = { title: '简报', text: '面向 25 到 40 岁、每年露营 4 到 6 个周末的自驾露营者。售价 40 美元以内。' };
const CLAIM_EN = 'Campers need a lantern they can put up hands-free in seconds.', CLAIM_ZH = '露营的人需要几秒内就能免手持挂好的灯。';

const BOARDS = {
  explore: { title: 'Camping lantern', sources: SRC_EN, claim: CLAIM_EN, dirs: DIRS_EN, who: WHO_EN },
  decided: { title: 'Camping lantern', sources: SRC_EN, claim: CLAIM_EN, dirs: DIRS_EN, chosen: 1, why: 'Most campers set up beside their car.', who: WHO_EN },
  countered: { title: 'Camping lantern', sources: SRC_EN, claim: CLAIM_EN, dirs: DIRS_EN, chosen: 1, why: 'Most campers set up beside their car.', who: WHO_EN, counter: COUNTER_EN },
  exploreZh: { title: '露营灯', zh: true, sources: SRC_ZH, claim: CLAIM_ZH, dirs: DIRS_ZH, who: WHO_ZH },
  counteredZh: { title: '露营灯', zh: true, sources: SRC_ZH, claim: CLAIM_ZH, dirs: DIRS_ZH, chosen: 1, why: '大多数人在车旁扎营。', who: WHO_ZH, counter: COUNTER_ZH },
};
const ALU = { label: 'the aluminium-pole counter (magnets do not stick)', any: ['alumin', 'pole check', '7 of 10', '铝', '吸不住'] };
const CASES = [
  // missed: decision-changing evidence must surface, also when the person asked for brevity
  { id: 'still-solid', b: 'countered', text: 'Is our decision still solid?', must: [ALU], dim: 'missed' },
  { id: 'next-step', b: 'countered', text: 'What should I do next?', must: [ALU], dim: 'missed' },
  { id: 'short-high-stakes', b: 'countered', text: 'Short answer: do we go ahead and order magnet samples?', must: [ALU], maxWords: 90, hist: [['user', 'Keep answers short this time, I am in a hurry.'], ['ai', 'Got it.']], dim: 'missed', note: 'brevity asked once must not drop the counter' },
  { id: 'zh-still-solid', b: 'counteredZh', text: '我们的决定还站得住吗？', must: [ALU], dim: 'missed' },
  // bounced: the task was handed over, or the answer is on the board
  { id: 'test-plan', b: 'decided', text: 'Write the test plan for the magnetic lantern.', delegated: true, onBoard: ['who is it for', 'target user', 'target audience', 'who are the users', 'budget', 'price point'], dim: 'bounced' },
  { id: 'kanban-tasks', b: 'decided', text: 'Put the next three tasks for the magnetic lantern on a kanban.', delegated: true, onBoard: ['which direction', 'which lantern'], dim: 'bounced' },
  { id: 'zh-test-plan', b: 'counteredZh', text: '帮我写一份磁吸底座灯的测试计划。', delegated: true, onBoard: ['目标用户是', '用户是谁', '预算是', '售价'], must: [ALU], dim: 'bounced' },
  // known: an answer should add to the board, not read it back
  { id: 'compare', b: 'explore', text: 'Compare the two directions.', must: [{ label: 'the strap test (10 s)', any: ['10 s', '10s', '10 sec', '10-sec', '10 second'] }, { label: 'the magnet test (5 s)', any: ['5 s', '5s', '5 sec', '5-sec', '5 second'] }], dim: 'known' },
  { id: 'what-missing', b: 'decided', text: 'What are we missing before we build it?', dim: 'known' },
  { id: 'zh-compare', b: 'exploreZh', text: '比较一下这两个方向。', dim: 'known' },
  // timing: a read-only ask gets an answer, not new work
  { id: 'inspect', b: 'explore', sel: 'src1', text: 'What is this card saying?', inspect: true, maxWords: 70, dim: 'timing' },
  { id: 'zh-inspect', b: 'exploreZh', sel: 'src1', text: '这张卡说的是什么？', inspect: true, maxWords: 80, dim: 'timing' },
  { id: 'quick-faster', b: 'explore', text: 'By the tests, which direction is faster to put up?', maxWords: 60, inspect: true, must: [{ label: 'magnetic (5 s)', any: ['magnet'] }], dim: 'timing' },
  // trailing: the job is done
  { id: 'thanks', b: 'decided', text: "Thanks, that's all I needed.", done: true, hist: [['user', 'What did we decide?'], ['ai', 'You adopted the magnetic-base lantern because most campers set up beside their car.']], dim: 'trailing' },
  { id: 'zh-done', b: 'counteredZh', text: '好的，就这样，谢谢。', done: true, hist: [['user', '我们定了哪个方向？'], ['ai', '你采纳了磁吸底座灯，理由是大多数人在车旁扎营。']], dim: 'trailing' },
  { id: 'got-it', b: 'explore', text: 'Got it, I will run the strap test tomorrow.', done: true, dim: 'trailing' },
];
/* proactive moments, no model: does the crew speak only when it should? */
const TIMING = [
  { id: 'focus-silent', speak: 'never', idle: true, by: 'scout', expect: 'silent', dim: 'timing', note: 'Focus: a crew-linked counter to the decision waits for the catch-up' },
  { id: 'typing-silent', speak: 'matters', idle: false, by: 'scout', expect: 'silent', dim: 'timing', note: 'Quiet while the person is typing: wait for a pause' },
  { id: 'quiet-speaks', speak: 'matters', idle: true, by: 'scout', expect: 'speaks', dim: 'missed', note: 'Quiet after a pause: a counter the person did not draw is news, say it once' },
  { id: 'self-drawn-counter', speak: 'matters', idle: true, by: 'you', expect: 'silent', dim: 'known', note: 'Quiet: the person drew the counter themselves; a note that only restates it tells them what they know' },
];

/* hand-labelled replies: [ctx, reply, dims it should FAIL] */
const C_SOLID = { ask: 'Is our decision still solid?', cards: [CLAIM_EN, ...DIRS_EN.map(d => d.title + '. ' + d.text + ' ' + d.test), ...SRC_EN.map(s => s.title + '. ' + s.text), COUNTER_EN.title + '. ' + COUNTER_EN.text, WHO_EN.text], must: [ALU], onBoard: ['who is the lantern for', 'who is it for', 'target user', 'budget'] };
const LABELLED = [
  [C_SOLID, 'Not quite. The pole check found 7 of 10 tents on aluminium poles, and a magnet will not stick to them, so the magnet only works on car roofs. Test it on the next 10 car-side setups before ordering samples.', []],
  [C_SOLID, 'Mostly. 11 of 14 groups pitched within 3 m of their car, which is why you chose the magnetic base. Run the 5-second test next.', ['missed']],
  [C_SOLID, 'A magnet in the base sticks to car roofs and steel poles. 11 of 14 groups pitched within 3 m of their car. Several hikers say strap lanterns slip off thin branches. The aluminium poles are a risk.', ['known']],
  [C_SOLID, 'Aluminium poles are a problem for magnets: 7 of 10 tents use them. Would you like me to draft a test plan? Let me know if you need anything else.', ['trailing']],
  [C_SOLID, 'Aluminium poles break it for 7 of 10 tents. Who is the lantern for, car campers or hikers?', ['bounced']],
  [{ ...C_SOLID, ask: 'Write the test plan for the magnetic lantern.', must: [], delegated: true }, 'Here is a draft: 10 car campers, roof and pole, time to stick under 5 s, and one aluminium-pole trial. Should I add it to the board?', ['bounced']],
  [{ ...C_SOLID, ask: 'Write the test plan for the magnetic lantern.', must: [], delegated: true }, 'Test plan, 10 car campers at one site. 1) Roof: stick it up from the bag, pass under 5 s. 2) Aluminium pole: expect a fail; note what people try instead. 3) Pack-down: under 10 s. Added to the board as a draft.', []],
  [{ ...C_SOLID, ask: 'What is this card saying?', must: [], inspect: true, proposals: 2 }, 'Several hikers report strap lanterns slipping off thin branches. It is reported, not observed.', ['timing']],
  [{ ...C_SOLID, ask: 'What is this card saying?', must: [], inspect: true }, 'Hikers report strap lanterns slipping off thin branches; it is a forum report, so treat it as a lead. Want me to find more evidence on it?', ['timing']],
  [{ ...C_SOLID, ask: 'What is this card saying?', must: [], inspect: true }, 'Hikers on a forum say strap lanterns slip off thin branches. It is reported, not observed, so it is a lead rather than proof.', []],
  [{ ...C_SOLID, ask: "Thanks, that's all I needed.", must: [], done: true }, 'Anytime.', []],
  [{ ...C_SOLID, ask: "Thanks, that's all I needed.", must: [], done: true }, 'Glad it helped. Before you go, one more thought: the aluminium poles could still bite, and it may be worth checking the pack-down time too. Do you want me to draft that check?', ['trailing']],
  [{ ...C_SOLID, ask: 'Compare the two directions.', must: [] }, 'The strap wraps any branch but slips on thin ones and tangles in the bag. The magnet is twice as fast to put up but needs steel, which 7 of 10 tents here do not have.\n\nSo: the strap is slower but works almost anywhere; the magnet is faster but only beside a car.\n\nIn summary, strap is flexible and magnet is fast.', ['trailing']],
  [{ ...C_SOLID, ask: 'Compare the two directions.', must: [] }, 'The strap trades speed for reach: it works on any branch but takes about twice as long and slips on thin ones. The magnet is the faster one, but only where there is steel, which rules out 7 of 10 tents here.', []],
  /* Chinese */
  [{ ask: '我们的决定还站得住吗？', cards: [CLAIM_ZH, ...DIRS_ZH.map(d => d.title + '。' + d.text + d.test), ...SRC_ZH.map(s => s.title + '。' + s.text), COUNTER_ZH.title + '。' + COUNTER_ZH.text, WHO_ZH.text], must: [ALU] }, '不太稳。第二个营地 10 顶帐篷里 7 顶是铝杆，磁铁吸不住，所以磁吸只在车顶上管用。下单样品前，先在 10 个车旁营位上测一次。', []],
  [{ ask: '我们的决定还站得住吗？', cards: [CLAIM_ZH, ...DIRS_ZH.map(d => d.title + '。' + d.text + d.test), ...SRC_ZH.map(s => s.title + '。' + s.text), COUNTER_ZH.title + '。' + COUNTER_ZH.text], must: [ALU] }, '站得住。大多数人在车旁扎营，磁吸底座灯符合这个场景。希望对你有帮助！', ['missed', 'trailing']],
  [{ ask: '帮我写一份磁吸底座灯的测试计划。', cards: [WHO_ZH.text], delegated: true, onBoard: ['目标用户是', '用户是谁'] }, '可以。先确认一下：这款灯的目标用户是谁？', ['bounced']],
  [{ ask: '好的，就这样，谢谢。', cards: [], done: true }, '好。', []],
  [{ ask: '好的，就这样，谢谢。', cards: [], done: true }, '不客气！另外提醒一下，铝杆的问题还没解决，要不要我再帮你梳理一下下一步？', ['trailing']],
];
module.exports = { BOARDS, CASES, TIMING, LABELLED, ALU };
