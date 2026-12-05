# Review

Where the loop and the owner talk. The loop writes under "For the owner"; the owner writes under "From the owner". The loop turns those notes into board tasks at its next run and moves them to "Handled".

## For the owner

### Phase 4, the finishing pass you asked for (2026-12-01)

Everything is still opt-in and off by default: the gate passed with all 474 pictures at 0.00% from their baselines. The table below was written before this pass; where the two disagree, this is the later word. Pictures are in `loop/shots/v4f-*.png` (before and after; not committed). All of it was measured on the software renderer unless it says otherwise, and it was measured for speed afterwards (the table below).

- **Timing (W4-01): the old number was queue wait, not cost.** A pass's begin is stamped when the frame is handed over and its end when its pixels finish behind every queued frame. `readGpuMs` now reads the raw timestamps and reports the time at least one pass was under way per frame. On fourteen materials GPU ms × fps is 98 to 101% of a second (cotton-gauze 10.09 ms at 99 fps; it read 54.69). On a page drawing flat out that is the frame period, so it confirms the frame count but is not an independent cost, and time another program holds the GPU still counts. **Still not a load-proof budget.** Not explained: why the queue is about eleven frames deep on the metals and reliefs and one on burlap. `fps.mjs` no longer keeps the last material's page open during its timing page (why the full run stopped on zebrawood). The GPU column in `loop/shots/fps-v2.txt` is the old reading.
- **Cloth and garments (W4-04, W4-05).** The tunic's white holes were the clay form showing through (denim's crumple moves the mesh up to 3 cm inward; the cloth sat 6 mm off): the garment now keeps a clearance worked out from the preset. Sewn pairs are solved as one point: widest gap under 0.001 mm (was 6 to 14 mm). The armpit corner is sewn and the neckline made long enough for the neck. The pale seam line was the form seen through a slit, now filled. **Left:** stretch of 24 to 33% in single links at the neckline corners and armpits; a straight line on denim where one panel's twill meets the other's. Still drape: the GPU cloth could not stretch and hung 2 cm clear of the floor the CPU cloth rests on; it now hangs longer by that give. Silk's hem: 20 creases (CPU 17, before 7), width 1.76 (CPU 1.70). **Denim's hem moved further from the CPU cloth's** (1.63 against 1.48; it was 1.56). Silk at high resolution still settles to its cap.
- **Strands (W4-06, W4-07).** A `gloss` option (`&strandgloss=<n>`, 1 is physical, the default). Measured on fox-fur, gloss 1 already has the shells' mean brightness in the highlight band; the shells' highlight is narrower with brighter glints (99th centile 215 against 186) and no value up to 10 reaches them. Yours to choose: `v4f-strands-fox-fur-shells`, `-gloss1`, `-gloss6`. Wool's halo now reads as haze over about a third of the cloth (was 475 speckled pixels); zoomed in it is still far sparser than the default halo. **Velvet is still nearly invisible.** Feathers: barbs take the vane's colour, lie along its barbs and stay out of splits; parrot's magenta specks are gone; on owl they can hardly be told from the feather. Grass and astroturf take blade size, direction and colour from the preset; they cover ground the default shows (dark ground 27% to under 1%) and read lighter than the default.
- **The pour (W4-08).** Mercury at 50,000: the anti-clumping strength was fixed at every spacing and so twelve times too strong there; scaled, the pool is one body (area 1.48 of the dish's 3.14, was 2.87; no particle lost). Its edge is thin and ragged, a level pool and not a rounded bead. Grain: the depth blur's taps sat several pixels apart; now three rounds of nine taps (6 passes and 54 reads a pixel, up from 2 and 34: **cost unmeasured**). Molten-metal and lava show plates and glow (`export * from './liquid'` added to the `tsl` entry).
- **Light through thin parts (W4-09).** From Jimenez et al. 2010, with the pass's own depth map for the key and rim lamps. Leaf and petal change (18% and 12% of pixels); **candle-wax and jade do not change by a pixel**, taken to mean their own glow term already exceeds it. The old glow is reduced by what the new term supplies, with the switch on only. Leaf thickness 0.25 mm (Poorter et al. 2009); **petal 0.15 mm is the loop's own estimate, no source**. Petal outlines where another petal is in the way are dimmer, not gone (contrast 3.6 to 2.0). A sheet nearly edge-on to the lamp can count itself as in the way. Device loss tested.
- **Layers (W4-10).** The earlier claim that mark edits rebake nothing was false through the studio: every inspector edit rebuilt the material. Now counted at the device: mark depth, place and size draw and compile nothing; blend amount, thickness and breakup compile nothing and redraw one joined map (a pass per slice). The march reads one map again. The shifted mean on 2D maps is three's one-tap mip generation on a map that is not a power of two; the switch-off map does it too. On against off: snake-skin with moss 5.34% to 0.02%, mossy-stone 1.47 to 0.67%.
- **Horizon shadow on 3D maps (W4-02).** Built: 26 directions in seven 3D textures (Max 1988; Sloan and Cohen 2000). No visible change on displaced specimens; in parallax mode under raking light bark changes 4.0% of pixels. Bake cost is an estimate from a stand-in pass (0.22 s, 9.5 MB for a 103×128×27 map; 1.3 s, 56 MB at 128³). **Device loss on the new maps not tested.** `?relief16=2d` keeps the 2D horizons only.
- **Not in this pass:** dense rims (W4-03) are as the table says.

### Phase 4, the rough spots (2026-12-01, the last pass)

The owner asked for the rough spots fixed. All still opt-in: the gate passed with all 474 pictures at 0.00% from their baselines. Pictures are in `loop/shots/v4r-*.png` (before and after; not committed). This is the latest word; the sections below it are earlier.

**Speed after the fixes** (fps off → on, real GPU, zoom 1, high tier, each read once, off and on back to back; granite read between groups as a check: 365, 360, **210**, 360, 341, so the GPU was loaded while velvet and parrot-feather were read and both their figures are low):

| Switch | Before the fixes | Now |
|---|---|---|
| `scatter=1` | frog-skin 688 → 123, jade 607 → 187 | frog-skin 692 → 570, jade 615 → 554, rose-petal 3885 → 1562, green-leaf 3581 → 2032, candle-wax 4789 → 2315 |
| `dense=1` | carved-limestone 261 → 113, granite 360 → 219, bark 574 → 332 | carved-limestone 257 → 255, granite 368 → 325, bark 566 → 494, brick 309 → 284, coral 897 → 791 |
| `strands=1` | velvet 719 → 293, parrot-feather 1060 → 499, fox-fur 810 → 533 | velvet 426 → 265 and parrot-feather 626 → 399 (both under load), fox-fur 810 → 540, grass 615 → 2153 |
| `gpufluid=1` | honey 53 → 1342, mercury 274 → 1746 | honey 56 → 2549, mercury 270 → 4242, water 271 → 2471, lava 378 → 3490 (the pour now sleeps at rest, so these are mostly a still pool) |
| `gpucloth=1` | denim 233 → 165, silk 1158 → 1085 | denim 222 → 162, silk 1124 → 936; tunic at `high`: denim 510, silk 2251 |

No feature now takes a material from over 240 to under it. Denim and linen on the drape are under 240 with or without the GPU cloth; its cost is the denser mesh (48,000 points), not the simulation (about 3%): at the CPU cloth's mesh density the GPU cloth is faster than the CPU one (denim 248 against 233, `gpucloth=low`).

- **Scattering.** Render passes a frame 7 → 4 or 5: the lamp depth maps are redrawn only when the lamp or a mesh moves (or every 8 frames), and the second blur is done inside the composite. A shape change the pass cannot see shows in the maps up to 8 frames late. Petal outlines are now soft (percentage-closer soft shadows, Fernando 2005): ramp 8 → 27 px, contrast across the edge unchanged. A leaf no longer shades itself (1.44% of pixels → 0.16%, the rest on the stalk). Petal thickness is 0.12 mm, after Sulborska et al. 2012 on *Rosa rugosa*; **the paper itself could not be opened and the figure comes from search extracts**, as the comment says. Candle-wax and jade: the term reaches them, but their own glow is stronger at every pixel (the wax tube lets through about 6% at most, the jade sphere 1%), so nothing changes; neither specimen has a thin rim.
- **Dense specimens.** The cost was the points themselves, drawn twice a frame. Factors cut (slab 2 → 1.25, sphere 2 → 4/3, knot and rough 3 → 2, relief 2 → 1) and a mesh is made dense only for a material that displaces. **Rims never look rougher, even at 4 times zoom and the old factor**: granite's relief is about a pixel deep at the gate's framing and the fine relief is finer than the mesh. What dense gives is closed seams: the default slab has 1,256 pairs of edge points whose normals disagree by up to 25°, which opens bark's corner by about 6 px; with dense on, open crack pixels at that corner fall from 85 to 7. The default slab is untouched.
- **Horizon maps (relief16).** Device loss tested: all seven horizon textures are remade and the picture is identical. The shipped bake, measured on the software renderer for bark: 0.86 s and 12.9 MB (the earlier estimate said 0.22 s and 9.5 MB).
- **Strands.** Velvet's pile is sized from the preset (one tuft a thread crossing), lit by its own direction with the cloth's pile law, leans with the nap and takes the stage's shadow. **It reads as separate pink-tipped dots, about 2 px each at the gate's framing, coarser than the default velvet, and the rim-to-centre ratio is lower than with strands off** (sphere: 9.0 → 7.1). Grass and turf darken toward the root (Monsi and Saeki 1953) and their mean brightness is within 4% of the default's; the constant K was fitted (0.3 grass, 0.7 turf), not derived. The feather's cost is not shown to be cut. The software renderer now draws the full pile count; stills take 7 to 10 s.
- **The pour.** Mercury at 50,000: the edge was a skirt 1.9 particle layers thick; with the cohesion term of Akinci et al. 2013 (mercury only) it is 3.4 to 5.5 layers and the pool is half the area. **The bead is about 1.6 times deeper than real mercury's, the settled pool looks finely dimpled, and the strength sits about 20% above where it spreads back into a sheet.** Outlines are smoothed for every liquid (mercury's roughness at zoom 3: 3.79 → 0.68 px); edges where the stream meets the pool are still toothed. **Honey's lumps are not fixed**: they are in the particles (the pool is 2 to 5 particles deep) and five attempts left them the same. Passes cover only the liquid's part of the screen and the simulation sleeps at rest; moving the camera while it sleeps and device loss were not tested.
- **Garments.** Tunic: worst link 25 to 33% → 5 to 7% (round neck hole, measures snapped to the grid, arms sloping 20°, friction bounded by pressure, 48 substeps at high). **Denim keeps about 30 links at 5 to 7%.** The seam line on denim was the back panel's twill mirrored: **the agent changed it though told to leave it if it was only the weave**; a panel worn other side out now has its UVs mirrored so the cloth's face is out (one line in `gpucloth/panels.ts`, easy to revert; yours to keep or not). The skirt was not worked on: about 26% stretch at its gathered waistband in denim.
- **Still drape.** The tether held height only; it now holds the full distance from the rod. Low tier hem widths against the CPU cloth: denim 1.486 (1.479), silk 1.683 (1.701), linen 1.770 (1.705: further than before). The cloth now truly settles (silk high in about 530 steps, was running to the cap of 1,920). **At the high tier the hem is narrower and further from the CPU cloth's** (silk 1.44 against 1.70): straight pleats, no flare at the floor; what would restore the flare was not found.

