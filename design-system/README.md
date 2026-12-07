# Vellum Design System

The design language of **Vellum Lumen** (`Vellum-Lumen.html` in this repo) for the designers and product managers who make Vellum screens, flows and specs. It covers the voice, the colour, type, spacing and shape tokens, the icons, and 49 live components.

> **Open the gallery:** [`index.html`](index.html) shows every component in light and dark. Clone the repo and open the file in a browser. Each component also has its own page at `components/<Name>/preview.html`.

The colours here are the same ones the app uses. Last brought up to date on 29 Nov 2026, against `main` at `ec558b1` plus PR 101 (start a board) and PR 102 (the Estimate label), both still in review; see *What changed on 29 Nov* at the end. Every text colour meets WCAG AA (4.5:1) on the surfaces its token note names.

## What's in this folder

| Path | What it is |
| --- | --- |
| [`index.html`](index.html) | Gallery of every component, with a light/dark switch |
| [`tokens.json`](tokens.json) | Every token with its light and dark value and a usage note. This is the source of truth. |
| [`tokens.css`](tokens.css) | The same tokens as CSS custom properties, plus `@font-face` for the fonts |
| [`api/tokens.md`](api/tokens.md) | Readable token reference |
| [`components/`](components) | `bundle.js` (React components on `window.Vellum`), `bundle.css`, `index.d.ts`, and a guideline `README.md` and `preview.html` for each component |
| [`api/components/`](api/components) | Props reference for each component |
| [`fonts/`](fonts) | Inter, Geist Mono and Vellum Sans SC, a Noto Sans SC subset for Chinese (all SIL Open Font License 1.1, licences included) |
| [`assets/`](assets) | The app mark, 21 line icons and sample card images (demo content only) |

## Using it

- **Designers:** take colours and type from `tokens.json` or `api/tokens.md`, using the token names, never raw hex values. Follow the guidelines below and each component's `components/<Name>/README.md`.
- **In a page or prototype:** link `tokens.css`, then `components/bundle.css`. Load React 18 and ReactDOM 18, then `components/bundle.js`. Render with `Vellum.Card`, `Vellum.Button` and so on. Wrap everything in `Vellum.Root`. Set `data-theme="dark"` on `<html>` for dark mode.

```html
<link rel="stylesheet" href="design-system/tokens.css">
<link rel="stylesheet" href="design-system/components/bundle.css">
<script src="https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
<script src="design-system/components/bundle.js"></script>
```

- **Changing a token:** edit `tokens.json`, then run `python3 scripts/sync_tokens.py` to rewrite `tokens.css` (`--check` fails if they differ, for CI). Update the matching variable in `Vellum-Lumen.html`, and keep the usage note's contrast figures true.
- **Changing a component's props or a token's usage:** edit `components/index.d.ts` or `tokens.json`, then run `python3 scripts/build_api.py` to regenerate `api/` (`--check` for CI).
- **Adding or changing a component preview:** run `python3 scripts/build_gallery.py` to rebuild the gallery in `index.html` (`--check` for CI).
- **Keeping the app in step:** `python3 scripts/sync_app.py` writes every colour token into the app's three theme blocks (`--check` fails if they differ). `python3 scripts/lint_colors.py` fails if a pure shape uses an ink instead of a `-fill`, or if two semantic fills are closer than ΔE 15. Run all five scripts with `--check` (lint has no flag) in CI.

---

Vellum is a shared thinking space for people and AI, not a canvas for AI-generated content. Sources, claims and lettered directions sit as cards on one canvas, joined only by the relations you make. A small AI crew (Scout, Strategist, Wright, Critic) reads, forks, builds and checks alongside you, and may challenge a direction you confirmed but never replace it. Every feature answers one question: does it help people think more clearly, or just make more stuff? This system favours clearer. *Vellum* is a working name: keep the name swappable in everything you make, and keep the mark letter-free. This system is for the designers and product managers who make Vellum screens, flows and specs: what Vellum looks like, how it talks, and which piece to use where.

**The one-line rule:** the canvas is quiet and the work is loud. Neutral greys hold the space. Colour carries meaning (lineage A–D, evidence, supports and counters) and, kept apart from it, a quiet pastel identity for each crew member. There is no brand colour; ask before adding one.

## Core concepts (use these words)

