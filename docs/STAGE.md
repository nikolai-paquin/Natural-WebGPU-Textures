# The stage

`createStage(container, options)` (from the base entry, `@natural-textures/core`) puts a museum stage in an element: one specimen on a dark floor, in a pool of light, turning slowly, with a spotlight that follows the pointer. It draws with WebGPU only (three's `WebGPURenderer`, from `three/webgpu`), never with WebGL. Source: `packages/core/src/stage.ts`.

- Where the browser has no WebGPU at all (no `navigator.gpu`), `createStage` returns `null` at once and writes nothing to the console; the poster, if given, stays.
- Otherwise it returns the `Stage` at once and starts it: it asks for a WebGPU adapter itself (so three never falls back to WebGL2), then starts three's renderer (`renderer.init()`), makes the room and draws the first frame. `stage.ready` says how that went: it settles `true` once the first frame is drawn, or `false` when the browser gave no adapter or the renderer would not start, in which case the stage removes its canvas, keeps the poster and writes nothing to the console. It never rejects.
- Everything may be called before `ready`: specimens, lighting, sizes and `render()` are taken and drawn with the first frame.

```ts
import { createStage } from '@natural-textures/core';
const stage = createStage(el, { lighting: 'candle', poster: '/granite.webp' });
if (stage) {
  stage.setSpecimen(mesh);
  if (!(await stage.ready)) { /* no WebGPU device here: the poster stays */ }
}
```

The stage is in the base, so it costs a page nothing extra; the material on the specimen comes from its family's entry (`@natural-textures/core/solid` for granite: see the README). Light-carrying materials (glass, crystal, wax, ice, honey, molten metal) ask the stage for a gallery of light panels to show through them instead of the plain room: a structure does this through the registry's `carryLight(see, tint)`, which marks the material (`userData.lucent`), and the stage reads it when the specimen is set.

## Light and shadow

The studio rig's key light stands high and well to the side, as a sculpture is lit, so relief is modelled by its shadows; the pointer's spotlight is the softer fill. On the high tier the key casts a soft shadow (three's PCF filter, a 2048-texel map over a tight square round the specimen) on the floor, blended with the soft contact shadow under the specimen, and across the specimen's own folds and relief. Only opaque, solid meshes cast and receive it (`shadowed(mesh)`): glass, wax, liquids that carry light, fur shells and anything see-through keep the soft floor shadow instead, and a mesh or material with `userData.noShadow` is left out. A material drawing displaced relief (the depth layer, see PRESET.md) gives the shadow pass a material displaced the same way. The stage also sets the depth layer's quality tier (`setDepthTier`) when it is made.

## The four lightings

Each rig is a sky light (hemisphere), a key, a rim light from behind, the pointer's spotlight, and a room to reflect (the environment map). Until V4-02b every rig shared one bright, even room (three's `RoomEnvironment`); measured, it gave 55 to 83% of all the light on every specimen in every rig, so the rigs looked alike and every rough surface wore the same soft-box sheen. Now each rig has a room of its own, darker, with its light gathered into a few panels where the rig's lights stand: a softbox in the key's direction, a small panel where the pointer's lamp is, a cool fill strip and a warm one, a narrow strip behind for the rim, a panel overhead, on walls shaded like a photographer's sweep (brightest just above the floor). A surface reflects the room blurred by its roughness, and its diffuse light is the room's average, so a mirror, polished metal, glaze or lacquer still shows crisp panels and a horizon, while a rough stone or cloth sees only the dim average and is shaped by the key. The direct lights carry the exposure instead, and the rim is turned well down (at grazing angles it was mostly a Fresnel sheen on rough surfaces). Each room is made the first time its rig is chosen and kept (half size on the low tier); light-carrying materials keep the glass gallery.

| Rig | Sky | Key | Rim | Spot | Room: walls, key softbox, fill strips, rim strip, overhead |
|---|---|---|---|---|---|
| studio | 0.4 | 4.0, high and to the right | 0.6 | 6.5 | 0.1, 6, 3, 3, 1 |
| candle | 0.04, warm | 0.08 | 0.15 | 16, warm (the candle) | 0.025, 2, 0, 0.6, 0 |
| raking | 0.05 | 2.4, low across from the right | 0.12 | 3 | 0.03, 3, 0, 0.5, 0 |
| daylight | 2.4, blue | 4.2, high from the left | 0.2 | 3 | 0.12, 8, 1.5, 0.6, 0.8 (the sky) |

(Before V4-02b: studio sky 0.15, key 2.7, rim 1.8, spot 4.5, room 0.36; candle rim 0.35, room 0.05; raking key 2.2, rim 0.3, room 0.06; daylight sky 0.8, key 1.7, rim 0.5, room 0.8, all of the one shared room.) Measurements: `loop/shots/lighting/diagnosis-after.txt`.

## Options (`StageOptions`)

| Option | Meaning |
|---|---|
| `lighting` | `'studio'` (default), `'candle'`, `'raking'` or `'daylight'` |
| `still` | Hold everything still and put the spotlight at a fixed place: for screenshots and posters |
| `poster` | An image URL shown in the container until the first frame is drawn, then faded out. Kept if WebGPU is missing |
| `quality` | `'high'`, `'low'` or `'auto'` (default). Low draws at pixel ratio 1, without antialiasing, with a smaller room reflection, no shadow map, and relief shaded only (no displacement or parallax). Auto is low where `deviceTier(readSignals())` is not high (a coarse pointer, a small screen, 4 cores or fewer, 2 GB or less: see Helpers) and drops to pixel ratio 1 if frames run slow |
| `zoom` | Brings the camera closer by this factor (default 1, the whole specimen). On a flat stage it is the surface's scale and may also be below 1 (0.05 to 20): 2 draws it twice as large |
| `flat` | A background: the specimen is a flat surface facing the viewer at a fixed scale (about 240 CSS pixels to a unit), filling the container edge to edge, with no floor, turning or dragging; the light still follows the pointer (or `aimLight`). Use `createCover` from `@natural-textures/core/flat` as the specimen. Set when the stage is made |

The container is made `position: relative` if it is static, and the canvas is laid over it without sizing it, so give the container its own size.

## The returned `Stage`

| Member | Meaning |
|---|---|
| `setSpecimen(object, view?)` | Puts an object on the stage (or clears it with `null`), scaled and centred to fit. `view.tilt` raises the camera by that many radians (a pool is seen from about 0.7). The stage does not dispose the object |
| `setNeighbours(prev, next)` | Puts the materials either side of the chosen one, smaller and dimmer (`null` leaves a side empty). Shown only when the stage is wide enough |
| `onPress(fn)` | Offers each press on the stage to `fn` with the pointer's ray in world space. Return a `Grip` (`move(ray)`, `release()`) to take the press for your own (the specimen holds still), or `null` to let the drag turn it. Returns a function that stops it |
| `onPick(fn)` | Calls `fn('prev' \| 'next')` when a neighbour is clicked. Returns a stop function |
| `setLighting(lighting)` | Changes the rig |
| `setToneMapping(on)` | Whether the frame is tone mapped (ACES filmic; on by default). Turn it off while showing a material made by `unlit()` (`@natural-textures/core/unlit`): the renderer's output pass tone maps everything it draws, so the unlit colour reaches the screen exactly only with it off. A renderer made again after a lost device keeps the choice |
| `onFrame(fn)` | Calls `fn(dt)` before every frame, with seconds since the last (for physics). Returns a stop function |
| `pointer` | Where the light is held, -1..1 across the stage; the fixed spot in a still stage. Read it inside `onFrame` |
| `aimLight(x?, y?)` | Sends the light to x, y (-1..1, as `pointer`; eased there, or put there at once in a still stage) and keeps it there: the pointer no longer moves it. With no `x`, the light follows the pointer again. The element's `light="scroll"` and `setLight()` use it |
| `setIdleTurn(on)` | Whether the specimen turns on by itself when left alone (default true). Off, it stays facing front: for pictures |
| `render()` | Draws one frame now (before `ready`, the frame is drawn when the stage has started) |
| `ready` | A promise: `true` once the WebGPU device is made and the first frame drawn, `false` if there is no adapter or the renderer would not start (the canvas is then removed and the poster kept). Never rejects |
| `drawn` | How many frames have been drawn so far |
| `dispose()` | Removes the canvas and frees the stage's own resources (not your specimen) |
| `renderer`, `scene`, `camera` | The three.js objects, for anything more. `renderer` is a `WebGPURenderer`, made again on the same canvas if the device is lost, so read it each time rather than keeping it |

## Behaviour you can rely on

Nothing is drawn while the stage is off screen or the tab is hidden. With reduced motion, nothing turns by itself. The pixel ratio is capped at 2. A lost WebGPU device is recovered: three cannot go on with a lost device, so the stage makes a new renderer on the same canvas, starts it, makes its rooms again and draws (the gate's `device loss` check). No network calls are made.

## Helpers

`showPoster(container, url)` lays a still image over any element (returns `set(url)` and `hide(now?)`); `LIGHTINGS` lists the four rigs; `autoTier`, `slowRun` and `shouldDrop` are the pure pieces of the quality logic.

The device tier: `deviceTier(signals)` is pure: `{ coarse, small, cores, memory }` (any left out) to `'high'`, `'low'` or `'weak'`. Weak: 1 GB or less, or 2 cores or fewer with 2 GB or less or a coarse pointer. Low: `autoTier`'s rule (a coarse pointer or a screen under 600 pixels on its shorter side), 4 cores or fewer, or 2 GB or less. `TIER_LINES` holds those lines. `readSignals()` asks the browser (`matchMedia('(pointer: coarse)')`, `screen`, `navigator.hardwareConcurrency`, `navigator.deviceMemory`; nothing else, no user-agent lists). `frameTime(gaps)` is the middle of a run of frame gaps in milliseconds, the first three and any of 250 ms or more left out; `stepDown(tier, ms)` steps one tier down when that is over `TIER_LINES.slowMs` (a thirtieth of a second). The stage uses `deviceTier` for `'auto'`; the element also measures its first second and steps down once (packages/element/README.md). A stage asks for its WebGPU adapter itself before starting the renderer, so a browser without WebGPU gets `null` (no `navigator.gpu`) or a `ready` of `false` (no adapter) with nothing written to the console, and never a WebGL stage in its place.

## GPU timing (opt-in)

`useTiming()` from `@natural-textures/core/timing` (once) and `createStage(el, { timing: true })`: the stage asks three for timestamp queries (`trackTimestamp`, which needs the browser's `timestamp-query` feature) and, after each drawn frame, resolves them. `stage.gpuMs` is then `{ render, compute }`, the GPU milliseconds a frame over the last run of frames measured (eight or more, usually some hundreds): the time the GPU had a pass of the stage under way, divided by the frames; `render` is the time covered by render passes and `compute` the time only compute passes covered, so the two add up. A pass's own end minus begin is not used: its begin is stamped when the frame is handed over and its end when its pixels are done, so it measures how long the frame queued (up to a dozen frame periods), and a frame's passes cover the same stretch, which is why adding them once read three times too high. On a stage drawing as fast as it can the reading is the GPU's own frame period; with idle time between frames it is what the frames cost. A reading arrives some frames late. It is `null` when timing is off, the feature is missing, or nothing has been measured yet. Off by default, and with it off the stage does nothing extra. The studio exposes it as `window.__gpuMs()` when opened with `?timing=1`; `npm run fps` reads it.
