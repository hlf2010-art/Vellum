Copilot's button: a 40px round top-bar pill at the end of the top bar, right above the panel it opens.

Taken from `.copilot-btn` in `Vellum-Lumen.html` (PR 54, redrawn in PR 63). It replaced the tab on the right edge of the window.

- **Mark:** a speech bubble with a small spark inside, 16px in `label`, no label and no colour. Surface is `pill` + `shadow-pill`, like the other top-bar pills. (The prism was the old brand mark and is retired.)
- **States:** hover turns the mark `label`; pressed scales to .97; open (`aria-expanded`) adds a 7% `label` tint.
- **Shortcut:** ⌘. toggles the panel. The tooltip says *“Copilot · ⌘.”*.
- Copilot and the Strategist have distinct marks: never reuse this mark for a crew member.
