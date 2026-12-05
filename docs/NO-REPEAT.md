# Large surfaces without a visible repeat

## The problem

Inside the studio, and on any page that uses the engine, a material is drawn by its own shader from the surface's
position. It is not a picture and it does not repeat: a floor ten metres wide shows ten metres of different stone.

The maps you export are different. They are one square of that surface, made **seamless** so it can be tiled: its left
edge runs on into its right, its top into its bottom. Laid over a large wall in Blender, Unreal, Unity or three.js, the
square repeats, and although no seam shows, the eye soon finds the same dark grain, the same stain or the same knot in
every repeat, in a grid. That is the "tiled look". A seamless edge hides the join; it does not hide the repeat.

The studio's **Tiled check** (Export group, or ⌘K "Tiled check") shows it before you export: the tile repeated 6 × 6 on
a large plane, as a plain repeat, through the no-repeat shader, and as the live surface for comparison.

## Three remedies

### 1. The no-repeat shader (best, where you can run a shader)

Instead of reading the map once per pixel at the same place every tile, the surface is covered by a fine lattice of
hexagons. Each hexagon reads the map at its own random offset, and (unless the material has a direction) at its own
random turn. Where hexagons meet, three readings are blended, and the blend is sharpened so the higher feature (the
brighter grain, the raised pore) wins outright instead of two features showing half-and-half. The blend also keeps the
picture's contrast, which an ordinary cross-fade would wash out. The method is Mikkelsen's "Practical Real-Time
Hex-Tiling" (JCGT 2022), with the contrast-keeping blend of Heitz & Neyret (HPG 2018). The repeat is gone: in our
measurement on granite the correlation of the picture with itself one tile over falls from 1.00 (plain) to about 0.00.

Settings, all with sensible defaults:

- **Rotation**: on for stone, plaster, rust, concrete, sand; **off** for anything with a direction (wood grain,
  veined marble, brushed metal, wind ripples), which is then only offset, so the grain keeps running one way.
- **Stretch** and **grain angle**: for a surface with a direction, the hexagons are made up to 3 times longer along it
  than across, so few of their edges cross the grain and cut an oak's arches or a marble's veins end on. The export
  measures the direction from the colour map at any angle (its structure tensor; `direction` in the maps JSON) and
  stretches more the stronger it is. No hexagon is longer than 0.9 of a tile along the grain: inside a longer one the
  tile's own repeat would show again (oak stretched 4 times at a cell of 0.5 correlated 0.48 with itself one tile up).
- **Across**: the share of each hexagon's random offset taken across the grain (1; 0.5 for a strong grain such as
  oak), so fewer grain lines break at a long edge.
- **Cell**: the hexagons' size in tiles (0.6, smaller when stretched). Smaller hides more but blends more often.
- **Sharpness**: how crisply readings meet (0.6). Lower is softer but can show faint doubled features.
- **Contrast**: how much of the blend's lost contrast is restored (1).

It costs three reads of each map instead of one: on an Apple M4 Max a full-window plane with five maps drew about 570–590
frames a second against about 770 for the plain repeat.

**Not for regular structures.** A weave, brick bond, tiles, scales or chainmail is a lattice: offsetting hexagons would
cut threads and joints at the hexagon edges. For those, use remedy 3.

In three.js, with the npm package:

```js
import { noRepeatMaterial } from '@natural-textures/core/norepeat';
const material = noRepeatMaterial({ map, normalMap, roughnessMap, aoMap, heightMap }, { mode: 'hex', rotation: true, repeat: 8 });
```

Or tick **No-repeat kit** when exporting maps: the zip then holds `material.js` (ready to import), `norepeat.glsl` (the
same functions for any WebGL 2 / GLSL ES 3.0 engine, with this material's values), the recommended settings as JSON, and a README.

### 2. A larger tile (where you cannot run a shader)

Export with **Area 2x** or **4x**: the tile covers two or four times the surface each way at the same pixels per unit,
so the repeat comes two or four times less often (a 2048 map at 4x is an 8192 map). It is a larger stretch of the
surface, not the 1x tile repeated inside it: measured (`node scripts/norepeat.mjs <ids> --areas`), the correlation of
a 4x map with itself shifted by the 1x tile's width is about 0 for granite, oak and toad skin (a brick wall's stays
about 0.5, its courses lining up by design), and each map wraps at its own edges like the 1x tile. It still repeats,
just further apart; on a large wall seen from afar, combine it with remedy 3.