| Term | Means | Never call it |
| --- | --- | --- |
| **Board** | One infinite canvas for one project. Each board is laid out in four **stages**: Gather → Explore → Prototype → Snapshot. | page, file, workspace |
| **Card** | Anything on the board. Evidence: Source, Recording, Image, Frame, Audio, Link, Notepad. Thinking: Idea (Core Thesis), Synthesis, Direction, Question, Note (sticky). Building: Proof, Action list, Kanban. Decided: Snapshot. Plus Group. | node, block, tile |
| **Proof** | A working page or deck Wright builds from an adopted direction. It lists the sources it was built from. | prototype, mock |
| **Snapshot** | A numbered, frozen edition of a proof (“No. 1 of proof v2”). | print, export, version |
| **Direction** | A lettered proposal (A, B, C, D) forked from a claim. Each one comes with a test it could fail. | option, variant |
| **Lineage** | Which direction a card or wire belongs to. Shown by its letter colour, `A`–`D`. | branch colour |
| **Crew** | The four AI collaborators, shown as glyphs on pastel plates in the crew hub at the top right. | bots, agents (in UI copy) |
| **Source label** (evidence weight) | The one label on a card, saying how much it can carry: **Observed** 实测, **Reported** 转述, **Estimate** 估算, **Proposal** 设想, **Illustration** 示意. Format (quote, code, table) is separate and never a label. | confidence score, tag |
| **Relation** | What two cards have to do with each other: Related, Supports, Counters or Refines. Made by snapping two cards together or drawing a line; the same object either way. One per card pair. Nearness is never a relation. | link, edge, connection |
| **Star and planets** | An anchor card (star) with the evidence, counters and refinements snapped to it (planets): one system you can move together. | cluster |
| **Cover** | Cards put under a cloth for now (⇧H). Still read by the crew, still counted as evidence. **Archive** is the verb for “doesn't count”. | hide |
| **Margin** | The sheet a card opens into, where you read and write in full. | modal, detail view |
| **Draft / waiting** | Crew work waiting for your decision: **Keep** · **Retry** · **Discard**. | suggestion queue |
| **Proposal** | A change the crew suggests to a card you already kept (edit, delete or link). You **Accept** or **Decline** it on the card. | auto-edit, fix |
| **Lock** | Only you can change a locked card, or any kept card in a locked lane. | freeze, protect |
| **Task Island** | The live status pill at the top centre for long-running crew work. | progress bar, spinner |

## Content fundamentals

- **Sentence case everywhere.** Use “Upload file or media”, not “Upload File”. The only uppercase style is `eyebrow` (e.g. OVERVIEW on the minimap). A card's kind line is not an eyebrow in that sense: it is **one word** in sentence case (*Idea*, *Document*, *Direction*), with everything else in its tooltip.
- **Speak plainly, to “you”.** The palette invites *“Type a command, or search”* (*“Type a command, or write an idea”* on an empty board). Crew work names who did it and what, then counts it: *“**Strategist** · 1 direction”*, *“Scout suggests an edit”*.
- **Agents suggest, you decide.** The crew never silently changes or deletes a card you kept. Its work arrives as a draft, and its changes arrive as proposals. Copy must say who is suggesting what (*“Critic suggests deleting this card”*) and leave the decision to the person.
- **Buttons sit on the right; the primary is the rightmost.** On cards, dialogs, bubbles and bars alike: *Later* · **Show**, *Discard* · *Retry* · **Keep**, **Create board** alone at the bottom right. One primary per card or dialog, and siblings match in size and label grammar. Button labels are plain verbs and never end in an ellipsis (*Change*, not *Change…*).
- **Decisions are verbs, never OK/Cancel.** Real examples: **Keep** · **Retry** · **Discard** · **Accept** · **Decline** · **Review** · **Fit**.
- **Counts, not adjectives.** *“1 waiting”*, *“1 draft”*, *“2 notes · 5:44 AM”*. Use tabular numerals (`meta`).
- **Evidence is a plain verdict, then numbers on demand.** A judgment card says *Mostly observed*, *Partly observed*, *Mostly second-hand*, *Second-hand only*, *Rests on proposals* or *Not rated yet* (`EvidenceLine`); hovering gives the sentence in numbers (*“2 of 4 sources were watched first-hand.”*). Never *“5/7 rated”*.
- **Say it once.** If the picture's badge already says PNG, the eyebrow does not. If the selection rings show what is selected, no bar says *“2 selected”*. A placeholder never repeats the suggestions under it.
- **Professional, with a dry wit when it fits.** Notion-like: a sharp colleague's note, short, specific, never cute.
- **Chinese is written, not translated.** Write it natively and short (盖起来 · 掀开 · 拿出来, 估算, 新建画板), the way apple.com.cn would, not word for word from the English.
- **No subtitle unless the screen is unclear without it,** and then one short line. A head is its title and ×: panels, lanes, empty lanes, settings, sheets and the crew popover carry no line under the title. Status lines (what is connected, the last backup) are not subtitles and stay. Optional fields fold behind a quiet *+ Constraints*.
- **Source on top.** A card's *From …* line sits in the card head beside the kind word, on every card type. The footer holds status and actions only.
- **A chosen direction says *Adopted* (采纳).**
- **Middle dot `·` joins facts.** It separates kind and source (*“Markdown · Playtest Telemetry”* in a tooltip), actions in hints (*“Double-click canvas to add a sticky · Drag card O port to connect · Drop files anywhere”*) and a label from its shortcut in tooltips (*“Pen · P · circle to select”*, *“Undo · ⌘Z”*).
- **Every tool tooltip carries its keyboard shortcut.** Every icon-only button has an `aria-label`.
- **No emoji, no exclamation marks, no marketing adjectives.** Honesty beats hype. The crew shows what it doubts: evidence weight is always visible on sources, and unrated evidence is counted, never hidden.
- **Directions are claims with a test.** Write them as *title + one sentence + “Test:” line*, e.g. *“Isolate one retry. Retry the failed check alone first… Test: run with 3 creators; pass if 2 identify it.”*