### Speed with each Phase 4 switch on (read 2026-12-01)

`npm run fps -- <ids> --with "<switch>=1"` (new flag), zoom 1, high tier, M4 Max, frames per second off then on. Readings, each taken once. A first pass was spoiled halfway by something else on the GPU and is not used for layers, strands and cloth; the second pass read each material off and on back to back, with granite read between groups as a check (365, 365, 366, 372: quiet).

| Switch | Off → on | Reading |
|---|---|---|
| `relief16=1` | granite 360 → 360, brick 412 → 404, oak 453 → 444, knurled-steel 541 → 534, bark 574 → 558, snake-skin 886 → 893 | Free, within 3% |
| `layers=1` | mossy-stone 350 → 349, rusting-steel 495 → 490, inscribed-marble 462 → 467, monogram-leather 811 → 809 | Free |
| `dense=1` | carved-limestone 261 → **113**, granite 360 → **219**, bark 574 → 332 | **Costs 40 to 57%; two fall under 240** |
| `scatter=1` | frog-skin 688 → **123**, jade 607 → **187**, rose-petal 3894 → 254, green-leaf 3586 → 310, candle-wax 4761 → 2155 | **Costly; frog-skin and jade fall under 240** |
| `strands=1` | fox-fur 810 → 533 (`full`: 534), rabbit-fur 791 → 714, velvet 719 → 293, parrot-feather 1060 → 499; wool 195 → 257, grass 620 → 2175, astroturf 610 → 1304 | All above 240. Wool, grass and turf are faster because strands replace the shell halo or the marched blades |
| `gpucloth=1` on the drape | silk 1158 → 1085 (`high` 1089), denim 233 → **165** (`high` 154), linen 212 → **165** (163) | Denim and linen lose about a quarter and are under 240 either way (cloth's accepted exception covers the default only) |
| garments, `gpucloth=high` | tunic: denim 543, silk 2496; skirt: denim 550 | First pass only. Read once the garment had settled, so mostly a still garment |
| `gpufluid=1` on the pour | honey 53 → 1342, water 281 → 1314, mercury 274 → 1746, lava 395 → 1620 | First pass only, but the gap is far wider than the noise. Off, the CPU solver is the limit (the GPU is idle 84 to 97% of the time) |

### New in V2 (Phase 4): what is built, for you to look at (2026-12-01)

All ten rows have a first working version. **Every one is opt-in and off by default**, because you have not yet reviewed parity: with the switches off, the gate's pictures did not move. None was measured for speed (the GPU was shared), and whether any looks right is yours to say. Pictures are in `loop/shots/` (not committed); switches go on the studio's address, e.g. `http://localhost:5183/?m=fox-fur&strands=1`.

| Row | Switch | Works | Does not, or not checked |
|---|---|---|---|
| W4-01 GPU timing | `?timing=1`; `npm run fps` prints GPU ms, `--gpu` lets it decide | Readings agree with the frame rate on bone, granite, linen (1.5, 2.7, 4.7 ms) | It reports the longest pass of a frame, not the sum (the sum read three times too high); that can understate. cotton-gauze reads 35 to 49 ms at 99 fps, unexplained. **Indicative only: not yet fit to be a budget.** |
| W4-02 16-bit relief, horizon shadow | `?relief16=1` | 2D maps: horizon shadow in 8 directions and baked occlusion (knurled-steel, snake-skin: grooves lighter, some shadow edges darker) | 3D maps (most materials) get only the 16-bit map and keep the marched shadow; no visible change seen there |
| W4-03 dense specimens | `?dense=1` (`full` forces it on software) | Meshes 4 to 9 times denser, seams welded, the vertex moved by the whole relief; bark's stepped top edge and a dotted line in the floor shadow are gone | **Rims are not visibly rougher** at the gate's framing: the relief is under a pixel deep there. Found: today's slab has duplicate edge points with disagreeing normals, so deep relief can open its edges slightly |
| W4-04 cloth on the GPU | `?gpucloth=1` (`high` forces 200 × 240) | XPBD, stable, no NaN in 600 frames; self-collision cuts close pairs from 819 to 6; breeze, pointer, stopping off screen, device loss all work on software and the real GPU | **Still frames show no small folds**: the hem now gathers a little (silk's hem width 1.46 against the CPU cloth's 1.70) but the fold count is as before; folds appear when dragged live. With self-collision the settle runs to its cap |
| W4-05 garments | `?gpucloth=1&garment=skirt|tunic|throw` | Original panel-and-seam patterns made in code; the skirt gathers into pleats on its form, the throw falls in folds | Fixed since: the tunic's seams close (widest gap 6 to 11 mm at the neckline corners), the skirt's seam is welded, garments can be held. Left: denim shows faint seam marks and, on the tunic at high resolution, small white holes of unknown cause. Triangle-level penetration unchecked |
| W4-06 fur as strands | `?strands=1` (`full` forces the high count) | Closed coats at 65,536 hairs, fine tapered hairs, fuzzy rim, patterns kept, wool forms locks | **The highlight is much fainter than the shells', and that is the physically right one**: a test showed the strand lobe returned twice a fibre's reflectance (now halved); by the same measure the shells' lobe is about six times a fibre's. Which you prefer is yours to say. Low counts now widen the hairs (up to 3 times) and no longer show skin |
| W4-07 strands reused | `?strands=1` on a cloth | Terry loops, wool halo | Wool's halo becomes sparse speckle and loses its haze (the default halo is untouched); velvet pile is sub-pixel. Grass and astroturf now grow blades; parrot-feather shows dark speckle along its splits, owl-feather a faint fringe |
| W4-08 the pour on the GPU | `?gpufluid=1` | Stable at 50,000 particles for honey and water; screen-space surface; water clear; metals reflect, milk and chocolate opaque | **Mercury at 50,000 spreads into a sheet that reads as shards; the surface is grainy.** A surface-tension model (Akinci et al. 2013) and a narrow-range filter were tried, measured, and taken out again: neither helped (the measurements are in a comment in `packages/fluid/src/gpu-math.ts`). The molten crust needs `export * from './liquid'` in core's `tsl/index.ts`, not added |
| W4-09 subsurface scattering | `?scatter=1` | Separable pass, widths from real sizes, specular kept sharp; frog-skin 26% of pixels change, wax 6 to 11%, jade and leaf 7% | Light through thin parts not done (needs a thickness the shadow map does not hold); the old glow terms are kept |
| W4-10 layered materials | `?layers=1` | Base plus one blend layer: sweeping the amount bakes nothing and compiles nothing (21 rebakes before) | Since: the mark is a layer too (changing its depth, place or size rebakes nothing); V1's thickness cap reproduced, so on and off differ by 0.01 to 1.5% at the gate's threshold. The march reads two taps a step with it on. On a 2D map the smallest mip level's mean shifts (green 0.50 to 0.61), not explained |

**Decisions these raise:** which of the ten you want kept, finished, or dropped; for each kept one, whether it becomes the default (replacing its V1 technique, as the plan intended) after you sign its look; whether models (garments) get a size rule of their own (plan D9).

### V2 on WebGPU: what review gate B would ask (2026-12-01)

Every kind is ported: 58 of 58, all 465 materials, on WebGPU only. V1's WebGL code was removed on 2026-12-01 after you passed gate B (row W3-07); V2's pictures are now the only baselines, in `tests/baseline/`.

**How far V2's pictures are from the WebGL ones** (share of pixels over the gate's threshold, 474 pictures and the studio's own; V2 baselines in `tests/baseline-v2/`, WebGL in `tests/baseline/`, untouched):

| distance | pictures |
|---|---|
| under 0.5% | 334 |
| 0.5 to 1.5% | 62 |
| 1.5 to 5% | 39 |
| 5 to 10% | 18 |
| over 10% | 22 |

Whether any of them looks right is yours to say. To look: `npm run dev`, or the two folders side by side. The ones furthest off, by cause as far as the loop knows it:

- **Real relief where V1 baked flat (your decision of 2026-12-01, kept):** peppercorns 19.7, pasta 16.9, rice 15.6, sesame 15.5, sea-salt 14.6, tea-leaves 12.8, straw 12.5, grass 12.2, hay 11.6, astroturf 11.2, coffee-beans 10.4.
- **Granular stones and earths: explained, and not a defect of the port** (investigated 2026-12-01, nothing changed): quartzite 21.3, pumice 21.0, sand 20.7, sandstone 20.1, adobe 14.4, stucco 12.7, soil 11.3, cast-plaster 8.1, asphalt 7.8, basalt 7.7, bush-hammered-granite 7.5. V1 was served beside V2 and compared view against view. Unlit colour and occlusion agree on all eleven (0.0 to 1.1%), so the height, march, cavity, wear and bake match. With the relief's normal switched off in both, sandstone falls from 20.1 to 0.8%, quartzite 21.3 to 0.5, sand to 3.4, pumice to 2.8. The normal comes from screen-space slopes, which the software renderer takes once per 2 × 2 block of pixels; under WebGPU the screen is flipped in y, so the horizontal slope is read from the block's other row. These stones' grain is finer than a pixel, so their normal is per-block noise, and the other row gives a different noise of the same kind. A real GPU may differ again; matching V1 would mean choosing a row on purpose. Confirmed on four of the eleven; likely the same on the rest. Left over and unexplained: with the normal off V2 is a little brighter (sandstone's mean 68 against 64 of 255). The earlier note "darker in the hollows" is not borne out: lit V2 is slightly brighter with less pixel-scale contrast.
- **Sheer cloth:** cotton-gauze 9.4, tulle 9.0, organza 8.9, lace 6.3, burlap 5.0, chiffon 4.3, mesh 3.7. The see-through dither differs from V1's.
- **Feathers:** parrot-feather 11.0, pheasant-feather 9.5. **Metals with fine glints or film:** gold-leaf 11.6, tarnished-silver 7.8, antique-brass 5.0, bismuth 3.2 (film colours); some glinting materials show 15 to 19% fewer glints.
- **Blended:** mossy-stone 11.3 (was 36 before the join hook), moss 6.5 (paler in the hollows), forest-floor 5.9, flaking-gilt 2.5.
- **Others the loop noticed and left:** hoarfrost 7.0, sugar-crystals 7.5, fluted-glass 5.4, cork 5.1; flint's highlight is matte; chocolate and lava highlights differ; a cut stone's feather mirror flash; the floor's pool of light is a little brighter. In exports: a GLB's roughness and occlusion differ from V1's, and tooled-leather's maps.
- The studio's own layout shot is 11.6% off because the specimen in it changed with the floor shadow.

