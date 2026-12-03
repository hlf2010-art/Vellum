The crew hub in the top bar: the four crew plates, a ring only on a member that is doing something, and a chevron that opens Crew settings.

From `.hub`, `.hub-mk` and `.ring` in `Vellum-Lumen.html` (PR 63, merged 29 Nov).

- **Plates, not letters.** Each member is its glyph on a 26px pastel plate (`crew-*-plate`, glyph in `crew-*`): Scout teal, Strategist orchid, Wright sage, Critic periwinkle. The hues sit between the meaning hues, so identity never reads as A–D, supports or counters. Identity colour appears only on the plate and the member's own ring: never on lines, text or badges.
- **At rest** the plates sit 1px apart and never overlap. On hover they ease apart (staggered 20ms, a soft spring), with no layout shift.
- **Rings say what a member is doing, nothing else.** Idle: no ring. Working: the member slides out with 8px of room and a 2px ring in its own ink, 2px clear of the plate, fills by step. The gap matches the stroke: wider looks detached, none reads as the plate's border. Done: the ring closes and stays until you look. The hover bubble says what it is doing, the steps, the model and Stop; when ready, the result with Later and **Show** (primary, rightmost).
- **At rest the hub is just the plates and a chevron.** The engine's name is in the tooltip and in Crew settings; it shows as words only when the crew is offline (*Offline* / *离线*).
- **Budget belongs to the engine, not to members.** Everyday asks have no meter. Under 20% of hosted deep checks, a small amber ring and the count appear before the chevron; red only at zero. A local model says *On this Mac · No limits* and never shows a meter.
- The pill is `pill` + `shadow-pill`, 40px tall, no hairline.

**Consumer provides:** `seats` (free, working, ready), `progress`, `live`, `model`, `left` + `limit` (only when under 20%), `quiet`, `lang`.
