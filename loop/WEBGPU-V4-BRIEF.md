# New in V2: the brief every Phase 4 row shares

The parity port is done, the owner passed review gate B on 2026-12-01 and V1 (WebGL, GLSL) has been removed: the library is WebGPU only (three.js r187, `three/webgpu` + TSL). A first version of every Phase 4 row is built (`loop/REVIEW.md`, the table under "New in V2"); rows now finish what that table lists as not working. Phase 4 adds what only WebGPU allows (plan: `docs/V2-WEBGPU-PLAN.md` sections 4.2 and 5 "Phase 4"). The orchestrator hands you one row. Read `CLAUDE.md` first, then this file, then your row's line in the plan, then only the code your row needs.

## The owner has not yet chosen which new features become defaults, so nothing a row does may change a picture by default

- **Every new feature is opt-in and off by default.** With it off, every material must draw exactly as it does now: the gate's baselines in `tests/baseline/` must not move. A row that cannot keep that stops and says why.
- How a feature is turned on: an option on what creates the thing (`createStage({ … })`, a harness option, a function of a new entry), plus a switch in the studio's URL (`?<feature>=1`) so it can be photographed. Never a new required field in a preset; an optional preset field needs the schema (`docs/PRESET.md`, `scripts/preset-schema.mjs`) updated and is still off when absent.
- Whether a feature looks right is the owner's call. Do not claim it does. Photograph it off and on, and describe plainly what differs.

## Size

- The budgets are checked by the gate and never changed: base entry 16 KB, base + any one family entry 40 KB (gzipped, without three). Several families have under 1 KB of room (solid 39.3, terrain 39.2, fabric 38.5, loom 38.4).
- So **new code goes in an entry of its own** (`packages/core/src/<feature>/index.ts`, added to `FAMILIES` in `packages/core/vite.config.ts` and to `exports` in `packages/core/package.json`, as `mark`, `blend` and `unlit` are), which a page imports only if it wants the feature. An existing family entry may gain a few lines of hook, no more. `all` imports every entry.

## Several rows run at once in this one folder

- Edit your row's files only (named in your row). Shared files several rows may need a line in (`stage.ts`, `apps/studio/src/main.ts`, `specimen.ts`, `vite.config.ts`, `package.json`): re-read the file just before each edit, add the smallest clearly commented block, and never reformat or move what is there.
- **Do not run `npm run gate`, `npm run build` or `npm run material -- shot`**; do not commit, stash, reset, switch branches or push. The orchestrator gates and commits after your row.
- Checks that build nothing: `npx tsc -p packages/core --noEmit` (and `-p apps/studio` if you touch it); `npx vitest run <your test files>`; `node scripts/devshot.mjs <ids…>` (photographs from the dev server on port 5183, which is running: leave it running; the percent it prints is the distance from the baseline, which must stay 0.00% with your switch off). To photograph with your switch on, write a small script of your own in your scratch folder using `scripts/lib/studio.mjs` (`launchBrowser`, `stillUrl`, `openStill`), saving to `loop/shots/v4-<row>-<id>-on.png` and `-off.png`.
- The gate's browser is Chromium on a software WebGPU device (SwiftShader): compute shaders work there but slowly; keep any default counts small enough that a still frame appears within a few seconds, with the full count on the high tier only.
- Do not touch ports 5184, 5191, 5197, 5241 or any process that is not yours. Do not judge speed by counting frames: other projects share the GPU. If your row has a cost, say what it should be measured with (`npm run fps`, GPU timing) and leave the measurement to the orchestrator.

## Rules that always hold

- **No copied shader code.** Implement from the papers the plan names and cite them in a comment above the code.
- No new dependencies. No network calls. Honour reduced motion (`motionOff()`), pause off screen, cap pixel ratio at 2.
- A compute pass or extra render pass must stop when the stage is still, off screen or disposed, and must free what it made on `dispose`. Device loss remakes the renderer: anything you keep on the GPU must be remade with it (see how the bake does it, `packages/core/src/depth/node-bake.ts`).
- Keep loops as TSL `Loop`s over a runtime index; no derivatives or implicit-level sampling inside per-pixel branches (WGSL's uniformity rule); name every uniform read inside a layout function.
- Comments say what a thing is and why, in plain English. Tests beside the package in `test/` for anything that is arithmetic (a solver step, a hash grid, a kernel): pure functions, tested on the CPU.

## Report (plain facts, under 300 words)

Files written or changed; how the feature is turned on; what was photographed off and on, with the file names and what differs in plain words; tests and their last lines; the entry's size if you can tell; what is unfinished, unverified or failing; any edit outside your row's files.