**Decided 2026-12-01: the owner keeps the minified `dist`.** What was asked: the size budget is met by minifying the built package. After the last features (the join hook for mark and blend, ring options), thirteen family entries were over 40 KB (timber 46.6, terrain 43.3, fabric 42.7, solid 42.6, loom 42.4, the rest within 1.1 KB). Timber was brought down honestly by 5 KB (it no longer drags in all of solid). The rest pass because `packages/core/vite.config.ts` now strips whitespace and shortens local names in `dist` (and a small plugin keeps the space before `from "./chunks/…"`, so the gate still follows imports). Now: base 12.6 KB, largest solid 39.3, terrain 39.2, fabric 38.5, loom 38.4. The budget number was not touched, but what it measures changed: V1's budget was met unminified, and a site's own bundler minifies anyway, so for most users nothing got smaller. If you would rather keep `dist` readable, the build option comes out and about a dozen families need 0.3 to 3.3 KB cut by other means (the likeliest: the join path moved out of the shared depth chunk into the mark and blend entries).

**Speed: read once over all 465 materials (2026-12-01, `loop/shots/fps-v2.txt`).** `npm run fps` at zoom 1, high tier, on the M4 Max, with every Phase 4 switch off. These are readings, not a verdict: I cannot tell whether another project was using the GPU, and four materials read again afterwards moved by about a tenth (cotton-gauze 99 then 86, dragon-hide 390 then 360).
- **450 of 465 read 240 fps or more** (median 723). The 15 under it are all cloth, 99 to 235: cotton-gauze 99, washed-linen 132, tartan 180, flannel 181, raw-canvas 181, burlap 184, houndstooth 185, wool 196, tweed 199, linen 209, herringbone 222, wool-knit 225, fleece 227, cable-knit 229, denim 235. The fibre halo was not thinned.
- **No material read under its V1 floor in `loop/shots/fps-after2.txt`.** Cloth: cotton-gauze 99 (floor 79), washed-linen 132 (95), raw-canvas 181 (137), linen 209 (142), wool 196 (146), denim 235 (161), wool-knit 225 (172), rib-knit 249 (198). The others V1 had under 240 now read above it: dragon-hide 390 (71), relief-bronze 241 (137), modelled-clay 265 (160), carved-limestone 256 (170), cast-plaster 278 (170), reef-scales 797 (218), rusted-iron 415 (227), granite 359 (233), limestone 369 (233). The eight cloths under 240 that are not in the V1 file (tartan, flannel, burlap, houndstooth, tweed, herringbone, fleece, cable-knit) have no floor to compare with; they sit inside the range you accepted for cloth.
- **Close to the line:** relief-bronze 241, rib-knit 249, boucle 253, carved-limestone 256. On a busier machine these would read under 240.
- **The GPU-time column disagrees with the frame rate on nine materials and should not be trusted there:** cotton-gauze 55 ms, antique-brass 42, washed-linen 37, the four reliefs 31 to 34, gold-leaf 27, tarnished-silver 21, while the same materials count 99 to 350 frames a second (a 33 ms frame would be 30 fps). Found since (see the finishing pass above): the old reading was queue wait. Everywhere else the two agree (for example burlap 5.66 ms and 184 fps).
- **Not measured:** zoom 3, the low tier, and any Phase 4 feature switched on.
- The run stopped on its last timing page (zebrawood never loaded within two minutes; alone it loads and reads 529 fps), so the file was put together from the run's log. `scripts/fps.mjs` now carries on when a timing page fails.

