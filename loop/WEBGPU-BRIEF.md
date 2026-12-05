# WebGPU port: the brief every family row shares

The engine is being ported to WebGPU on branch `v2-webgpu` (plan: `docs/V2-WEBGPU-PLAN.md`; V2 is 100% WebGPU, no WebGL2). The orchestrator hands you one row: usually one or two families. Read `CLAUDE.md` first, then this file, then `docs/AGENTS.md` sections "Checking a ported shader" and "Porting a living-harness family", then only what your row needs. Study one ported family before writing: `packages/core/src/tsl/tanned.ts`, `src/tanned/index.ts`, `test/parity/tanned.parity.ts` (and `insect` for a family read in the UVs with a cut-out and see-through kinds).

## Several rows run at once in this one folder

- **Edit only your row's files**: your family's `src/tsl/<family>.ts`, `src/<family>/index.ts` (and its `params.ts` only if it must change), `test/parity/<family>.parity.ts`, and one name added to `loop/v2-ported.json` (re-read that file just before you edit it: others add to it too). Any shared chunk your row is told to port is yours as well.
- **Never edit** the harness or the shared layer: `living/node.ts`, `living/params.ts`, `depth/*`, `tsl/depth.ts`, `tsl/living.ts`, `tsl/noise.ts`, `stage.ts`, `material.ts`, `registry.ts`, `scripts/*`, or another family. If the harness cannot do what your family needs, stop on that family, say exactly what is missing in your report, and go on with the rest of your row.
- **Do not run `npm run gate`, `npm run build`, or `npm run material -- shot`**: they build the packages, and two builds at once break each other. The orchestrator runs the gate after your row. Do not commit, stash, reset, switch branches or push.
- Check your work with these, which build nothing:
  - `node scripts/parity.mjs <case names…>`: your cases must pass (99.9% of samples within 2/255, none over 8/255). Do not widen a tolerance; a case you cannot make pass is reported as failing, with what you found.
  - `npx tsc -p packages/core --noEmit`: errors in your files are yours; errors in files another row is writing are not, ignore them.
  - `node scripts/devshot.mjs <material ids…>`: photographs each from the studio's dev server (port 5183, running: leave it running), writes `loop/shots/dev-<id>.png` and prints how far it is from the WebGL baseline. It fails while the studio says "not yet ported" (your type is not on the list yet) or on any console error. Read each PNG beside `tests/baseline/<id>.png`.
- Do not touch ports 5184, 5191, 5197, 5241 or any process that is not yours. Do not measure frame rates: the GPU is shared and the readings mean nothing tonight.

## Porting rules

- Function for function from the family's GLSL in `src/glsl/<family>.ts` (leave that file as it is), same names, same comments, same paper citations. No copied third-party shader code.
- A `#define`/`#if` that picks a kind becomes a JavaScript argument of a factory; only the chosen kind's code is built.
- Functions called from more than one place get a layout (`Fn(…).setLayout({ name, type, inputs })`), so WGSL holds them once. Parameters are read-only in WGSL: copy with `.toVar()` before changing. An `out` parameter becomes a returned struct.
- **Keep V1's loops as TSL `Loop`s over a runtime index, with any seed computed in the shader from the loop variable.** Writing a loop out in JavaScript is allowed only for a tiny body with no hash of the pass number in it (an fbm's octaves, a 3 x 3 cell search). Learned the hard way, six times in one night: a written-out pass number goes into the hash as a compile-time constant, the WGSL compiler folds it in a different precision from V1's arithmetic, and thin hashed features (threads, needles, nails, roots, a whole layer of fibres or blades) move; and written-out layer loops that call heavy functions made the shader so large that the device was lost and the material drew black.
- No derivatives (`dFdx`, `dFdy`, `fwidth`) and no implicit-level texture sampling inside a branch or loop that depends on per-pixel values: take them first, in the main scope, and pass them in.
- Give each kind a `shapes` entry so its colour reuses what its height evaluated (two height evaluations a pixel is the budget).
- A ported entry registers `node` and drops its V1 `apply` and its GLSL re-exports (that is what keeps base + family under 40 KB; the budget is checked by the gate, never changed).
- Parity cases for the height and the colour of **every kind**, on a grid that includes negative coordinates.
- Comments say what a thing is and why, in plain English. No new dependencies.

## Looking at your shots

