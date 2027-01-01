# my-portfolio

Vivek Maheshwari's portfolio, drawn as an old realm map. A 3D continent lies on a candle-lit table. Every project is a hold on the map, the cursor carries the candle, and scrolling flies the camera from one hold to the next.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:5173. `npm run build` writes the static site to `dist/`. Vercel and Netlify both deploy it as a plain Vite project.

## Where things live

| File | What it holds |
| --- | --- |
| `index.html` | All the words: hero, the six holds, smaller projects, hackathons, tools, contact |
| `src/main.ts` | The 3D realm (Three.js): terrain, candle, keeps, labels, camera journey |
| `src/data.ts` | Where each project sits on the map |
| `src/style.css`, `src/tokens.css` | Layout and the colour and type tokens |
| `public/work/` | Project screenshots, taken from each repo |
| `index.html`, `src/site/` | The site: loader, the hall with the map that comes alive, the dive, a scroll path through all 9 stops (Lenis), HUD, deep links such as `/#sovereign`; `journey-fx.ts` holds the raven, ink route, fog of war and braziers |
| `public/poster.jpg` | The still of the land shown without WebGL or JavaScript, and the share image |
| `look-test.html`, `src/look/` | Phase 2a look test: the real snowy land on one screen (land shader, sea, pines, sky, snowfall) |
| `src/look/houses.ts` | The seven Houses: names, words, sigils (SVG paths used by both the banners and the labels) |
| `src/look/castles.ts`, `flags.ts`, `fx.ts` | Castles built from code, flags and banners, smoke, steam, sparks and flames |
| `src/look/hall.ts` | The great hall with the war table and the carved map of the realm |
| `src/look/dive.ts` | The dive: one camera path from the hall onto the table map and into the real land, and the dissolve between them |
| `scripts/bake-terrain.mjs` | Bakes the land: noise, water erosion, scree, lakes, rivers and the castle sites, into `public/terrain/` |

The look test is at http://localhost:5173/look-test.html. To bake a new land, run `node scripts/bake-terrain.mjs --seed 11` (about 6 seconds). Add `--preview land.png` to also write a top-down picture.

To add a project, copy one `<section class="chapter">` in `index.html` and give it an `id`. Then add the same `id` with a map position to `src/data.ts`.

The page reads fine without JavaScript or WebGL (the map is skipped). Reduced-motion users get the camera cuts without the flying.

## Deploy

`npm run build` writes `dist/`, a static site. On Vercel the Vite preset works as-is (build `npm run build`, output `dist`). The look test (`look-test.html`) is dev only and is not in the build.

Dev-only switches: `?reduce` (reduced motion), `?nogl` (no WebGL).

## v2, the Atlas of the North

A second version lives at `/v2/` (`v2/index.html`, `src/v2/`); the first stays at `/`. It opens on the whole island,
rides House to House, and ends on a pinned paper board. The plates in `public/v2/plates/` are engravings of the
castles drawn from the 3D land: with the dev server running, `node scripts/bake-plates.mjs` redraws them.
The plan is in `v2/PLAN.md`.

## v3, the Atlas in motion

`/v3/` has the same island and Houses as v2, but the effort goes into motion:
- an atlas cover that swings open;
- the camera sinking through cloud;
- banked flights between castles;
- folios that turn like pages;
- a wax seal on arrival;
- a climb back over the whole island;
- each House's note flying from its castle onto the board, with filters and tilting notes.

The plan is in `v3/PLAN.md`, and the code is in `src/v3/`.
