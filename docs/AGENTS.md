# Editing materials as an agent

A material is one file, `materials/<family>/<id>/preset.json` (the format is in [PRESET.md](PRESET.md)). You can edit it by hand, but the command line below is safer: every change goes through `@natural-textures/schema`, which knows each field's range, default and meaning, so a value is checked and clamped before it is written, and a typo is caught instead of silently ignored. Then `shot` photographs the material in the studio exactly as the gate does, so you can look at what you changed.

```bash
npm run material -- --help
```

## The loop

1. **Show** the material and what can be changed: `npm run material -- show linen --fields`. The table gives each field's path, its value (or `(default)` when the file leaves it out), its range and its default. `npm run material -- fields linen --json` gives the same with labels and one line of help per field; read the help, it says what each field does to the look.
2. **Set** one or a few values: `npm run material -- set linen structure.gap 0.3 structure.irregularity 0.6`. It prints `before -> after` for each path, says when a value was clamped, and refuses to write anything the engine would reject. `reset <id> <path>` puts a field back to its default.
3. **Shot**: `npm run material -- shot linen` writes `loop/shots/linen.png`, the specimen alone on the stage, held still, on the material's own shape under studio light. `--shape`, `--light` (`studio`, `candle`, `raking`, `daylight`) and `--zoom 1..12` (closer, for threads and grain) look at it other ways. The first shot after any change rebuilds the studio (well under a second), then serves the built studio and photographs it with Chromium's software renderer, as the gate does; a shot takes about five seconds.
4. **Look** at the PNG. Open it and judge it against what you meant to change; do not assume a number did what you hoped.
5. **Repeat** small steps. Change one idea at a time, so you know which change did what.
6. **Gate**: `npm run gate` (about two minutes). A change is done only when it prints `GATE PASSED`.

`npm run material -- validate` checks every material (or one) with the engine's validator and the schema's check for keys nothing reads.

## Starting a new material

```bash
npm run material -- new <family> <id> [--from <existing-id>] [--type <structure.type>] [--name "..."]
```

- **From nothing**: `npm run material -- new stone weathered-tuff` writes `materials/stone/weathered-tuff/preset.json`, a minimal valid preset of the family's usual structure type (stone for `stone`, weave for `fabric`, glaze for `ceramic`, bakery for `food`, coating for `paint`, `weather` and `synthetic`, and so on), or of `--type`. The structure holds only its required fields, so the schema's defaults apply to the rest; the shape, behaviour and pointer response are the ones the existing materials of that type use. Where the type draws the depth layer, it starts with a `depth` block and a little wear (dust, stains, uneven finish, and chips, scratches, rubbed edges and pits on hard surfaces, fading and pilling on cloth), so it has relief from the first shot rather than reading as a flat picture. The name comes from the id (`Weathered Tuff`) unless `--name` gives one.
- **From a copy**: `--from <id>` copies that material with its id, name and description reset, and its maps with their `PROVENANCE.json` entries (not its poster, which the gate draws afresh). `--type` with `--from` swaps the structure for a fresh one of that type.
- It refuses, with exit code 1 and a message listing what is allowed: an id already used in any family (ids are unique across `materials/`), an id that is not kebab-case (lowercase words joined by single hyphens, starting with a letter), a family or structure type it does not know.
- It checks the preset with the same validator as `validate` before writing it, reads back what it wrote and checks that too, and prints the next steps: `set` to change it, `shot` to look at it, `node scripts/materials-doc.mjs`, and `npm run gate`, which makes a new material's first baseline and poster by itself (`--update` is only for looks that already had a baseline).

See [CONTRIBUTING-MATERIALS.md](CONTRIBUTING-MATERIALS.md) for the whole route from a new preset to a pull request.

## The schema

