Reviewing a fresh set from the crew. For directions it is a single choice: **Go with** A, B or C, or *Decide later*.

From `.pbar`, `.pbar-pick` and `goWith()` in `Vellum-Lumen.html` (PR 96).

- **Go with one:** the set is kept, the chosen direction is adopted, and the others stay on the board, set aside. Each letter's tooltip says so. The letters are outlined in their lineage hue and fill with it on hover or focus.
- ***Decide later*** keeps all three and leaves the choice open (⌘↵).
- **Placement:** to the right of the set, vertically centred, with a thin brace (1px `hair-2`) from the first card to the last, so it is clear which cards it decides.
- Source and image sets use *Keep all* and per-card ticks instead (keep any).
- The bar names who made the set and counts it: *Strategist · 3 directions*.

**Consumer provides:** `letters`, `brace`, `lang`.
