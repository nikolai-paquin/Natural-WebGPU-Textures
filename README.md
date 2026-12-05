# Natural Textures

Natural materials for the web: fabric, stone, wood, metal, glass, wax, liquids, living things, paper, leather, ceramics, gems, plants, paint, weather and made surfaces that look real under moving light, respond to touch, and are light enough to ship on an ordinary website.

**[Open the live studio](https://nikolai-paquin.github.io/Natural-WebGPU-Textures/)** (needs a browser with WebGPU: a current Chrome, Edge or Safari).

**Status: version 2, on WebGPU; not yet on npm.** Version 0.1.0, on WebGL, is in [its own repository](https://github.com/nikolai-paquin/Natural-WebGL-Textures). 465 materials in twenty families (fabric, stone, wood, metal, glass, wax, liquid, animal, fish, fruit, leaf, paper, leather, ceramic, gem, plant, paint, weather, synthetic, food), with cloth, fur and liquid behaviours, words and logos as relief, growth layers (rust, moss, frost…), a flat background mode, scroll-driven light and studio export. How convincing each one looks is a matter of judgement: see [Known limits](#known-limits). See [PLAN.md](PLAN.md) for the roadmap.

This project is largely built by AI agents working from a plan, with a human reviewing at each milestone. How that works is in [PLAN.md](PLAN.md#5-loop-engineering) and the `loop/` folder.

## What is here

| Part | What it does |
|---|---|
| `packages/core` | The runtime: the museum stage, material presets, picture lighting, cloth and liquid solvers, shader chunks |
| `packages/bake` | `texture-bake`: turns a photo or generated picture into a normal map or a seamless tile |
| `packages/element` | `<natural-texture>`: the engine as a custom element, no framework |
| `packages/fluid` | Liquid that pours: a particle fluid drawn as one surface, and the studio's `pour` specimen |
| `packages/r3f` | React Three Fiber bindings: `useNaturalMaterial`, `<NaturalMaterial>` |
| `apps/studio` | The studio: the materials on the left, one specimen under a spotlight that follows your pointer, an inspector on the right to edit every field, and a museum view |
| `materials/` | One folder per material |

## Documentation

- [For designers](docs/DESIGNERS.md): put a material on any site by pasting two lines, no code or build step
- [Materials in game engines](docs/GAME-ENGINES.md): the maps packed for Unreal, Unity (URP and HDRP), Godot or glTF, with the right channels, normal convention and import settings, a 16-bit height, and each tile's real size
- [Large surfaces without a visible repeat](docs/NO-REPEAT.md): the exported maps over a big asset without the tile showing (a no-repeat shader, `@natural-textures/core/norepeat`, a larger tile, and the same by hand in Blender, Unreal and Unity)
- [Getting started](docs/GETTING-STARTED.md): the core API, the `<natural-texture>` element and React Three Fiber
- [Materials](docs/MATERIALS.md): every material, with its technique and a poster
- [The stage](docs/STAGE.md): every option and method of `createStage`
- [Preset format](docs/PRESET.md), with its JSON Schema [preset.schema.json](docs/preset.schema.json)
- [Editing materials as an agent](docs/AGENTS.md): the `material` command line and `@natural-textures/schema`
- [Contributing a material](docs/CONTRIBUTING-MATERIALS.md): a new preset, or a new look in the engine, and the rules a pull request is checked against
- [The agent loop](docs/LOOP.md)
- [Releasing](docs/RELEASING.md)

## Run it

```bash
npm install
```

```bash
npm run dev
```

The studio opens at http://localhost:5183. Move the pointer to move the light, drag to turn the specimen. Pick a material on the left (or press `/` to filter, the arrow keys to step through); the chips over the stage change the shape and the light, bring in your own model or picture, open the museum view and copy a link.

## Editing a material

The inspector on the right has a control for every editable field of the chosen material, built from `@natural-textures/schema` in its sections (Identity, Surface, Sheen & coat, Light through, the material's own structure, Behaviour, Response), then the Stage (shape, lighting, zoom, quality) and Export.

- **Edit live.** A slider with a typed field for numbers (a typed value snaps to the step; ↑ ↓ nudge it, with shift ten steps), a swatch and hex field for colours, segments or a menu for choices, a switch for on and off. The help line at the foot of the inspector says what the field under the pointer does. Changing a structure's type, a weave's pattern or a fruit's kind brings in the fields that now apply.
- **What changed.** A faint dot marks each field that differs from the saved preset, the list marks each edited material, and an "Edited" badge sits by the name. Double-click a label to put that field back; Reset puts the whole material back. Edits to each material are kept while you look at others in the same session.
- **Undo** with ⌘Z and redo with ⇧⌘Z (Ctrl on Windows and Linux); one slider drag is one step.
- **Export.** Copy the preset as JSON, download `preset.json`, import one (paste it, or drop a `.json` file on the inspector; it is checked first), or copy the code that puts it on a mesh (with the edited preset inline).
- **Save (in `npm run dev` only).** "Save to repo" writes the edited preset over `materials/<family>/<id>/preset.json`; "Save as new…" asks for an id, a name and a family and writes a new folder with only its `preset.json` (picture materials, whose maps are not copied, are made with `npm run material -- new`). The dev server checks the preset with the engine's validator and the schema first, and refuses ids that are not lowercase words and hyphens. The saved preset becomes the new baseline. Then run `npm run gate`, as for any change.
- **Share.** The Share chip copies a link that opens this material on this shape in this light with your edits, carried in the address after `#e=` (the address bar keeps it up to date as you edit).
- **Shortcuts.** `⌘K` opens a command palette over materials, shapes, lights and actions; `F` the museum view (the panels slide away, the neighbours return either side, and the label becomes a plaque); `1`–`4` the lighting; `?` lists every key.

Scripts and agents can drive the same editor through `window.textureStudio`; see [docs/AGENTS.md](docs/AGENTS.md#driving-the-studio-in-a-browser).

## Requirements

Version 2 draws with WebGPU only, through three.js's `WebGPURenderer` (`three/webgpu`) and its node shading language (TSL). There is no WebGL path. Where the browser has no WebGPU, `createStage` returns `null` and `<natural-texture>` shows the poster or loop you gave it. Which browsers have WebGPU, as the V2 plan states it from web.dev (Nov 2025) and the gpuweb implementation-status wiki (edited May 2026), not tested here on any device:

| Browser | WebGPU |
|---|---|
| Chrome and Edge, desktop | Yes (since 113) |
| Chrome on Android | Yes from 121, on Android 12 or later with Qualcomm or ARM GPUs; other GPUs added later |
| Safari on macOS, iOS, iPadOS, visionOS | Yes from version 26; earlier iPhones' systems have none |
| Firefox | Windows from 141, Apple Silicon Macs on macOS 26 from 145; Linux, Android and Intel Macs in progress, Android expected during 2026 |

The share of visitors this covers is not verified. `three` is a peer dependency; this version is built and checked against three.js 0.187.

## Use a material

```js
import * as THREE from 'three';
import { createStage, createMaterial } from '@natural-textures/core';
import '@natural-textures/core/solid'; // the family this preset needs (stone, wood, metal)
import preset from './materials/metal/brushed-gold/preset.json';

const stage = createStage(document.getElementById('stage'));   // null where the browser has no WebGPU
stage?.setSpecimen(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), createMaterial(preset)));
const ok = await stage?.ready;                                  // true once the first frame is drawn; false if no adapter or device
```

`createMaterial` returns a `MeshPhysicalNodeMaterial` (three's node material, drawn by a `WebGPURenderer`, not a `WebGLRenderer`). `createStage` returns the stage at once and starts the renderer behind it; `stage.ready` settles `true` when the first frame is drawn and `false` when the browser gave no adapter or the renderer would not start (the stage then removes its canvas and keeps the poster). It never rejects. Calls made before `ready` are taken and drawn with the first frame.

The engine comes in parts, so a site downloads only the families it shows. `@natural-textures/core` is the base: the stage, presets and their validator, `createMaterial` for plain shading, picture mode and the shared shader chunks. Each family is an entry that registers its structures with `createMaterial` when imported, and brings its own API:

| Import | Structures | Also |
|---|---|---|
| `@natural-textures/core/fabric` | `weave` | `createCloth`, the Verlet solver, `weavePattern` |
| `@natural-textures/core/solid` | `stone`, `wood`, `metal` | `solidParams` |
| `@natural-textures/core/lucent` | `glass`, `crystal`, `wax`, `ice` | `lucentParams` |
| `@natural-textures/core/organic` | `leaf`, `petal`, `fruit`, `scales` | `organicParams` |
| `@natural-textures/core/liquid` | `honey`, `mercury`, `molten`, `fluid` | `createLiquid`, `HeightField`, `HeatField`, `fluidParams` |
| `@natural-textures/core/fur` | `fur` | `createFur`, `CombField` |
| `@natural-textures/core/sheet` | `paper`, `leather` | `sheetParams` |
| `@natural-textures/core/ceramic` | `clay`, `glaze` | `ceramicParams` |
| `@natural-textures/core/gem` | `gem` | `gemParams` |
| `@natural-textures/core/textile` | `textile` | `textileParams` |
| `@natural-textures/core/timber` | `timber` | `timberParams` |
| `@natural-textures/core/coating` | `coating` | `coatingParams` |
| `@natural-textures/core/nature` | `nature` | `natureParams` |
| `@natural-textures/core/masonry` | `masonry` | `masonryParams` |
| `@natural-textures/core/metalwork` | `metalwork` | `metalworkParams` |
| `@natural-textures/core/loom` | `loom` | `loomParams`, `parseSett` (with `/fabric` for the drape) |
| `@natural-textures/core/hide` | `hide` | `hideParams`: wrinkled hide, shark skin, octopus, starfish, sea urchin, sponge |
| `@natural-textures/core/shell` | `shell` | `shellParams`: tortoiseshell, bone-like material, antler, snail shell, crab, quills |
| `@natural-textures/core/orchard` | `orchard` | `orchardParams`: fruit skins |
| `@natural-textures/core/foliage` | `foliage` | `foliageParams`: leaves, a petal, a seed head, a cactus, needles |
| `@natural-textures/core/terrain` | `terrain` | `terrainParams`: dunes, wet sand, cracked earth, salt pans, clay, dirt, rock, a river bed, lava, ash, charcoal, a shingle beach; standing water and rain |
| `@natural-textures/core/litter` | `litter` | `litterParams`: grass, straw, hay, the forest floor, peat, tundra |
| `@natural-textures/core/frozen` | `frozen` | `frozenParams`: fresh and packed snow, glacier ice, hoarfrost, permafrost, lake ice, icicles, hail |
| `@natural-textures/core/bakery` | `bakery` | `bakeryParams`: bread crust, croissant, sourdough crumb, biscuit, waffle; cheese rind, blue cheese, parmesan |
| `@natural-textures/core/confection` | `confection` | `confectionParams`: chocolate, caramel and toffee, butter, marzipan, icing, jelly, honeycomb |
| `@natural-textures/core/pantry` | `pantry` | `pantryParams`: sugar, salt, powders, coffee beans, rice, sesame, peppercorns, tea, pasta, cinnamon, vanilla |
| `@natural-textures/core/interior` | `interior` | `interiorParams`: polished concrete, epoxy floor, terrazzo tile, linoleum, vinyl, chalkboard, whiteboard, sandpaper, wallpaper, cork board |
| `@natural-textures/core/polymer` | `polymer` | `polymerParams`: silicone, latex, foam, sponge, polystyrene, bubble wrap, holographic foil, mylar, corrugated plastic, 3D-print layers, tyre tread |
| `@natural-textures/core/technical` | `technical` | `technicalParams`: webbing, hook and loop, artificial turf, kevlar, fibreglass, tarpaulin, felt board, circuit board |
| `@natural-textures/core/lumber` | `lumber` | `lumberParams`: boards of any species with their figure, end grain, driftwood, barn boards, spalted wood, parquet, shingles, OSB |
| `@natural-textures/core/grove` | `grove` | `groveParams`: birch and pine bark, a palm trunk, roots, a pine cone, a lotus pod, thatch |
| `@natural-textures/core/fungus` | `fungus` | `fungusParams`: mushroom gills, a fly agaric's cap, bracket fungus, a leaf skeleton, kelp |
| `@natural-textures/core/cordage` | `cordage` | `cordageParams`: laid rope, twine, willow basketry, a plaited mat, a fishing net |
| `@natural-textures/core/reptile` | `reptile` | `reptileParams`: a lizard's and a chameleon's skin, an alligator's back, a turtle's carapace, pangolin scales, an armadillo's bands, shagreen |
| `@natural-textures/core/skin` | `skin` | `skinParams`: a frog's wet skin, a toad's warts, a bat's wing membrane, a whale's skin with barnacles and scars |
| `@natural-textures/core/plumage` | `plumage` | `plumageParams`: down, flight and tail feathers (a macaw's, a pheasant's) |
| `@natural-textures/core/tanned` | `tanned` | `tannedParams`: ostrich leather, tooled leather |
| `@natural-textures/core/insect` | `insect` | `insectParams`: a hornet's paper nest, an orb web, a dragonfly's wing, a silk cocoon, a moth's wing |
| `@natural-textures/core/marine` | `marine` | `marineParams`: acorn barnacles, an oyster's shell, a nautilus, a sand dollar, a moon jellyfish, sea foam |
| `@natural-textures/core/flow` | `flow` | `flowParams`: the open sea, river rapids, tar, tree sap on bark |
| `@natural-textures/core/mineral` | `mineral` | `mineralParams`: pyrite, bismuth, fluorite, a geode, an iron meteorite, coal, flowstone |
| `@natural-textures/core/rock` | `rock` | `rockParams`: flint, gneiss, schist, conglomerate, tuff, an ammonite, petrified wood |
| `@natural-textures/core/jewel` | `jewel` | `jewelParams`: rough corundum (ruby, sapphire) and beryl (emerald), diamonds in kimberlite, garnets in schist, tumbled moonstone, jasper and rose quartz |
| `@natural-textures/core/relief` | none (geometry) | `createRelief`, `reliefField`, `validateRelief`: carved relief panels (docs/PRESET.md) |
| `@natural-textures/core/flat` | none | `createCover`: the material edge to edge as a background (`createStage(el, { flat: true })`) |
| `@natural-textures/core/mark` | none (joins the depth layer) | `createMark`, `joinMark`, `validateMark`: a word or an SVG logo as relief (a preset's `mark` block) |
| `@natural-textures/core/blend` | none (joins the depth layer) | `joinBlend`, `validateBlend`: rust, moss, lichen, frost, dust, snow, patina, gilt or paint growing over a material (a preset's `blend` block) |
| `@natural-textures/core/shapes` | none (geometry) | `specimenGeometry`: the studio's swatch, drape, crystal, leaf, flower, fruit, fish and card |
| `@natural-textures/core/all` | every one | everything above except `/shapes` |

A preset whose family has not been imported makes `createMaterial` throw, naming the import (`structure "weave" needs: import '@natural-textures/core/fabric'`). The studio's "Copy code" writes the right import for the material. Your own structure types can be added with `registerStructure(type, { node(material, preset, context) })` (`node` sets TSL nodes on the `MeshPhysicalNodeMaterial`; V1's `apply` is no longer run).

`createStage` takes options: `poster` (an image URL shown until the first frame is drawn, and kept where WebGPU is missing, in which case `createStage` returns null) and `quality`:

| `quality` | Effect |
|---|---|
| `'high'` | Pixel ratio up to 2, antialiasing, full-size room reflection |
| `'low'` | Pixel ratio 1, no antialiasing, room reflection at half size |
| `'auto'` (default) | `low` on a coarse pointer or a screen under 600px; otherwise `high`, dropping the pixel ratio to 1 after 30 frames in a row slower than 30 fps |

In the studio, add `?fps` to the address for a frames-per-second figure at the stage's bottom-left, `?quality=low` (or `high`) to choose the tier, and `?zoom=4` (any factor from 1 to 12) to bring the camera that many times closer, for a look at fine detail such as a fabric's threads (the inspector's Stage group has the same as a slider). `createStage` takes the same as a `zoom` option.

A press on the stage can be claimed: `stage.onPress((ray) => grip | null)` is offered each press (not on a neighbour) with the pointer's ray in world space. Return a `Grip` (`{ move(ray), release() }`) and the press is yours until let go, with the specimen held still; return `null` and the drag turns the specimen as before. Nothing changes for a stage that never calls it.

`createCloth(options)` (from `@natural-textures/core/fabric`) makes a curtain you can take hold of: a 40 × 48 Verlet cloth hung from its gathered top edge, stepped at a fixed 120 steps a second (at most 4 a frame, so a slow frame cannot blow it up), with normals and tangents for woven materials. Show `cloth.geometry` on a mesh, call `cloth.step(dt)` from `stage.onFrame`, and pass presses on to it:

```js
const cloth = createCloth();            // options: cols, rows, width, height, gather, folds, settle (steps run at once)
mesh.geometry = cloth.geometry;
stage.onFrame((dt) => cloth.step(dt));  // (leave this out for a still picture: the settled cloth is the same every time)
stage.onPress((ray) => cloth.grab(ray, mesh) ? { move: (r) => cloth.drag(r), release: () => cloth.release() } : null);
```

The studio does this for materials whose preset has `behaviour.type: "cloth"`, shown on the drape.

three.js is a peer dependency: the engine uses your copy, and imports from `three/webgpu` and `three/tsl`. The package's declared range is `>=0.170.0 <0.200.0`, but only 0.187 has been used; see `loop/REVIEW.md`.

The shader building blocks are also available on their own, as TSL functions for any three.js WebGPU project, with no engine in between:

```js
import { vnoise3, fbm } from '@natural-textures/core/tsl';
```

Version 1's GLSL strings and its `@natural-textures/core/glsl` entry are gone. One piece of GLSL is left, for other engines: the no-repeat sampling, which the studio's no-repeat kit writes out as `norepeat.glsl` (also `NOREPEAT` from `@natural-textures/core/norepeat`). Nothing in the engine draws with it.

## Bake maps from a picture

```bash
node packages/bake/src/cli.mjs normal photo.jpg normal.webp --depth 6
```

```bash
node packages/bake/src/cli.mjs tile photo.jpg tile.webp --blend 64
```

## From your own picture

```bash
node packages/bake/src/cli.mjs pack photo.jpg materials/stone/old-brick --name "Old Brick" --family stone --tile
```

This writes `color.webp`, `normal.webp` and `preset.json` in that folder (add `--size`, `--depth`, `--gloss` to taste). It prints the `PROVENANCE.json` entries to add; fill in the picture's source and licence yourself, since the command never does. See [packages/bake](packages/bake/README.md).

## Check a change

```bash
npm test
```

This runs the gate: types, unit tests, build, size budgets (gzipped without three.js, the engine's base entry under 16 KB and the base with any one family under 40 KB; each material under 400 KB), preset checks, asset provenance, and a screenshot of every material against its baseline.

## Known limits

- **Looks.** Whether each material is convincing is a matter of judgement, and some are weaker than others (silicone, tree sap and river rapids among them).
- **Speed.** The frame rates quoted for version 1 were measured on one desktop machine (an M4 Max); version 2's have not been measured yet (`npm run fps -- --check` needs a quiet machine). No phone has been measured: the studio's cost line gives an estimate for phones, not a reading. Cloth, the relief panels and a few stones run under 240 fps there.
- **Browsers.** WebGPU only (see Requirements). The embed's fallbacks and surface mode were tested in Chromium only, not Safari or Firefox; the browser table above is quoted, not tested.
- **Game engines.** The glTF pack was loaded in Blender and Godot. The Unreal and Unity packs follow those engines' documentation but have not been imported into them, and the no-repeat steps for both are unrun.
- **Frameworks.** The React, Vue, Svelte, Astro and Next snippets were written from each framework's documentation and have not been run.
- **Exported maps.** 290 of the 465 materials export to maps exactly. The rest lose something a flat set of maps cannot hold (a cloth's drape and halo, a cut stone's refraction, fur, liquid); the studio says what.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The easiest contribution is a material: one folder with a `preset.json`, described in [docs/PRESET.md](docs/PRESET.md); [docs/CONTRIBUTING-MATERIALS.md](docs/CONTRIBUTING-MATERIALS.md) walks through making one (`npm run material -- new`) and what a pull request needs.

## Licence

Code: MIT. Assets and presets under `materials/`: CC0 unless [PROVENANCE.json](PROVENANCE.json) says otherwise.

## Your own model or picture

In the studio, everything below happens in your browser; nothing is uploaded.

- **Your model.** Press "Your model" (or drop a `.glb` / `.gltf` on the stage). It becomes a shape called "Your model" and wears whichever material you pick, keeping its own geometry, normals and UVs. "Keep original" in the inspector's Stage group shows its own materials instead. Cloth, liquid, fur and picture materials keep their own specimens.
- **Your picture.** Press "Your picture" (or drop a png, jpg or webp). It is baked into a normal map with the same arithmetic as `texture-bake` (`packages/bake/src/maps.mjs`), shown as a relief lit by a candle that follows the pointer, and listed under "Yours". The Depth and Gloss sliders in the inspector's "Your picture" group re-light it live; "Download maps" saves `color.webp`, `normal.webp` and a `preset.json` you can drop into `materials/`.
