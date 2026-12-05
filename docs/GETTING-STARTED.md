# Getting started

Natural Textures is an engine for natural materials: fabric, stone, wood, metal, glass, wax, liquids, organics, paper, leather, ceramics, gems and shell, textiles, timber and plants, paint, weather and made surfaces, each a small `preset.json` ([PRESET.md](PRESET.md)). Nothing is published to npm yet; the packages are workspaces of this repository (`@natural-textures/core`, `@natural-textures/element`, `@natural-textures/r3f`), and `three` is a peer dependency of each. Version 2 draws with WebGPU only (three's `WebGPURenderer` and node materials); there is no WebGL path, and where the browser has no WebGPU `createStage` returns `null` and the poster shows. See the README's Requirements for the browsers.

```bash
npm install three @natural-textures/core
```

The materials are listed in [MATERIALS.md](MATERIALS.md). There are three ways in. The shader building blocks alone, as TSL functions for any three.js WebGPU project, are `@natural-textures/core/tsl`.

## 1. The core API

A stage with a preset on a knot:

```ts
import * as THREE from 'three';
import { createStage, createMaterial } from '@natural-textures/core';
import '@natural-textures/core/solid'; // oak is a wood: its family registers the structure

const preset = await (await fetch('/materials/wood/oak/preset.json')).json();
const stage = createStage(document.querySelector('#stage')!, { lighting: 'studio' });
if (stage) stage.setSpecimen(new THREE.Mesh(new THREE.TorusKnotGeometry(0.62, 0.24, 220, 36), createMaterial(preset)));
const drawn = await stage?.ready; // true once the first frame is drawn; false if the browser gave no adapter or the renderer would not start
```

`createMaterial` returns a `MeshPhysicalNodeMaterial`, which only a `WebGPURenderer` draws. The stage makes that renderer for you.

`@natural-textures/core` is the base (the stage, presets, plain shading, pictures); each family of materials is its own entry, imported for the presets you show, so a page downloads only those: `@natural-textures/core/fabric` (weave), `/solid` (stone, wood, metal), `/lucent` (glass, crystal, wax, ice), `/organic` (leaf, petal, fruit, scales), `/liquid` (honey, mercury, molten, and `fluid`: water, milk, oil, chocolate, ink, lava), `/fur`, `/sheet` (paper, leather), `/ceramic` (clay, glaze), `/gem` (gems and shell), `/textile` (corduroy, felt, lace, tulle, sequins, embroidery, quilted, terry; with `/fabric` for the drape), `/timber` (charred wood, burl, pine, plywood, cork, bark, bamboo, cane), `/coating` (impasto, lacquer, enamel, snow, mud, peeling paint, rust bloom, limewash, soft-touch plastic, rubber, carbon fibre, neoprene), `/nature` (feathers, moss, beetle shell, lichen, coral, seashell, butterfly wing, horn, bone, eggshell, citrus flesh), `/masonry` (bricks in bond, setts, flagstones, pebbles, gravel, tiles, zellige, mosaic, roof slates), `/metalwork` (sheet, tread plate, corrugated and perforated sheet, wire mesh, chainmail, knurling, engraving, mokume-gane), `/loom` (cloth patterned in its threads: tartan, gingham, houndstooth, herringbone, damask, brocade, jacquard, crepe, seersucker, bouclé, fleece, ikat, shibori, sashiko, cable knit, knit mesh; with `/fabric` for the drape), `/hide` (elephant and rhino hide, shark skin, octopus, starfish, sea urchin, sponge), `/shell` (tortoiseshell, a bone-like material, antler, snail shell, crab, quills), `/orchard` (fruit skins: strawberry, watermelon, pineapple, kiwi, peach, banana, pomegranate, grape, lemon, avocado, coconut), `/foliage` (fern, palm, maple, lotus, lily pad, succulent, cactus, eucalyptus, tulip, sunflower, pine needles), `/terrain` (dunes, wet sand, cracked earth, salt pans, clay, dirt, rock, a river bed, lava, ash, charcoal, a shingle beach, with standing water and rain), `/litter` (grass, straw, hay, the forest floor, peat, tundra), `/frozen` (fresh and packed snow, glacier ice, hoarfrost, permafrost, lake ice, icicles, hail), `/bakery` (bread crust, croissant, sourdough crumb, biscuit, waffle, cheese rind, blue cheese, parmesan), `/confection` (chocolate, caramel, toffee, butter, marzipan, icing, jelly, honeycomb), `/pantry` (sugar, salt, coffee, cocoa, matcha, rice, sesame, peppercorns, tea, pasta, cinnamon, vanilla), `/interior` (polished concrete, epoxy, terrazzo tile, linoleum, vinyl, boards, sandpaper, wallpaper, cork board), `/polymer` (silicone, latex, foams, bubble wrap, foils, corrugated plastic, 3D prints, tyre tread), `/technical` (webbing, hook and loop, turf, kevlar, fibreglass, tarpaulin, felt board, circuit board), `/lumber` (boards of any species and their figure, end grain, driftwood, barn boards, spalted wood, parquet, shingles, OSB), `/grove` (birch and pine bark, palm trunk, roots, pine cone, lotus pod, thatch), `/fungus` (mushroom gills and cap, bracket fungus, leaf skeleton, kelp), `/cordage` (rope, twine, wicker, plaited mat, fishing net), `/reptile` (lizard and chameleon skin, alligator back, turtle carapace, pangolin scales, armadillo bands, shagreen), `/skin` (frog, toad, bat wing, whale skin), `/plumage` (down, flight and tail feathers), `/tanned` (ostrich and tooled leather), `/insect` (paper nest, orb web, dragonfly and moth wings, silk cocoon), `/marine` (barnacles, oyster, nautilus, sand dollar, jellyfish, sea foam), `/flow` (the sea, rapids, tar, tree sap), `/mineral` (pyrite, bismuth, fluorite, a geode, a meteorite, coal, flowstone), `/rock` (flint, gneiss, schist, conglomerate, tuff, an ammonite, petrified wood), `/jewel` (rough ruby, sapphire, emerald and diamond, garnet in schist, tumbled moonstone, jasper, rose quartz), or `/all` for every one (all but `/shapes`); `/relief` builds carved relief panels to show a stone, wood or metal on; `/flat` covers a flat stage edge to edge (`createCover`, for `createStage(el, { flat: true })`); `/mark` presses a word or a logo into the relief (a preset's `mark` block: `createMark`, `joinMark`); `/blend` grows a second material over the first (a preset's `blend` block); `/shapes` makes the studio's other specimens (swatch, drape, crystal, leaf, flower, fruit, fish, card) and lights a relief panel raking. A preset's family is named by its `structure.type`; a plain preset (no structure) needs none.

A preset with a `blend` (one material growing over another: rust, moss, frost, gold leaf, paint and so on, [PRESET.md](PRESET.md#blends-one-material-growing-over-another)) needs `/blend` too: `const m = createMaterial(preset); joinBlend(m, preset.blend);` (`import { joinBlend } from '@natural-textures/core/blend'`). The studio's Export group saves a still, a looping video, and colour, normal (OpenGL), roughness and height maps for other 3D tools ([DESIGNERS.md](DESIGNERS.md#exporting-a-picture-a-video-or-maps)).

`createMaterial` throws on an invalid preset, and on one whose family has not been imported (the message names the import). Cloth, pools and pictures have `createCloth` (`/fabric`), `createLiquid` (`/liquid`) and `createSurfaceMaterial` (the base). The stage is described in [STAGE.md](STAGE.md).

## 2. The element

No framework and no build step beyond an import (`@natural-textures/element`):

```html
<script type="module">import '@natural-textures/element';</script>
<natural-texture src="/materials/stone/granite/preset.json" shape="knot" lighting="raking"></natural-texture>
```

Attributes: `src`, `fit="surface"` with `scale` (the material face on, filling the element's own box: a section background, a card, a button, text fill; [DESIGNERS.md](DESIGNERS.md#as-a-surface-a-card-a-button-a-word)), `tier` (`high`, `low`, `fallback`; left out, chosen by the device), a fallback written inside the tag (`<img slot="poster">`, `<video slot="loop">`: [DESIGNERS.md](DESIGNERS.md#a-fallback-for-every-embed)), `shape` (`sphere`, `slab`, `knot`, `flat` for a background filling the element edge to edge ([DESIGNERS.md](DESIGNERS.md#as-a-background)), or the studio's `relief`, `card`, `swatch`, `drape`, `fish`, `leaf`, `flower`, `fruit`, `crystal`, each loaded only when shown), `model`, `lighting`, `quality`, `poster`, `still`, `mark`, `light` (`pointer`, `scroll`, `pointer scroll`, `fixed`: what moves the light), `turn="scroll"`, `reveal` ([DESIGNERS.md](DESIGNERS.md#light-that-follows-the-scroll)). Events: `ready`, `error`. From script: `el.progress` (0..1 through its pass; set it from GSAP's ScrollTrigger or any scroll library), `el.setLight(x, y)`, `el.reveal()`. With no `src`, the preset can be written inside the tag in a `<script type="application/json">`, or set as the `preset` property. A page with no bundler loads `dist/standalone/natural-texture.js`, which has three.js and the engine inside it; the studio's **Copy embed** writes both lines ([DESIGNERS.md](DESIGNERS.md)). The element imports the family a preset needs by itself, when it loads that preset, so a page showing only linen downloads the base and the fabric entry. See `packages/element/README.md`.

### The element in a framework

The studio's **Copy code…** writes the snippet for each, from its documentation on custom elements (these were written from the documentation, not run in each framework):

- **React** (19): the tag in JSX; the preset is an object, so it is set through a ref (`ref.current.preset = preset` in an effect), since React passes an object to a custom element only as a property it already has. Declare `natural-texture` in `JSX.IntrinsicElements` once for TypeScript.
- **Vue** (3): add `compilerOptions: { isCustomElement: (tag) => tag === 'natural-texture' }` to `@vitejs/plugin-vue`'s `template` options, or Vue tries to resolve it as a component; `:preset.prop="preset"` sends the preset as a property.
- **Svelte** (5): no setting; a tag with a dash is a custom element. Import the element in `onMount` and set `el.preset` through `bind:this`, so SvelteKit's server rendering never runs it.
- **Astro**: the tag is plain HTML in the `.astro` file, with the preset in a `<script type="application/json" is:inline set:html={...}>` inside it; a plain `<script>import '@natural-textures/element';</script>` is bundled by Astro, included once per page, and runs only in the browser.
- **Next.js** (App Router): a Client Component (`'use client'`) that imports the element inside `useEffect` (`import('@natural-textures/element')`), so its code (a class on `HTMLElement`) never runs on the server; a Server Component page uses it as any component.

## 3. React Three Fiber

```tsx
import { NaturalMaterial } from '@natural-textures/r3f';
import '@natural-textures/core/solid'; // the family of each preset you show (oak: wood)

<mesh>
  <sphereGeometry />
  <NaturalMaterial preset={oak} attach="material" />
</mesh>
```

The Canvas must be given a `WebGPURenderer` (the R3F package's README shows how). Cloth and liquids are not covered by the R3F package. See `packages/r3f/README.md`.

## 4. Pouring liquids

The liquids (honey, mercury, molten metal) can be poured as well as shown in their pool. `@natural-textures/fluid` is a separate package, so nothing else pays for it: a small particle liquid (position based fluids, Macklin & Müller 2013) of up to 1,200 particles on the CPU, drawn as one continuous surface and shaded with the liquid's own material.

```js
import { createMaterial } from '@natural-textures/core';
import '@natural-textures/core/liquid';
import { createPour } from '@natural-textures/fluid';
import honey from './materials/liquid/honey/preset.json';

const pour = createPour({ behaviour: honey.behaviour, material: createMaterial(honey), liquid: honey.structure.type });
scene.add(pour.object);                // a jug tipped over a dish, already holding a scripted pour
renderer.setAnimationLoop((t) => pour.step(1 / 60));
// pour.press(ray) starts pouring towards the ray, pour.steer(ray) moves the spout, pour.release() stops
```

In the studio pick a liquid, then `pour` in the shape row, and press and hold on the stage to pour. The preset's `viscosity` and `surfaceTension` set how thick it runs and how well it holds together. See `packages/fluid/README.md`.
