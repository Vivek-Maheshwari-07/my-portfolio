# WORLD.md: the plan for Vivek's portfolio

Status: **decisions locked on 2027-01-01, build not started.** Revised the same day: the map must look like a real
landscape, and the mood is a snowy northern stronghold (Winterfell-like), not only a dark room. See section 2.5.
We build phase by phase, one check per phase.
Made with the `worldsite` skill (`.claude/skills/worldsite/`), step 1: `world`.

---

## 0. Goal and the one rule

- **Who visits:** recruiters and engineers hiring for AI/ML and full-stack internships, plus hackathon judges.
- **What they should do:** open a project, then contact Vivek or take the resume.
- **The one rule:** be like heetp.tech in *quality* (one world, a real journey, crafted details), but never in *form*.
  No train, no newspaper, no ticket, no parchment-paper look. Different metaphor, different motion, different entry.

| | heetp.tech (the friend) | Vivek's site (ours) |
|---|---|---|
| World | A night train, moving in a line | An ancient realm map, seen from above, a war table |
| Motion | The camera rides along a track | The camera flies across land, from castle to castle |
| Content form | A newspaper, one story per stop | Great Houses, one House per project, each with a sigil and words |
| Entry | A train ticket | The map on the war table comes alive, then the camera dives into it and it becomes a real snowy land |
| Look | Light parchment paper, blackletter | A real winter landscape: snow, pine forests, grey granite, frozen lakes, warm fires |
| Visitor's role | A passenger | Carries the candle, lights each castle as they visit it |

---

## 1. World options (pick one)

### Option A, recommended: **"The Realm I Am Building"**, a war table with Great Houses
A candle-lit table in a dark hall. On it lies a 3D map of a realm. Every project is a **Great House** with its
own castle, banner, sigil and motto. Scrolling flies the camera (and a raven) from castle to castle.
Visited castles light their braziers. Unvisited land stays in "fog of war".

- Fits Vivek: "the realm I am building", and his own words from GitHub, "AI that has to be right".
- Fits the video he shared (candle, map, labelled holds), but grows it into a full story.
- Builds from code only: terrain, boxes, cylinders, cones, one light. No models, no licences.

### Option B: **"The Citadel"**, a climb up a maester's library tower
A round stone tower full of chained books. The camera climbs a spiral stair. Each floor is one project kept as a
great book. The top is the raven rookery, where contact lives.
- Strong link to his work: RAG, citations, verbatim quotes, "the archive must be right".
- Vertical climb, so it feels very different from a train.
- Weaker for the "Pinterest aesthetic" wish; indoor and stone, less colour and view.

### Option C: **"The Forge"**, one blade forged per project
Each stop is a step at an anvil; the final blade is the contact. Dramatic, but projects would become
"weapons", and that story does not explain AI products well. **Not recommended.**

The rest of this plan assumes **Option A**. Option B would keep phases 1, 6, 7 and 8 and change 2 to 5.

---

## 2. The journey (Option A): 9 stops

Each stop is a real HTML section with an `id`, and a real place on the map.

| # | id | Stop | Place on the map | What the visitor sees |
|---|---|---|---|---|
| 0 | `arrival` | The realm I am building | The war table inside Vivek's own northern stronghold, then the whole continent | Name, one line, "Begin the journey", "In a hurry?" |
| 1 | `govresolve` | House GovResolve | A hall of records in a snowy valley | Sigil, motto, screenshot, 2 to 3 real facts, links |
| 2 | `provenance` | House Provenance | A watchtower on the cliffs | same |
| 3 | `pharmsignals` | House PharmSignals | A healer's keep by a half-frozen river | same |
| 4 | `sovereign` | House Sovereign | A walled fortress high in the mountains, no roads in or out ("offline") | same |
| 5 | `intervue` | House Intervue | A tourney ground (the trial of questions) | same |
| 6 | `erp` | House Hari Krupa | A forge town by the sea (a real business) | same |
| 7 | `trials` | The Trials | A field of planted hackathon banners | The hackathon table: SFIC, Odoo, IBM Bobathon, SIH |
| 8 | `raven` | The Rookery, send a raven | A tower at the south end of the map | Email, LinkedIn, GitHub, resume. The destination. |