Fix what is plainly wrong against the WebGL baseline: no relief, black or blank, inverted relief, a seam, a hole where V1 is solid, see-through where V1 is not, the wrong colour family, noise where V1 is smooth. Do not claim a material looks right; describe what you see.

## Report (plain facts, under 300 words)

Per family: files written; kinds ported; parity cases and their worst number; each material's devshot line (percent from its WebGL baseline); anything the harness lacked; anything failing or left undone. Then: any change you made outside your row's files (there should be none).

## The shared chunks (ported; read the file before using one; never edit them)

- **CRACK** `src/tsl/crack.ts`: `ckCell`, `CkCell` (from `tsl/living.ts`), `ckNet(q, r, sh2)` → vec4.
- **GROUND** `src/tsl/ground.ts`: `gsq`, `grWet`, `GrGlint`, `groundFns(u)` → `{ grGlint, lvFlash, grBead, grFlood, grWater }`. V1's globals `lvGn` and `lvGlint` are `grGlint`'s return value: `const G = g.grGlint(p, n, 160.0, 0.3, px); look = { solid, gn: G.get('gn'), glint: vec3(G.get('k')) }`, and the family gives the harness `flash: g.lvFlash`.
- **LITHIC** `src/tsl/lithic.ts`: `lkGrit`, `lkFilm`, `lkSheet`, `lkLine`, `lkInside`, `LkGlint`, `lithicFns(u)` → `{ lkGlint, lvFlash }`.
- **FOOD** `src/tsl/food.ts`: `fdBubbles`, `foodFns(u)` → `{ fdBake, fdDust }`; its glint is GROUND's.
- **MADE** `src/tsl/made.ts`: `mdLine`, `mdArc` → `MdArc {d,t}`, `mdScuff`, `mdCrack`, `mdCrease` → `MdCrease {h,line}`, `mdG`, `mdSpectrum`, `madeFns(u, grating)` → `{ mdFlash(L, V, N, gn, glint, pitch) }`. Its flash needs the normal: pass three's `normalView` inside the family's `flash` closure.

No family has yet drawn a material through the GROUND, LITHIC or MADE flash: the first rows to use them must look hard at the glints against the WebGL baseline and say what they see. If a glint, glow, coat or clear body is plainly wrong and the cause is in the harness, say so in the report (with the smallest example) rather than editing the harness.

## A family with a harness of its own (solid, sheet, ceramic, coating, timber, nature, masonry, metalwork, lucent, gem, organic, liquid, fur, fabric, loom, textile)

These do not use the living harness: each has its own `src/<family>/material.ts`, which in V1 patches three's shader text in `onBeforeCompile`. Your row ports that harness too, as `src/<family>/node.ts` (leave `material.ts` in place; the entry stops importing it), on a `MeshPhysicalNodeMaterial`:

- Read your `material.ts` to the end first and list every patch it makes into three's shader (colour, roughness, metalness, normal, the per-light code, transmission, the vertex stage). Each becomes a node (`colorNode` or `setupDiffuseColor`, `roughnessNode`, `metalnessNode`, `normalNode`, `positionNode`, `opacityNode`, clearcoat, sheen, anisotropy…) or, for anything per light, a `PhysicalLightingModel` subclass returned from `setupLightingModel()`.
- **`src/living/node.ts` is the worked example** of a harness on the depth layer: how it calls `depthNodeLayer` (`depth/node-layer.ts`), names uniforms, touches them once per stage (three declares a layout function's uniforms only in the first shader that builds it), takes derivatives in the main scope, assigns the colour in `setupDiffuseColor` (three's shadow pass reads `colorNode.a` and would drag the whole march into it), evaluates the shapes once, and builds its lighting model. Copy its structure; do not import from it and do not edit it, the depth layer, or the stage.
- A family with relief must use the shared depth layer as its V1 harness did (`depthLayer(...)` in `material.ts` shows with which options: space, tier, wear, the cut).
- Parity cases for every function and every kind, as for a living family. A harness has no parity case: its check is the devshots, so look at every one of your materials beside its WebGL baseline, and describe plainly what differs.
- The entry registers `node` and drops `apply` and the GLSL re-exports. Your files: `src/<family>/node.ts`, `src/<family>/index.ts`, `src/tsl/<chunks named in your row>.ts`, `test/parity/<family>.parity.ts`, one name per structure type on `loop/v2-ported.json`. Tests in `packages/core/test/` that test your family's V1 shader patches: `it.skip` them with the comment "V1 shader patch; replaced by the node harness", never delete.
