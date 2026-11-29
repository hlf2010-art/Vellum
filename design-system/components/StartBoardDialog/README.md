Start a board: cut to what starting needs (PR 101).

From `openTemplateSheet()` and `.tpl-*` in `Vellum-Lumen.html` on PR 101.

- **Title and ×**, nothing else in the head: no badge, no subtitle. × and Esc close it; there is no Cancel button.
- **Four tiles in one row** (two on phones): Product design, Short video, AI product design, Blank. Icon over name; the one-line blurb is the tooltip. The picked tile is a raised card with a thin `label` ring.
- **A brief**, one filled field. No label above it and no helper line; the placeholder asks the question.
- **Constraints are folded** behind a quiet *+ Constraints* until asked for (or when there already are some). Hidden on Blank while empty.
- **One primary:** *Create board*, bottom right. In apply mode (/template) the title becomes *Board template*, constraints show open, and the one warning line stays: *Cards stay as they are. Only what the crew is told changes.*

This is the pattern for every sheet: no badge or subtitle unless it prevents a real mistake, optional fields folded, one close route plus one primary.

**Consumer provides:** `value`, `brief`, `constraints`, `onClose`, `lang`.
