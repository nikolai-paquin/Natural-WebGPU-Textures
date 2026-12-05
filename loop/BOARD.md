# Board

**Gate:** closed. Milestone: V2 on WebGPU (`docs/V2-WEBGPU-PLAN.md`, branch `v2-webgpu`). The owner said on 2026-12-01 to run the whole port unattended ("auto on everything"); what would have waited at review gates A and B is written to `loop/REVIEW.md` instead, and the look of every ported material is still the owner's to sign.

Task line: `T-id · type/difficulty · what · files · acceptance`. Status is the section it sits in.

## Queue

The owner said on 2026-12-01 to finish the Phase 4 list (and keeps the minified `dist`).

- decisions still the owner's (`loop/REVIEW.md`): which Phase 4 features become defaults
- speed · read once with every switch off (`loop/shots/fps-v2.txt`, REVIEW); each Phase 4 switch read on (REVIEW); still to read: zoom 3 and the low tier
- Phase 4, left after the rough-spot pass (`loop/REVIEW.md`): honey's lumps; the high-tier drape's missing flare; about 30 links at 5 to 7% on the denim tunic; the skirt's waistband; velvet with strands reads as dots; mercury's bead too deep and dimpled; dense rims do not show

## Done

- 2026-12-01 · W4 rough spots · Speed read with each switch on, then: scattering and dense specimens back above 240 with their switches on; soft petal outlines; velvet pile, grass shading; mercury's rim and smooth outlines; the tunic's stretch and the still drape's tether; device loss on the horizon maps. All opt-in; gate passed with every picture at 0.00%.

- 2026-12-01 · W4 finishing pass · The owner's list: timing reads cost not queue wait; garment seams closed and the form kept off; the still drape rests on the floor; strand gloss option, wool haze, feather barbs, grass from the preset; mercury at 50,000 holds together, the surface blur, the molten crust; light through thin parts; the mark and blend as true layers with one map for the march; horizon shadow on 3D maps. All opt-in; gate passed with every picture at 0.00%.

- 2026-12-01 · W3-07 · V1 removed after gate B: `src/glsl/` (but the no-repeat GLSL the studio's kit hands out, now `norepeat/glsl.ts`), `patch.ts`, the seventeen V1 `material.ts` harnesses, the V1 halves of fur, the pool, the fluids, the fibre halo, mark, blend, no-repeat and unlit, the `/glsl` entry, and the ported list (`loop/v2-ported.json`, `--v1`). `tests/baseline/` now holds the WebGPU pictures. The parity harness is kept with the 3 cases whose reference is not V1 (self, horizon); the V1 tests are deleted or rewritten against the node path, none skipped. Sizes: base 12.0 KB, largest family (solid) 38.8 KB.

- 2026-12-01 · W4-01 … W4-10 · A first working version of every new-in-V2 row, each opt-in and off by default (gate passed with the switches off; no baseline moved): GPU timing, 16-bit relief with horizon shadow, dense specimens, cloth on the GPU, garments, fur as strands and strands on cloth, the pour on the GPU, subsurface scattering, layered materials. What each does and does not do: `loop/REVIEW.md`. The join code for mark and blend moved out of the shared depth chunk (solid 39.7 KB, terrain 39.6).

- 2026-12-01 · W1, W2, W3-01 … W3-05 · Every kind on WebGPU: 58 of 58, 465 materials. The shared chunks, finish, unlit, picture mode, no-repeat, mark and blend through the depth layer's join hook; all 27 living families; the sixteen families with harnesses of their own; the studio, its exports, the element, r3f, the fluid pour, the `/tsl` entry. Parity 1,219 cases. Sizes: base 12.6 KB, largest family 39.3 (with `dist` minified: a decision in `loop/REVIEW.md`). 396 of 475 pictures within 1.5% of their WebGL baselines; the rest are listed in `loop/REVIEW.md`. Speed not measured.

- 2026-12-02 · W2-a · The living harness completed for every flag the 27 families set (uv, cut, aniso, glint, glow, coat, alpha, clear), `insect` ported (5 materials, 0.00 to 0.43% from their WebGL baselines; base + insect 34.1 KB). Open: the cocoon's two parity cases pass only with a widened tolerance (worst 28.9/255), cause not found. `scripts/devshot.mjs` photographs from the dev server so family rows can run side by side.
- 2026-12-02 · W0-06 · The spike's numbers, in `loop/REVIEW.md`. Fixed loops written out and the colour reusing the height's shapes (2 height evaluations a pixel, V1's budget). Frame rates could not be measured reliably: another project was using the GPU.
- 2026-12-02 · W0-04a, W0-04b, W0-05 · The depth and wear layer in TSL (27 parity cases), the bake on RenderTarget/RenderTarget3D before each frame, the living harness on node materials, `tanned` ported: ostrich-leather 0.70% and tooled-leather 2.70% from their WebGL baselines; base + tanned 29.2 KB (V1 31.5).
- 2026-12-02 · W0-03 · The parity harness (`node scripts/parity.mjs`, cases in `packages/core/test/parity/`, a gate check) and the noise chunks in TSL (`packages/core/src/tsl/noise.ts`). 10 cases, all 0.000/255 from the GLSL. Functions with a layout compile to real WGSL functions, once each.
- 2026-12-02 · W0-02 · The stage on WebGPURenderer (`ready`, null without WebGPU, device loss), plain createMaterial as a node material, the studio harmless on unported kinds; kind `plain` ported (studio-clay). Gate passed; studio-clay 0.02% from its WebGL baseline. 6 V1 shader tests skipped until their families' ports. The floor's shadow layers were reblended (three's linear output pass drew them lighter than the floor).
- 2026-12-01 · W0-01 · The V2 plan; the gate on a WebGPU device, the ported list (`loop/v2-ported.json`), `--v1`. Gate passed; `--v1` matched all 475 WebGL baselines. Commit 41ae366.
- 2026-11-28 · 0.1.0 · First public release: 465 materials in twenty families. The board, review and log of the build before it were kept out of the public repository.

## Parked
