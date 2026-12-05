# @natural-textures/core

The Natural Textures runtime: a museum stage for natural materials (fabric, stone, wood, metal, glass, wax, liquids, organics, fur, paper, leather, ceramics, gems, textiles, timber, paint, weather and made surfaces), material presets (format version 1), cloth you can grab, and picture relief. `three` is a peer dependency and is never bundled.

**Version 2 draws with WebGPU only** (three's `WebGPURenderer` from `three/webgpu`, with materials written in TSL, three's node shading language). There is no WebGL path: where the browser has no WebGPU, `createStage` returns `null` and the poster stays. WebGPU is in Chrome and Edge on desktop (113), Chrome on Android (121, on Android 12 or later with Qualcomm or ARM GPUs), Safari 26 (macOS, iOS, iPadOS, visionOS) and Firefox on Windows (141) and on Apple Silicon Macs on macOS 26 (145), as the V2 plan quotes web.dev (Nov 2025) and the gpuweb status wiki (May 2026); not tested here on any device. Built and checked against three.js 0.187.

```js
import { createStage, createMaterial } from '@natural-textures/core'; // the base: stage, presets, plain shading, pictures
import '@natural-textures/core/fabric';                                // a family: registers "weave", brings createCloth
import { vnoise3, fbm } from '@natural-textures/core/tsl';              // the TSL building blocks on their own, for any three.js WebGPU project
```

```js
const stage = createStage(el, { poster: '/granite.webp' });  // null where the browser has no WebGPU
stage?.setSpecimen(mesh);                                    // mesh.material = createMaterial(preset), a MeshPhysicalNodeMaterial
if (stage && !(await stage.ready)) { /* no adapter or the device would not start: the poster stays */ }
```

Families, each registering its structure types with `createMaterial` on import: `/fabric` (weave, cloth), `/solid` (stone, wood, metal), `/lucent` (glass, crystal, wax, ice), `/organic` (leaf, petal, fruit, scales), `/liquid` (honey, mercury, molten, fluid, the pool), `/fur` (fur, the comb), `/sheet` (paper, leather), `/ceramic` (clay, glaze), `/gem` (gem), `/textile` (textile), `/timber` (timber), `/coating` (coating), `/nature` (nature), `/masonry` (masonry), `/metalwork` (metalwork), `/loom` (loom), `/hide` (hide), `/shell` (shell), `/orchard` (orchard), `/foliage` (foliage), `/terrain` (terrain), `/litter` (litter), `/frozen` (frozen), `/bakery` (bakery), `/confection` (confection), `/pantry` (pantry), `/interior` (interior), `/polymer` (polymer), `/technical` (technical), `/lumber` (lumber), `/grove` (grove), `/fungus` (fungus), `/cordage` (cordage), `/reptile` (reptile), `/skin` (skin), `/plumage` (plumage), `/tanned` (tanned), `/insect` (insect), `/marine` (marine), `/flow` (flow), `/mineral` (mineral), `/rock` (rock), `/jewel` (jewel). Entries that register no structure: `/relief` builds carved relief panels as geometry (`createRelief`), `/shapes` the studio's other specimens (`specimenGeometry`), `/flat` a background cover (`createCover`, with `createStage(el, { flat: true })`), `/mark` a word or logo as relief (`createMark`, `joinMark`), `/blend` a growth layer over a material (`joinBlend`). `/all` imports every one except `/shapes`. A structure whose family is missing throws, naming the import. Add your own with `registerStructure(type | types, { node(material, preset, context) })`: `node` sets node expressions (TSL) on the `MeshPhysicalNodeMaterial` made from the surface (a handler without `node` draws as a plain surface and is marked `material.userData.unported`), and `context.carryLight(see, tint)` asks the stage for its light-carrying environment. Gzipped without three.js, the base is under 16 KB and the base with any one family under 40 KB (the gate checks).

It honours reduced motion, pauses off screen, caps the pixel ratio at 2, returns null when WebGPU is missing, and makes no network calls. MIT licence. See the repository's README and `docs/PRESET.md`.
