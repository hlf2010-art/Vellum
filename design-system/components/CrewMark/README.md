A crew member's mark: its glyph on a pastel identity plate. Scout, Strategist, Wright or Critic. Always a glyph, never a letter (people keep initials on solid colour).

Hand-written from `.mk` / `.seat` in `Vellum-Lumen.html`; glyph paths copied exactly. Updated for the 27 Nov design pass (PR 54) and the identity plates (PR 63, merged 29 Nov).

- **Scout** (compass): reads sources and recordings, pulls quotes, weighs how much the evidence can carry.
- **Strategist** (forking branches): forks a claim into directions worth testing, each with a test it could fail.
- **Wright** (stacked blocks): builds proofs (working pages, decks and action lists) from an adopted direction.
- **Critic** (balance scale): checks work against its sources and asks the question nobody wants to.

**Identity plates (PR 63).** Four neutral orbs could not be told apart, so identity is back, kept away from meaning:

| Member | Hue | Plate light / dark | Glyph light / dark |
| --- | --- | --- | --- |
| Scout | teal 200 | `crew-scout-plate` oklch(.955 .026 200) / (.33 .045 200) | `crew-scout` oklch(.48 .085 200) / (.86 .07 200) |
| Strategist | orchid 305 | `crew-strategist-plate` | `crew-strategist` |
| Wright | sage 100 | `crew-wright-plate` | `crew-wright` |
| Critic | periwinkle 262 | `crew-critic-plate` | `crew-critic` |

Same lightness and chroma for all four, only the hue moves, and each hue sits between the meaning hues (A amber, B blue, C/supports green, D/counters pink-red). Identity colour appears only on the plate and on the member's own activity ring: never on lines, text, badges or evidence. Copilot has its own speech-bubble mark (`CopilotButton`), distinct from the Strategist's branches.

`state`:
- `free`: the plate with its glyph.
- `working`: a warm light orb with `bloom` that breathes on `duration-breath` (2.4s), plus a partial ring that reads as motion. In Vellum, light means alive.
- `thinking`: the member answering you right now. The orb breathes on the same pace, beside one quiet status line in `label-3` (*“Reading 3 sources”*). No caret and no typing dots.
- `waiting`: a warm orb with a dot badge at the top right: it has a draft for you.

Everything that waits or thinks breathes at this one pace; spinners, carets and flowing wires keep their own because they mean something else. Under reduced motion the orb holds a steady glow.

Use 26px in the top-bar hub (`CrewBar`), 36px as a seat, `size="sm"` (26px) in toasts, and `size="xs"` (18px) as a byline on the draft bar. On a card's footer use `AvatarGroup`. State is never colour alone, and the member's name is always in the tooltip and accessible label.
