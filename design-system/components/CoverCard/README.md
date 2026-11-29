Cards put under a cloth for now: process cards you want out of the way without losing them (盖起来 · 掀开).

From `.cloth`, `clothSVG()` and `coverNodes()` in `Vellum-Lumen.html` (PR 89).

- **Cover** (⇧H, or right-click › Cover) folds the selected cards into one cloth bundle where they were. The label counts them: *3 cards* / *3 张*, or *Old versions* for tucked proof versions.
- **Covered is not gone.** The crew still reads covered cards, their evidence still counts, and relation lines stop, dashed, at the cloth. Archive is the verb for "doesn't count".
- **Hover peeks:** the cloth lifts 3px and tilts, a corner turns up, and a solid list shows the titles with *Take out* on each row. **Uncover** (primary, rightmost) puts every card back exactly where it was.
- A snapped bundle stays by its star card.
- The cloth is linen in light (`#EEEBE5`) and graphite in dark (`#34363B`), with a soft sheen and three folds: the one textured object on the board besides the sticky note. Motion explains the metaphor (it lifts like fabric) and stops there.

**Consumer provides:** `titles`, `label`, `peek`, `lang`.