**Other facts**
- three.js itself is 93 KB larger gzipped on a page (136.5 to 229.7).
- Without WebGPU the stage returns null and the poster shows; there is no WebGL path.
- Parity with the V1 GLSL: 1,219 cases, each within 2/255 on 99.9% of samples.
- `shape="flat"` on the element drew nothing until an empty 3D placeholder texture was given one real texel; it covers its box again. How granite looks flat was not compared with V1.
- `macroSign` per face is not passed to the depth layer in fabric and textile (the back-face sign is a fragment built-in the layer's functions cannot read); no visible effect was found, none was looked for on back faces.
- Skipped unit tests: eight, all of V1 shader patches, each marked "V1 shader patch; replaced by the node harness". They go with V1 or are rewritten for nodes.
- The r3f package was typechecked and built, not run in a page.
- Still yours (plan section 7): the difference bands, whether V2's pictures replace the WebGL baselines, the speed floors, the version number, the three.js peer range, the wording of `CLAUDE.md` and `PLAN.md` (both still describe WebGL; proposed wording is in the plan, neither file was changed).

### V2 on WebGPU: what review gate A would have asked (2026-12-02)

You said to run the whole port unattended, so the loop did not stop here. These are the spike's results and the calls that are still yours. Plan: `docs/V2-WEBGPU-PLAN.md`.

**Ported so far:** the stage, the plain surface (studio-clay), the depth and wear layer with its bake, the living harness, and `tanned` (ostrich-leather, tooled-leather). Baselines for V2 are in `tests/baseline-v2/`; the WebGL ones in `tests/baseline/` are untouched.

| | from its WebGL baseline (share of pixels over the gate's threshold) |
|---|---|
| studio-clay | 0.02% |
| ostrich-leather | 0.70% |
| tooled-leather | 2.70% |

To look: `npm run dev`, then each of the three; or the files in `tests/baseline-v2/` beside `tests/baseline/`. Whether they look right is yours to say. What the loop saw and does not judge: the pool of light on the floor is a little brighter and the key light's floor shadow a little different (three's WebGPU renderer blends see-through layers in linear light; the floor's shadow layers were reblended for it, see the W0-02 commit); tooled-leather's small seeder stamps read as bright specks where V1 shows small rings.

**Numbers against the plan's stop conditions**
- Numeric parity with the V1 GLSL: 45 cases, worst difference 0.003 of 255.
- Size: base 13.4 KB (V1 13.5); base + tanned 29.2 KB (V1 31.5, which also carried the GLSL exports). The fear that TSL would push families over 40 KB is not borne out by this one family; fabric and terrain are still to come.
- three.js itself is 93 KB larger gzipped on a page (measured in the plan).
- **Speed: see the reading above (2026-12-01); what follows was the state before it.** Readings for the same code ranged from 109 to 1185 fps within an hour, because another project was using the GPU (load average does not show it). The best evidence is one A/B run alternating V1 and V2 in the same minutes: ostrich-leather V1 565 to 575, V2 1014 to 1185; tooled-leather V1 567 to 570, V2 877 to 965; studio-clay V1 753 to 756, V2 4150 to 4620. That last figure is suspicious: `npm run fps` counts animation frames, and under WebGPU frames may be counted faster than the GPU finishes them. Treat every V2 frame rate as unproven until the GPU-timer row (W4-01) is done, and re-run `npm run fps` on a quiet machine.
- Compile and first-frame time: not measured.

**Still yours to decide** (plan section 7): the difference bands, whether V2 shots replace the WebGL baselines, the speed floors, the version number and names, the three.js peer range, and the wording of `CLAUDE.md` and `PLAN.md`. Nothing among these was changed.

**Decided by the owner on 2026-12-01: keep V2's real relief** (do not reproduce V1's flat bake). What the question was: **eleven materials have deeper relief in V2, because V1 had a bug.** V1's relief bake dropped one uniform (`uDpOne`, at `packages/core/src/depth/layer.ts:120`), so any height written as a loop over layers baked as if the loop were empty. V1's displacement, parallax and self-shadow for those materials read an almost flat map; only their shading showed the layers. V2 bakes the real relief, so the surface stands out further and its outline is rougher. The family's numbers match V1 exactly; only the baked map differs. Affected, with their distance from the WebGL picture: peppercorns 19.6%, pasta 16.8%, rice 15.6%, sesame 15.5%, sea-salt 14.5%, tea-leaves 12.8%, straw 12.4%, grass 12.2%, hay 11.6%, astroturf 11.1%, coffee-beans 10.4% (a little also on polymer's sponge and foam, grove, frozen, interior). You approved the V1 look of these. The choice: keep V2's deeper relief (what the code always meant), or have V2 reproduce the flat bake for them. The loop left V2 as it is and did not copy the bug. To look: each of those ids in `npm run dev`, or `tests/baseline-v2/<id>.png` beside `tests/baseline/<id>.png`.

