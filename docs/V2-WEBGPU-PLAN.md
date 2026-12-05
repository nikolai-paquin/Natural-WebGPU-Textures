# V2: Natural Textures on WebGPU

Written 2026-12-01. Status: **waiting for the owner's approval**. Nothing in the engine has been changed.

Settled by the owner, not reopened here:

- The engine is ported fully to WebGPU as V2, to get more detail and better models than WebGL2 allows.
- V2 is **100% WebGPU** (2026-12-01): no WebGL2 backend. Where WebGPU is missing, the stage returns `null` and the page's poster or loop shows, as it does today where WebGL is missing.

Every statement below about this codebase or about three.js is marked **[checked]** (counted or run by me on this machine, three 0.187.0, Playwright 1.64.0 with Chromium 156, macOS, M4 Max) or **[not verified]**. The experiment sources are kept outside the repo in the session notes folder, `v2-webgpu-experiments/`.

## 1. What has to change (counted)

| Thing | Count | Note |
|---|---|---|
| GLSL in `packages/core/src/glsl/` | 16,791 lines in 66 files, 107 exported chunks | [checked] |
| Preprocessor branches in those chunks | 348 (`#if`, `#ifdef`, `#ifndef`), 30 `#define` | A kind is chosen by a define today [checked] |
| GLSL structs, `out`/`inout` parameters, `for` loops | 19, 55, 179 | [checked] |
| Derivatives and explicit-level texture reads | 67 `dFdx`, 67 `dFdy`, 12 `fwidth`, 10 `textureLod`, 6 `textureGrad`, 15 `discard` | See risk R2 [checked] |
| Files that patch three's shader through `onBeforeCompile` | 29 in `src` (31 mention it; `patch.ts` and `registry.ts` only describe it) | 28 in core, `apps/studio/src/model.ts`, `packages/fluid/src/pour.ts` [checked] |
| Points of three's shader patched | `common` 79, `normal_fragment_maps` 35, `roughnessmap_fragment` 27, `lights_physical_fragment` 26, `color_fragment` 26, `lights_physical_pars_fragment` 20, `begin_vertex` 20, `metalnessmap_fragment` 19, others under 10 | The 20 that rewrite the per-light code are the hard ones [checked] |
| `ShaderMaterial` users | 3: `core/src/surface.ts`, `core/src/depth/bake.ts`, `studio/src/specimen.ts` | [checked] |
| Source files naming `WebGLRenderer`, `WebGLRenderTarget`, `WebGL3DRenderTarget` or `readRenderTargetPixels` | 13: core `stage.ts`, `depth/bake.ts`, `depth/layer.ts`, `mark/apply.ts`, `fabric/material.ts`, `metalwork/material.ts`, `organic/scales.ts`, `sheet/material.ts`, `textile/material.ts`; studio `compose.ts`, `media.ts`, `model.ts`, `tiled.ts` (plus 4 tests) | [checked] |
| Material harnesses | 15 `material.ts` files; the `living` harness (`addLiving`) serves 27 family entries | Port one harness, and 27 families are left with only their height and colour chunks [checked] |
| Structure types used by presets | 56, across 465 presets; 380 presets have a `depth` block, 239 `wear`, 7 `relief`, 4 `blend`, 3 `mark`; behaviours: 381 rigid, 44 cloth, 31 soft, 9 viscous | [checked] |
| Engine entries | 43 families + `relief`, `flat`, `mark`, `shapes`, `blend`, `unlit`, `norepeat`, `all`, `glsl` | [checked] |
| Size of each package's `src` | core 30,229 lines (223 files, 43 tests), studio 6,402 (33 files, 10 tests), schema 1,985, element 817, fluid 571, bake 171, r3f 28 | [checked] |
| Gate baselines | 475 PNGs in `tests/baseline` | [checked] |

What carries over without change: the presets (`materials/**/preset.json`), `docs/PRESET.md`, `packages/schema`, the validators, the params functions (preset to numbers: pure TypeScript), `packages/bake` (pure arithmetic on pictures, no three.js), the studio's interface, the CPU solvers (Verlet cloth, comb field, height field, position based fluid) until section 4 replaces them. [checked by reading; the bake package has no three.js dependency]

## 2. The unknowns, settled by experiment

### 2.1 Can the gate's headless Chromium run WebGPU? Yes. [checked]

| Launch settings | `navigator.gpu` adapter | three's backend | Same picture twice |
|---|---|---|---|
| The gate's today (`--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`) | none | three falls back to WebGL2 by itself | yes |
| The gate's + `--enable-unsafe-webgpu` | SwiftShader (software, `isFallbackAdapter`) | **WebGPU** | yes |
| The fps script's (`--use-angle=metal --enable-gpu`) | Apple Metal 3 | **WebGPU** | yes |
| New headless (`channel: 'chromium'`), no flags | Apple Metal 3 | WebGPU | yes |

