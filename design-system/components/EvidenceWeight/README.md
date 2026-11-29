The source label: how much a card can carry, shown as one pill. Observed, Reported, Estimate, Proposal or Illustration (实测 · 转述 · 估算 · 设想 · 示意).

From `WEIGHTS`, `EV_ICON` and `.weight` in `Vellum-Lumen.html` (main, plus PR 102 for Estimate). Labels, glyphs and tooltips are the app's own. Since 27 Nov each kind has its own glyph instead of signal bars; the bars now live only in the evidence line.

| `weight` | Label | zh | Glyph | Hue | Tooltip |
| --- | --- | --- | --- | --- | --- |
| `observed` | Observed | 实测 | eye | `C` | Watched in real use or a test session. |
| `reported` | Reported | 转述 | speech bubble | `A` | Someone told us. Nobody has watched it happen. |
| `estimated` | Estimate | 估算 | small bar chart | neutral, 1px `hair-2` ring | Worked out from data, like a market size or a unit cost. Not watched or told. |
| `proposed` | Proposal | 设想 | light bulb | `B` | Our own idea. It is not evidence of behaviour. |
| `illustrative` | Illustration | 示意 | picture | neutral fill | Shows the product. Says nothing about people. |

**Estimate (PR 102)** is for numbers worked out from data: market sizes, unit costs, forecasts. It weighs between Reported and Proposal (1.5 of 3). It has no hue on purpose: the four meaning hues are taken, and a new one would be one more thing to learn. An outline plus its own glyph is enough to tell it apart.

Put it in the footer of every evidence card (source, recording, image, frame, audio, link, notepad). Generated and mock-up images are `illustrative`. In the product, clicking the pill opens the label menu (below). Text is the hue mixed toward ink, so it passes contrast in both themes, and the word plus the mark mean colour is never the only signal.

## Suggested (not yet decided)

When Scout reads a paste it may suggest a label. The pill keeps its place and shape but is not inked: a **dashed ring**, Scout's mark, the kind's sign in its hue, and the word with a question mark (`Reported?`, `转述？`).

- Hover (or focus) opens a hover card: the label, one line on why (*“P04's own words. Nobody has watched it happen yet.”*), and **Change** · **Keep**. Keep is the one primary.
- Whether Scout suggests, applies or stays quiet follows the crew's *Edit your kept cards* row: Ask first (default) shows the dashed pill; Do it applies the label with one soft glow (`w-glow`, an outline under reduced motion) and a toast with Undo; Never shows nothing.
- No suggestion when the rules are unsure. A quiet Unrated beats a confident wrong label.

## Label menu

Clicking any pill opens a menu: the five kinds with a short line each, Scout's pick marked "Scout" and focused (never pre-applied), *Unrated* once a label is set, and *Show as plain text* on a card drawn as blocks. Arrow keys move, Enter picks, Escape closes without changes.

There is no "Quote" or "Code" label: those are formats (see Card › Pasted blocks). The label only answers how much the card can carry.
