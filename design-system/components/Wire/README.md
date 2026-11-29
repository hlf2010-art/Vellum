How two cards relate, and how a card connects to the direction it came from. A soft cubic curve between cards.

**Relations** (`rel`). Only a snap or a line counts as a relation; cards that merely sit near each other are a hint the crew may notice, never evidence. Snapping two cards and drawing a line are two gestures for the same relation object: pull snapped cards apart and the relation stays, drawn as a line.

| `rel` | Label | zh | Stroke |
| --- | --- | --- | --- |
| `related` (default) | Related | 有关 | `label` at 34%, solid |
| `supports` | Supports | 支持 | `ok-fill` at 75%, solid |
| `counters` | Counters | 反驳 | `danger` at 72%, **dashed 7 4** |
| `refines` | Refines | 细化 | `B-fill` at 72%, solid |

- **One relation per card pair.** A mixed case goes in a note on the relation, never a second line.
- Green and red mean supports and counters and nothing else on the board. Counters is also dashed, so meaning never rests on colour alone.
- The type is picked with `RelationPicker`, on the line or on the seam of two snapped cards. Default is Related.
- Lines stop, dashed, at a cloth when one end is covered (`CoverCard`).

**Lineage links** (`lineage`) use `A-fill`…`D-fill` (a wire is a mark, not text) and end in a small dot. `state`: `hover` thickens it, `reference` dashes it, `stale` turns it `warn-fill` and dashes it (the source changed).

Wires stay under cards (`z-wire`), stroke 1.5–1.6px.
