# Contributing a material

This page is for someone who has never seen the repository and wants to add a material: a new kind of stone, a cloth, a lacquer, a lichen. It says what a material is, the two ways to make one, the rules a pull request is checked against, and a checklist. The wider rules for the project are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## What a material is

A material is one folder, `materials/<family>/<id>/`, holding a `preset.json`: a few hundred bytes of settings that the engine turns into a surface drawn in the shader. There are no photographs or texture files behind most of them; the grain, the weave, the relief and the wear are all worked out from numbers.

- `<family>` is one of twenty: fabric, stone, wood, metal, glass, wax, liquid, animal, fish, fruit, leaf, paper, leather, ceramic, gem, plant, paint, weather, synthetic, food.
- `<id>` is the folder name, in kebab-case (`weathered-tuff`), unique across every family.
- `structure.type` in the preset says which shader draws it (`stone`, `weave`, `coating`, `nature` and 22 others). Each type has its own fields, and the engine entry that registers it (`@natural-textures/core/solid` for stone, and so on).
- The format is in [PRESET.md](PRESET.md). Every field is also described, with its range, default and one line of help, by `@natural-textures/schema`; `npm run material -- fields <id>` prints them for a material.

The gate (below) photographs every material and keeps a baseline screenshot and a poster for each, so a new material comes with a picture of itself.

## Setting up

```bash
npm install
npm run dev          # the studio, http://localhost:5183
```

Pick materials on the left, change them with the inspector on the right, and try them on different shapes and lights. The studio is the quickest way to see what each field does.

## Route 1: a new preset on an existing structure type

Most materials are this: a new set of numbers for a shader that already exists. Terracotta is a clay with different settings; a blue linen is a linen with a different warp colour. No code changes.

```bash
npm run material -- list stone                       # what exists, with each one's structure type
npm run material -- new stone weathered-tuff         # a minimal stone with relief and a little wear
npm run material -- new stone weathered-tuff --from sandstone --name "Weathered Tuff"   # or start from a copy
npm run material -- show weathered-tuff --fields     # every field it has: value, range, default
npm run material -- set weathered-tuff surface.color '#b9a98e' depth.amount 0.7 wear.pitting 0.4
npm run material -- set weathered-tuff description "Volcanic tuff, soft and pitted, weathered by rain."
npm run material -- shot weathered-tuff              # writes loop/shots/weathered-tuff.png: open it and look
npm run material -- shot weathered-tuff --light raking --zoom 4   # closer, under a light that shows relief
```

`new` refuses an id that is taken, not kebab-case, or a family or type it does not know, and lists the valid ones. Without `--from` it uses the family's usual structure type (`--type` picks another) and, where that type draws relief, starts with a `depth` block and some wear. `set` checks and clamps every value through the schema and refuses to write a preset the engine would reject. `validate` checks one material or all of them. The full command line is in [AGENTS.md](AGENTS.md).

You can also edit in the studio: change the fields in the inspector, then **Save as new…** (only in `npm run dev`) writes a new folder. Either way, change one idea at a time and look at a shot after each.

When it is done:

```bash
node scripts/materials-doc.mjs   # adds it to docs/MATERIALS.md (generated; the gate fails if it is stale)
npm run gate                     # every check; saves the new material's first baseline and its poster
```

## Route 2: a new look that needs shader code

Some looks no existing type can reach: paper fibres, glaze crackle, a feather's barbs. That is a change to the engine, and a larger one.