After the map (plain, normal scrolling sections):
- **The Archive**: a Pinterest-style masonry board with every project (the 6 Houses plus the smaller ones),
  screenshots and short notes. This is also the **"In a hurry?"** quick-read view.
- **The Armoury**: skills.
- **Footer**: plain links and credits.

### House sigils and words (draft; all based on what each project really does)

| House | Sigil (simple shapes) | Words |
|---|---|---|
| GovResolve | An open scroll with a seal | "Word for word" |
| Provenance | An eye inside a wax seal | "What is ours stays ours" |
| PharmSignals | A chalice with a serpent | "We see the harm first" |
| Sovereign | A tower with a closed gate | "Nothing leaves the walls" |
| Intervue | An owl on a book | "Every answer is weighed" |
| Hari Krupa | An anvil with a gear | "The ledger never lies" |

The story lives in headings, labels and buttons. Facts (numbers, links, tech, email) are always plain words.

---

## 2.5 The North: how the map looks real

Mood words for us (never on the site): **Winterfell, the North, first snow, woodsmoke**. The site uses no names,
sigils or castle designs from Game of Thrones. Everything is our own, only the feeling is similar.

### The land (what makes it look real, not like a toy)
| Piece | How it is made | Why it looks real |
|---|---|---|
| Terrain shape | Height map made once, offline, with noise plus **hydraulic erosion** (water carves valleys), saved as a 1024x1024 16-bit image | Real mountains have valleys and ridges cut by water; pure noise looks like bubbles |
| Surface | One terrain shader mixes 5 layers by height, slope and facing: **snow** (flat and high, north faces), **grey rock** (steep), **pine forest floor**, **brown tundra**, **beach shingle** | Snow sits where it would really sit, rock shows on cliffs |
| Fine detail | A detail normal map plus noise, so close-ups stay sharp | No smooth "plastic" slopes near the camera |
| Forests | About 20,000 **instanced pine trees** (stacked cones, snow on top), placed only on gentle, mid-height slopes | One draw call, thick real-looking forests |
| Rivers and lakes | Rivers follow the erosion flow paths; lakes fill low basins. Lakes are **frozen** (pale, glossy), rivers half-frozen | Water sits where water would go |
| Sea and coast | Dark cold sea with moving waves, foam at the shore, a few **ice floes** in the far north | A real edge to the land |
| Sky and air | Winter sky gradient, drifting clouds with shadows on the land, **height fog** in the valleys | Depth and scale |
| Snowfall | GPU snow particles near the camera, a few thousand points | Instantly reads as "winter" |
| Light | One low winter sun (or moon) with **soft shadows** over the terrain, plus warm firelight at each castle | Shadows make the relief feel real; warm against cold looks beautiful |
| Finish | Light bloom on fires only, soft vignette, antialiasing (SMAA) | Cinematic, without glow on the snow |

### The castles
- **Vivek's own stronghold** (the arrival): grey granite, two rings of walls, square towers, a great hall with the
  war table inside, steam rising from hot springs in the courtyard, snow on every roof. Our own design.
- **The six Houses**: each castle built from code in the same stone-and-snow style, but a different shape
  (hall of records, cliff watchtower, river keep, mountain fortress, tourney ground, sea-side forge town).
- Banners with each House sigil wave in the wind; chimney smoke rises; windows glow warm at dusk.

### Not only dark
- The land is mostly **white snow, grey stone and dark green pines**, under a pale sky. Bright, not black.
- The warm colours (fire, candle, gold) are the accents, used for lights, buttons and the route line.
- The text panels use frosted pale stone or dark slate depending on the light behind them, always readable.

---

## 3. How each feature works

### 3.1 Loader and entry: "the map comes alive"
1. Loader: snow falling on a dark slate screen, text "Unrolling the map 046%". The number is real progress
   (height map, fonts, screenshots, first frame).
2. First view: the **great hall** of Vivek's stronghold, fire in the hearth, the map on the war table starts **flat**,
   only ink lines.
