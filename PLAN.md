# Natural Textures — plan

Approved 2026-11-21. M0 (foundation) is in progress; progress lives in `loop/BOARD.md`.

An open-source WebGPU engine and studio for natural materials on the web: fabric, stone, wood, metal, glass, crystal, wax, liquids, and later leaves, petals, fruit, fur and scales. Each material looks real under moving light, responds to touch, and is light enough to ship on an ordinary website.

## 1. What already exists (the portfolio)

A survey of `~/Desktop/Claude Code Website Rebuild` found a strong starting kit, with one clear gap.

| Already working there | Where |
|---|---|
| Picture lit live from a baked normal map, cursor as a candle | `src/lib/gl.ts` |
| Shape-from-shading baker: any picture → height → normal + gloss/cavity map | `tools/relief/cut.mjs`, `tools/casket/cut.mjs`, `tools/ginkgo/cut.mjs` |
| Seamless-tile baker | `tools/texture/cut.mjs` |
| Gold and glass glints, leaf-dappled light | `src/lib/shimmer.ts` |
| Thin-film and iridescence (crystal slab, dark silver) | `src/lib/tablet.ts`, `src/lib/casket.ts` |
| Real PBR: gold, amber with transmission, silver | `src/lib/models.ts` |
| Museum stage: auto-framing, studio light rig, pool of light, contact shadow, drag with inertia | `src/lib/statue.ts`, `src/components/Favourites.astro` |
| Verlet chains (beads, ribbons) | `src/lib/hangings.ts` |
| Height-field water with caustics | `src/lib/pond.ts` |
| Depth-map displacement | `src/lib/masks.ts` |
| Reduced-motion, lazy mount, off-screen pause, still-image fallback | `src/lib/prefs.ts`, `src/lib/banners.ts`, `LiveBanner.astro` |

The gap: almost everything there is 2.5D (a picture plus baked maps), tuned by hand per piece. There is no fabric shading, no cloth simulation, no fur, no triplanar or procedural materials, no compressed textures, and no shared API. The engine's job is to turn those one-off pieces into a general system and fill those gaps.

Portfolio art (the statues, AI-made pictures, anything depicting third-party IP) stays out of the open-source repo. The engine gets its own original demo objects.

## 2. The product

Three parts in one repo.

1. **`@texture/core`** — the runtime library. A material is a small preset (JSON, plus optional maps) that the library turns into a three.js material and, where relevant, a physics behaviour.
2. **`@texture/bake`** — a Node CLI. Turns a photo or an AI-generated picture into a material pack: tileable colour, normal, height, gloss, and translucency maps, compressed.
3. **Studio** — the museum showcase site. Also the test bench every material is judged in.

### How a material is described

Four layers, so the same vocabulary covers silk and honey.

- **Surface**: how it reflects light (roughness, sheen, anisotropy, clearcoat, thin-film, transmission, subsurface).
- **Structure**: its fine detail (weave, grain, pores, crystal facets, scales, strands), procedural where possible so it costs no download.
- **Behaviour**: how it moves (cloth, soft springs, viscous flow, rigid).
- **Response**: what the pointer does (moves a light, presses, pulls, heats, stirs).

### Two ways to use one