- One flag added to `launchBrowser()` in `scripts/lib/studio.mjs` gives the gate a software WebGPU device. `page.screenshot()` captures a WebGPU canvas. [checked]
- Software WebGPU against Metal WebGPU, same scene: 0.00% of pixels over the gate's threshold (0.12), largest single-channel difference 89 on a few edge pixels. [checked on one simple scene]
- "Same picture twice" means two runs on this machine. Whether SwiftShader's WebGPU gives the same pixels on GitHub's Linux runners (`.github/workflows/ci.yml`) is **[not verified]**.
- How long 475 shots take on software WebGPU is **[not verified]**: first use of each pipeline cost 400 to 580 ms in the experiment, against 5 ms on Metal.

### 2.2 What does TSL cost in bytes?

- **The engine's own code:** 11 chunks that three's transpiler turns into TSL whole (noise, fur, weave, sheet height and others), minified and gzipped with three external: 9,783 bytes as GLSL strings, 11,200 as TSL, **×1.14** (from ×0.98 to ×1.42 per chunk). [checked; machine-made TSL, not hand-written, and not run]
- Consequence for the budgets: the base (13.5 KB, little shader code) should stay under 16 KB. Fabric and terrain (38.7 KB of 40) will probably cross 40 KB if their shader code grows by 14%. **[estimate, not measured]**; the spike measures a real family.
- **three.js itself**, which the budgets leave out but a page downloads: a minimal page (renderer, physical material, lights, shadow, environment) is **136.5 KB gzipped on `WebGLRenderer`, 229.7 KB on `WebGPURenderer` + TSL**, 93 KB more. [checked] Part of that is three's WebGL2 fallback backend, which `WebGPURenderer` imports whether used or not; building the renderer from `Renderer` + `WebGPUBackend` directly might shed it. **[not verified]**

### 2.3 Render targets, readback, the relief bake [checked on software and Metal WebGPU]

- `await renderer.init()` must finish before the first draw. `renderAsync()` is deprecated since r181: call `init()` once, then the plain `render()`.
- Reads are asynchronous: `await renderer.readRenderTargetPixelsAsync(target, x, y, w, h, textureIndex, faceIndex)`. RGBA8 gives `Uint8Array`, half float `Uint16Array`, float `Float32Array`; single-channel `r16float` and `r32float` targets render and read back. On Metal a 64×32 read took about 1 ms.
- An `UnsignedShortType` RGBA target fails (three maps it to `RGBA16Uint`, which a float-output shader cannot draw into). The 16-bit height export must render to `r16float` or `r32float` and convert on the CPU.
- `RenderTarget3D` drawn slice by slice (`setRenderTarget(target, slice)` + a `QuadMesh`) works and reads back: the object-space relief bake keeps its shape. `RenderTarget`, `RenderTarget3D` and `QuadMesh` replace `WebGLRenderTarget`, `WebGL3DRenderTarget` and the bake's own quad.
- The bake draws into a texture and never reads back, so it stays synchronous. It may no longer be able to run in the middle of drawing the scene, as it does now ("as three's own Reflector does"): **[not verified]**; plan for it to run before the frame.
- Compute works: a storage buffer written by a compute pass and read back with `getArrayBufferAsync` (2.5 ms on Metal for 4,096 elements). A `vec3` storage element is padded to 4 floats.

### 2.4 Can the family shading be expressed? Yes. [checked]

- The 20 patches into three's per-light code (wrapped diffuse, per-light glints, light through a body, self-shadow) map onto a subclass of `PhysicalLightingModel` overriding `direct()`, returned from the material's `setupLightingModel()`. Tested with a wrap term and a glint, no errors.
- `positionNode` displaces the mesh, and the shadow pass follows it without a second material (today the depth layer hands the shadow pass a material of its own).
- `wgslFn` (a raw WGSL function) works under WebGPU. Since V2 is WebGPU only, raw WGSL is allowed where it is plainly better (see 3.2).
- three's own GLSL-to-TSL transpiler (`three/addons/transpiler`) is **not** the port: of the 107 chunks, 51 fail to parse, and for the rest it evaluates the preprocessor and silently drops every branch not taken, so a chunk with ten kinds comes out with one. It is usable on small leaf functions only. The port is done function by function by agents and checked numerically (section 6).

### 2.5 Who runs WebGPU today [from web.dev, Nov 2025, and the gpuweb implementation-status wiki, edited May 2026; not tested by me on any device]