3. Over about 2 seconds, the land rises into 3D mountains on the table, snow settles on the peaks.
4. The hero text fades in. On the first scroll, the camera **dives into the map**: the table, the hall and the
   fire fade away, and the miniature becomes the real, full-size snowy land.
- Timeout: after 6 seconds, show the page anyway.
- Repeat visitors (session flag) skip straight to the finished map.
- Reduced motion: no rise, the map is simply there.

### 3.2 The candle, then the torch
- In the hall (stop 0), the candle follows the cursor across the war table. Warm light plus flicker.
- In the real land, the cursor gently steers a **soft warm glow** over the ground near the camera (a lantern
  on the raven's route). On touch screens it follows the current House automatically.

### 3.3 Camera path (skill `path`)
- One scroll progress value, `0..1`, from **Lenis** smooth scroll.
- The camera rides a **CatmullRom curve** through the 9 stops and eases to rest at each one (`dwell`).
- Damped toward the scroll value, never set directly. This fixes the "jump" feel of the current build.
- `camera.setViewOffset()` keeps the map on the right of the text on desktop, above the text on phones.

### 3.4 The raven and the route
- A small raven (about 10 triangles, wings flap in the vertex shader) flies ahead of the camera along the same curve.
- An **ink route line** on the map draws itself as you scroll (a dashed line, filled up to the current progress).

### 3.5 Fog of war, braziers and the time of day
- Land not visited yet sits under thicker fog and cloud.
- The light moves with the journey: soft morning sun at House I, lower golden sun in the middle, blue hour at the
  Rookery. The sun angle, sky colour, fog colour and fire brightness all follow the same scroll progress.
- When a House is reached, its brazier lights (a small flame sprite plus a point light), and stays lit.
- Driven by the same scroll progress, so scrolling back up works too.

### 3.6 Castles, banners and sigils
- Each castle is built from cylinders, boxes and cones. Each House gets a different shape (hall, tower, keep, fortress...).
- The banner is a small plane with the sigil drawn on a canvas texture, waving slowly in the wind (vertex shader).
- The same sigil is also an SVG in the HTML panel, so the DOM and the 3D scene match.

### 3.7 HUD (skill `hud`)
- Top: wordmark, "Send a raven" button (always visible).
- Bottom left: "House III of VI" and a small map of the route with dots.
- Bottom right: "Next: House Sovereign", which is a button.
- "In a hurry?" link: jumps to The Archive.
- Keyboard: Tab reaches everything, PageDown and arrow keys move stop by stop.

### 3.8 The Archive (the Pinterest part)
- A masonry board (CSS columns) of cards: screenshot, name, one line, one fact, links.
- Cards sit slightly tilted, like notes pinned to a war-room board. They straighten on hover.
- Opens with a short stagger reveal (GSAP), and shows the final state with reduced motion.

### 3.9 Sound (optional)
- Off by default. One button: "Sound". Fire crackle and wind, a soft whoosh when the raven reaches a House.
- Sounds generated in code or CC0, listed in credits.

---

## 4. Look and type (skill `type`)

- **Palette:** snow white and pale winter sky, **granite grey**, **pine green**, frozen-lake ice blue, cold sea slate.
  Warm accents only: **fire gold** (buttons, route line, lights), **ember red** (banners, sigils).
  Text panels: dark slate with ivory text, or frosted pale stone with dark text, whichever reads better over the scene.
- **Fonts (bundled, Fontsource):** display **Texturina** (ancient, readable), body **Alegreya** (old-style, readable at 16px+).
  One small label style in Alegreya, no all-caps tracking.
- **Numbers:** Roman numerals only for House order ("House III of VI"). Real metrics stay normal digits.
- **Texture:** real surfaces in the 3D scene (stone, snow, wood); in the HTML only a very light frost grain.

---

## 5. Tech decisions

| Decision | Choice | Why |
|---|---|---|
| Framework | **Vite + TypeScript** (keep) | One static page, fast, deploys on Vercel as-is. Next.js adds nothing here. |
| 3D | **Plain three.js** (keep) | The skill allows it for a single page; the scene is one imperative object (`goTo`, `dispose`). |
| Smooth scroll | **Lenis**, one instance | The skill's rule; feeds the camera progress. |
| DOM animation | **GSAP + ScrollTrigger**, only for The Archive and text reveals | Not for the camera. |
| Models | **None**, all built from code | Fast loading, no licence risk. |
| Terrain data | **Baked once offline** (height map with erosion, river and forest masks), shipped as images, about 2 MB | Erosion is too slow to run in the browser; baked data also looks the same for every visitor |
| Post effects | three.js `EffectComposer`: bloom (fires only), SMAA, vignette; off on phones | Cinematic finish, cheap enough |
| Shadows | One soft directional shadow map for the terrain and castles | Shadows are what make the relief look real |
| Content | Real HTML over one canvas | Readable without JavaScript, by screen readers and by search engines. |

What we keep from the current build: terrain generator, candle, labels, all content and screenshots, tokens.
What we replace: the scroll camera (observer jumps become the curve rig), panel layout, hero entry.

---

## 6. Phones, reduced motion and fallbacks (skill `mobile`)

- **Phones:** lower terrain detail, 5,000 trees instead of 20,000, no post effects, smaller shadow map, fewer snowflakes,
  pixel ratio 1 to 1.5. Map on top, the text card below. Same stops, same words.
- **Weak laptops:** automatic quality drop after the first second if frames are slow (trees, shadows, then resolution).
- **Reduced motion:** no camera flight, no Lenis. Each stop shows the map as a still view; normal scrolling.
- **No WebGL:** a poster image of the map, with all content fully readable.
- **Performance budget:** first view under 3 seconds on a mid laptop; under about 4 MB downloaded before the first
  view; 50+ fps on integrated graphics;
  rendering pauses when the tab is hidden or the map is off screen.

---

## 7. Build phases (each one ends with a check in the browser)

| Phase | What | Done when |
|---|---|---|
| 1 | Lock palette, fonts, copy voice, House words | Vivek approves the words |
| 2a | **Look test**: bake the height map, build the real winter land (snow, rock, forests, lakes, sea, sky, light) as one screen | Vivek looks at it and says "yes, this looks real" |
| 2b | Vivek's stronghold and great hall with the war table; the 6 House castles, banners and sigils | Every House readable on the map at 1280x800 |
| 2c | The dive: from the map on the table into the real land | One smooth move, no visible jump |
| 3 | Path: Lenis + curve camera + section ids + HUD | Smooth scroll through all 9 stops, deep links work |
| 4 | Loader and "the map comes alive" entry | Under 3 s to first view, skip works on 2nd visit |
| 5 | Raven, ink route, fog of war, braziers | All driven by scroll, backwards works too |
| 6 | 2D parts: House panels, The Archive board, Trials, Armoury, Rookery, footer | All content present, no invented facts |
| 7 | Phone, reduced motion, no-WebGL poster | Tested at 375px and with reduced motion on |
| 8 | Audit (skill checklist + design lint), credits, deploy to Vercel | All checks pass, live link |
| 9 (optional) | Launch video with the `video` command | A 45 s film for LinkedIn |

---

## 8. What Vivek still needs to send

1. **A real resume PDF.** The file sent before was the NPTEL DBMS certificate.
2. **A screenshot of Hari Krupa ERP** (the only project without one).
3. Confirm the email: `vivekmaheshwari115@gmail.com`.
4. Optional: a photo of himself, if he wants one in the Rookery section.

---

## 9. Decisions (locked 2027-01-01)

1. World: **A, the war table with Great Houses.**
2. Entry: **the map comes alive** (flat ink map rises into 3D, loader "Unrolling the map").
3. Sound: **off by default, with a toggle.**
4. House words: **yes, a motto and a sigil for every House.** Facts and links stay plain.
5. Look (added): **a real snowy northern land, Winterfell-like mood, not only dark.** Light: **day to dusk**, the journey
   starts in soft morning sun and ends at the Rookery in the blue hour, with windows and fires lit.
6. Framing (added): **the great hall first, then the dive** into the map, which becomes the real land.