`packages/schema` (`@natural-textures/schema`) describes every editable field: `fields(preset)` lists those that apply to one preset (a plain weave has no `over`/`under`; only a viscous behaviour has `viscosity`), with `path`, `label`, `group`, `type`, `min`, `max`, `step`, `unit`, `options`, `default` and `help`. `get`, `set`, `reset` and `diff` read and change presets through it; the studio's inspector is built on the same functions. See its [README](../packages/schema/README.md).

`docs/preset.schema.json` is the JSON Schema for `preset.json`, written from the same descriptions by `node scripts/preset-schema.mjs` (the gate fails with `FAIL preset schema` if it is stale). Add `"$schema": "../../../docs/preset.schema.json"` at the top of a preset for completion and checking in an editor; the engine ignores the key.

## The rules that matter

- **Provenance.** Any picture or map in a material folder needs an entry in `PROVENANCE.json` (source, CC0 or original work). `material new` copies a material's maps with their entries; anything else you add, you list. No third-party IP.
- **Budgets.** A material folder stays under 400 KB; the engine's base entry under 16 KB gzipped, and the base with any one family under 40 KB. Presets are tiny; maps are not.
- **Speed.** Run `npm run fps -- --check` after any shader change (it needs `npm run dev` running). It opens the live studio on this machine's real graphics card, 1440×900 at 2× pixels on the high tier, and fails if any material draws under 240 frames a second (`--zoom 3`: 120; `--low` for the low tier). The gate's software renderer says nothing about speed, and CI has no graphics card, so this is not in the gate. The threshold is relative to the hardware: 240 is for an Apple M4 Max, so on another machine measure `main` first and pass `--min n` with what it reaches. `npm run fps -- granite linen` measures just those; `--out file` keeps the table. **GPU time:** beside each frame rate it prints the median and 95th-percentile GPU milliseconds a frame (WebGPU timestamp queries, read from a second page opened with the studio's `?timing=1`; `--no-timing` skips it), which holds up when other programs share the GPU as a frame count does not. With `--check` a second, labelled verdict says how many materials' 95th percentile is over the frame budget (1000/`--min` ms, 4.17 ms at 240). By default `--check` still exits on frame rate alone; `--gpu` makes the GPU-time verdict the one it exits on (a material with no reading then fails). Which of the two decides is the owner's choice. The reading is the time the GPU had a pass of the page under way, per frame, over runs of some hundreds of frames (`packages/core/src/timing/index.ts` says how). It is not any pass's end minus begin: a pass's begin is stamped when the frame is handed to the GPU and its end when its pixels are done, so that difference is how long the frame queued (one frame period on burlap, eleven on antique-brass, which is what the old 30 to 55 ms readings on nine materials were), and a frame's three passes cover the same stretch, so their sum read three times too high. `npm run fps` draws as fast as it can, so the GPU is never idle and the reading is the GPU's own frame period: times the frame rate it comes to about 1000, printed as a percentage (taken with the frame rate of the timing page itself over the same seconds, printed beside it: the first page's count is some seconds older, and the load on the GPU may have changed). So here it confirms that the frames counted were finished by the GPU, and is not a second, independent cost; well under 100% means the GPU was idle part of the time and the page's script is the limit; well over, the line says the two disagree. Like the frame rate it rises when other programs use the GPU.
- **No copied shader code.** A look the existing fields cannot reach is a change to the engine, made from papers and cited, never pasted from Shadertoy or anywhere without an MIT-compatible licence.
- **Baselines.** Changing an existing material changes its screenshot, and the gate fails on it. Run `npm run gate -- --update` only when the look was meant to change, and say so in the commit message. A new material gets its first baseline, poster and provenance entry from the gate on its own.
- **The look is the owner's call.** Show the shot; do not claim it looks right.
- A new material also changes the generated `docs/MATERIALS.md`: run `node scripts/materials-doc.mjs` before the gate.

## Example: a blue linen