- **On a 3D model**: applied to any GLB mesh.
- **On an image**: a flat picture becomes a lit, touchable relief (the portfolio's technique, generalised). This is the route for images from other generators.

### Weight budgets (checked by script on every change)

| Thing | Budget |
|---|---|
| Core base entry alone, without three.js | 16 KB gzipped |
| Core base + any one family entry (each shared chunk counted once), without three.js | 40 KB gzipped |
| One procedural material | 15 KB |
| One material with maps | 400 KB |
| Frame rate on a mid-range laptop at 2× pixel ratio | 60 fps, one material on screen |

2026-11-21: changed from one 40 KB total when depth and wear were added. The engine is split into a base entry and one entry per family (`@natural-textures/core/fabric`, `/solid`, `/lucent`, `/organic`, `/liquid`, `/fur`), and the gate weighs what a site using the base and one family downloads.

### Technical defaults

- three.js on WebGPU (`WebGPURenderer`, `three/webgpu`) with materials in TSL, as a **peer dependency** with a stated supported range (users never ship two copies). Version 1 was three.js on WebGL2 with GLSL chunks on `MeshPhysicalMaterial`; version 2 replaced it (`docs/V2-WEBGPU-PLAN.md`). Browsers without WebGPU get the poster or loop; there is no WebGL fallback.
- **Shaders are available on their own.** The shared building blocks (noise, iridescence, weave, candle light and so on) are exported from `@natural-textures/core/tsl` as TSL functions, usable in any three.js WebGPU project without the engine. (Version 1's plain GLSL strings, `/glsl`, were removed with version 1.)
- TypeScript, Vite, npm workspaces, Vitest, Playwright for screenshots.
- MIT for code, CC0 for assets.
- Delivered as an ES module plus a `<natural-texture>` web component, so it works without a framework. A React Three Fiber wrapper follows the first release.
- The public name is **Natural Textures**, npm scope `@natural-textures` (settled by the owner 2026-11-22; the working name was Texture.io, and `@texture/…` above means `@natural-textures/…`). Packages stay private until the first publish.

## 3. The studio

Black room, one object, studio lighting. Layout follows the "Things I love" gallery and the inventory screens you sent.

- **Left**: a quiet list of materials grouped by family (Fabric, Stone, Wood, Metal, Glass and crystal, Wax, Liquid, Organic). Mono small-caps group labels, one selected row.
- **Centre**: the specimen on a floor with a pool of light and a contact shadow. Neighbouring specimens dimmed either side.
- **Below**: a framed label with the name, three stats (weight in KB, technique, behaviour) and one line of description.
- **Pointer**: moving it moves a spotlight. Dragging turns the object. Pressing acts on the material itself (cloth dents and swings, honey is stirred, wax softens under the light, fur is brushed).
- **Controls**: a small panel to switch the specimen shape (drape, sphere, slab, your own GLB or image) and the lighting (studio, candle, raking, daylight), and a "copy code" button.

## 4. Roadmap

Each milestone ends at a review gate: the loop stops and waits for you. The repo stays private until the M2 gate, so the first public version shows convincing fabrics and solids. The hardest items are grouped at the end.

| # | Milestone | What you review |
|---|---|---|
| M0 | Foundation: repo, the portfolio pieces extracted into `core`, studio shell, gate script, loop harness | The empty museum with placeholder specimens |
| M1 | Fabric: woven shading from thread level (linen, silk, velvet, wool, denim) and a cloth simulation you can grab | Five fabrics on a hanging drape |
| M2 | Hard solids: stone, wood, metal, procedural and from baked photos. **First public release (v0.1)** after this gate | Nine specimens, the `bake` CLI on your own picture, the public repo |
| M3 | Light-carrying: glass, crystal, wax, ice | Refraction, inner glow, thin-film |
| M4 | Organic surfaces: leaves, petals, fruit skin, fish scales | Translucent leaves, iridescent scales |
| M5 | Liquids on a surface: honey, mercury, molten metal | Pooling, stirring, slow flow |
| M6 | Reach: your own GLB or image in the studio, the web component, the React Three Fiber wrapper, docs site | The image-to-material flow |
| M7 | The hard ones: fur you can brush (shells and fins), liquids that truly pour (fluid simulation), cloth that folds on itself | Fur, pouring |

Fabric goes first because it is the hardest to fake and the one you named first. If it works, the four-layer model is proven.

## 5. Loop engineering

### Harness

One orchestrator, a few specialist subagents, and all memory on disk. No agent carries the project in its head between runs.

```
loop/RUN.md       what one run does (the scheduled task's whole prompt is "follow loop/RUN.md")
loop/BOARD.md     the queue: tasks with type, difficulty, status, acceptance checks
loop/ROUTER.md    the routing table: task type and difficulty → agent and model
loop/LOG.md       one line per run: what was done
loop/REVIEW.md    what is waiting for you, with screenshots
CLAUDE.md         conventions every agent reads (short)
.claude/agents/   builder, shader-artist, verifier
scripts/gate.mjs  types + tests + build + size budgets + presets + provenance + screenshot diff
```

One run does this, then ends:

1. Read `BOARD.md`. If a review gate is open or the queue is empty, write one line to the log and stop.
2. Take the top task. Look up its agent and model in `ROUTER.md`. Hand it over with a brief that names the files and the acceptance checks.
3. Run `npm run gate`. The script decides pass or fail, not an agent.
4. Pass: commit to a branch and tick the board. Fail: one retry, then follow the router's escalation rule, then park the task in `REVIEW.md`.
5. At a milestone boundary, open the review gate and write up what to look at.

You come in at the gates, look at the studio, and leave notes in `REVIEW.md`. The orchestrator turns your notes into the next tasks.

The same gate is `npm test` for human contributors and runs in GitHub Actions on every pull request.

### Router

A table, not a model. Each board task carries a type and a difficulty; `loop/ROUTER.md` maps that to an agent and a model. Nothing spends tokens deciding who does the work.

| Task | Agent | Model |
|---|---|---|
| Mechanical (extract, rename, docs, tests) | builder | Haiku |
| Standard feature | builder | Sonnet |
| New shading model or physics | shader-artist | Opus (change to the strongest model in the agent file if a material stalls) |
| Check a result | gate script, then verifier if a judgement is needed | none, then Haiku |

Escalation: a task that fails the gate twice on its routed model gets one attempt one tier up, then is parked for you.

### Keeping it from eating your allowance

Ordered by how much each one saves.

1. **Fresh session per run, not one long loop.** A long `/loop` session resends its whole growing history every turn, and expires after seven days anyway. A scheduled task starts clean each time and reads three small files.
2. **A fixed amount of work per run.** One board task, one subagent, one retry. Cost per run is then roughly constant, and cost per week is runs × that.
3. **A cadence you choose.** Desktop scheduled tasks run hourly at most. Start at two runs a day, read the per-run cost in `/usage` after the first week, then raise or lower it. That number is the throttle.
4. **Cheaper models for most of the work**, through the router, with a turn limit on each agent.
5. **Scripts instead of agents for checking.** Build, tests, pixel diff and size budgets cost no tokens. An agent only looks at one small screenshot per task.
6. **Short briefs and a short `CLAUDE.md`.** Every subagent pays for what it is told to read.
7. **Circuit breakers.** Failures park a task. An open review gate makes every run a one-line no-op. No fan-out workflows and no agent teams (those cost several times more).
8. **A usage guard.** The status line receives your 5-hour and weekly usage percentages. A small script can save them to a file, and the run's first step stops if the weekly figure is above a limit you set (say 60%). This needs testing: the docs confirm the numbers are available but not that a scheduled run can read them.

Not confirmed in the docs: whether `--max-budget-usd` limits subscription usage (it is described for API billing), and whether cheaper models count less against plan limits. The first week's `/usage` numbers will answer the second.

### Limits of the loop

Agents can check that a material builds, fits its budget and matches its last screenshot. They are poor judges of whether velvet looks like velvet. Each material therefore gets reference photographs in the repo and a side-by-side sheet in `REVIEW.md`, and the look is signed off by you at the gate.

## 6. Open-source rules

- **The material preset is the unit of contribution.** A versioned spec (`docs/PRESET.md`), one folder per material under `materials/<family>/<name>/`, picked up by the studio automatically.
- **Provenance for every asset.** Each reference photo and map is listed in `PROVENANCE.json` with its source and licence (CC0 or original work). The gate fails on an unlisted asset.
- **No copied shader code.** Shadertoy's default licence is non-commercial and incompatible with MIT. Techniques are implemented from papers, which are cited in the source. Nothing is pasted from unlicensed sources. Portfolio art and third-party IP stay out.
- **Library guarantees:** reduced motion is respected, a still image can stand in when WebGPU is missing, a lost WebGPU device recovers, and there is a low-quality tier for phones.
- **No telemetry and no network calls** from the library.
- **Project files:** contributing guide, issue templates, changelog with semantic versioning, and a README line saying the project is largely agent-built.