### 3. A variation layer (for regular structures, and on top of either)

Keep the plain repeat and lay a large, soft, non-repeating variation over it: a little lighter and darker, a little
warmer and cooler, a little rougher and smoother, the relief a little deeper and shallower, changing over several tiles.
Neighbouring repeats then differ as real bricks, boards and bolts of cloth do, while every thread and joint stays in
place. It does not hide the repeat of each brick's own tone; it makes the grid much harder to see from a distance. In
the no-repeat helper this is `mode: 'variation'` (strength `variation`, size `variationSize` in tiles, 3.7 by default:
not a whole number, so it never lines up with the tiles). The kit picks it for every material with a known lattice.

## By hand in other tools

None of these needs code from us; each uses the tool's own nodes.

### Blender (Shader Editor)

Run in Blender 5.1.2 (Cycles on the CPU, in the background) on a no-repeat kit from the export:
`loop/shots/v8-05-blender.jpg` shows rusted iron and oak, each 6 × 6 tiles, plain, with remedy 1 and with remedy 3.
`scripts/blender-norepeat.py` builds exactly the nodes below on three planes and renders them:

```
Blender --background --factory-startup --python scripts/blender-norepeat.py -- <unzipped maps folder> <material id> \
    --out still.png --blend nodes.blend
```

`--blend` saves the file, whose node groups ("NT No-Repeat UV", "NT Variation") can be appended into your own scene
(File › Append › NodeTree). Or build them by hand (names as in Blender 4.2 to 5.1's Add menu):

Remedy 1, a random offset per cell, with built-in nodes. Write T for how many times the maps repeat across the UV
(the export's `tile` note says how to choose it):

1. **Texture Coordinate** (its **UV** output) → **Mapping** (Type Point, **Scale** T, T, 1). The maps repeat once per
   unit of the Mapping's output; call it the tiled UV.
2. **Voronoi Texture** (2D, F1, **Randomness** 1, **Scale 1.5**) fed by the tiled UV: 1.5 cells to a tile. (Its Scale
   multiplies what it is fed, so it is 1.5, not 1.5 × T: the tiled UV already holds T.) Its **Color** output is a
   different random colour in each cell.
3. **Vector Math** set to **Add**: the tiled UV plus the Voronoi's Color, so each cell reads the maps at its own random
   offset of up to a tile. To turn each cell too (stone, rust, plaster; not wood, veins or brushed metal): before the
   Add, a **Vector Rotate** (Type Z Axis) on the tiled UV, its **Angle** from the Voronoi Color through **Separate
   Color** (Red) and **Math: Multiply** by 6.2832.
4. Feed that vector into every map's **Image Texture** node (colour as sRGB; roughness, metalness, AO and the normal map
   as Non-Color), each with extension **Repeat**.
5. The cells' edges show as hard lines; hide them with a second set read from a lattice half a cell away: a **Vector
   Math: Add** of (0.5, 0.5, 0) on the tiled UV before a second Voronoi (the same settings), and steps 3 and 4 again from
   it, so every map has a second Image Texture. A third **Voronoi Texture**, fed like the first but with Feature
   **Distance to Edge**, through a **Map Range** (From 0 to 0.15, **To 1 to 0**: 1 at the first lattice's edges, 0 from
   0.15 of a cell in) is the **Factor** of a **Mix** node (Color, Blend Mix) per map, its **A** input the first set's
   Image Texture and its **B** the second's. (With To 0 to 1 instead, as this page said before V8-05, A shows exactly
   where its edges are; and Scale 1.5 × T in step 2 cuts the maps into shards nine to a tile: both tried, both wrong.)
   Mix the normal map's colours before its **Normal Map** node (Tangent Space), not the normals after it.

