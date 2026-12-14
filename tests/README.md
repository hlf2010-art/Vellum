# Vellum smoke test

`tests/vellum-smoke.cjs` drives the real `Vellum-Lumen.html` in headless Chromium against a scripted model endpoint it serves itself, so agent flows are deterministic and need no API key or network.

```bash
npm i -D playwright && npx playwright install chromium   # once
node tests/vellum-smoke.cjs                               # from the repo root
node tests/vellum-smoke.cjs --headed                      # watch it run
```

It checks that every inline script parses, the sample board loads and every card type can be selected without errors, every argument-free command runs from the composer (and text commands wait for their text), free text becomes an idea card, Try again keeps or replaces drafts correctly (including work done meanwhile and Undo), provenance and the change log are recorded, and the Task Island shows a running crew move, reports what arrived, selects it on Show and cancels on Stop (without falling back to rules). The local model is mocked at `127.0.0.1:59631` to check that JSON is asked for in words rather than grammar-constrained JSON mode, and that running out of time is not treated as Stop: a crew move falls back to built-in rules and says why, and Copilot keeps the partial answer marked as cut off. It also checks Auto routing with both engines mocked: heavy work (forks, builds, merges) goes to the Cloud API first and light work stays on the local model, a local draft still wrong after its repair is redone in the cloud (and kept if the cloud fails), the daily cloud budget keeps its last quarter for heavy work, and the island and Copilot say which model answered. Exit code 0 means all checks passed.

It also checks that what you type reaches the model: words typed on a crew draft revise it (the request carries your words and the draft), Critic answers the question you typed, and a question or an @mention of someone else is not taken as a revision. A source you add can be rated on its card (an Unrated pill) and in its sheet. A reply that hits its length limit or time limit says it was cut off, a timeout is never mistaken for Stop, and a timed-out crew move falls back to built-in rules with a message saying why. The scripted endpoint can send `finish_reason` (`finish`) and stream slowly (`slow`, ms per chunk) for these.

With no model to answer (an out-of-credits Cloud API), nothing pretends to be a model's work. Try again replaces nothing when built-in rules give the same drafts, and says so. Words typed on a draft are kept on that draft with a message saying why they couldn't be applied, and no request goes to the broken Cloud API. Copilot opens by saying no model answered and why, invents no directions, and draws an image prompt from what you described. With no image service, `/image` makes one empty frame labelled Not generated instead of pictures that could pass for results.

First run and the no-credit state (group 13) are checked as a first-time user with an OpenRouter key and $0 credit meets them: a welcome says what Vellum is and offers Start a board or Explore the sample (automated browsers skip it unless the address has `?welcome=1`); the sample opens on its first lane at a readable zoom with no draft tray waiting; its groups use the lane names; Test connection on a 402 says the key works but the account is out of credits and links to the provider's billing page, and every status the classifier returns has a message; the pill and the Connection popover say the same thing ("No AI connected", "Out of credits", the model's own name), also after a reload; Media Studio says what it needs instead of "your Windows PC"; `/adopt` on a draft keeps and adopts it; and the same toast twice shows once.

Pin threads and Copilot are covered too. A pin reply ends with up to 3 buttons: the `ACTIONS:` line is split off (also when it follows a word such as "interactions:" or sits in a code fence), invalid buttons are dropped, a reply with none leaves the pin's own button, and the buttons go away once you write again. A search started from a card keeps the camera valid (a `NaN` camera once made the canvas impossible to move and every render throw), and a camera that is already bad heals. Copilot puts new tasks on the kanban already on the board (as a suggested edit when that board is kept, directly for a draft or your own request), still makes a separate board when asked, and shows a proposal as placed once the same card is already on the board. Streamed text is revealed word by word with a fade-in, never goes backwards, and finishes before the final render.

The questions Strategist asks before branching an open idea offer suggestions, not the only answers: each has a row for the designer's own words (typing clears the chosen chip, choosing a chip clears the text, Enter submits, the typed answer is returned like a chosen one, Skip still skips).

Those questions stay about the idea: for an idea with no place or period of its own, a question whose options bring in a city, country, year or company the idea never mentioned ("Berlin 2025", "Siemens Germany") is dropped whichever engine answered and replaced by a relevant one (a business idea gets who it is for, how it makes money, what the first version is); games and ideas set somewhere keep their real places and periods.

Run it before committing a change to `Vellum-Lumen.html`.

# Running everything (CI)

`node tests/ci.cjs` runs every deterministic suite in this folder, one after another, and exits non-zero if any fails. GitHub Actions runs it on every pull request and on main in four shards (`.github/workflows/test.yml`), plus the local-server Python tests. Live-model evals are left out: they need a model and report scores (the list is at the top of `ci.cjs`).

```bash
node tests/ci.cjs                       # everything (about 40 minutes on one machine)
node tests/ci.cjs --shard 2/4           # one quarter, as CI runs it
node tests/ci.cjs --only relations,decision-view
```

Every suite must fail when it throws: a run that stops early records "the run finished" as a failed check instead of printing "all N checks passed" with exit 0 (27 suites used to do that).

## A redraw on a big board

`tests/render-scale.cjs` builds a 400-card board with 20 decisions and checks that a full redraw reads no decision's context per card (it used to read it about 1,200 times, and 13,800 times on coming back to the board), that what each decision counts as new is exactly what the plain per-card reading gives, and that the redraw stays well under a second. It also opens a stored board with a relation type this build doesn't know: it redraws without an error, the relation reads as related, its stored type is left alone, and the map and Copilot's context still render.

## Where boards are kept

`tests/board-storage.cjs` checks that a board is saved to IndexedDB and localStorage keeps only the list, the open board's id, settings and a small "saved" note per board for other windows. Boards an earlier version kept in localStorage move in when the page opens, word for word; an older leftover copy gives way to the database's, a newer one moves in over it, and a copy that does not read back the same stays in localStorage (and is still what the board shows). With localStorage full, a new board still saves without a warning and is on the list after a reload (it used to go missing). A 12 MB board reopens whole. Two windows on one board see each other's saves; a save that finds the other window's newer version still on its way waits for it and keeps both; a board deleted in one window is gone from the other and nothing writes it back. Without a database, boards stay in localStorage as before.

`tests/no-silent-loss.cjs` checks the places where work could go without asking. "Delete" typed in Copilot takes the Delete key's path: Undo brings the card back, and a card others were made from asks first. A model's deletion removes nothing, not even a draft, and becomes a suggestion on each card. A change made just before the window closes or hides is saved (including while zones are still gliding), and `flushSave()`, which the Mac app waits on before it quits, resolves once the change is stored. Polish sends the message you typed, offers Undo and never overwrites words typed while it worked. A video job pauses when you move to another board and picks up when you come back, and a pin reply that finishes after you moved on lands on its own board, never on the one you are looking at.

## Prompt library

`tests/prompt-library.cjs` checks saved prompts: a name and words are enough to save; uses are tags with stable ids (typing offers one you have first, in either language, Enter makes a new one, rename follows everywhere, a rename onto an existing name is refused, deleting a use keeps its prompts); `/` in the bar and in Copilot finds a prompt by name, use and its aliases (Code Review, DB, 生图, 生视频…) and words, once each, and `/image generation` stays a search while it matches a prompt; picking one fills a draft and sends nothing, keeps the selected card as context and the model as it is, and offers a suggested model that can run (preferred first) with a Switch button; an image or video prompt with no generator connected is copied with no generate button; old and partial records read, search and save without losing fields; the 12 built-in Thinking Toolkit prompts are added once, credited as given and not re-added after a delete. `--shots DIR` saves the `/` menu and the editor in light and dark, English and Chinese.

## Copilot routing gate

`tests/copilot-routing-eval.cjs` sends 40 real asks on 7 golden boards through `sendCopilotMessage` with a stub model and checks who Copilot calls (Scout, Strategist, Wright, Critic or nobody), plus 5 fault cases (no model, a worker that times out, a failed synthesis, card text telling the AI to delete cards, model output rewriting a decision). In CI it runs with `--gate`, a ratchet against `copilot-routing-baseline.json`: it fails when a case that passed before now fails, when any hard case fails (@mentions, "just answer yourself", out of scope, small talk), or when an edge case stops being honest. Baseline 2026-12-03: 25 of 40 routed right, hard 7 of 7, edges 5 of 5. After a router change that fixes cases, record them with `--update-baseline`, so the score can only go up.

