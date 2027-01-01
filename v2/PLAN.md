# v2 plan: "The Atlas of the North"

v1 (the site at `/`, files `index.html` and `src/site/`) stays exactly as it is. v2 lives at `/v2/`
(`v2/index.html`, `src/v2/`) and reuses the same land, castles, sky and journey effects from `src/look/`
and `src/site/journey-fx.ts`.

## What Vivek asked for (2027-01-01, from two screenshots of his friend's site)

1. First, **an island in 3D**: the whole realm seen at once.
2. Then the **stops, step by step**.
3. Then a **Pinterest board with everything**.
4. **Fonts and look like the photos**: aged paper, a blackletter title, a bold book serif for names,
   an italic serif for lines, ink rules, a red ink stroke under the name, boxed ink buttons,
   and taped, hand-drawn-looking pictures.
5. Proper 3D animation, and anything else worth trying.

## How v2 keeps the look without copying the friend's site

His friend's site is a **newspaper on a train** ("The Project Post", a timetable, a suitcase and a ticket).
v2 borrows the *materials* (paper, ink, blackletter, tape, engraved plates) and uses them for
something of its own: **a cartographer's atlas of the realm**. Each stop is a **folio** of the atlas,
not a newspaper page. There is no train, ticket, suitcase, newspaper name, volume number or timetable wording.

| Friend's site | v2 |
|---|---|
| "The Project Post" masthead | "Atlas of the North" folio header, Vivek's name as the title |
| Train interior, window view | The real snowy land in 3D, the camera flying castle to castle |
| Timetable with stations | "The route": the 9 stops as a compass-rose legend |
| Sketch of a suitcase and a ticket | **Ink engravings of Vivek's own castles**, drawn from the 3D scene by a hatching shader |
| Newspaper columns | Folio cards, then a pinned board |

## The flow

| # | Section | 3D | Card |
|---|---|---|---|
| 0 | **The island** | Camera high above the whole island, slowly circling; clouds, sea, snow. Scroll pulls it down | Folio header, name, one line, actions |
| 1 to 6 | The six Houses | Same stop-to-stop flight as v1, raven, ink route, fog of war, braziers | Folio: sigil, motto, one line, engraving plate, facts, links |
| 7 | The Trials | The banner field | The four real results as an ink ledger |
| 8 | The Rookery | The south tower at blue hour | Email, LinkedIn, GitHub |
| after | **The board** | The land stays behind, dimmed | Pinterest masonry: every project on a taped note with its plate or screenshot, the trials, the armoury |

## Engravings (the "photos")

- A render mode `?engrave=<stop>` draws the scene with an ink-hatching post shader: paper colour ground,
  hatch density from light, outlines from depth and normal edges, a little paper grain.
- `scripts/bake-plates.mjs` opens each stop headless and saves `public/v2/plates/<id>.webp`.
- So every picture is Vivek's own castle, not stock art and not a drawing of something he did not build.

## Type and colour

- Display: **UnifrakturMaguntia** (blackletter, OFL), only for the atlas header and section titles.
- Names and heads: **Source Serif 4** bold. Lines: Source Serif 4 italic. Body: Source Serif 4.
- Paper `oklch(93% 0.03 85)`, ink `oklch(22% 0.02 60)`, red ink `oklch(46% 0.16 27)`, rule ink at 60%.

## Tech

Same stack: Vite, three.js, Lenis. No new runtime libraries except two fonts.

## Phases

1. Page, fonts, build entry.
2. Island opening + path (no hall in v2: the island is the opening).
3. Folio cards and the route legend.
4. Engraving shader and the baked plates.
5. The board.
6. Phone, reduced motion, no WebGL, lint, speed.

## Open questions, answered by building both where it mattered

- **Paper everywhere, or paper only after the map?** v2 puts paper cards over the live land (like his
  screenshot 1) and a full paper board after it (like screenshot 2). v1 keeps the dark slate version,
  so both are there to compare.
