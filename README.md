# Oongalee × Talon Canada: agency planning deck

A static, single-page presentation with an interactive media planner. No build step.

## Structure
- `index.html`: the deck (slides, styles, controllers)
- `lib/planner-engine.js`: planner recommendation engine (pure functions, editable configuration at the top)
- `lib/gsap.min.js`, `lib/three.min.js`: vendored libraries
- `data.json`, `provinces.json`: network map data
- `img/`, `fonts/`, `media/`: assets
- `tests/planner-engine.test.js`: engine tests (`node tests/planner-engine.test.js`)
- `vercel.json`: per-slide URLs, `noindex` header

## Slide URLs
Each slide has its own path on the hosted site; the offline copy and other hosts use `#slug` instead.

| Path | Slide id |
|---|---|
| / | cover |
| /at-a-glance | glance |
| /part-1 | intro1 |
| /partners | partners |
| /occasion | occasion |
| /network | network |
| /audiences | audiences |
| /audience-intelligence | audintel |
| /part-2 | intro2 |
| /compare | compare |
| /where-it-fits | ooh |
| /direct-or-programmatic | buymethod |
| /part-3 | introx |
| /options | products |
| /mobile-response | mobileresp |
| /interactive | interact |
| /checkout | checkout |
| /live-sports | sports |
| /bespoke-creative | depth |
| /social-repurposing | social |
| /category-ownership | category |
| /adidas | proof |
| /michelob-ultra | ultra |
| /part-4 | intro3 |
| /calendar | calendar |
| /sports-calendar | sportscal |
| /briefs | briefs |
| /part-5 | intro4 |
| /planner | planner |
| /how-to-buy | buy |
| /buying-guidelines | guidelines |
| /measurement | measure |
| /creative-specs | creative |
| /next-steps | close |

## Deploy
Vercel: framework preset "Other", no build command, output directory = repository root.