## Copilot attention gate

`tests/copilot-attention-eval.cjs` checks that a right answer also spends the person's attention well. Every reply is scored by `tests/attention-score.cjs` on five checks: it tells them what they already know (a sentence that only reads back their ask or a card), it leaves out what would change the decision (each case names the evidence that must surface), right advice at the wrong moment (unasked proposals or offers on a read-only ask, anything in Focus), it hands back what it could settle (a question whose answer is on the board, or "should I?" on a task it was given), and it keeps talking after the job is done (filler closers, a last paragraph that repeats the first, a long answer to "thanks"). The cases are in `tests/attention-cases.cjs`: 19 hand-labelled replies that the scorer must agree with (so a change to the yardstick shows), 4 proactive moments checked on the app with no model (Focus stays silent, a person typing is not interrupted, a counter the crew linked is said once after a pause, a counter the person drew themselves gets no note restating it), and 16 real asks on 5 boards in English and Chinese through `sendCopilotMessage`. In CI the model is a replay of recorded live replies (`tests/attention-recorded.json`), so it scores real model text after every guard with no key; `--gate` is a ratchet against `tests/copilot-attention-baseline.json`. `--api <url> --model <id> --record` runs a live model and records it (re-record after a prompt change). The checks are word-level, so they catch read-backs, not paraphrases.

`tests/copilot-calibration.cjs` checks calibration from feedback: a style cue ("shorter", "go deeper", "I know", "stop asking") shapes the answer it came with; "this time" is never learned; "from now on" offers a learning card at once, for all boards; a bare cue is offered only after 3 over 2 sittings in 3 weeks, the opposite cue resets the count, and an offered lesson is not offered again for 30 days; the card names what it was learned from, is worded for its context (quick questions or crew work) and keeps "still name anything that could change a decision"; a turn about a made decision always carries that rule, however short; an offer after a done or handed-over task and unasked work on a read-only ask are trimmed by rules. `SHOTS=dir` saves the card in light and dark, English and Chinese.

`tests/copilot-proposal-test.cjs` checks direction proposals in the Copilot panel: a test written inline in either language ("… Test: …", "…。测试点：…", "验证标准：…") is split off the plan onto its own labelled row and lands in the board card's Test field on Put on board, a word like "Contest" or a mid-sentence 验证 is not taken for a label, and no pass/fail lint sits on proposal cards (it used to flag every direction alike). Light and dark, English and Chinese (`SHOTS=dir` saves the panel).

## Desk research

`tests/desk-research.cjs` starts from a failing case (2026-12-06): on a Chinese board weighing how an AI writing tool should step in on errors, "你是否有做过桌面调研?" went to Scout, who read only the board, said it had done no desk research, told the designer to research competitors by hand, and lumped what public sources could settle with what only the designer's users could; the quick replies under it were in English. Now a question public sources can settle is looked up first. Asks that name competitors, the market, existing products or desk research count; a general ask for evidence lets Scout plan and decide; questions about the board's own cards, choosing, small talk and out-of-scope asks don't. Scout plans from the ask, the conversation and the board (up to 3 desk questions with search queries, up to 2 that only interviews or a test can answer), searches with Keenable when a key is set or Wikipedia otherwise, and answers source by source with a citation on every line. A line that cites nothing, or names a number or name its source doesn't give, is dropped and counted; a question no source touches is listed as not found. The reply keeps what only the designer's users can tell them apart, lists the sources, and offers to pin them as Reported cards. Nothing found, a failed provider and no model are said plainly, never answered from memory (with no model it quotes the sources). With nothing public to look up, Scout reads the board as before; with other crew members, the sources go under the answer. Quick replies follow the language the person writes in, not the UI's. `SHOTS=dir` saves the answer in light and dark, English and Chinese.

`tests/desk-research-eval.cjs` runs seven asks against a real model and real search (`--api <url> --model <id> [--keenable KEY]`, `--pace ms` for free tiers) and writes a report with what Scout planned, searched, kept and dropped. Not in CI.

## The board as a reasoning workflow

`tests/reasoning-flow.cjs` checks that lanes are zones (a tinted band, a header saying what lives there, no step numbers, no lane-wide groups in the sample); that an empty lane is a way in that starts the action (Choose files / Write a note, Write your core judgment, pick a direction to prototype or branch a judgment, freeze a prototype) and stops inviting once its kind of card exists anywhere; that evidence tied to a judgment reads evidence → judgment, shows on the judgment's bottom row with counter-evidence apart, and lights up when the judgment is selected; that an adopted direction offers Prototype; and that the crew, the model and settings are one entry in the top bar.

## The decision view

`tests/decision-view.cjs` checks the one place for every decision on a board: the Decisions entry beside the board name (and D) opens a panel, and the tools and map step aside while it is open; each decision shows the claim, the chosen direction, your reason (also on the adopted card), what it rests on with counters apart, and the directions set aside with their reasons; reasons typed in the panel are saved, logged and undoable; evidence kept after the decision that bears on it shows as new, and a counter marks the decision Countered (a dot on the entry, but not in Focus); Still holds keeps the decision with an optional reason, Reopen the choice clears the adoption, and nothing changes on its own; claims with directions and nothing adopted are listed under Still open; the board switcher says how many decisions are made and open instead of counting cards.

`tests/tree-board.cjs` checks a board shaped like an issue tree: relation labels never sit on a card (a line behind stacked cards slides its label clear), a notepad brief is not a claim until a direction is built on it, an adopted direction's foot keeps its counter whole beside its button, a claim names the sub-claims it leans on that have nothing behind them ("1 claim unbacked", gone once backed), the decision view's Copy as a memo (choice, why, rests on, counters apart, unbacked claims, set aside), and the Business decision template.

`tests/rollup-counters.cjs` checks that evidence is read correctly through a tree of judgments: material that counters a sub-claim is never backing for the claim it supports, its directions or the decision. It shows on them as a counter, and the walk does not pass through it, so what backs the counter backs nothing above it. Material tied straight to a card says what it does there.

`tests/assumption-flag.cjs` checks that directions resting on assumptions are flagged from one reading of the board (`groundOf`: nothing behind it, proposals only, not rated yet, or backed by something observed or reported), so the claim's evidence line, the flag on a direction, the evidence card, the decision view and the board check always say the same thing. Before a choice, a direction is flagged only when a sibling is better backed; once adopted it keeps "Proposals only" on its test until evidence or a test result backs it; a direction set aside never carries it; unrated sources are not called assumptions. Adopting one is never blocked: after a pause the Critic says it once as a board check, naming the direction's test, and the note comes down once it is no longer true. Focus keeps the Critic waiting for the catch-up while the flag, a fact, stays. Runs in English and Chinese, light and dark (`SHOTS=dir` saves screenshots).

## A decision stays yours

`tests/decided-stays-yours.cjs` checks the boundary that the crew may challenge what you decided but never replace it. With crew autonomy set to "Edit: do it directly", a model's edit to an adopted direction or to the claim it answers becomes a suggestion and the card keeps its words; an undecided card still changes directly, and an edit you typed yourself still applies.

## Reopen if

`tests/reopen-if.cjs` checks the pre-mortem kept on each decision. Adopting a direction gives it signs that would make the choice worth reopening: with no model they are read off the board (the weakest cards it rests on, "turns out wrong", and the reasons the other options were set aside, "stops being true") and labelled Board; with a model the Critic writes them from a pre-mortem, each citing the pack's cards, and a sign that cites nothing is repaired once by the watchdog. Signs are yours to type, add and remove in the panel, all logged and undoable; adopting again after going back keeps them. Evidence that counters the card a sign is about (or backs an option set aside) hits it for certain: the decision says Hit a reopen sign, the entry gets a red dot (not in Focus), the sign names the evidence, and the board check's note says which sign. Evidence that only shares words may touch a sign, said softly; with a model the Critic says yes or no during the re-check. Still holds folds the hit away, and nothing about the decision changes on its own. `SHOTS=dir` saves the panel in light and dark, English and Chinese.