```bash
npm run material -- new fabric blue-linen --from linen --name "Blue Linen"
npm run material -- set blue-linen surface.color '#3a5a8c' structure.warpColor '#34548a' structure.weftColor '#c8bea8'
#   structure.warpColor: #bcac8c -> #34548a ...
npm run material -- set blue-linen description "Flax in a loose plain weave, an indigo warp across an undyed weft."
npm run material -- shot blue-linen --zoom 4     # look: blue lengthwise threads, pale crosswise ones?
npm run material -- set blue-linen structure.gap 0.3
npm run material -- shot blue-linen --zoom 4     # look again: wider gaps, more of the dark crossing yarn
node scripts/materials-doc.mjs
npm run gate                                      # saves its baseline and poster, lists the poster in PROVENANCE.json
```

## Example: thicker honey

Honey's motion is its behaviour: `viscosity`, `waveSpeed` and `surfaceTension`, each 0 to 1.

```bash
npm run material -- fields honey | grep behaviour
#   behaviour.viscosity   0.92  0..1  0.2
npm run material -- set honey behaviour.viscosity 1.4
#   behaviour.viscosity: 0.92 -> 1  (clamped to 0..1, step 0.01)
npm run material -- set honey structure.bubbles 0.5 surface.attenuationDistance 0.12
npm run material -- shot honey                    # the pool, deeper amber, more bubbles
npm run material -- shot honey --shape pour       # and pouring
npm run gate                                      # fails on shot honey: the look changed
npm run gate -- --update                          # only because the change was meant; say so in the commit
```

A still shot does not show how a liquid or a cloth moves; for that, open the studio (`npm run dev`) and try it with the pointer.

## Comparing with a real scan

`references/manifest.json` lists CC0 scans from Poly Haven and which of our materials each one stands beside. The scans themselves are not in the repo (34 MB); fetch them once:

```bash
npm run references -- fetch          # downloads the maps into references/<scan>/ (ignored by git), with a SOURCE.txt each
npm run references -- list           # which scan goes with which material
npm run material -- shot washed-linen
npm run references -- sheet washed-linen   # our shot beside the scan's colour, height and normal maps -> loop/shots/ref-washed-linen.png
```

Read the height and normal maps for the size and evenness of the relief, not the colour map for the colour (the linen scan is blue). A scan is something to look at and measure against; to ship one as a material's own map it must also be listed in `PROVENANCE.json`. There is no scan yet for bronze, limestone or scales.

## Driving the studio in a browser