| Browser | WebGPU |
|---|---|
| Chrome and Edge, desktop | Yes (since 113) |
| Chrome on Android | Yes from 121, on Android 12 or later with Qualcomm or ARM GPUs; other GPUs added later |
| Safari on macOS, iOS, iPadOS, visionOS | Yes from version 26; earlier iPhones' systems have none |
| Firefox | Windows from 141, Apple Silicon Macs on macOS 26 from 145; Linux, Android and Intel Macs in progress, Android expected during 2026 |

The share of visitors this covers is **[not verified]** (no trustworthy figure found). Visitors without WebGPU get the poster or loop that `<natural-texture>` already has (`showing`: live, poster, loop or none) and that `createStage`'s `poster` option already keeps when it returns `null`. Because three's `WebGPURenderer` silently switches to WebGL2 when there is no adapter, the stage must ask for the adapter itself first and return `null` rather than let three fall back.

## 3. Target architecture

### 3.1 Packages and entries

- **One line of code, replaced in place on a branch.** V2 is built in the same packages and entries; the WebGL code is removed family by family as each is ported. 0.1.x stays as it is on `public` for anyone on WebGL. Building V2 beside V1 inside one package would double every entry against the size budgets and keep two registries alive, for no gain: the baselines (PNG files) are what V1 is compared against, not V1's running code.
- **The gate must pass throughout.** A list, `loop/v2-ported.json`, names the structure types ported so far. The gate photographs and compares only materials whose type is on it and prints how many are still to come; the studio lists the rest as "not yet ported". A row's last act is adding its types to the list. (This changes the gate's logic, not its budgets.)
- **Entries keep their names:** `@natural-textures/core` (base), one per family, `/all`, `/relief`, `/flat`, `/mark`, `/blend`, `/shapes`, `/unlit`, `/norepeat`. The package names stay unless the owner decides otherwise (decision D6).
- **`@natural-textures/core/glsl` goes.** WebGPU does not take GLSL. In its place `@natural-textures/core/tsl` exports the same building blocks (noise, iridescence, candle, weave and the rest) as TSL functions, usable in any three.js WebGPU project without the engine. `docs/NO-REPEAT.md` and `/norepeat` are rewritten against it.
- **three.js** stays a peer dependency, imported as `three/webgpu` and `three/tsl`. The range must rise from `>=0.170` to `>=0.187` (the version everything here was checked on); TSL changes between releases, so the upper bound stays tight and each new three release is tried before it is allowed.
- **No new dependencies** in `packages/core`: none are needed.

### 3.2 How a material is written

