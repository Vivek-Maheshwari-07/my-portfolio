# v3, the Atlas, in motion

v1 (`/`) and v2 (`/v2/`) stay as they are. v3 lives at `/v3/` and keeps v2's look: aged paper, iron-gall ink, blackletter, one red.
It takes the same island, Houses and facts, and puts the effort into motion. No new facts and no invented numbers.

## The flow, three acts

1. **The island (arrival).**
   - The page opens on a paper cover with the title. The cover splits down the middle and swings open like the boards of an atlas.
   - Behind it, the camera sinks out of thick cloud. The cloud thins until the whole island lies below.
   - The name inks in stroke by stroke and the red underline is drawn.
2. **The journey (stops).**
   - The camera flies castle to castle as in v2, now **banking into its turns**. Its field of view widens a little at speed and settles on arrival.
   - Each folio **turns in like a page**, hinged on its left edge, and turns out the same way as you leave.
   - When you reach a House, a **red wax seal** with its sigil is stamped on the folio and its **engraved plate develops**: the ink wipes in.
   - The route strip and the Next button work as in v2.
3. **The board (Pinterest).**
   - After the Rookery there is one more stop, **the ascent**. The camera climbs back up until the whole island is centred, with every castle labelled.
   - As the board rises over it, **each House's note flies out of its castle label** into its place on the board.
   - Notes for projects with no castle are pinned in one after another.
   - Filters (All, AI, Full-stack) regroup the board with a view transition. Each note tilts in 3D under the pointer.

## Fallbacks

- **Reduced motion:** no cover swing, no page turns, no flights; stops jump and everything is simply shown.
- **No WebGL:** the poster, with folios and the board as plain content.
- **Phone:** the island sits above the folio, turns are shallower, and there is no banking.

## Files

- `v3/index.html`, `src/v3/main.ts`, `src/v3/v3.css`
- It reuses `src/look/*`, `src/site/journey-fx.ts` and the v2 plates in `public/v2/plates/`.