When you have a browser rather than a shell (or want to see a change move), the studio exposes its editor as `window.textureStudio`. Every call goes through the same path as the inspector: values are coerced and clamped by `@natural-textures/schema`, the controls, the stage, the "Edited" badge and the address all follow, and each call is one undo step. Open `npm run dev` (http://localhost:5183) and wait for `window.__ready === true` (the first frame is drawn) before calling it. Add `?still=1` to hold the stage still, so screenshots match from run to run.

| Call | What it does |
|---|---|
| `list()` | Every material's id, in list order (`your-picture` first when there is one) |
| `select(id)` | Shows a material, with its working copy if you edited it earlier in the session; `false` for an unknown id |
| `preset()` | The working copy of the material shown (a copy: changing it changes nothing) |
| `saved()` | Its saved preset, which Reset goes back to |
| `fields()` | The fields that apply to it, as `fields(preset)` describes them (path, label, group, type, range, step, default, help) |
| `get(path)` | The value in effect at a dotted path (the default when the preset leaves it out) |
| `set(path, value)` | Sets one field and returns the value it took (`set('surface.roughness', 7)` returns `1`). Throws on an unknown path, with a suggestion, or on a value that cannot fit |
| `patch({ path: value, … })` | Several fields as one undo step; returns the values taken |
| `reset(path?)` | One field back as saved, or with no path the whole material |
| `undo()`, `redo()` | One step; `false` when there is none |
| `shapes()`, `setShape(shape)` | The shape names (`sphere`, `slab`, `knot`, `drape`, `swatch`, `crystal`, `leaf`, `flower`, `fruit`, `fish`, `relief`, `card`, `pool`, `pour`, `flat`, and `yours` with a model loaded) and the choice of one |
| `setLight(light)` | `studio`, `candle`, `raking` or `daylight` |
| `finish()`, `setFinish(finish)` | The finish the stage shows (a view setting, as the light is; the preset is not changed): `'as-made'` (the preset's own), `'matte'`, `'satin'`, `'gloss'`, or a number 0 (matte) to 1 (gloss). It remaps the roughness, the reflectance and any clear coat; glass, liquids, gems and fur keep their own. The address carries it as `?finish=`; to ship a material matte, set the preset's own `finish` field (`set('finish', 'matte')`) |
| `unlit()`, `setUnlit(mode)` | The unlit view: `'off'`, `'on'` (the colour alone) or `'ao'` (the colour darkened by the relief's occlusion); `true`/`false` work too. Address: `?unlit=1` or `?unlit=ao` |
| `screenshot()` | The stage drawn now, as a PNG data URL (drawn and read in one go, so it is never blank) |
| `exportStill({ size, transparent, layout, format, ids, download, data })` | A PNG of the stage: `size` `'1x'` (as shown), `'2x'` or `'4k'` (3840 across); `transparent` leaves the backdrop and the floor's glow out. `layout` `'card'` (a swatch card: the material face on, its name, the hex of its dominant colour), `'flatlay'` (cut samples overlapping, from above, soft shadows; one material is cut three times) or `'row'` (2 to 6 materials, `ids`, each named with its hex) composes one; `format` gives a fixed size, for the stage too: `'square'` 1080², `'portrait'` 1080 × 1350, `'story'` 1080 × 1920, `'banner'` 1920 × 1080, `'wide'` 3000 × 1000, `'a4'` 2480 × 3508 and `'letter'` 2550 × 3300 (300 dpi), drawn by the stage's own renderer in parts of at most 1024 pixels. Resolves to `{ width, height, bytes, transparent, layout, format, ids }` (and `dataUrl` with `data: true`); downloads only with `download: true` |
| `matchColour(hex)` | Brand colour: the material moved to `hex` as one edit. Its dominant colour (the OKLab mean of its colour map) lands on it and every colour field of the material (not the mark's, the wear's or a blend's) moves with it, by the same turn of hue and in proportion in lightness and chroma (`apps/studio/src/brand.ts`). Rejects, saying why, for a picture material, a bare metal (a dyed or coated finish over metal, written with `wearThrough` and `wornMetal` as anodised-aluminium is, is matched: the finish moves, the bare metal under it keeps its colour), a metal's interference film (blueing, tarnish), or structural colour (nacre, opal, labradorite, a soap film, dichroic glass). Resolves to `{ to, from, measured, off, changed, said }` |
| `exportLoop({ seconds, size, motion, download, data })` | A seamless video of the specimen turning once (`motion: 'turn'`), the light going round (`'light'`) or both, recorded in real time by MediaRecorder (MP4 where the browser offers it, else WebM), `size` its longer side. Resolves to `{ type, width, height, frames, seconds, bytes }`; rejects, saying why, where the browser cannot record |
| `exportMaps({ size, zip, seamless, download, data })` | The standard maps (`albedo`, `normal_opengl`, `roughness`, and `metallic`, `height`, `ao` where it has them), `size` square, drawn by the material's own shader. Seamless unless `seamless: false`: drawn with a band past two edges that is joined onto the opposite ones (detail across a boundary cut, broad tone faded; grain running across a band slid into line: `sidecar.seamless.joins`), a structure with a known lattice snapped to whole repeats (`sidecar.seamless.repeats`, `.lattice`; scales drawn with `flow` 0, said in `.lattice.flat`); `sidecar.tiles` says which, `sidecar.tiling` what it still cannot do, and `sidecar.faithful.lost` names a regular pattern that may show doubled in the band. Resolves to `{ files: [{ name, width, height, bytes, min, max, spread }], sidecar, zipBytes }`: a blank map has `min === max`. To check a wrap yourself: `seamStats` in `apps/studio/src/seamless.ts` (seam vs inside differences) |
| `exportModel({ size, unlit, ao, finish, displace, zip, download, data })` | The specimen's shape as a binary glTF 2.0 with its maps baked through the mesh by the material's own shader: an atlas laid out afresh (`TEXCOORD_0`), `TANGENT`, base colour, normal (OpenGL / glTF), occlusion-roughness-metalness packed R/G/B, glow; clear coat, sheen and the finish's reflectance as `KHR_materials_clearcoat`, `_sheen`, `_specular`. `unlit: true` writes `KHR_materials_unlit` and the colour alone (`ao` multiplies the occlusion in). `finish`: `'view'` (default) or `'as-made'`. The height is a PNG beside it (`heightUrl` with `data`), or with `displace: true` the relief is baked into the mesh. Resolves to `{ bytes, size, vertices, triangles, meshes, textures, charts, fill, overlap, unlit, displaced, sidecar }` (`sidecar.faithful.lost` says what it loses), plus `dataUrl` with `data`. Rejects, saying why, for a liquid, fur, the flat background or a picture. Check a file with `checkGlb` in `apps/studio/src/glb.ts`; `node scripts/model-roundtrip.mjs` exports, reloads and compares a few on the GPU |
| `onPage()`, `setOnPage({ light, turn, reveal })` | The "On the page" settings of the embed (not the preset): `light` `'pointer'` (the element's default), `'scroll'`, `'both'` or `'fixed'`; `turn` and `reveal` booleans. `embed()` writes them as the element's `light`, `turn="scroll"` and `reveal` attributes, each only when it differs from the default |
| `previewPage({ scroll, reveal })` | Opens the preview, the `<natural-texture>` element itself over the stage's corner, at scroll position `scroll` (0..1, set as its `progress`, so the light and the turn move, eased, by the element's own code); `reveal: true` plays its reveal; `previewPage(false)` closes it. Resolves to `{ open, scroll }` |
| `save()` | Writes the working copy to `materials/<family>/<id>/preset.json`, dev server only; resolves to `{ ok, file }` or `{ ok: false, error }` (it is checked first, as `material set` checks) |
| `on('change', fn)` | Calls `fn({ id, preset, edited, cause })` after every change; returns a function that stops it |

```js
const s = window.textureStudio;
s.select('linen');
s.patch({ 'structure.gap': 0.3, 'structure.irregularity': 0.6 });
const png = s.screenshot();          // look at it
s.undo();                            // both fields back at once
location.hash;                       // '#e=…' while edited: the link restores the edits
```

The address carries the view and the edits: `?m=<id>&shape=<shape>&light=<light>` (and `&zoom=`, `&quality=`, `&museum=1`), with what differs from the saved preset after `#e=` (base64url JSON of `{ path: value }`, `null` for a key left out). Saving from the page writes the file exactly as `npm run material -- set` would; then run `npm run gate` as for any other change.

## Checking a shader against a reference

The parity harness draws a TSL function and a reference for it, written out as plain GLSL in the case file, over the same 256 × 256 grid (`uv` from -2 to 2 on both axes, so negative inputs are always covered), the GLSL in a bare WebGL2 context and the TSL under `WebGPURenderer`, both into float targets, and compares every sample. A case passes when 99.9% of samples are within 2/255 and none is over 8/255. The gate runs every case. It was built for the port from WebGL, when the reference was each function's V1 GLSL; those cases, about 1,200, went with V1. What is left is the harness checking itself (`self.parity.ts`) and the horizon shading (`horizon.parity.ts`), whose reference was written for it. A new function whose arithmetic is worth pinning gets a case the same way.

Cases live in `packages/core/test/parity/<name>.parity.ts` (the shape is in `case.ts` there; any new file is picked up). One case is one object:

```ts
{ name: 'self-uniforms', glsl: '', uniforms: { k: 0.375, o: [1.5, -2.25, 0.125] },
  expr: 'vec4(uv * k + o.xy, o.z, 1.0)',
  node: (uv, u) => vec4(uv.mul(u.k).add(u.o.xy), u.o.z, 1.0) },
```

`glsl` is the reference's functions, `expr` a GLSL expression of `uv` and the uniforms giving a `vec4`, `node` the same in TSL. Uniforms are plain numbers or arrays (vec2 to vec4), given to both sides by name. Scale `uv` so the case crosses many cells. If a case genuinely cannot meet the bounds, add `tolerance: { p999, max, reason }` (in 1/255) and say why; do not widen bounds to hide a wrong function. A GLSL `out` parameter cannot be read inside one expression: add a small wrapper function to the case's `glsl`.

```bash
node scripts/parity.mjs                  # every case; exits 1 if any fails, with where the worst sample was
node scripts/parity.mjs hzShade self-uv  # some cases
node scripts/parity.mjs --wgsl hzShade   # the WGSL three generated for one case's material
```

How a shader function is written (copy `packages/core/src/tsl/noise.ts`): each is a TSL `Fn` with a comment saying what it is and the paper it follows, and `.setLayout({ name, type, inputs: [{ name, type }] })`, so three emits it once as a real WGSL function rather than inlining its body at every call. Check with `--wgsl` that each `fn <name>` appears once. A parameter the function assigns to is copied first (`vec2(p0).toVar()`); WGSL parameters are read-only. A second result becomes a member of a returned `struct()`. Three's `mod` follows GLSL (never negative for a positive divisor). From a material in your own code, `await renderer.debug.getShaderAsync(scene, camera, mesh)` returns `{ vertexShader, fragmentShader }`.

A hash of a large continuous input (thousands inside `fract`) is not comparable between any two GPUs: a few ulps carry it across a whole number. Test hashes on lattice points, as the noises use them.

## A family on the living harness

27 families draw through `living/node.ts` (`livingNode`), which carries every `LivingParams` flag (`uv`, `cut`, `aniso`, `glint`, `glow`, `coat`, `alpha`, `clear`, `wrap`, sheen, clear coat). For a new one, copy `tanned` (object space) or `insect` (UVs, cut, alpha); one family per row:

1. `src/tsl/<family>.ts`: `<family>Fns(kind, u: LvUniforms)` returning layout Fns `lvAt` (the shapes, `Lv`), `lvHeight(p, px)`, `lvColour(p, px, crevice, n, v)`, `lvColourOf(c, p, crevice, n, v)`, and `lvCut(p)` if the kind cuts. The kind is an argument (a JS `if`, not shader branches), so only the chosen kind's code is built. Each function has its comment and citation.
2. A colour with more to say than a `Solid` (its alpha, glow, glint normal and strength, coat, clear) returns a family struct holding them; the entry turns it into `{ solid: Solid(...), alpha, glow, gn, glint, coat, clear }` (see `insect/index.ts`). A glinting kind also gives `flash(L, V, gn, glint)`.
3. `params.ts` imports only from `living/params`.
4. `src/<family>/index.ts` registers `node: (m, preset, { surface }) => livingNode(m, preset, <family>Params(...), '<family>', (u, ctx) => ({ height, colour, cut?, flash?, shapes: { at, height, colour } }))`. `ctx.depth` is read only inside a Fn body.
5. Small fixed loops are written out in JavaScript, except where a hash of constants would land in the shader (use `Loop`). No derivatives or implicit-level sampling inside a branch.
6. `npm run material -- shot <id>` for each material, then `npm run gate` (which makes each new material's baseline in `tests/baseline/`).

A family row must not edit `living/node.ts`, `living/params.ts`, `depth/*`, `tsl/depth.ts`, `tsl/living.ts` or `tsl/noise.ts`: if it needs something there, it stops and says so.