- `createMaterial(preset)` returns a `MeshPhysicalNodeMaterial` in place of a `MeshPhysicalMaterial`. The surface block sets the same properties (colour, roughness, metalness, sheen, clearcoat, transmission, ior, dispersion, iridescence, anisotropy, emissive).
- A structure handler keeps its shape, `registerStructure(type, { apply(material, preset, context), validate })`, and `STRUCTURE_ENTRIES` is unchanged. Inside `apply`, in place of string patches it sets nodes: `positionNode` (displacement), `colorNode`, `roughnessNode`, `metalnessNode`, `normalNode`, `opacityNode` or a discard, `clearcoatNode`, `sheenNode`, and where a family changes how each light lands, a lighting model (2.4). `patch.ts` (find and replace in three's source, the cause of the "patch found nothing" class of bug) is deleted.
- **TSL is the default language.** Each GLSL function becomes a TSL `Fn` with the same name, the same comment and the same citation above it. A `#define` that chooses a kind becomes an ordinary `if` in JavaScript when the graph is built, so only the chosen kind's code reaches the GPU, as now. The per-kind caches some chunks keep (`naKey`, `naLast`: "the colour reuses the last height") become plain variables. Structs become `struct()`; an `out` parameter becomes a returned struct.
- **Raw WGSL (`wgslFn`) where it is plainly better**: a leaf function with no kinds that is smaller or compiles faster as a string. The spike measures both forms on the depth layer's hot loop and sets the rule (row W0-04).
- Uniforms become `uniform()` nodes held by the handler; the pool, the stage and the studio's inspector update `.value` as they update `uniforms.x.value` now. `customProgramCacheKey` goes: three keys pipelines on the node graph.
- **The stage** (`createStage`) keeps its options and methods. It asks for a WebGPU adapter; with none it returns `null` at once (poster kept), as now for WebGL. With one, it returns the `Stage` synchronously and draws its first frame when `renderer.init()` resolves; `stage.ready` (new, a promise) says when. Lights, the four rooms (`PMREMGenerator` from `three/webgpu`), the key light's shadow, pixel-ratio cap, pause off screen and reduced motion carry over. "A lost WebGL context recovers" becomes "a lost device recovers" (`renderer.onDeviceLost`): **[not verified]** how three 0.187 behaves here.
- **Library guarantees** stay as written in `CLAUDE.md`, with "WebGL" read as "WebGPU": null instead of throwing, no network calls.

### 3.3 Presets, schema, registry

No preset changes for parity: format version stays, every field means what it means now. New-in-V2 features (section 4) add optional fields with defaults that reproduce the parity look, each added to `preset.ts`, the validator, `packages/schema` and `docs/PRESET.md` as any field is today.

## 4. What V2 gains

Plainly: switching API does not by itself make any material look better. A straight port gives the same pictures. The gains come from four things WebGPU has and WebGL2 lacks (compute shaders, storage buffers and textures, pipelines compiled off the main thread, GPU timers) and from the room a rewrite gives. WebGPU has no tessellation or geometry stage, and its default limit of 16 sampled textures per stage is the same as WebGL2's, so neither of those is a gain.

### 4.1 Straight port to parity (no visible gain)

All 465 materials, the stage, bake, export, picture mode, fluid, element, r3f, studio. Side benefits that come free:

- No shader-string patching, so no patch can silently miss.
- Pipelines can be built without blocking the page (`compileAsync`). Today a compile blocks outright (dragon-hide's second program stalls the page for about eight and a half seconds, per `scripts/fps.mjs`). How much V2 saves is **[not verified]**; the spike measures it.
- The shadow pass follows displacement by itself.

### 4.2 New in V2

Costs are estimates until each row measures them; none is verified.

| Gain | What it replaces | Technique (to implement from the papers, cited in code) | Families | Speed cost | Size cost |
|---|---|---|---|---|---|
| **Relief maps in 16-bit, larger, with baked occlusion** | RGBA8 maps, parallax and self-shadow at map resolution | `rg16float`/`rgba16float` targets (filterable in core WebGPU); a compute pass adds horizon angles for self-shadow (Max, "Horizon Mapping", 1988) and ambient occlusion to the map | All 380 presets with `depth` | Bake once per relief change; per pixel fewer shadow taps than the 6 marched now | About 1 KB shared |
| **Real geometry in place of flat parallax** | Parallax for everything finer than the mesh | Specimen meshes 4 to 16 times denser on the high tier, displaced by the baked large relief (already done "where the mesh is dense enough"); parallax kept only for the fine relief; true silhouettes on stone, bark, hide, bread crust | solid, living-harness families, terrain, masonry, relief panels | Vertex cost: 0.3 to 1.5 million triangles on the high tier, phones keep today's meshes | Near nothing (geometry is made in code) |
| **Cloth simulated on the GPU** | 40 × 48 Verlet on the CPU | XPBD (Macklin, Müller, Chentanez, 2016) in compute at about 200 × 240, self-collision by a hashed grid; real small folds, cloth that folds on itself (PLAN's M7) | fabric, loom, textile (44 cloth presets) | One compute pass per substep; frees the CPU; cloth's accepted floor (95 to 198 fps) may rise or fall, measured | About 3 KB in `/fabric` |
| **Fur and hair as strands** | 12 to 24 shells with alpha test (each covered pixel shaded up to 25 times) | Guide hairs simulated in compute (Müller et al., "Fast Simulation of Inextensible Hair and Fur", 2012), drawn as camera-facing ribbons with a hair lobe (Marschner et al., 2003; d'Eon et al., 2011); the comb field drives the guides | fur (14 presets), plumage barbs, litter's grass, terry and velvet pile, the cloth's fibre halo | Likely faster than shells at equal coverage (one layer of overdraw), unproven | About 4 KB in `/fur` |
| **Liquid that pours, on the GPU** | 1,200 particles on the CPU, marching tetrahedra on the CPU | Position based fluids (Macklin and Müller, 2013, as now) in compute at 50,000 to 200,000 particles; surface by screen-space fluid rendering (van der Laan, Green, Sainz, 2009) | liquid, flow, the `pour` specimen (`packages/fluid`) | A compute pass plus two screen passes | About 4 KB in `fluid` |
| **Light through a body, properly** | Wrapped diffuse and a per-light glow term | Separable screen-space subsurface scattering (Jimenez et al., 2015) as a pass after lighting | wax, fruit, leaf, skin, confection, jade-like gems | One extra half-resolution pass on those materials only | About 2 KB shared by the families that use it |
| **Better specimen and garment models** | The studio's swatch, drape, knot, crystal, leaf, flower, fruit, fish, card | Original models made in code or by the owner (provenance rule applies: CC0 or original); a garment draped by the GPU cloth when it loads | The studio and the element's shapes | Triangle count | Per model, inside the 400 KB material rule or a new one for models (decision D9) |
| **GPU timing in `npm run fps`** | Counting animation frames | Timestamp queries (three's `TimestampQueryPool`; needs the `timestamp-query` feature) give milliseconds per pass | The speed rule itself | None at run time | None |
| **More layers per material** | One height field plus wear | Array textures and storage buffers let a material stack several baked layers (base, growth, wear, mark) and blend them per pixel without recompiling | blend, mark, wear | One or two more taps per pixel | Small |

Each new feature is WebGPU only by nature and replaces its V1 technique outright (no fallback path to keep), once the owner has signed its look.

## 5. Order of work: board rows

Row format as `loop/BOARD.md`: `id · type/difficulty · what · files · acceptance`. One row per background agent; the orchestrator verifies (gate log, `git status`, the sheets), writes the Done line and commits. Rows inside a phase that touch different files can run side by side. Every row ends with `npm run gate` printing `GATE PASSED`; shader rows also run `npm run fps -- <ids>` and report load average beside each number.

### Phase 0: the spike (then stop for the owner)

- **W0-01 · chore/standard · The gate on WebGPU.** Add `--enable-unsafe-webgpu` to `launchBrowser()`; the gate asserts the studio's backend is WebGPU and fails otherwise; add `loop/v2-ported.json` (empty) and make the shot, poster and live checks skip materials whose structure type is not on it, printing the count; v2 baselines go to `tests/baseline-v2/`, `tests/baseline/` is left untouched as the V1 reference. · `scripts/lib/studio.mjs`, `scripts/gate.mjs` (no budget numbers), `scripts/material.mjs` · Gate passes with nothing ported and says "0 of 56 structure types ported".
- **W0-02 · feature/hard · The stage on `WebGPURenderer`.** Adapter check and `null`, `init()`, `stage.ready`, lights, rooms, shadow, tiers, pause, reduced motion, device loss; plain `createMaterial` as `MeshPhysicalNodeMaterial`; the studio waits on `ready` before setting `window.__ready`. · `packages/core/src/stage.ts`, `material.ts`, `lc-env.ts`, studio `main.ts` · The two presets with no structure are on the ported list; their shots are compared with their V1 baselines and the differences reported in numbers (not judged); `createStage` returns `null` without console output in a browser launched without WebGPU.
- **W0-03 · test/hard · The parity harness.** A dev tool that evaluates a V1 GLSL function (in a bare WebGL2 context, test-only) and its TSL port (WebGPU) over the same grid of points with the same numbers, into float targets, reads both back and reports the largest and the 99.9th-centile difference. · `scripts/parity.mjs`, `packages/core/test/` · Run on `NOISE` and `NOISE3` ported to TSL: differences reported; harness documented in `docs/AGENTS.md`.
- **W0-04 · shading/hard · The depth and wear layer.** `DEPTH_PARS`, `DEPTH_VERTEX`, `DEPTH_FRAG`, `DEPTH_BAKE` (584 lines), `depth/layer.ts`, `depth/bake.ts` on `RenderTarget`/`RenderTarget3D`/`QuadMesh`, baked before the frame; the parallax march's loop written both as TSL and as `wgslFn`, the faster and smaller kept and the rule written into this document. · `packages/core/src/depth/`, `src/tsl/depth.ts` · Parity harness on the summed relief for three presets; bake time and bytes reported from `bakes()`.
- **W0-05 · shading/hard · The living harness and one family.** `living/material.ts` with a `PhysicalLightingModel` subclass (wrap, glint, glow, self-shadow), `solid-core`, and `tanned` (2 materials: ostrich and tooled leather). · `packages/core/src/living/`, `src/tanned/`, `src/tsl/` · Both materials on the ported list; parity harness on `TANNED_HEIGHT` and `TANNED_COLOUR`; sheet V1 | V2 | difference for the owner.
- **W0-06 · judge/standard · The spike's numbers.** fps for the two tanned materials against their V1 readings; gzipped size of base and base + `tanned` against V1's; first-frame and compile time; the share of differing pixels; gate duration per shot on software WebGPU. · `loop/REVIEW.md` · A table, and the review gate opened.

**Review gate A.** The owner looks at the sheet and the table and decides go or stop, the difference bands (section 6) and the budget questions (D3). Stop conditions are in section 8.

### Phase 1: shared pieces

- **W1-01 · feature/standard · `@natural-textures/core/tsl`**: the entry, its exports, the build (the `glslComments` Vite plugin goes; comments in TSL are stripped by the minifier), `/glsl` removed from `package.json`, `vite.config.ts` and the gate's entry list. · Gate's size check lists `/tsl`.
- **W1-02 · shading/standard · Finish and unlit** (`finish.ts`, `unlit/`). · The gate's "finish and unlit" check passes on ported materials.
- **W1-03 · shading/hard · Blend** (`blend/`, 171 lines of GLSL; rust, moss, frost and the rest growing over a material). · The 4 blend presets' types ported or queued; "blend amount" check passes.
- **W1-04 · shading/hard · Mark** (`mark/`, 232 lines; canvas raster stays, `apply.ts` to nodes). · The 3 mark presets; mark tests.
- **W1-05 · shading/standard · No-repeat, flat cover, relief panels, shapes** (`norepeat/`, `flat/`, `relief/`, `shapes/`). · "element flat" and relief shots.
- **W1-06 · feature/standard · Picture mode** (`surface.ts`: a `ShaderMaterial` today, a `NodeMaterial` with the candle light). · The one picture preset and the studio's "own picture" check.

### Phase 2: the families

One row per entry: its GLSL chunks to TSL, its `material.ts` or its use of a harness, its tests, its types added to the ported list. Acceptance for each: parity harness on its height and colour functions inside the band; every material of its types shot and compared with its V1 baseline; fps for each against its V1 reading; entry size reported; a sheet for the owner.

- **W2-01 … W2-26 · shading/standard · The living-harness families**, smallest first, each its own row: plumage (3 materials), skin (4), flow (4), insect, jewel, fungus, cordage (5 each), marine, litter (6), reptile, shell, hide, mineral, grove, rock (7 each), bakery, confection, technical, frozen (8 each), interior (10), orchard, foliage, polymer (11 each), pantry, terrain (13 each), lumber (15). (`tanned` was the spike.)
- **W2-27 · shading/hard · solid** (stone 35, metal 28, wood 6: the largest by materials).
- **W2-28 · shading/hard · fabric**: weave, knit, the cloth shading and the fibre halo (`fuzz.ts`); the Verlet solver stays on the CPU for parity (15 weave presets; cloth's accepted rates are its floor).
- **W2-29 · shading/hard · loom** (21) and **W2-30 · textile** (8).
- **W2-31 · sheet** (paper 8, leather 8), **W2-32 · ceramic** (clay 2, glaze 4), **W2-33 · coating** (12), **W2-34 · timber** (8), **W2-35 · nature** (13), **W2-36 · masonry** (9), **W2-37 · metalwork** (9): shading/standard each.
- **W2-38 · shading/hard · lucent** (glass 14, crystal 7, wax 4, ice 2): transmission, dispersion and the light-carrying gallery through three's node transmission. The likeliest family to differ visibly.
- **W2-39 · shading/hard · gem** (8): refraction inside cut stones.
- **W2-40 · shading/hard · organic** (leaf, petal, fruit, scales: 16) including `organic/scales.ts`, which uses a render target.
- **W2-41 · shading/hard · liquid** (honey, mercury, molten, fluid: 9) with `liquid.ts`, `fluid.ts`, the height and heat fields (CPU, unchanged).
- **W2-42 · shading/hard · fur** (14): the shells as they are (instanced, alpha test) for parity.

### Phase 3: everything round the engine

- **W3-01 · feature/hard · Studio export**: maps, the 16-bit height (through `r32float` and a CPU conversion, see 2.3), engine packs, GLB, stills; every read made asynchronous. · `apps/studio/src/packs.ts`, `png.ts`, `compose.ts`, `media.ts`, `model.ts`, `tiled.ts`, `specimen.ts`, `own.ts`, `snippets.ts` · The gate's "export maps and still" and "export model" checks; exported maps of 5 materials compared byte-for-tolerance with V1's exports.
- **W3-02 · feature/standard · `packages/fluid`** on node materials (`pour.ts`), solver unchanged. · The 9 `-pour` shots.
- **W3-03 · feature/standard · `packages/element`**: adapter check in `#decide`, `showing` falls to poster or loop without WebGPU, `ready`. · The gate's five element checks; `delivery.browser.mjs` run once with WebGPU and once without.
- **W3-04 · chore/standard · `packages/r3f`** (28 lines): works with R3F's WebGPU canvas. **[not verified]** that R3F 9.8 takes a `WebGPURenderer`; the row finds out and says so.
- **W3-05 · chore/standard · Studio remainder**: cost line, fps overlay, "Copy code" snippets (imports from `three/webgpu`), frameworks snippets, the "not yet ported" list removed. · "studio api", "inspector", "walk-through" checks.
- **W3-06 · chore/standard · Docs and rules**: README, `docs/GETTING-STARTED.md`, `STAGE.md`, `NO-REPEAT.md`, `DESIGNERS.md`, `CONTRIBUTING-MATERIALS.md`, `AGENTS.md`, package descriptions and keywords, `CHANGELOG.md`; a proposed wording for `CLAUDE.md` and `PLAN.md` left in `loop/REVIEW.md` (the owner's files). `examples/` updated.
- **W3-07 · chore/standard · Remove V1**: `patch.ts`, `src/glsl/`, the parity harness's WebGL half, `tests/baseline/` replaced by `tests/baseline-v2/`. Only after review gate B.

**Review gate B (parity).** 56 sheets, one per structure type, V1 | V2 | difference; the fps table against `loop/shots/fps-after2.txt`; sizes. The owner signs the look and the new baselines.

### Phase 4: new in V2 (order is the owner's, D8; this is the suggested one)

Each is a `shading/hard` or `physics/hard` row ending at its own review, since each changes a look on purpose (baselines updated with `--update`, said in the commit message).

- **W4-01 · GPU timing in `npm run fps`** (cheap, and every later row is measured with it).
- **W4-02 · 16-bit relief maps with baked horizon shadow and occlusion.**
- **W4-03 · Dense, displaced specimens** on the high tier; new specimen models.
- **W4-04 · Cloth on the GPU** (XPBD, self-collision), then **W4-05 · garment models** draped by it.
- **W4-06 · Fur as strands**, then **W4-07 · strands reused** for the fibre halo, pile, grass and feather barbs.
- **W4-08 · Fluid on the GPU** with a screen-space surface.
- **W4-09 · Screen-space subsurface scattering** for wax, fruit, leaf, skin.
- **W4-10 · Layered materials** (blend, mark and wear from stacked baked layers).

## 6. Comparing a ported material with its WebGL baseline

Three checks, cheapest first.

1. **Numbers (the parity harness, W0-03).** The family's height and colour functions, V1 GLSL against V2 TSL, on a 256 × 256 grid with the preset's own numbers. Proposed band: 99.9% of samples within 2/255, none over 8/255. This catches a mistranslated formula before any picture is taken, and tells a wrong port from a renderer difference.
2. **Picture.** The gate's shot on software WebGPU against the V1 baseline in `tests/baseline/`, same pixelmatch threshold (0.12). Proposed bands, to be fixed at review gate A once the spike shows how far three's two renderers differ on identical inputs:
   - up to 1.5% of pixels (the gate's present limit): passes;
   - 1.5% to 6%: the `verifier` agent writes down what differs (it never says whether it looks right), and the material goes on the owner's sheet;
   - over 6%: the row fails and is retried or parked.
   What I measured: three's WebGPU and WebGL2 backends of the *same* new renderer agree to 0.00% on two simple lit scenes [checked]. What I did not measure: the old `WebGLRenderer` against the new `WebGPURenderer` on the same material. Their lighting code, shadow filter, environment prefilter and antialiasing are separate implementations, so some difference on every material is likely. **[not verified]**
3. **The owner's look.** One sheet per structure type (56, not 465), each material V1 | V2 | difference. Whether it looks right is the owner's call. Once signed, that type's V2 shots become its baselines in `tests/baseline-v2/` and the gate holds V2 to V2 from then on.

## 7. Gate, speed and size

**Gate.** One launch flag (2.1); the ported list (3.1); the "context loss" check becomes a device-loss check; the size check's entry list swaps `/glsl` for `/tsl`. The 0.12 threshold and the 1.5% limit stay for V2-against-V2. Timeout-only failures remain the machine's load: rerun unchanged. Unknown: the gate's duration on software WebGPU, and whether CI's Linux runners give the same pixels (2.1).

**Speed.** `scripts/fps.mjs` already launches Chromium on Metal, where WebGPU is available headless [checked]. The rule proposed for the port: no material slower than its V1 reading in `loop/shots/fps-after2.txt` or its last full V1 run, within measurement noise (the rule's wording is the owner's, D5). On a trivial scene the new renderer's two backends ran at about 2,900 and 3,100 fps on Metal, which says nothing about real materials: **[not verified]** until W0-06.

**Size.** The gate measures as now. Expected: base under 16 KB; the fullest families at or over 40 KB (2.2). The budgets are the owner's (D3). three's own 93 KB is outside the budgets but is real weight on a page.

### Decisions that are the owner's

- **D1. Branch.** Recommended: a new branch `v2-webgpu` cut from `public`, so it can be pushed later without the private history. `main` and `release` are never pushed.
- **D2. Fallback.** Settled: WebGPU only; poster or loop elsewhere.
- **D3. Budgets.** Keep 16 KB and 40 KB and split the entries that cross; or raise the family line (44 to 48 KB would cover the estimate); and whether three's 93 KB larger download is acceptable as it is or the renderer should be built without three's WebGL2 fallback code if that proves possible. Decide after W0-06 gives real numbers.
- **D4. Baselines.** The difference bands in section 6, and that signed V2 shots replace the V1 baselines.
- **D5. Speed floors.** Whether V1's floors and the cloth exception carry over unchanged, and how much slower (if at all) a ported material may be.
- **D6. Version and names.** 0.2.0 or 2.0.0 (nothing is on npm yet); whether 0.1.0 is published to npm first as the WebGL line; whether the GitHub repository (`Natural-WebGL-Textures`) and the package descriptions ("A WebGL engine…") are renamed.
- **D7. three.js range.** Raise the peer minimum to 0.187.
- **D8. New-in-V2 order**, and which of section 4.2 are wanted at all.
- **D9. Models.** A size rule and a provenance route for specimen and garment models.
- **D10. `CLAUDE.md` and `PLAN.md`.** Both describe WebGL and GLSL ("WebGPU is left for later", "Shader chunks live in `src/glsl/`"); their new wording is the owner's to approve.

## 8. Risks, estimate, and what was not verified

### Risks, and what would stop the port

- **R1. The two renderers look different everywhere.** If every material lands in the 1.5 to 6% band, all 56 sheets need a careful look, and "parity" becomes "re-approval". Not a stopper, but the largest call on the owner's time. Measured at W0-02.
- **R2. WGSL's rules on derivatives.** WGSL rejects `dFdx`, `dFdy`, `fwidth` and implicit-level texture reads inside non-uniform control flow (a branch or loop that depends on per-pixel values). The chunks use 146 derivative calls and march textures in loops. Each must be hoisted out of the branch or given explicit gradients. Mechanical, but it touches the depth layer's core. **[not verified against this code]**; W0-04 meets it first.
- **R3. Speed.** If the spike's family is clearly slower on `WebGPURenderer` than on V1 at equal pictures, and the cause is three's renderer and not our code, **stop** and bring the numbers to the owner.
- **R4. Compile time.** Building a node graph for a 500-line shader and compiling its pipeline may take longer than the GLSL did. Stop condition as R3 if first-frame time is worse than V1's by more than the owner accepts.
- **R5. Size.** Section 2.2. Not a stopper; a decision (D3).
- **R6. TSL changes between three releases** (`renderAsync` was deprecated at r181). Mitigation: a tight peer range and trying each release in the gate before widening it.
- **R7. Transmission, dispersion and iridescence** are separate implementations in the node materials; glass, crystal and gems may differ most.
- **R8. Baking during a frame** and **device loss** (2.3, 3.2) may need the bake moved and a recovery path written.
- **R9. Reach.** Visitors on Firefox for Linux or Android, Safari before 26 and older Android get the poster. Accepted by the decision; the README's "Known limits" must say so.
- **R10. The gate on CI.** If Linux software WebGPU differs from macOS, baselines must be made on one platform (as today's are tied to SwiftShader) or CI compares with a looser limit.

### Estimate, in loop days

| Phase | Rows | Loop days |
|---|---|---|
| 0. Spike | 6 | 1 (half a day was the earlier guess; the depth layer is in the spike on purpose, since it is the real risk) |
| 1. Shared pieces | 6 | 0.5 to 1 |
| 2. Families | 42 | 3 to 4, with rows on different files run side by side |
| 3. Round the engine | 7 | 1 to 1.5 |
| Review gates A and B | | the owner's time; 56 sheets at B |
| **Parity total** | 61 | **5.5 to 7.5** (the earlier rough figure was 3 to 5; the difference is the parity harness, the per-row fps and sheet, and that the transpiler cannot do the port) |
| 4. New in V2 | 10 | 6 to 10, each feature 0.5 to 1.5 with its own review |

### Not verified

- Old `WebGLRenderer` against new `WebGPURenderer` on a real material: picture difference, frame rate, compile time, first-frame time.
- Hand-written TSL's size (the ×1.14 is from machine-made TSL of 11 chunks) and whether that TSL runs correctly.
- Whether the parity harness's two halves can be fed identical inputs for every chunk (uniforms, defines).
- Software WebGPU: pixels identical across machines and on Linux CI; the gate's duration on it.
- Baking in the middle of a frame; device loss and recovery; three's node transmission against V1's glass.
- Whether three's WebGL2 fallback code can be left out of a page's download.
- React Three Fiber with `WebGPURenderer`.
- The share of real visitors with WebGPU; any phone at all (V1 measured none either).
- Every speed and size figure in section 4.2.
- three.js versions other than 0.187.0.

## 9. First row

**W0-01, the gate on WebGPU**: one launch flag, the ported list, and a gate that passes with nothing ported. It is small, changes no engine code, and everything after it is checked through it.