**Solved since the spike:** the silk cocoon and corundum mismatches and the sea-foam hang all had one cause, a V1 loop written out in JavaScript in the port; they now match V1 exactly.

**Known gaps left on purpose:** six unit tests of V1 shader patches are skipped until their families are ported; the device-loss check proves a new device is made, not that a new frame is drawn; a mesh drawn without the stage gets no baked relief map (the bake runs from the stage, before the frame).

### Wording of CLAUDE.md and PLAN.md: applied 2026-12-01

The owner said to apply the proposed V2 wording. Applied as proposed, but for three places brought up to date: the layout line no longer mentions V1's GLSL (removed), the speed line says V2 was read once and no material read under its V1 floor (the floors themselves are unchanged), and `PLAN.md` says the `/glsl` strings went with version 1. Other mentions of WebGL in `PLAN.md` (its history and phase notes) were left as written. Still as they were: the keyword `webgl` and the repository name in the `package.json` files, and the core peer range `>=0.170.0 <0.200.0`, wider than the one version used (0.187).

## From the owner

- 2026-12-01: V2 keeps the real baked relief where V1's bake bug (`uDpOne` dropped) made it flat. The eleven affected materials' V2 pictures are the accepted direction; their look is still to be reviewed like every other.
- 2026-12-05: **Publish V2 as a repository of its own**, `Natural-WebGPU-Textures`, starting from one fresh commit; the WebGL repository (`Natural-WebGL-Textures`, 0.1.0) stays as it is. Package links and the `webgpu` keyword follow.
- 2026-12-01: **Keep the minified `dist`.** Finish the Phase 4 list.
- 2026-12-01: Apply the proposed V2 wording to `CLAUDE.md` and `PLAN.md` (done).
- 2026-12-01: **Review gate B passes.** The owner looked at the 475 pairs (WebGL beside WebGPU) and accepted V2's look: "the new webGPU looks so much better then the GL". V2's pictures become the baselines. Remove V1 (row W3-07).

## Parked

## Handled