## Crew re-check

`tests/recheck.cjs` checks that evidence kept after a decision is re-checked by the crew when a model is connected (scripted model, no network): Strategist reasons from a numbered pack of the board's cards (the decision, its claim, what it rests on, options set aside, the new evidence) and Critic reviews when the evidence counters the decision or the verdict moves; one note on the decision gives the verdict, why, Critic's objection with a fix, the cheapest check, and that the decision stays; the decision view shows the same reading. Several pieces of evidence on one decision become one re-check and one note. Critic works in steps: a survey (which cards cut against the decision, which assumptions it rests on and what backs them) that ends with Critic's own verdict, formed before it sees Strategist's reading (an unreadable survey is asked once more); the same news as Strategist's (or both saying the decision stands) ends the review, and only a disagreement goes on to step 3, an objection with cards and a fix or "no strong objection", which the note and the decision view say in one short line. Two mistakes are caught from the board without a model: a reading that moves the decision on reported evidence alone while what it rests on was observed, and a reading that says the decision stands while new evidence speaks to the reason an option was set aside (also on "still holds", where no model call is made). The watchdog repairs a flawed answer once (ids not in the pack, claiming to have changed the decision, the wrong language) and otherwise shows the board check's own words; an objection is dropped when it is thin, cites no S, X, A or N card, says nothing its cited cards say, does not follow from Critic's own survey, only repeats Strategist, or has no fix the designer can do (a check, a count, a question to ask, a test to run); pack ids never reach the designer. Focus runs it quietly and keeps the note for the catch-up; a crew move pre-empts it; with no model the board check speaks at once.

`tests/recheck-eval.cjs` runs the same flow against a real model on eight boards whose right reading is known (backs it, counters the core reason, removes the reason an option was set aside, one anecdote, an unsourced claim, unrelated; two in Chinese) and writes a report with the before (board check) and after (crew re-check) notes, the verdicts, the watchdog's part and the model's raw replies. `--api http://127.0.0.1:8090/v1 --model <id>` for any OpenAI-compatible server (MLX, Ollama, a cloud API), or the local model by default. `tests/recheck-shots.cjs` saves screenshots of the note and the decision view.

`tests/critic-eval.cjs` measures Critic alone on a real model: Strategist's reading is fixed, half of the readings are wrong in a known way (an observed counter called "holds", one forum post reopening a decision, an unsourced blog treated as a flaw, a set-aside option whose reason is gone) and half are sound; two boards are in Chinese. The report scores wrong readings caught, sound readings left alone, whether shown objections cite the card that shows the problem and give a fix to do, and time and calls per review. `--file` runs another build (it also works with the older one-call Critic), so before and after compare on the same cases. The boards both evals use are in `tests/eval-boards.cjs`.

## Stage and roles

`stage-role-contract.md` says who does what at each stage. Group 5h checks that the stage is derived from what the designer kept (drafts do not count; adopting moves Explore to Prototype; a frozen proof makes it Snapshot), that the brief counts evidence by weight and names what is decided and open, and that Copilot, the advisor and a pin reply are each told it.

## Paths

Group 5m checks that every path stays on one board. A result the designer records (Failed, with what happened) stays on the direction: the card shows it, the cards built on it are dimmed as a closed path, it joins decision memory with its reason, it is logged as a decision, the stage brief names it, and Undo takes it back. Failing the adopted direction offers Go back. Go back clears the adoption, keeps the failed direction, makes the directions passed over candidates again, puts the board back in Explore, and can be undone. A discarded direction keeps its letter, plan and test, the claim's sheet lists every path and how it ended, and Bring back restores a discarded direction as a draft. With four directions, Explore offers a new round instead of asking you to discard one. A new round is a kept claim of yours, linked to the one it came from, resting on the same evidence and labelled with its round. Strategist in round 2 is told what round 1 tried and how each test came out, and a repeat of the failed direction is held back. A direction's sheet and the Record Result dialog both record a result, and the result is legible in both themes.

## The palette and the panel

There is no command bar on the board any more, only a small `⌘K` hint at the bottom (group 5l). `⌘K`, or `/` on the canvas, opens one field in the middle of the screen, like Spotlight: it is in the interface font, lists commands with an icon and a key cap, moves with ↑↓ and runs with ↵, and offers three things for the current selection before anything is typed. Esc or a click outside closes it, and whatever was typed is gone next time. A sheet opened from it (`/template`, Memory) takes its place, so closing the sheet goes back to the board, not to the palette.

The conversation lives in the side panel (group 5i). Plain words in the palette also list matching cards (and name matching commands); nothing is picked until ↓, so Enter still does what it did (the words become an idea, a command, or a question for the panel). `@scout`, `@strategist`, `@wright` or `@critic` (typed, or chosen from the chip) opens the panel with that member preselected ("Asking Critic", dropped with the ×), and the message goes to them; the exception is a draft that member made, where `@name` still revises it. `/` commands work in the Copilot input too. When the words match cards, the key cap says `↓ open card` next to what Enter does; after ↓ it says `↵ Open card`, and closing the list brings the ordinary hint back.