For a surface with a direction (the kit's `stretch` above 1), make the cells longer along the grain: feed both F1
Voronois and the Distance to Edge one through a **Vector Rotate** (Z Axis, Angle 90° less the kit's `grainAngle`) and a
**Vector Math: Multiply** by (1, 1 / stretch, 1), and raise their Scale to stretch / 0.9 if that is more than 1.5, so
no cell is longer than 0.9 of a tile along the grain. These nodes blend by a plain fade, not by height as the
shader does, so a stretch of about 2 served oak best in Blender (the script caps it there). Even so wood keeps more
broken arches here than through the kit's shader; for wood that matters, prefer remedy 2 or the shader.

Remedy 3, a variation layer: a **Noise Texture** (2D) fed by the **UV itself** (not the tiled UV), **Scale** 0.3 × T
(one feature about every three tiles), **Detail** 2, its **Fac** through a **Map Range** (From 0.4 to 0.6, To 0 to 1,
Clamp on). Use it as the **Factor** of a **Mix** node (Color, Blend **Mix**) whose A is the colour map and B a
slightly darker, warmer copy of it (**Hue/Saturation/Value**: Hue 0.49, Saturation 1.05, Value 0.88). (Blend Multiply,
as this page said before, multiplies the colour by its own darker copy and darkens everything.) For the roughness,
**Math: Subtract** 0.5 from the same Map Range result and **Math: Multiply Add** it (× 0.16) onto the roughness map,
Clamp on: at most ±0.08. Measured on the renders, remedy 3 leaves the repeat in place (correlation one tile over 0.57
on rust, 0.96 on oak, against 0.97 plain); it only varies the grid, as it says. Remedy 1 brings it to 0.00 on both.

### Unreal Engine (Material Editor)

*Not run in the tool: Unreal is not installed where these steps were written. Treat node names as a guide and check
them against your version.*

1. Recent versions ship a **TextureVariation** material function (search the palette; check your version's
   documentation for its inputs): it reads a texture without visible repetition from a noise-driven offset. Use it
   for each map with the same settings so colour, roughness and normal stay in register.
2. Or build it: **TexCoord** → **Multiply** (tile count) → into a **Noise** node (Voronoi, output the cell value) →
   **Multiply** by a large odd number → **Frac** → add to the UV. Sample the texture with that UV and again with the
   UV shifted by half, and **Lerp** between them by a smoothed **Noise** value, so cell edges do not show.
3. Remedy 3: a world-aligned **Noise** node (Scale small, Levels 2) → **Lerp** between 0.9 and 1.1 → **Multiply** the
   base colour; the same noise, scaled to ±0.05, **Add** to the roughness. Material **Detail Texturing** also breaks up
   repetition close up.
4. Exported normal maps are OpenGL (+Y up): tick **Flip Green Channel** on the texture asset.

### Unity (Shader Graph)

*Not run in the tool: Unity is not installed where these steps were written. Treat node names as a guide and check
them against your version.*

1. **UV** → **Tiling And Offset** (tile count) → **Voronoi** node (Cell Density about 1.5) → use its **Cells** output
   (a random value per cell) through a **Multiply** (by a vector such as 17.3, 31.7) and **Fraction** as a random
   offset; **Add** it to the tiled UV.
2. **Sample Texture 2D** with that UV for colour, mask and normal (set the normal's Type to Normal). For rotation, a
   **Rotate** node (Radians, angle from the Cells value times 6.283) before sampling; off for grain.
3. To hide cell edges, sample a second time with the Voronoi offset by half a cell and **Lerp** the two by a
   **Smoothstep** of the Voronoi **Out** (distance) value.
4. Remedy 3: a **Simple Noise** (Scale about 0.3 of the tile count) → **Remap** (0..1 to 0.9..1.1) → **Multiply** with
   the base colour; a smaller remap added to smoothness. In URP/HDRP Lit materials, **Detail Maps** also help close up.
5. Unity reads OpenGL-style normals (+Y up), as exported.

## What each export carries

The maps JSON note (`<id>_maps.json`) has a `noRepeat` block for every export: the recommended mode and settings, why,
the tile's size in surface units, and how strongly and which way the maps run (`grain`, across over up, and
`direction`, the structure tensor's anisotropy and angle). Ticking **No-repeat kit** adds the shader,
the three.js snippet, the settings file and a README to the zip. Code: `packages/core/src/tsl/norepeat.ts` (the shader as TSL
functions, also exported from `@natural-textures/core/tsl`), `packages/core/src/norepeat/glsl.ts` (the same in GLSL, exported as
`NOREPEAT` from `@natural-textures/core/norepeat`, which the kit's `norepeat.glsl` is made from; the engine itself does not draw with it) and
`packages/core/src/norepeat/index.ts` (the three.js helper, `@natural-textures/core/norepeat`: `noRepeatNode` for a `WebGPURenderer`); `scripts/blender-norepeat.py` (the Blender set-up above).
