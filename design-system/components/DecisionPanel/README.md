Every decision on the board in one place: what you chose, why, what it rests on, what would reopen it, what you set aside, and what has turned up since.

From `#decPanel`, `decCardHTML()` and `decRecheckHTML()` in `Vellum-Lumen.html` (PR 46, with PR 47's reading and PR 53's re-checks).

- **Entry:** *N decisions* beside the board name, or D. The panel opens on the left; the tool rail and minimap step aside instead of showing through. Esc closes it.
- **One card per decided claim:** the claim (quiet, two lines), the chosen direction with its letter, *Decided <date> by you*, then **Why this one**, **Rests on** (the same evidence reading as the card's evidence line), **Reopen if**, and **Set aside** with each reason. Reasons are typed right here and land on the cards.
- **A status word only when something needs you:** *New evidence*, *Countered*, *Test failed*, *Test passed*. Otherwise none.
- **New since you decided** collects material kept after the decision that bears on it, tinted red when it counters. With a model, the crew's re-check sits under it: a verdict (*Stronger*, *Still holds*, *Weaker*, *Worth reopening*), one reason citing the cards, and Critic's suggestion with a fix. Without a model, the board check says what it found.
- **Nothing changes on its own.** *Reopen the choice* · **Still holds** (primary, rightmost): Still holds asks for one line on why and marks the new evidence seen.
- Claims with directions but no choice are listed under *Still open*. An empty board says how a decision gets here.
- The panel is glass (`chrome`, `shadow-chrome`) because it floats over the empty board; the cards in it are solid.

**Consumer provides:** `state` (`calm` or `countered`), `lang`. The preview uses sample content.