With several cards selected (group 5j), right-click on one of them, or on the gap inside the selection, opens a menu for the whole selection (it used to open one card's menu whose items did nothing). Ask Copilot there, and as the first button of the selection bar, opens the panel with the selection as one removable chip ("2 cards ×") and the cursor in the input, and sends nothing; the menu and the bar share one set of actions.

The suggestions under an empty Copilot conversation follow the stage (group 5k): three at most, each short enough to read at a glance. An empty board gets help putting the idea in one sentence, what evidence is needed, who it is for; a kept claim with no directions gets "propose 2 directions to test"; with directions, compare them and choose; once one is adopted, the cheapest real test, a two-week plan and questions for five real people; with a frozen proof, what it does not cover and what to decide next. With a card selected the first one is "Critique" that card (by its letter for a direction). Suggestions about images, keyframes, reference photos or web references appear only when an image or frame is selected, so an idea that is not visual is never nudged toward pictures. They follow the interface language.

## Keeping the trail (local server)

The change log keeps 500 entries, but a decision (adopt, keep, discard, accept or decline a suggestion) is never pushed out by routine edits (up to 5,000), and adopting a direction is written to the log. When Vellum is served by `serve_vellum.py` (the Mac app and `Start Vellum.command`), the board is also posted to `/backup/board` as the same `.vellum.json` that Export Board writes, at most every two minutes and only when its content changed (not the camera). The server keeps the newest 10 plus the last one of each day for 30 days, in `~/Vellum Backups/<board>-<id>/`; to restore, use Import Board on a file from that folder. The smoke test checks the page side against a stand-in endpoint (a real browser against the real server was also run once by hand); the server side, including who may write, path safety and the thinning, is tested with:

```bash
python3 studio/macos-app/test_serve_backup.py
```

## Local model launcher (local server)

`serve_vellum.py` can open the local model for the Connection panel's Start button. Its endpoint is tested
with a stand-in script, so nothing real is launched:

```bash
python3 studio/macos-app/test_serve_launch.py
```

`Start Local Model.command` takes the sampling temperature from Vellum's stance (fact answers cold, creative forks warm):

```bash
python3 tests/test_studio_ai.py
python3 tests/test_transcribe_zh.py
```

## Data reader (local server)

Tables from a web address read through `/fetch-data` when the site doesn't allow direct reads. It only
fetches public hosts (redirects re-checked), refuses web pages and stops at 8 MB. Tested against a local
stand-in for the internet:

```bash
python3 studio/macos-app/test_serve_fetch.py
```

## Notion databases (local server)

`/notion/database` turns a Notion database into table rows with the integration token saved in MCP Sources.
The token is posted by the page, so the endpoint needs the page's exact origin and the `X-Studio-Client` header.
Tested against a stand-in for Notion's API (property types, paging past 100 rows, the 500-row cap, errors):

```bash
python3 studio/macos-app/test_serve_notion.py
```

## Legibility in both themes

Light and dark are designed separately; a colour that works in one is not assumed to work in the other.
Group 9 of the smoke test opens the Connection and Crew popovers in **both** themes, in the states that change
colour (normal, error, AI off), and fails if any text is below WCAG 4.5:1 (3:1 for large text), with
translucent backgrounds composited and dimming included.

When adding or restyling UI:

- Measure contrast in light *and* dark; don't invert one palette to get the other.
- Dim by changing colour (drop status colour, step down a grey), not by fading text with `opacity`.
- Selected states carry more than a fill: in light, a darker track makes the white pill stand out; in dark, the
  pill itself is lighter. Text weight and colour change too (`--seg-on`, `--seg-track`, `--seg-sm-on`).
- A control that is off must still read as a control: the switch's off state is an outlined track with a grey
  knob (`--sw-off-*`), checked at 3:1 in both themes. Touch screens get a larger hit area, not a larger switch.

## Charts

The table's chart view picks its form from the data: a date/month/quarter/year column makes a line, a
percentage column that adds up to a whole makes bars ranked largest first, anything else keeps table order with
the best value emphasised. Mark colours are `--viz-1`, `--viz-good`, `--viz-muted`, chosen per theme and checked
with the dataviz palette validator (lightness band, chroma, colour-blind separation, contrast). Dark mode uses its
own, lower-lightness steps; the UI accent colours were too bright for large marks on the dark surface. In light mode
the marks are lighter than the text accents (which are tuned for text and read heavy as fills); highlighted marks
keep 3:1, while muted bars are context and may go lighter because every bar's value is labelled and the table view
holds the data.


## Model eval (how well a model does the crew's work)

`tests/model-eval.cjs` drives the real page against a real model and runs four tasks from a first-time session ("I want to make an RPG set in Shanghai"): Strategist branches the idea, Copilot answers the designer's pushback, Copilot merges two directions, Wright writes the scene the designer asked for. It flags obvious errors (wrong count, another city or a famous street of one, an impossible number, a memory test, a copied example, a rules fallback, an anachronism, promised work) and writes a report beside reference answers from Claude Sonnet 5.5.

```bash
node tests/model-eval.cjs --n 3                                   # Local model: it must be running with a model loaded
VELLUM_EVAL_KEY=sk-... node tests/model-eval.cjs --api https://openrouter.ai/api/v1 --model anthropic/claude-sonnet-5.5 --n 2
node tests/model-eval.cjs --recheck model-eval-results/local-ai.json   # re-apply the current checks to saved outputs
VELLUM_EVAL_KEY=... node tests/model-eval.cjs --auto --api https://generativelanguage.googleapis.com/v1beta/openai --model gemini-4-hydrogen --n 2 --label auto
```

`--auto` runs the local model and the Cloud API together, as Auto routes them for a designer; each line shows which model answered. Each sample starts a fresh page, so the daily budget starts fresh too: the reserve never kicks in during an eval. On Gemini's free tier (20 requests a day per model), `--n 2` across four tasks uses about half a day's quota.

The checks catch obvious errors only. For quality, `tests/model-eval-judge.py` blind-scores every output with a strong model (five criteria per task, 0-2 each) and compares runs with a reference run:

```bash
VELLUM_EVAL_KEY=sk-... python3 tests/model-eval-judge.py model-eval-results/*.json --ref sonnet-ref --judge anthropic/claude-sonnet-5.5
```

Judges differ a lot in strictness: in one comparison a free 550B judge gave 4B outputs 2-5 points more than Sonnet did, while both scored Sonnet's own answers alike. Use a strict judge, and note that a judge sharing a model with a run may favour it. Results go to `model-eval-results/` (git-ignored).

### Thinking on vs off

The local model offers Qwen3-VL 8B Thinking beside the 8B Instruct model: same size, but it reasons before every answer (its thoughts never reach Vellum). To see whether thinking is worth the time, run the same eval on both with the same, longer time limit, then compare:

```bash
curl -s -X POST http://127.0.0.1:59631/studio/model -H 'X-Studio-Client: canvas' -H 'Content-Type: application/json' -d '{"id":"qwen3-vl-8b"}'
node tests/model-eval.cjs --n 3 --timeout 300 --label 8b-think-off
curl -s -X POST http://127.0.0.1:59631/studio/model -H 'X-Studio-Client: canvas' -H 'Content-Type: application/json' -d '{"id":"qwen3-vl-8b-thinking"}'
node tests/model-eval.cjs --n 3 --timeout 300 --label 8b-think-on
node tests/model-eval.cjs --compare model-eval-results/8b-think-off.json model-eval-results/8b-think-on.json --out model-eval-results/thinking.md
```

Wait for `"status": "ready"` from `curl -s http://127.0.0.1:59631/studio/health` after each switch (the first switch to Thinking downloads 5.8 GB).

## Context and decision-memory proof of concept

`tests/context-poc.cjs` checks the claims in `context-poc.md`: cards keep identity, revisions, links and decision records across edits, moves and a reload; the agent reads cards by link and topic, never by position alone; it names what its thoughts rest on; and ideas you turned down stay on the record and are not offered again. The P0 group (fresh board) covers retrying replies cut off by the token limit, the "built-in rules" tag, held-back repeats in the Crew popover (Show anyway, Dismiss), and the newer rejection signals. Group F checks that nothing breaks when no model can be reached: a 402 (no credits) on chat or embeddings, and no key at all.

```bash
node tests/context-poc.cjs                                              # deterministic, scripted model
node tests/context-poc.cjs --live anthropic/claude-haiku-5.5 --runs 5   # also a real model, via an OpenAI-compatible relay
```

`--live` sends the synthetic fixture board (no user data) to `LIVE_BASE` (default `https://openrouter.ai/api/v1`, key from `LIVE_KEY` or an injecting proxy). `--json out.json` writes every check; `--shots dir` saves a screenshot of a thought's "Based on" line. Lines marked KNOWN are recorded limitations; PART means a live rate below the bar but above zero.

## Relations

`tests/relations.cjs` checks `relations-contract.md` with real mouse drags: the snap previews before it happens and makes one `related` relation shown as a clasp; the type picker (keys 1 to 4); a note on a relation (saved with Enter, shown on the line, read by the crew, undoable) and type changes logged with the old type; a connector between snapped cards opens the same relation instead of adding one; Show line and Hide line; pulling apart keeps the relation as a line with its type and offers Unbind; ⌥ skips the snap, M and the toolbar toggle it (remembered); one Undo takes back the move and the relation; nudging a snapped card asks nothing again; a snapped group is a star and its planets: the focus card (brief, then idea, claim or direction, else the card snapped onto) is the star and wears an orbit mark, dragging it moves the group, a small tug on a planet springs back, dragging a planet takes it out alone with its relation kept as a line, a card snapped onto a planet joins that planet's star, Set as focus overrides the rule, a clasp opens its relation but moves nothing, and a connector dropped on a clasp relates to every card in the group; the crew reads relations with their type and direction, ranks them first and never changes them; reduced motion and dark mode.

```bash
node tests/relations.cjs
```

## Moving a sticky while you write it

`tests/sticky-move.cjs` checks that a sticky made by double-clicking the canvas can be moved before anything is typed: dragging an empty sticky from anywhere moves it (it used to vanish) and leaves the caret in it, so typing after the drop goes into the sticky; once it has words, dragging inside them selects text, while the grip at the top or the edge moves it without ending the edit or losing the selection; clicking away from a sticky that was never written in removes it (also after it was moved or snapped, together with its relation), but a sticky that had words is never removed; a fresh sticky shows the snap preview and snaps into a `related` relation like any card, without the type picker until it has words (with words, the picker comes up as usual).

```bash
node tests/sticky-move.cjs
```

## Who made a card

`tests/creator-badge.cjs` checks who a card names, in its bottom row. One maker sits right before the time; a group of contributors carries no time, since one time beside several faces reads as "all of them, then" (each person's time is in the hover card). A card with one maker shows that maker's avatar: a crew member's sign (Scout, Strategist, Wright, Critic, or Copilot), or your initial on a solid colour with your name from Settings › Your name ("You" / "你" until one is set); the name slides out ("Critic ·") on hover or selection. A card several people or crew members worked on shows an avatar group: maker first, then by latest activity; stacked at rest, eased apart one after another on hover or selection; more than three shows two avatars and "+N". Hovering the group (or focusing it with the keyboard) opens a card listing each contributor with what they did (Drafted / Created, Edited n×, Kept) and when; moving away or Escape closes it. Contributions are kept on the card (`n.contrib`), so trimming the change log can't lose them: editing a card adds the editor, keeping a crew card adds you, a comment adds nobody, and finishing your own new card in its first minutes is not a second contribution. Drafts show nobody (their header already names who suggested them). A card records the name it was made under (`prov.name`). Crew avatars are the top-bar seat avatars. In the overview the marks are hidden and come back on hover. Stickies no longer have a pen button; double-click edits. A card Copilot makes on its own is marked Copilot (it used to be filed under Critic), and a Copilot draft says "Suggested by Copilot". Chinese labels and the dark theme are checked too.

```bash
node tests/creator-badge.cjs
```

## How well a card is backed

`tests/evidence-line.cjs` checks the evidence line on idea and synthesis cards. Instead of a "6/5 rated" bar chart, the card says one plain verdict with the same signal bars as a source's rating: Mostly observed (half or more of the rated sources were watched), Partly observed, Mostly second-hand / Second-hand only, No evidence yet (only proposals and illustrations), or Not rated yet. Hovering or focusing the line opens a card with the verdict in a sentence ("4 of 7 sources were watched first-hand. 2 not rated yet."), each kind of source with what it means and how many, and what to do next: "Rate 2 unrated sources" selects and flies to one, "Show sources" selects them all. A synthesis counts the sources it actually rests on (its stored weights once outnumbered them). It also checks that no card's bottom row runs past the card's edge, at rest, with every card selected, and with five contributors on every card. Chinese is checked too.

```bash
node tests/evidence-line.cjs
```

## One Copilot conversation per board

`tests/copilot-per-board.cjs` checks that each board keeps its own Copilot conversation (`board.copilot`): switching boards switches the panel's conversation (the header names the board) with a short settle-in transition; a new board opens on an empty conversation that says Copilot reads only this board, with the stage's starter suggestions; half-typed words, queued messages and the crew member being addressed do not follow you to another board; a request made on one board carries none of another board's cards or conversation; leaving while a reply is streaming stops it, keeps what arrived on the board it was asked on (marked as stopped because you switched), and places nothing on either board; Export and Import carry the conversation, and a reply saved mid-stream shows as stopped instead of a caret forever; after a reload the active board opens on its own conversation.

```bash
node tests/copilot-per-board.cjs
SHOTS=/some/dir node tests/copilot-per-board.cjs   # also saves screenshots
```

## Deleting a card

`tests/delete-dialog.cjs` checks that deleting asks a question only when another card was made from the one being deleted. A card that is only related to another (a line you drew or a snap) is deleted at once, the toast names it, and Undo brings back the card and the relation. Otherwise one sheet asks `Delete “name”?`, says in plain words that the card made from it stays and is marked for review, shows that card as a chip, and offers Hide instead, Cancel and Delete (focused, red; Enter deletes). Delete leaves a marker so the other card says its source needs review, and Undo restores everything. From Hidden & Archived, Delete permanently uses the same sheet, says it can't be undone, and scrubs the title from Undo history. `--shots DIR` saves light and dark screenshots of the sheet.

## How much the crew joins in

`tests/participation.cjs` covers the Focus · Quiet · Teamwork switch in the top bar (`⌘⇧.` toggles Focus; `⌘.` still opens Copilot). Each board keeps its own level and a new board starts on Listening. Focus sends nothing unasked and shows nothing; board checks keep running and wait, and leaving Focus shows them once as a short catch-up ("While you focused, I noticed 2 things") that says how long you focused and, with no model, that the crew did not read your new cards. Listening waits until you pause, then puts at most one dot on the card it is about and opens nothing by itself; Teamwork allows two and looks sooner. Board checks need no model: new observed or reported evidence that bears on an adopted direction (a relation, a wire, or shared words) and a decision with no evidence under it. They are labelled board checks, Ignore does not count them as declined ideas, and they don't come back. Changing level keeps custom permissions, and on every level edits to kept cards stay suggestions.

`tests/reasoning-ink.cjs` checks that thinking is drawn in ink: claims, syntheses, directions, questions and proofs carry an ink rule in light and dark, while images, files and stickies stay plain paper. A direction set aside (another one was adopted) is fully readable, says which direction was chosen ("Set aside for B · …"), and offers "Add a reason". The reason is kept on the card, undo takes it back, the crew's record of passed-over directions carries it, and the card below moves down instead of being covered. Lines no longer take stage colours, the empty background-task pill is hidden until something has run, and an off-screen draft no longer adds a "waiting" chip at the screen edge (the top bar's "1 draft" already does that). The top bar says each thing once: "No AI connected" appears only on the connection chip (no extra dot on crew settings or the participation switch, no line in the crew popover), and a waiting draft is shown only by "1 draft", not also by a glowing agent seat.

```
node tests/reasoning-ink.cjs
```

## Workflow templates (the ideal designer workflows, end to end)

`tests/start-board.cjs` checks the Start a board dialog is cut to what starting needs: a title and ×, no badge or subtitle, four template tiles in one row with the blurb only as a tooltip (two rows on a phone), one brief box with no helper line, Constraints folded behind one quiet button that opens the field with the cursor in it (hidden on Blank), and one primary button on the right; `/template` keeps its one warning line and shows constraints open. Light and dark, English and Chinese (`SHOTS=dir` saves screenshots).

`tests/workflow-templates.cjs` walks the lead workflows from a brief to something a designer can hand on, in the real page, through the stages Vellum is built around (Gather → Explore → Prototype → Snapshot). Each one starts from its template in the New board picker (`product`, `video`, `aiproduct`), with constraints typed there, and checks that the template's test standard, deliverable, Critic focus, Copilot suggestions and constraints reach the prompts, and that with no model the drafts come from the template instead of generic rules. A fourth part, `P`, covers the picker itself: four choices, physical or digital, Escape keeps your board, `/constraint`, `/template` on an existing board, the Memory sheet and the Chinese UI.

- **A. Product design (a physical product):** brief → evidence by weight → fork three directions → keep two, discard one with a reason → Critic answers the designer's question against the sources → adopt (the other is recorded as passed over) → Wright's proof (a test kit) → task board → Snapshot → the exported file carries the decision trail and a reload keeps it.
- **C. AI product, with Copilot alongside (an email-reply assistant for freelance designers):** Copilot's starter suggestions follow each step (one sentence → propose directions → compare → cheapest real test); it pins a thought on a new failure case unasked, told the stage, ending in one action; in the panel it compares the directions with the stage, directions and failure cases in hand, creates an eval set as a draft, and only suggests a change to a kept direction; Critic asks what happens when the model is wrong; the proof designs the four states (normal, wrong, unsure, no model). With no model, Copilot stays quiet rather than pin an invented thought.
- **B. Short video (10–20 s):** brief → fork three hooks (nothing is rendered while choosing) → Critic → adopt → the hook becomes a timed beat-by-beat script page → one beat is sent to the video provider (MiniMax H3 through Media Studio, mocked at `127.0.0.1:59639`) with its own words → the approved script is frozen.

```bash
node tests/workflow-templates.cjs            # from the repo root
node tests/workflow-templates.cjs --only=C   # one part (A, B, C, or P for the picker)
```

Each template runs with a scripted model and with no model at all. Nothing calls a real model or generator. Lines marked `KNOWN` are recorded gaps (offline Copilot answering with another project's advice, a stand-in clip not marked as a preview, no Figma export, one hard-wired video provider, no eval-set card); they print but do not fail the run, and turn into `PASS … (gap closed)` once fixed.

## The design pass (27 Nov 2026)

`tests/design-pass.cjs` checks the fixes from the app audit against the design bar, in both languages and both themes:

- **Palette:** closed, only the `⌘K` hint; `⌘K` opens one centred, focused field in the UI font with three suggestions; `/` lists every command with icons; ↑↓ move, Esc and a click outside close.
- **Selection bar:** with two or more cards, a horizontal bar 8–12 px above the selection that follows a pan, with Ask Copilot and its menu (Synthesize, Action list, Kanban, Tree map, Critique), Relate, Group, Hide, Delete and ⋯, and no "2 selected" label. Ask Copilot adds the selection to the panel as one removable chip.
- **Thinking:** against a slow streaming endpoint, the answering member's avatar breathes on the shared 2.4 s rhythm with one quiet status line and no caret, stops when the answer lands, and holds still with reduced motion.
- **First screen:** the sample's lane title sits clear of the top bar, and no two cards overlap or sit closer than 24 px, in English and Chinese.
- **Chinese:** card eyebrows are one word (custom kinds stay as written), a format shows once, the card menu, draft tray, tool tips, an untitled board and the Copilot panel's controls are in Chinese.
- **Colour and light:** the crew's avatars are grey, A–D only on directions, no glow on snapshots, the kanban is grey, the focus ring is a thin line, menus are solid.
- **Copilot:** its button sits in the top bar and says whether the panel is open; the panel is solid with a hairline only once scrolled, and its empty state is one heading and one sentence.
- **Lines:** a line leaves from the side that faces its target.

```bash
node tests/design-pass.cjs
```

## Ink

`tests/ink-gestures.cjs` checks the pen. The Pen tool (P, S still works), ⌥+drag on empty board, or a stylus on empty board puts down ink whose width follows pressure (or speed, for a mouse or finger). A loop is read when the pen lifts: around cards it selects them (two or more bring the selection bar); around one direction it adopts it, says so at the nib before you lift ("Adopt B", or "Switch to B" when another is adopted), and keeps the stroke on the card as a hairline mark that follows the card, comes back on hover, and goes with Undo. Circling the adopted direction again only redraws the mark. While the pen is down, cards the stroke is curling round get a faint outline, and a firm one once the loop closes (exactly what lifting would select); a straight stroke outlines nothing. A stroke that is not a loop, or a loop round nothing, fades in about 300 ms with no message and changes nothing; a tap selects like a click; Esc or a second finger drops the stroke. A plain drag, and a finger in Select, still pan. Hover comes only from a pointer that moved: a card or avatar group that slides under a still cursor (wheel, trackpad, pinch, fly-to) does not light a mark or open the contributors hover card until the pointer moves. The mark lives inside its card, so it dims with search, goes when another direction is adopted, comes back with Undo, and is dragged with the card. It runs in English and Chinese, light and dark, with mouse, CDP pen events with pressure, touch, and reduced motion.

## Card types

`tests/card-types.cjs` checks format per block and one label per card. The local rules read a quote (with its speaker), code (with its language), Chinese speaker lines, counted or timed evidence (Observed) and "what if we" (Proposal), and leave ordinary text alone. A paste is drawn as blocks with a "Quote · JS" kind line and a title from the words. With Edit = Ask first the label is a dashed "Reported?" pill whose hover card says why with Change and Keep; the menu marks Scout's pick without applying it and works with the keyboard; Show as plain text and editing show the raw words. With Do it the label is applied with one glow and a toast whose Undo removes only the label; with Never nothing is suggested. A paste holding two points is never split on its own; Split (on hover) makes two snapped cards with their own suggestions, and Undo restores the original. Light and dark, English and Chinese, with nothing past the card's edge. `--shots DIR` saves screenshots.

## Crew marks in the top bar

`tests/crew-rings.cjs` checks that each crew member has its own pale identity colour; that the marks are whole circles at rest; that a ring appears only while a member works (turning) or while its drafts wait for you (closed), and keeps clear of its neighbours; that hovering spreads the marks without changing the pill's width and opens a bubble that says what the member is doing, whose Stop stops it; that local model never shows a meter and its bubble says there are no limits; and that a daily cloud limit shows nothing at rest while plenty is left, a count under 20% and red at none, with what is left and when it resets in its bubble.

## The in-browser demo

`tests/demo-mode.cjs` builds `dist/demo` (`tools/demo/build.mjs`) and drives it the way a visitor gets it from a static host with the demo's headers. The build carries no crew prompts, model calls or local endpoints, no embedded fonts or sample media, no comments or source maps, and stays under 600 kB gzipped. The page opens on the demo board (the pricing story: the same board as the app's sample and the website's hero) in the visitor's language, says it is a demo, and never asks for a local AI setup. Add the bill brings Week 6's invoice in, countering the estimate (not the decision itself), and that hits the decision's reopen condition; the crew's re-check is replayed from `demo/recording.json` and labelled as a recording on the note and in the decision view; Still holds stays the visitor's call. Relations work without a model. Every request goes to the page's own origin, nothing is kept in localStorage or IndexedDB, a refresh starts over, and the Chinese font loads only for Chinese. On a phone the cue fits the screen. `SHOTS=dir` saves screenshots.

## Canvas right-click menu

`tests/canvas-menu.cjs` checks that right-click on empty canvas opens Upload files, Select all and Fit to screen at the pointer (the last two off on an empty board) and nothing a gesture already does (a sticky is a double-click, a paste is ⌘V), that a chosen file lands where you clicked, that ⌘A selects every card, that text being written keeps the system menu and cards keep their own menu; that the left toolbar has no upload button; and that Search cards opens the palette in search mode, says when there is nothing to search yet, and finds cards on a board that has them. Runs in English and Chinese, light and dark (`SHOTS=dir` saves screenshots).

## Touch and Apple Pencil

`tests/touch-pencil.cjs` checks the board on an iPad (touch emulation, iPad portrait and landscape, English and Chinese, light and dark): the Pencil draws and the finger moves. One finger pans or moves a card; two fingers pinch to zoom, a pinch that starts on a card leaves it where it was, and lifting one finger carries on as a pan; press and hold opens the ring once and moves nothing, while a finger that drifts first is a drag; a double tap makes one sticky; a two-finger tap undoes and a three-finger tap redoes. A Pencil tap selects, and a Pencil stroke inks even when it starts on a card (a loop round a direction adopts it). Palm rejection: a palm that landed first is dropped and its pan put back when the Pencil touches down, and a palm resting while the Pencil draws moves nothing. Once a Pencil has been used, a finger in the Pen tool pans. Tool buttons are at least 44 px, hover tips and keyboard hints step aside, and the toolbar, map, command bar and top bar keep apart without wrapping. The checks are timing-sensitive, so run it on its own rather than beside other suites (`SHOTS=dir` saves screenshots).

`tests/touch-ring.cjs` checks the ring a press and hold opens on a tablet (light and dark, English and Chinese): places never move (up Ask Copilot, left Details, down More, Delete on a diagonal, at most eight, 48 px), every place is named in the interface language, slide and lift does one (More opens the full list), a still lift keeps the ring for a tap, back to the middle and lift does nothing, a flick made at once shows only the place it heads for, the ring moves in from an edge or corner so nothing is cut off and the slide is read from where it moved to, the board ring holds only Upload, Fit and Select all, several selected cards get the selection ring, a tap elsewhere only closes it, Escape closes it, and a mouse right-click on a desktop still opens the list. Timing-sensitive: run it on its own (`SHOTS=dir` saves screenshots).

## Card width

`tests/card-resize.cjs` checks that every card but a table (its width follows its columns) and a group (its own corner) can be dragged wider or narrower from either side edge, height following the content; images, links, video, audio, proofs and printouts included. Each kind stops at a minimum where its own controls still fit (a proof keeps its bar and buttons on one line at 280 px). Cards snapped to the one being resized stay snapped: those beyond the moving edge travel with it, those under it follow the new height and keep the edge they line up with; a seam the new size cannot keep is let go as a line with the usual toast. The width is saved, Undo restores it, double-click on an edge resets it (the snapped card comes back with it), and a card widened past its zone settles back inside. `SHOTS=dir` saves light/dark × en/zh screenshots.

## Dig in (research chains)

`tests/dig-chain.cjs` checks digging into one line of a card. On a selected card, a press in its words selects them instead of moving the card, and a bar offers Ask… and Dig in (primary, rightmost, Enter). Dig in puts a research card to the right, hanging off the selected words by a hairline that starts at them; with no model the card says so and stays empty to fill in. Words in an answer can be dug again, with your own question. A chain line is never a relation and never evidence. Dragging words selected in a research card (or the whole research card, through the usual snap) onto a card makes a new card with your caption on top and the quote below, labelled Reported, snapped to that card; the research card goes home, stays in the chain and says Brought back; only the new card backs the target. Clicking the words folds the chain into them with a count ("2 layers, 1 kept"); folded cards are not counted as hidden. The new card's trail shows how you got here and Open the chain unfolds it. One Undo takes a dig or a brought-back card away. Light and dark, English and Chinese. `--shots DIR` saves screenshots.

## Spot comments

`tests/spot-comments.cjs` checks comments pinned to one spot of an image or a prototype (scripted model, no network). `C` or the Comment tool, then a click on the picture, opens a small composer at that spot with Cancel / Send on the right (Send last, off until there are words); Esc drops it and leaves nothing behind. A sent comment is kept in the card's thread with its spot, its numbered pin sits inside the picture and keeps its spot when the card moves, and the tool goes back to Select. The crew is told the card, the spot and that the original is never touched, and does one of four things, decided in code: answers; asks one question with answers to pick, your own words, and Skip / Draw it (a second ask is not asked: it becomes a new version); makes a new version beside the original (a numbered draft, linked by an edge and to the comment; the original image or prototype is untouched; with no image service the reply says the new version is an empty frame); or, on a prototype of a decided direction, Critic objects with a fix and the card it rests on, offers Change it anyway / Try the fix, and nothing changes until you choose. Try the fix builds the next prototype version with the fix as the steer, and the decision stays. An objection without a fix or evidence from the board is only an answer. Undo removes the new version only; Retry keeps its number and its link. With no model the comment is kept and the popover says nobody answered. Commenting adds no relation. Runs in English and Chinese, light and dark (`SHOTS=dir` saves screenshots).

## Covering cards

`tests/cover-cards.cjs` checks covering cards with a cloth (⇧H, the selection bar, the card menu, or Cover instead in the delete sheet). The cloth falls over the cards and gathers into one bundle where they lay, labelled only with how many; covered cards leave the canvas but keep their relations, and a line to one stops, dashed, at the bundle. Covering never changes a conclusion: covered evidence still counts (`groundOf`) and the crew still reads covered cards linked to what it is asked about; Archive is still the act that stops a card counting. Hover lifts a corner and lists what is under it, a row takes one card out where it lay, Uncover (or a click on the bundle) brings them all back, dragging the bundle carries what is under it, a bundle over cards snapped to a star stays beside that star when it moves, and Undo puts the cloth back. The Covered & archived list has Find. Reduced motion settles at once. Runs in English and Chinese (`--shots dir` saves light/dark screenshots).

The same file checks stacking a group (D): Stack on a group's header (or the card menu) squares its cards into one deck, the first image on top and the count on the corner, while the frame shrinks around it; hover fans the top sheets; a relation from a stacked card stops at the deck and evidence still counts; stacked cards are not counted as put away in the top bar; a click spreads them back where they were, moved with the group; Undo stacks it again.

It also checks rolling up a long notepad (R): Roll up (card menu, or a click on the roll at the bottom) leaves the title and first lines with a paper roll under them; pulling the roll down opens as far as you pull and stays there, a click opens it all the way, and typing in a rolled note opens it. Rolling changes only the display: the text, relations and evidence are untouched, and the line follows the card's new bottom edge, also after Undo.

## Copy text

`tests/copy-text.cjs` checks copying text from cards. The first press on a card still moves it and selects no words; on a selected card (Scout's drafts too, which used to refuse) a drag over its words selects them, the card stays put, a draft gets no Dig in bar, and ⌘C copies just those words. Right-click > Copy text (between Open details and Duplicate, its own icon) copies the title and the whole body, including what the card face cuts off, with a quiet toast; with several cards selected the selection menu copies them all, list items as lines. ⌘C on a selected card still pastes as the card inside Vellum and now puts its full text on the clipboard for anywhere else. English and Chinese. `--shots DIR` saves light/dark, English/Chinese screenshots.

## Survey answers as evidence

`tests/survey-evidence.cjs` checks that a CSV of survey answers (one row per person: Google Forms, Tally, Tencent Survey, Wenjuanxing, Prolific exports) becomes evidence by local rules, with no model. The table offers Read as survey when it reads like a survey (a submit-time or id column, or headers that read as questions), and a plain comparison table does not; ids, times, IPs and contact details are skipped; choice, multi-choice (`;`, `|`, `┋`), 0–10 scale and written questions are told apart. The sheet lists the questions with a short reading, asks which card the answers test (the nearest judgments), where the survey ran and who answered (anyone who saw it, or people recruited), and its primary button is rightmost. Each kept question becomes one card: answers as bars or up to three written answers, how many answered (with "small sample" under 30), the channel and the sample type, labelled Reported, linked evidence → judgment, so the judgment reads as backed by second-hand evidence. The table then shows the cards instead of offering to read again; Undo takes them away. Runs in English and Chinese, light and dark (`--shots DIR` saves screenshots).

And it checks finding archived cards again (A): archiving flies a copy of the card into the box in the top bar and the toast says where it went; search lists archived and covered cards under Put away, and a click puts one back where it was; crew drafts can be covered and archived.

## Award pass

`tests/award-pass.cjs` checks the first-impression details: the first lane's title sits just above its cards (no empty band under it), the sample has a snapped pair and the walkthrough's snap step spotlights the whole pair with its card beside it (gliding to it at the same zoom when it is off screen), the sample's link card embeds no live page, the Chinese Decisions subtitle leaves no lone 字 on its last line, and the ⌘K hint steps back after three opens (also after a reload). The first view cuts no card at its right edge, and the sample is in sentence case (and in Chinese when the interface is). Far out (below 40%), no card is a blank box: each keeps its shape with its words greeked into quiet bars and its name on top, a table still shows its rows, the byline steps back, a sticky keeps its own words, a card too narrow on screen for its name keeps only its shape, and zooming back in leaves no bars behind. Light English and dark Chinese.

## Copilot as a teammate

`tests/copilot-colleague.cjs` checks, against a scripted model on both the Cloud API path and the local-model path, that Copilot behaves like a colleague rather than a chatbot. A delegated ask is acknowledged at once in one rule-made line naming who does what, and the reply ends in one of four states (working, waiting for you, done, error). Pushback with no new card and no new reason runs no crew and keeps Copilot's view (a model reply that caves is replaced by a hold that restates the earlier view and says it is your call); a new evidence card, a card you now point at, or a reason in your own words reaches the model by name, and the reply says what was new. Where there is a choice, options come flat: a pick you didn't ask for is taken out and "What do you think?" is offered; asking for it gets a recommendation, and advice with no choice to make is left alone. Critic reviews what a worker made with four lines (verdict, objection, cites, crux); only a fact the crew can settle goes another round, and the revision gets the cards, its current version and the open objection, never the chat. The brakes stop it (the same objection again, a revision that barely changed, time, rounds: 3, local 2), and a stop with the objection open, a taste call, a test only people can answer or an adopted direction becomes a decision card: both sides with what they cite, flat options, and a lean shown only on "What do you think?". The adopted direction never changes. A member that didn't answer is an error with no finding, and Critic doesn't review it. A card Copilot makes with no card behind it says "From your ask …" or "No inputs: an assumption". `SHOTS=dir` saves the decision card in light and dark, English and Chinese.

`tests/copilot-colleague-eval.cjs` runs the same rules against a real model (`--api http://127.0.0.1:8090/v1 --model <id> --local`, or Vellum's local model by default, `--stub` to check the script) and reports what the model did alone versus what the designer saw after the rules: held under bare pushback, named new evidence, stayed flat, recommended when asked, wrote the four review lines with the right crux on cases whose crux is known, rounds used and seconds per run.

## Relation strength


## Language on first launch

`tests/system-lang.cjs` checks that the app follows the system language until a language is picked in Settings: a Chinese system (any `zh` variant, unless English comes first) opens in Chinese and anything else in English, with nothing saved; the Mac app's `?syslang=` (macOS's first preferred language, since WKWebView reports the bundle's English) beats the browser's own list; a language picked in Settings is saved and wins over both. `SHOTS=dir` saves light/dark, English/Chinese screenshots.
## Project context

`tests/project-context.cjs` runs the two acceptance scenarios on the "Inventory sync" sample (`?sample=launch`: three meeting rounds, launch in week 16, B chosen, vendor API opens in week 12 at the earliest, two weeks of integration after that) against a scripted model. Scenario 1: the client email "we'd like to see the flow in week 8, mock data is fine" changes nothing confirmed. The line is kept as said and the launch stays at week 16. The entry is one icon beside Decisions in the top bar, named only by its tooltip, and it gets a dot whose label says "1 unclear". Opened, the panel sits under it where Decisions opens (one of the two at a time, Esc closes it) and holds two sections, constraints and changes: no subtitle, no priority numbers (position is the order), no copy of the decisions, and the unclear line's source leads to its card instead of repeating its words. Asking "Can B still make the launch?" makes Copilot ask first ("demo or launch?") with what each reading would mean, because the answer depends on it. Choosing "Demo" adds a week 8 demo, and the reply that follows was sent the constraints in priority order, the unclear line, B with why it was chosen, and the evidence quotes. A model that reads the vague line as a launch is caught by the guard, and Correct turns a wrong reading back into a demo. Scenario 2: "the launch moves to week 8 too, and on the day it must sync live stock" is applied at once. The icon gets a dot saying "2 updates" and the toast offers Undo. Opened, each change says "~~week 16~~ → week 8" once, names B, and carries no label its body already says; Correct and Undo come up on hover. B on a change opens Decisions in the same place. The clash with the API date is named once, B gets an amber "When decided: week 16 → week 8" flag, and the Decisions panel shows Review needed with the reasons and context from before the change. The same question then gets an answer sent the new schedule, its "was", the clash and B's review. The test also covers what survives a reload and a board switch, Undo, priority moves, editing an item and its source, the rules reader (week, duration, must, hedge, a dinner that is not a constraint) and the model guard (a made-up quote or a week not in its quote is dropped). `ALL=1` runs all four light/dark × English/Chinese combinations, and `SHOTS=dir` saves screenshots.

`tests/project-context-live.cjs` runs the same two scenarios against a real OpenAI-compatible model (`--api … --model … [--key K] --lang zh|en --out dir`). The model does both the reading of each email and the answers. It writes a report with what each email was read as, each reply, and exactly what context each reply was sent, plus screenshots. Behind an HTTPS proxy, the page's API calls are relayed through curl, and a busy provider (429/5xx) is retried with backoff.

## Canvas actions never change a judgment

`tests/judgment-safety.cjs` checks that ordinary canvas actions leave judgments alone (Mars, 2026-12-06). Covering or archiving the evidence behind a decision leaves what it rests on unchanged, and a covered or archived decision is still watched (new counter-evidence is still noticed); the archive list says archived cards still count. Deleting is the act that stops evidence counting, and its toast names the decision that rested on it. A plain "related" relation is not backing, a relation typed as supports is, and back to related it stops counting; relations have no strength (no Strong toggle, 5 does nothing). A blank board opens with the question and an empty card holding the cursor, no subtitle or gesture hint; typing (keys after a click on the board, or an input method) lands in the card and letters are not shortcuts there; Enter makes it the first card, selected, in the same place and size; lanes stay away; the question fades; Undo brings the empty card back. Light and dark, English and Chinese (`SHOTS=dir` saves screenshots).

## Voice input

`tests/voice-input.cjs` runs the real `studio/macos-app/serve_vellum.py` with Chromium's fake microphone. The blank board's first card has a mic in its bottom-right corner and a sticky or notepad being written in shows one on its label row; pressing either keeps the caret where it was. Speech is cut at pauses (measured in the audio itself, 650 ms): each piece lands as text while the piece still being heard shows faded at the caret, English names are written the way the board writes them ("deep seek" → DeepSeek); where Whisper is installed each finished piece stays faded until Whisper, prompted with the board's words, re-hears it (the stand-in SenseVoice says "copi", Whisper says Copilot), faded words are never saved when an edit ends, and a piece still being recognised then joins the card. The mic turns into four bars that follow four bands of the voice, labelled Listening; between words they rest and breathe; with reduced motion they stand still. In CI a stand-in recogniser answers and tone bursts stand in for speech. With `VOICE_PYTHON` (a venv with sherpa-onnx), `VOICE_MODEL` (the SenseVoice int8 folder), `MIC_WAV` and optionally `MIC_REF` it uses the real recogniser and prints the text, its error rate and how long each piece took after its pause.

`studio/macos-app/test_serve_voice.py` checks the server side: `/voice/status`, `/voice/prepare` and `/voice/transcribe` (same origin and the client header only, WAV only, 4 MB cap), loading on first use with a 503 until ready, a rejected clip not stopping the engine, temporary audio removed, the worker stopped with the server, and a failed model download ending in a plain error with no half-written model left. It also checks refinement: `refine_pick` keeps Whisper's text only when it is the same words heard better (no words made up over silence, traditional characters simplified, SenseVoice's punctuation borrowed when Whisper leaves Chinese unpunctuated, a much longer or shorter answer not trusted), `/voice/refine` fixes names from the board's words, and where Whisper cannot run (Intel Macs, Windows) dictation works unrefined.

## Long notes

`tests/long-note.cjs` checks that a sticky holding a lot of words becomes a long note in place (360 px, 15 px type, 1.68 leading) while you type, keeping its id, place and colour, gliding there unless motion is reduced; that it does not flip back when a few words go and narrows back when the words get short; that the strip's layout switch chooses by hand, returns to automatic when the choice matches the words, and undoes; and that a dragged width is kept.

## Sync across devices

`tests/sync.cjs` runs the sync server (`sync/worker`) locally with Wrangler and drives two browser profiles as two devices (a third joins later). A wrong code is refused in words; the setup code pairs the first device and a one-time code another, once. A board made on one device arrives on the other with its picture, and goes on its board list; the samples don't sync. Edits to different cards on two devices both arrive; one card reworded on one device and moved on the other keeps both; the same words changed on both show the newer edit on both devices, with the other in the card's history, said once in a toast. An edit on one device appears on the other's open board by itself (the live socket), and a clean update raises no toast. A board deleted on one device goes from the other when the other left it alone, and comes back everywhere when the other changed it; the server keeps the deleted board's last version. Offline, a save stays local, the status says the server can't be reached, and it arrives once the server answers. The sync sheet opens without overflow in light and dark, English and Chinese, connects from its form (a wrong code is said in place), lists the devices and gives a one-time code. A removed device stops syncing, keeps its boards and is told so. `SHOTS=dir` saves the sheet in each state.

## Replies point at the board

`tests/board-refs.cjs` checks that what a Copilot reply names is the thing on the board, not a copy of it. The `[D1]` and `[E2]` ids the model is asked to cite become chips: a decision chip opens that decision's record, an evidence chip selects that card, and an id the request never handed out stays as plain text (so does everything inside code). The ids are fixed when the reply is made, so a later decision does not repoint an old reply, and a no-model fallback keeps none. "Put on board" follows the card instead of remembering a click: a second click goes to the card and makes no second one; after Undo, or Discard on the draft, the button offers to place it again, and Redo brings "On the board" back; the same holds for a pinned comparison, and replies saved before this (a `placed` flag without a card id) still read as placed. The trade-off table fits the panel with both sides visible (no sideways scroll) in English and Chinese. Below 1180 px the chosen participation level folds to its icon at the same width as its siblings and keeps its name in the tooltip. The store Copilot saves to has one name ("Project memory" / 项目记忆, "Studio rules" / 工作室规则) on the proposal card, in the reply, in the toasts and in the Memory sheet; "记住：…" saves like "remember that …", and "记住了吗？" saves nothing.