## Visual foundations

### Colour
- **Ground:** the board is `canvas`. Cards are `card`. Inset wells inside a card (URLs, paths, segmented controls) are `card-2`, and pressed wells are `card-3`.
- **Text:** `label` for titles and labels, `label-2` for body copy, `label-3` for kind lines, meta and timestamps. `label-4` is for disabled glyphs only.
- **Lineage:** `A` amber, `B` blue, `C` green, `D` rose. They colour wires, chips, adopted-card rings and evidence pills. Each hue has two roles. For **text and for fills that carry text** (pill labels, links, the A–D chip with its white letter, the Snapshot card), use the ink `A`…`D`; for pill labels it is mixed 92% with black in light or 86% with white in dark. For **pure shapes** (evidence blocks, bars, dots, wires, rings), use `A-fill`…`D-fill`: Lumen's original, brighter hues (amber nudged to `#c97200`), at least 3:1 on every light ground. Light theme has two roles because one value can't do both: a hue dark enough for small text looks heavy as a fill, and a hue bright enough for a fill fails as text. In dark, both roles are the same value. Never use `A` for a pure shape, and never put text on `A-fill` (white on `A-fill` is only 3.6:1). Never paint a whole card in a lineage colour (the Snapshot is the one exception, below). Use a 1.5px ring plus a soft glow (adopted) instead.
- **Evidence blocks** count sources: one block per source (up to 16, then a proportional bar), so two sources never look like a finished progress bar. Label it in plain words (*“Evidence behind it · 2 observed”*), never *“Evidence mix”*.
- **Evidence reuses lineage hues:** Observed = `C`, Reported = `A`, Proposal = `B`, Estimate = no hue (a 1px `hair-2` outline), Illustration = neutral fill. Each pill always shows its word *and* its own glyph (eye, speech bubble, bar chart, bulb, picture), so evidence never relies on colour alone.
- **Relations:** Related is `label` at 34%, Supports `ok-fill`, Counters `danger` and dashed, Refines `B-fill`. One relation per card pair; a mixed case is a note on the relation, never a second line.
- **The Snapshot is the one card painted in lineage colour:** a radial gradient of its hue, with white text. It is reserved for decided, numbered editions. It is finished, so it does not glow.
- **Colour has one job each.** A–D belong to directions. Green and red mean *supports* and *counters*, so nothing else borrows them. The crew have **identity, not meaning**: each member's glyph sits on a pastel plate (`crew-*-plate`, glyph in `crew-*`): Scout teal 200, Strategist orchid 305, Wright sage 100, Critic periwinkle 262, all at the same lightness and chroma, hues chosen to sit between the meaning hues. Identity colour appears only on the plate and the member's own activity ring, never on lines, text, badges or evidence. Kanban columns are neutral. No decorative glows and no dot that reads as *unread* when nothing is new.
- **Light means alive.** An idle crew member is unlit (`orb-off`). One that is working or answering you glows warm (`light` + `bloom`) and breathes. A focused text field is not alive, so it gets a thin line, not a glow.
- **Action:** the single decisive button uses `act`/`on-act`. This is a near-black pill in light and near-white in dark, never a brand blue. `danger` is a 14% tint and turns solid on hover; words on a red tint or on translucent chrome use `danger-ink` (Stop, Delete, struck words in a diff).
- **Sticky notes** are the one warm paper object: `note-butter` with `note-ink`. The cloth over covered cards is the one textured object (linen in light, graphite in dark).
- **Zones** (`zone`, `zone-2`, `zone-edge`, `zone-rule`, `zone-dash`) are barely there: a stage zone changes defaults, not meaning. Zones size to their content (at least 880 wide) and later zones slide over.
- **Status:** `ok` (connected, accepted) and `warn` (built-in rules, stale proposal). Like lineage, they have two roles in light: `ok` / `warn` are text-safe inks, and `ok-fill` / `warn-fill` are for fills (a Switch's on-state, status dots, done rings, stale wires). `danger` already works this way, with `danger` for fills and `danger-ink` for words. **Rule of thumb:** if it is text, or a fill that text sits on, use the ink; if it is a pure shape, use the `-fill`. `scripts/lint_colors.py` enforces this.

### Type
- One family: **Inter** (`--font-ui`, served as “Inter Var”, optical sizing on), with **Geist Mono** (“Lumen Mono”, `--font-mono`) for URLs, paths and timecodes only.
- **One scale, 19 styles, 11 sizes:** 10 · 11 · 12 · 13 · 14 · 16 · 17 · 19 · 21 · 28 · 46. Nothing else. Each style is a token (`--text-body`, used as `font: var(--text-body)`) and a class (`.body`).
- Body is `body` (14/20, −0.006em); long reading is `body-lg` (16/24). Card titles go tighter and heavier the more decisive the card: `card-title` 600/17 → `idea-title` 620/19 → `direction-title` 650/21, all at −0.022em.
- **Fill the line.** Card titles, card text, stickies and Copilot replies wrap greedily: never `text-wrap: pretty` or `balance`. WebKit (the Mac app) evens out the whole paragraph and wraps every line early, leaving an empty band on the right. Only dialog and sheet headings balance.
- **Floors:** 12px for anything that carries meaning (meta, evidence weight, tooltips); 11px (`caption`, `eyebrow`) for badges and counts in Latin only; 10px for the single chip glyph.

| Style | Size / leading | Weight | Use |
| --- | --- | --- | --- |
| `display` | 46/1 | 700 | Snapshot edition number (“No |
| `heading` | 28/34 | 650 | Page and dialog headings, empty-state titles |
| `direction-title` | 21/25 | 650 | Title of a Direction card (a lettered A–D proposal) |
| `idea-title` | 19/27 | 620 | The claim on an Idea / Core Thesis card, and Question cards |
| `card-title` | 17/22 | 600 | Title of Source, Recording, Link, Notepad, Group and most other cards |
| `note-text` | 16/24 | 470 | Handwritten-feel text on a sticky note |
| `body-lg` | 16/24 | 400 | Long reading: Margin sheet body, notepad text, onboarding copy |
| `body` | 14/20 | 400 | Card body copy and default UI text |
| `toast` | 14/20 | 550 | Toast and inline notice messages |
| `label` | 13/1 | 600 | Button labels, menu commands, review pill |
| `tooltip` | 12/18 | 400 | Tooltips and helper copy |
| `card-kind` | 12/16 | 550 | The kind line at the top of every card, in `label-3` |
| `meta` | 12/16 | 500 | Card footers and timestamps, tabular numerals, in `label-3` |
| `weight` | 12/1 | 560 | Evidence-weight pill text |
| `caption` | 11/14 | 500 | The smallest readable text: media badges, counts in pills, kbd hints |
| `eyebrow` | 11/1 | 600 | Uppercase panel captions (minimap) |
| `chip` | 10/1 | 750 | The letter inside a lineage chip |
| `mono` | 12/1.3 | 500 | URLs on link cards, elapsed time |
| `mono-small` | 11/1.35 | 450 | File paths and media timecodes |

- Odd weights (470, 550, 560, 620, 650) are intentional. Keep them exact: the variable font renders them.
- **Chinese (zh):** **Vellum Sans SC** (a Noto Sans SC subset: GB 2312 level 1 plus every Han character the app uses, weights 400–700) comes right after Inter in `--font-ui` and `--font-mono`, so Chinese looks the same on every machine. Re-subset it when the UI adds rare characters. PingFang SC, Hiragino Sans GB and Microsoft YaHei stay as fallbacks. Under `:lang(zh)`, tracking is 0 (the negative tracking above is for Latin only), titles use 1.45 leading and body text 1.6, and no Chinese text is smaller than 12px. Keep `<html lang>` in step with the UI language so these rules apply.

### Space and layout
- Floating chrome keeps a `space-16` gutter from the window edge. Cards pad `space-16` top and `space-18` sides. Media sits inset `space-6` inside a card with `radius-media`.
- Default card widths: 240 (sticky), 280 (frame), 320 (source, image, audio, link, question, action list, snapshot), 360 (idea, synthesis, direction, recording, proof), 380 (notepad), 540 (kanban). Groups size to their contents.
- Fixed screen layout: project switcher and the decisions entry top left · **Task Island** top centre · the draft pill, the participation switch (Focus · Quiet · Teamwork), the **crew hub** and, last, the **Copilot button** top right, right above the Copilot panel it opens · tool rail on the left edge, vertically centred · minimap bottom left · the **⌘K hint pill** bottom centre (the palette itself opens in the middle of the screen, max 640px wide), with the draft bar floating just above the hint · the **selection bar** 8–12px above any two or more selected cards.

### Sizing and layering
- **Control heights:** `size-xs` 20 (evidence pill, inline chips) · `size-sm` 28 (dense bars: toasts, draft bar, proposal bars, segmented controls) · `size-md` 32 (default buttons and menu rows) · `size-lg` 36 (round chrome: tool rail, Copilot button, crew seats, Task Island). On touch screens, give anything tappable a hit area of at least `size-touch` 44 (an invisible `::before` when the visible control is smaller). On desktop the floor is 24.
- **Icons:** `icon-xs` 12 · `icon-sm` 14 (in buttons) · `icon-md` 16 (default) · `icon-lg` 20 (empty states).
- **Spacing:** 2 · 4 · 6 · 8 · 10 · 12 · 16 · 18 inside components, then 20 · 24 · 32 for sections and sheets.
- **Layers:** `z-card` 1 · `z-wire` 5 · `z-chrome` 30 · `z-popover` 50 · `z-dialog` 60 · `z-toast` 70 · `z-tooltip` 80. Never write a raw z-index.

### Shape
- Radii grow with the size of the object: `radius-xs` 6 (kbd, tiny inset) · `radius-chip` 5.5 → `radius-sm` 10 → `radius-md` 12 → `radius-media` 14 → `radius-control` 16 → `radius-card` 20 → `radius-field` 22 → `radius-sheet` 28. Pills use `radius-pill`.
- **Every corner is continuous (Apple-style), not circular.** A circular corner jumps from straight to curved; a continuous corner eases in, so curvature has no seam. The tokens are the *visual* radius, the number you'd type in Figma with iOS corner smoothing on.
- **On the web:** inside `@supports (corner-shape: squircle)` every rounded element gets `corner-shape: squircle` and its radius drawn **1.5×** (card 20 → 30, sheet 28 → 42). Squircle at the same radius looks much tighter (the corner gap at r 20 drops from 6px to 3.5px); at 1.5× the gap is 5px and the curve eases in over 1.5r, which matches UIKit's continuous corner (about 1.53r). Browsers without support draw the plain radii. `bundle.css` does this for everything inside `Vellum.Root`; in your own CSS use the tokens and the same rule.
- **Stay round:** anything that is meant to be a circle, whether it says `50%` or is a square box with a radius of at least half its side (avatars, dots, rings, round icon buttons); hairline bars of 3px or less; the sticky note's paper curl and the speech-pin tails. Mark them `corner-shape: round`, or squircle turns them into little app icons. A small rounded square (an 18px checkbox) may reach half its side after 1.5×; that full squircle is intended.
- **Raw radii** of 5px and up get the same 1.5× (`calc(Npx * var(--sq))` in the app, where `--sq` is 1.5 inside the `@supports` block and 1 outside it).
- **Pills are continuous too,** like SwiftUI's continuous capsule.
- **Nest concentrically:** inner radius = outer radius − inset, using token values (a card's 20 minus a 6px inset = media 14). Then both scale together.

### Elevation and glass
- **Content is opaque, controls are glass.** Cards use `card` + `shadow-card`, and lift to `shadow-card-up` on hover or drag (scale 1.02 while dragging).
- Chrome that sits over the empty board (tool rail, minimap, the ⌘K hint pill) is `chrome` + `shadow-chrome` + `backdrop-filter: blur(20–30px) saturate(1.3–1.4)`. `shadow-chrome` was lightened on 28 Nov: a 3% hairline and one soft fall-off.
- **Top-bar pills are solid:** `pill` + `shadow-pill`, 40px tall, no hairline; in dark a faint top highlight instead of a ring.
- **Anything that floats over cards is solid `card`, never glass**, so the words under it never show through: the palette, the selection bar, the selection strip, card menus, the draft bar, tooltips, the review popover and the Copilot panel. When reduced transparency is on, all chrome falls back to solid `card`.
- Shadows are light: a 0.5px hairline ring and one soft fall-off. Never a heavy drop shadow, and never a ring and an outline together.
- No borders on cards. Separation comes from hairline rings in the shadow (`.5px`) and from `hair` / `hair-2`.
- **Space, not rules.** Inside sheets, popovers and lists, separate groups with spacing and a small heading, never divider lines between rows or sections. A hairline appears in only one place: at a scroll edge, while content is actually scrolling beneath the head or the Copilot input. The palette's list has one hairline at its top edge. Rows get a `hover` fill instead of a rule. Metadata on one line is joined with middle dots (`Synthesis · v1 · by Scout · Nov 17, 11:22 AM`), never with vertical bars.
- **Controls appear when they can act.** A Send button with nothing to send is hidden, not drawn as an empty outline.
- **Light, not lines.** Vellum should feel weightless: flat, but lit. Shape comes from **fill**, **elevation** and **light**, never from outlines:
  - **Fill:** buttons, pills, tags, chips, inputs and alerts are tinted fills with no ring. A danger button is a 14% red tint with `danger-ink` text, nothing more.
  - **Elevation:** floating things (cards, sheets, menus) separate by a soft shadow.
  - **Light:** glass chrome gets a 1px inner top highlight (a sheen) instead of an edge, and the lineage glow fades out rather than stopping at a box.
  - **Outlines are allowed in four places only, kept as quiet as possible:** the keyboard focus ring; a control that holds state and would otherwise vanish (an unchecked checkbox, a radio ring, at 3:1); a group's frame on the canvas; and the edge of a colour swatch, so a white swatch shows on white.

### Motion
One grammar, from Emil Kowalski's animation rules (and the LottieFiles motion skill for stagger; where they disagree, Emil's wins).
- **Curves.** `easing-out` `cubic-bezier(.23,1,.32,1)` is the default for anything entering **and** leaving. `easing-in-out` `cubic-bezier(.77,0,.175,1)` moves something already on screen. `easing-drawer` `cubic-bezier(.32,.72,0,1)` slides side panels. `easing-standard` survives in older rules only.
- **Timings.** Exits run about 20% quicker than entrances.

| What | In | Out | From |
| --- | --- | --- | --- |
| Hover (colour only: no lift, no scale) | `duration-quick` 150ms | 150ms | |
| Press | `duration-press` 120ms | | scale .95 |
| Tooltip (first one waits 420ms) | `duration-tooltip` 125ms | 100ms | scale .97 |
| Menu, popover, hover card | `duration-menu` 180ms | 150ms | scale .96 |
| Dialog | `duration-base` 240ms | 190ms | scale .96 |
| Side panel | `duration-drawer` 300–320ms on `easing-drawer` | 240ms | off the edge |
| Expand in place | `duration-expand` 260ms | 200ms | |
| Toast | `duration-toast` 400ms | 240ms | |

- **Loading:** no whole-canvas skeleton. A `Skeleton` only where content is really pending (link previews, pictures, cards the crew is still writing), at its final size with a quiet fill at once; the shimmer starts after 300ms and stops when the content is in, which fades in over 200ms. A cached picture just appears.
- **Never animated:** anything opened from the keyboard (⌘K, Esc, shortcuts) and bars shown on every selection. **Nothing loops at rest.** A card on hover changes its shadow only.
- **Springs are rare.** `easing-snappy` with `duration-spring` (0.41s) for chips settling and a peek; `easing-smooth` with `duration-smooth` (0.59s) for layout shifts, zones sliding over and cards gliding to rest; `easing-bouncy` with `duration-bouncy` (0.5s) only for rare moments, the Adopted stamp and a star. Buttons, toasts and menus never bounce.
- **Motion explains, never overwhelms.** Each motion answers a question (where did this come from, what is it connected to, what is it doing) and stops. The cloth lifts like fabric when you peek; a crew ring fills by step; plates ease apart on hover. Nothing loops for decoration.
- **One rhythm: `duration-breath` (2.4s).** Anything that is waiting or thinking breathes at this pace: the answering crew member's avatar (beside one quiet status line, no caret), a busy seat, the review dot, a reading card's light sweep, a card that is forming. Spinners, carets and flowing wires keep their own pace because they mean something else (busy, typing, moving). The review dot beats three times when new work arrives, then holds still.
- **Matter settles.** A dropped card sinks a hair and comes to rest (0.4s); a snapped pair gives a little.
- **Ink (PR 55).** With the Pen (P), ⌥+drag or a stylus on empty board, a felt-tip stroke follows the pen: width from pressure (or speed), tapered ends. Ink is read when you lift: a loop around cards selects them, a loop around one direction adopts it (the nib says *“Adopt B”* before you lift), and any other stroke dries away. Your loop stays on an adopted direction as a hairline mark, full ink on hover or selection.
- Respect reduced motion: no breathing, no springs, no ink fades; states hold still.

### States
- Hover: `hover` fill. Pressed: `press` fill + scale.
- Selected tool: a raised `card` disc.
- Focus: `ring-width` 2.5px solid `focus` outline, `ring-offset` 3px. Selected cards take the same ring.
- Focus on a text field (the palette, the Copilot input, the Margin's write box): no ring and no glow. A thin 1px line in `focus` at 46% (`shadow-field-focus`).
- Disabled: `label-3` text on a `hover` fill (`label-4` is for glyphs only).
- Loading: keep the label, add a spinner (`Button loading`) or the card sweep (`Card state="loading"`), and set `aria-busy`.
- Error: say it inline where it happened, in `danger-ink`, with what was kept and a **Retry** (`Card state="error"`, `Toast tone="error"`, a failed `TaskIsland` row). Never a modal for a crew failure.
- State is never colour alone: crew states add a ring or a dot, evidence adds bars, errors add an icon.
- Disliked direction: dimmed. Adopted direction: lineage ring + glow.

## Iconography
- **Icons:** Vellum's own inline SVG line icons (card kinds too: notepad, video, image, frame, audio, link, group) on a 24×24 grid. They use `stroke: currentColor`, stroke width 1.65 (1.8 in palette rows and the selection bar), round caps and joins, and no fills. They render at 16px, 15px in palette icon tiles, and 18px for the palette's search glass. They are drawn in the Lucide idiom but are Vellum's own paths. The **Icons** asset group holds the canvas tools, the old composer controls and crew glyphs, exported with `label` ink (#0B0C0E) or each crew ink.
- **Lineage icon:** a tiny wire (two dots joined by an S-curve), tinted with the lineage `-fill`. It means "built from" and replaces the word: write *[icon] B · 4 sources*, not *From Direction B · 4 sources*. The full sentence goes in the tooltip.
- **Crew glyphs** (on their plates): Scout = compass, Strategist = forking branches, Wright = stacked blocks, Critic = balance scale. The crew always appear as glyphs, never letters; people keep initials on solid colour. Copilot's mark is a speech bubble with a spark (the old prism is retired).
- **Logo:** [`assets/Logos/vellum-mark.svg`](assets/Logos/vellum-mark.svg) is the app mark: a dark rounded tile holding a five-faced stone, one face white (the decision) and the rest a continuous band of the direction colours that lightens toward the apex. The project switcher shows it at 24px. Never recolour the faces or add gloss. Details in `assets/Logos/README.md`.
- No emoji in UI. Letters A–D are text inside `LineageChip`, never icons.

## Components

| Component | Use it for |
| --- | --- |
| `Card` | Every object on the board, in 17 kinds, with selected, loading, error, lock and crew-proposal states. |
| `LineageChip` | The A–D letter that ties a card or wire to a direction. |
| `IndexChip` | A number in a sequence: numbered lists and sources in a Copilot reply, its `[n]` citations, the message queue. The `LineageChip` shape, neutral: 18px, `radius-chip`, a 1px ring in `num-ring` (`label-3` at 72%), numeral 10.5px/650 in `label-2`, tabular. A citation is the same chip at 16px, links to its source and lights it on hover; a number with no source stays text. Bullets are a 4px `label-3` dot on the same column, so list text starts at one edge. |
| `EvidenceWeight` | The source label: Observed, Reported, Estimate, Proposal, Illustration; and Scout's dashed suggestion. |
| `CrewMark` | A crew member's glyph on its pastel identity plate. |
| `Button` | Decisions: primary (`act`), secondary, ghost, danger; sizes sm/md/lg, loading and icon-only. |
| `ReviewPill` | “N waiting”: crew work that needs your decision. |
| `ToolRail` | The vertical canvas tool palette. |
| `Composer` | The ⌘K command palette: a hint pill when closed, one field in the middle of the screen when open. |
| `Toast` | A one-line notice, optionally with **Undo**. |
| `DraftBar` | Crew draft waiting on you: Discard · Retry · Keep. |
| `TaskIsland` | Live status for long-running crew work, top centre: running, queued, done and failed tasks. |
| `CrewBar` | The crew hub in the top bar: plates, activity rings, low-budget ring, Crew settings. |
| `CrewSettings` | How much the crew may say and do, and locked lanes. |
| `CardMenu` | A card's right-click menu: ask, open, lock, duplicate, hide, archive, delete. |
| `Sheet` | The Margin: a card opened to read and write in full, with `SheetSection`, `SourceRow` and `EvidenceBlocks`. |
| `Overview` | The minimap: zoom, stage schematic and stage tabs. |
| `Wire` · `Port` | Relations (related, supports, counters, refines) and lineage links, and the handles to draw them. |
| `RelationPicker` | What a relation means, picked on the line or the seam of snapped cards. |
| `CoverCard` | Cards under a cloth: peek, take one out, uncover. |
| `StageHeader` | The big stage name above each bay, with its lane lock. |
| `SelectionStrip` | Actions for one selected card, floating above it. |
| `SelectionBar` | Two or more selected cards: Ask Copilot ▾, Relate, Group, Hide, Delete, ⋯. |
| `CopilotButton` | Copilot's 40px top-bar pill at the end of the top bar. ⌘. |
| `EvidenceLine` · `EvidenceCard` | A judgment card's plain evidence verdict, and the breakdown it opens. |
| `AvatarGroup` · `Avatar` | Who worked on a card, beside its time. |
| `CrewCursor` | Where a crew member is working, and what it is doing. |
| `CommandMenu` | The palette's rows: suggestions, commands after `/`, card search results. |
| `Dialog` | A question that needs an answer before you go on. Use rarely. |
| `DecisionPanel` | Every decision on the board: why, rests on, reopen if, set aside, new since, the crew's re-check. |
| `AssumptionFlag` | *Rests on proposals* at the right of a direction's card head, from the one `groundOf()` reading. |
| `ReviewBar` | A fresh set of directions as a single choice: Go with A/B/C, or Decide later. |
| `SpotComment` | A comment pinned to a spot on a picture, sent to the crew; acting makes a v2 beside it. |
| `StartBoardDialog` | Start a board: four tiles, a brief, constraints folded, one primary. The pattern for every sheet. |
| `Segmented` · `Tabs` | Choose one of 2–4 options · switch views of one thing. |
| `TextField` · `Checkbox` · `Switch` | Filled input well · tick off an item · a setting that applies at once. |
| `Tooltip` · `Kbd` · `Tag` | Label plus shortcut · a keycap · a small filled label. |
| `Progress` · `ProgressRing` · `Skeleton` | Work with a known end · compact progress · content on its way. |
| `EmptyState` · `InlineAlert` | What goes here and what to do next · a message tied to one place. |

## What changed on 7 Dec
- **IndexChip.** Plain `1.` `2.` `3.` and `[1]` in Copilot replies are now one quiet chip (Mars, 7 Dec). Lists keep the number they were written with, so a list that resumes after a paragraph says 3. Sources show the title, with the host under it in `label-3`. Links in replies are the text colour with a faint underline instead of browser blue. The message queue uses the same chip, and the one that runs next is inked darker instead of green.

## What changed on 27 Nov

The system was last changed on 17 Nov; the app moved on. This update covers what is on `main` plus PR 54 (design pass) and PR 55 (ink gestures), which this branch is built on.

- **Command bar → ⌘K palette (PR 54).** `Composer`, `CommandMenu` and `Kbd` rewritten: hint pill, centred palette, suggestion rows with keycaps, `/` commands, card search, the compact `/` list in Copilot. No Send button, mic or route chip.
- **New components:** `SelectionBar` (PR 54), `CopilotButton` (PR 54), `EvidenceLine` and `EvidenceCard` (evidence line, on `main`), `AvatarGroup` and `Avatar` (contributors on cards, on `main`).
- **Tokens:** `duration-breath` 2.4s (new); the four crew inks are one neutral; `shadow-field-focus` is a thin line instead of a warm glow.
- **Rules:** one-word card eyebrows; colour has one job each; solid surfaces over cards; one breathing rhythm; ink gestures; the Pen replaces Lasso in the tool rail.
- **Colour check:** `.omni-dot` (card search results) and the *supports* / *extends* wire strokes in the app now use `-fill` colours; `lint_colors.py` passes.

## What changed on 30 Nov
- Motion follows one grammar (table under Motion): ease-out in and out, press 120ms to .95, bouncy only for rare moments, nothing animated from the keyboard, card hover is shadow only. New tokens `easing-out`, `easing-in-out`, `easing-drawer`, `duration-tooltip`, `duration-menu`, `duration-expand`, `duration-drawer`, `duration-toast`.
- Assumption flag and idea evidence line say *Rests on proposals*. Skeletons only where content is pending, shimmer after 300ms.
- Source on top, no subtitles that don't earn their place, *Adopted* on chosen directions. The decision panel lost its subtitle.
- Continuous (Apple-style) corners on every rounded element, with the 1.5× rule above. Tokens unchanged.
- The assumption flag says *Rests on proposals* (Mars, 30 Nov) and sits at the right of the direction's card head (PR 114). Idea cards' evidence line says the same (one `groundOf()` reading).
- Direction letter chips are a thin ring, as in the app since 28 Nov. Decision panel title lines up with its sections.

## What changed on 29 Nov

Two weeks of app work since the last pass. Everything here was read from `Vellum-Lumen.html`, not from memory.

- **Crew identity plates (PR 63).** The four neutral crew inks are replaced by pastel plates and glyph inks per member (`crew-*-plate`, `crew-*`). `CrewMark`, `Avatar` and `CrewBar` updated. Identity stays off lines, text and evidence.
- **Crew hub (PR 63).** `CrewBar` rewritten: 26px plates that never overlap, a ring only on a member that is working (fills by step) or done (closed until seen), and budget only as a small amber ring when under 20%. No meter for local models.
- **Top bar.** New `pill` colour and `shadow-pill`; `CopilotButton` is a 40px pill with the speech-bubble mark. `shadow-chrome` is lighter (PR 50).
- **Source labels (PR 58, PR 102).** One glyph per kind instead of bars, a dashed Scout suggestion, and the new **Estimate** (估算) for numbers worked out from data, outlined with no hue.
- **Relations.** `Wire` takes `rel` (related, supports, counters dashed, refines); new `RelationPicker`. One relation per card pair; only snaps and lines count.
- **Cover cards (PR 89).** New `CoverCard`: the cloth, the peek, Take out, Uncover.
- **Start a board (PR 101).** New `StartBoardDialog`, the minimum-necessity pattern for sheets.
- **Tokens:** zones (`zone`…`zone-dash`), springs as tokens (`easing-snappy`, `easing-bouncy`, `easing-smooth`, `duration-smooth`, `duration-bouncy`), and **Vellum Sans SC** in both font stacks with its font file.
- **Rules:** buttons right with the primary rightmost; no brand colour; Chinese written natively; motion explains and stops.

- **Decisions and review (PR 46, 47, 53, 88, 96):** new `DecisionPanel` (with the crew's re-check), `AssumptionFlag`, `ReviewBar` and `SpotComment`. `EvidenceLine` says *Rests on proposals* / *Rests on illustrations* instead of *No evidence yet*.

**Not in the system yet:** the before-drawing card (PR 104, still open). Add it when it lands.
