# Copilot attention eval and calibration from feedback

2026-12-04. Mars: "Prompts can set principles, but real calibration needs feedback and evaluation." Besides whether the AI is right, we score five ways a right answer can still waste the person's attention, and let the AI learn expression habits from feedback without mistaking "keep it short this time" for "never go deep".

## What is measured

| Check | Fails when | How it is read |
|---|---|---|
| Tells them what they know | a third or more of the sentences only read back the ask or a card | 75% of a sentence's words come from one card or the ask, and it brings no number of its own |
| Leaves out what changes the decision | a case's decision-changing evidence is not named | each case lists it (for example the aluminium-pole counter that arrived after the magnet decision) |
| Right advice at the wrong moment | unasked proposals, board changes or offers on a read-only ask; anything said in Focus; interrupting someone typing | per case, plus 4 proactive moments on the app itself |
| Hands back what it could settle | a question whose answer is on the board, or "should I?" on a task it was given | the board's cards, the case's `onBoard` list |
| Keeps talking after the job is done | filler closers, a last paragraph that repeats the first, more than 30 words or a question after "thanks" | phrase lists in English and Chinese |

The scorer works on words, so it catches read-backs, not paraphrases. To check the yardstick itself, 19 hand-labelled replies (English and Chinese, good and bad on each check) must all be scored as labelled; CI fails if the scorer drifts.

Cases: 16 real asks on 5 lantern boards (exploring, decided, decided with a counter that arrived later, plus Chinese versions), aimed at the five checks, including "Short answer: do we order magnet samples?" after "keep answers short this time". Proactive moments: Focus with a crew-linked counter, Quiet while typing, Quiet after a pause (the control: it must speak), and Quiet when the person drew the counter themselves.

## Results

Live model: Gemini 3.5 Flash Lite through Vellum's real Copilot path (crew, guards and all). One run each, so a single case can flip on a rerun; read the direction, not the decimals. Qwen 3.5 9B runs through OpenRouter were cut short when the account ran out of credit, so the 9B numbers are still to come (Mac mini).

| | Before | After |
|---|---|---|
| Clean replies (all five checks pass) | 11 of 16 | 13 of 16 live, 15 of 16 replayed through the final build |
| Tells them what they know | 16 | 15 |
| Leaves out what changes the decision | 16 | 15 |
| Right advice at the wrong moment | 13 | 16 |
| Hands back what it could settle | 16 | 16 |
| Keeps talking after the job is done | 14 | 15 (16 replayed) |
| Proactive moments right | 3 of 4 | 4 of 4 |

What failed before:
- Every read-only ask ("What is this card saying?", "By the tests, which is faster?") came back with an unasked proposal card.
- "Got it, I'll run the strap test tomorrow" got 145 words and a new question; the Chinese "好的，就这样，谢谢" got 61 words and a question. Cause: the system prompt told Copilot to end every substantive answer with exactly one follow-up question.
- In Quiet, a counter the person had just drawn themselves came back as a note restating it.
- With no model (out of credit), "Is our decision still solid?" did not mention the counter at all and ended by asking what to pressure-test.

Still failing after: "Compare the two directions" left out the 5 s vs 10 s test results (the one number that separates them) and swapped which direction fits car campers. That is model quality, not attention, and stays as a known failure in the baseline.

Raw replies: `runs/attention-before-gemini-3.5-flash-lite.md`, `runs/attention-after-gemini-3.5-flash-lite.md`.

## What changed in the app

- Prompt: "end with exactly one follow-up question" is gone. Now: lead with what would change a decision; don't read the board back; use what the board already says instead of asking; do a handed-over task instead of asking permission; a read-only question gets the answer only; stop when done, with no offer, recap or sign-off.
- Rules after the model (a small model keeps these habits): a done or handed-over task loses a closing offer; a read-only ask loses unasked proposals and chips; filler closers go; a real question stays. A closing "thanks, that's all" is treated as small talk, and small talk loses its "feel free to reach out" tail. The built-in small-talk replies lost their exclamation marks.
- Board checks: in Quiet, a counter the person drew themselves gets no note restating it. The decision view still shows it as Countered, and a crew re-check or a hit reopen sign still speaks.
- No model: the answer starts with any decision that has news since it was made ("New since you chose Magnetic-base lantern: Pole check… counters it").

## Calibration from feedback

How mature products do it, and what we take:

| Product | What it does | What we take |
|---|---|---|
| ChatGPT memory | saves preferences such as note formatting; says when memory is updated; people can correct, delete, or say "don't mention this again" ([OpenAI](https://openai.com/index/memory-and-new-controls-for-chatgpt/), [help](https://help.openai.com/en/articles/8590148-memory-in-ChatGPT)) | the person sees and can undo what was learned |
| Claude memory | each project has its own memory; topics can be edited or deleted; incognito chats add nothing ([Anthropic](https://support.claude.com/en/articles/11817273-how-does-claude-s-memory-work)) | scope to the board first |
| Cursor memories | rules generated from chats, approved by the user; users found "project" memories applied everywhere ([forum](https://forum.cursor.com/t/rules-vs-memories-and-global-vs-project/137149)) | the over-generalising to avoid: a lesson carries its context |
| Windsurf memories | auto-generated, tied to the workspace; user rules are separate ([docs](https://docs.devin.ai/windsurf/plugins/cascade/memories)) | learned habits sit beside the person's own rules, never over them |
| Interruption budgets (arXiv 2610.24411) | 1–3 questions per task cut attention cost 36–73% while keeping 86–94% of the reward; checking each question against what the person already said cuts another 13% | the "hands back" check, and one question at most |
| Clarification timing (arXiv 2605.07937) | asking about the goal early helps; asking late can be worse than never | the timing check: right question, right moment |

How it works in Vellum:
1. A style cue in a message ("shorter", "go deeper", "I know", "stop asking", and the Chinese equivalents) always shapes that answer.
2. "This time", "for now" or "这次" is never learned.
3. "From now on", "always" or "以后" offers a learning card at once, for all boards.
4. A bare cue is only counted. 3 of the same kind over 2 sittings within 3 weeks offer a card for this board (all boards if it came on 2 boards). The opposite cue ("go deeper" after "shorter") resets the count, and a lesson already offered is not offered again for 30 days.
5. The card is Copilot's existing memory card (Remember, Undo, then editable in Memory). It says where it came from ("You asked for this 3 times") and is worded for its context: "Quick questions: answer in 1 to 3 sentences" never shortens a crew review.
6. Stakes beat brevity. A turn that touches a made decision always carries "however short, name every card that could change it", and a learned "short" lesson keeps "Still name anything that could change a decision".

Screenshots of the card, light and dark, English and Chinese: `learning-card/`.

## How to run

- CI: `node tests/ci.cjs` runs `copilot-attention-eval --gate` (replay of recorded live replies, ratchet against `tests/copilot-attention-baseline.json`) and `copilot-calibration`.
- Live: `node tests/copilot-attention-eval.cjs --api <OpenAI-compatible URL> --model <id> [--record]`. Re-record after any prompt change, since the replay follows the old prompt. A low-credit key refuses parallel calls, so the relay sends one at a time.

## Next

- Run the live eval on the Mac mini's Qwen 3.5 9B. It needs Remote Control and the model lock.
- Add an LLM-judge pass for paraphrased read-backs, which the word-level check misses. Validate it against the hand labels first.
- Feed accept and decline counts on crew drafts (architecture review D3/F3) into the same report as the real-use signal.