- **Prefer extending an existing type** when the physics is the same (new fields on `stone` made brick, travertine and basalt possible). Add a new `structure.type` only when it is not.
- **Where the code goes.** The shader goes in `packages/core/src/tsl/` as TSL functions (three's node language, from `three/tsl`; each a layout `Fn`, so three emits it once), not GLSL: the engine draws with WebGPU only, and `onBeforeCompile` is not run. The type is registered with `registerStructure` and a `node` function in an engine entry (`packages/core/src/<entry>/index.ts`; see "A family on the living harness" in [AGENTS.md](AGENTS.md)), together with its parameter code and its validator. Its fields go in `packages/core/src/preset.ts` (the types), in `packages/schema/src/fields.ts` (so the inspector shows sliders and `material set` can change them) and in [PRESET.md](PRESET.md). `docs/preset.schema.json` is written from the schema by `node scripts/preset-schema.mjs`.
- **Relief goes through the shared depth layer** (`packages/core/src/depth/` and `tsl/depth.ts`): your type supplies a height function, and the layer does the displacement, parallax, self-shadow, occlusion and the wear (dust in the hollows, rubbed edges, chips, scratches, pits). This is the point of the engine: a material should have real relief that catches the light, not a flat glossy picture. The height is baked into a map (`depth/node-bake.ts`); never evaluate it in a per-pixel loop.
- **A new family** (a new folder under `materials/`) must be added wherever families are listed: `FAMILIES` in `packages/core/src/preset.ts`, in `packages/schema/src/fields.ts`, the studio's `KIND` names in `apps/studio/src/catalog.ts`, and the docs.
- **A new entry** (`packages/core/src/<name>/index.ts`) must be added to the `exports` of `packages/core/package.json`, the entry list in `packages/core/vite.config.ts`, the entry list in `scripts/gate.mjs` (the list only, never the budget numbers), the element's `FAMILY` map in `packages/element/src/index.ts`, and `STRUCTURE_ENTRIES` in `packages/core/src/registry.ts` (which maps each type to the entry that draws it).
- **Tests** go beside each package in its `test/` folder.

Read two existing types of the nearest kind, and the code behind them, before writing anything.

## The rules that matter

**Procedural only.** Materials are generated in code. If one truly needs a map (a picture), make it in code, or use your own photograph or a CC0 one, and list it in `PROVENANCE.json` at the repository root with its `source` and `licence` (CC0, or original work). The gate fails on any picture or map under `materials/` that is not listed. No brand or franchise artwork, and nothing whose licence you do not know. CC0 scans to compare against (not to ship) can be fetched with `npm run references -- fetch`; `npm run references -- sheet <id>` puts your shot beside the scan.

**No copied shader code.** Never paste from Shadertoy or from anywhere without a licence that allows MIT reuse (Shadertoy's default does not). Implement from papers or first principles, and cite the source in a comment above the code, as the existing shaders do.

**Speed: 240 frames a second.** Every material should draw at 240 fps or more at zoom 1 on the high tier, on the reference machine (an Apple M4 Max). The gate's software renderer says nothing about speed, so measure on a real graphics card after any shader change, with `npm run dev` running:

```bash
npm run fps -- weathered-tuff               # just this one (add --zoom 3 for close up; the target there is 120)
npm run fps -- --check                      # every material; exits 1 if any is under the line
```

Report every number honestly. On other hardware, measure the existing materials first and compare (`--min n` sets the line). A busy machine reads slow: check `uptime` and note the load beside the numbers. The first seconds after a page loads read falsely fast while shaders compile; `fps.mjs` waits for that.

**Size budgets.** Measured gzipped, without three.js, by the gate: the engine's base entry 16 KB; the base plus any one other entry 40 KB; a material folder 400 KB. The base and the base with `/fabric` are full, to within a few bytes, so new code does not go there: put it in the entry of the family that uses it, or a new entry. Even a new structure type adds a few bytes to the base (its line in `STRUCTURE_ENTRIES`), so ask in the pull request before adding one.

**Do not change other materials.** If the gate's screenshot of an existing material differs, find out why. `npm run gate -- --update` accepts the present screenshots as the new baselines; use it only when a look was meant to change, and say which and why in the pull request. A new material does not need it: its first baseline and poster are made by the plain gate.

**Do not claim a look is right.** Whether a material looks like the real thing is the maintainer's call. Show the shot (attach `loop/shots/<id>.png`, and a close-up) and say plainly what is weak: visible tiling, banding, a seam, blown highlights, moiré, a flat grey blob. If you have a photograph of the real material, attach it too.

**The library's guarantees** hold for any code you add: honour reduced motion, pause off screen, cap the pixel ratio at 2, return null rather than throw when WebGPU is missing, make no network calls, and add no dependencies to `packages/core`.

## The gate

```bash
npm run gate        # the same as npm test
```

It runs the type checks, the unit tests, the build, the size budgets, the preset and provenance checks, a screenshot of every material against its baseline, and the studio, element and export checks. A change is done only when it ends with `GATE PASSED`. It takes a few minutes, longer on a busy machine.

## Pull request checklist

- [ ] The folder is `materials/<family>/<id>/` and `npm run material -- validate <id>` says `ok`.
- [ ] `name`, `description` (one line: what it is) and `technique` (two or three words: how it is made) are filled in.
- [ ] It has relief where the real material has it (`depth`, `wear`), not only colour.
- [ ] Any picture or map in the folder is listed in `PROVENANCE.json`, CC0 or original work.
- [ ] Shader code, if any, is your own, with the papers it follows cited in comments.
- [ ] `node scripts/materials-doc.mjs` was run after the last change.
- [ ] `npm run gate` ends with `GATE PASSED`; the new baseline (`tests/baseline/`, the pictures the gate compares against) and poster are committed.
- [ ] No existing baseline changed, or each change is listed with its reason.
- [ ] After shader changes: `npm run fps -- <id>` numbers in the description, with the machine and its load.
- [ ] The shot (and a close-up) attached, with what is weak said plainly.
