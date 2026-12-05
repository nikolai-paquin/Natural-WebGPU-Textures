# @natural-textures/element

A `<natural-texture>` custom element: a Natural Textures material on a museum stage, with no framework.

```html
<script type="module">import '@natural-textures/element';</script>
<natural-texture src="/materials/stone/granite/preset.json" shape="knot" lighting="candle" poster="/granite.webp"></natural-texture>
```

| Attribute | Meaning |
|---|---|
| `src` | URL of a `preset.json`; picture maps resolve relative to it |
| (inside the tag) | With no `src`: a `<script type="application/json">` holding the preset, so a pasted embed needs no file. The `preset` property takes one from script. |
| `shape` | `sphere`, `slab`, `knot`, `flat` (a background: see below), or one of the studio's specimens: `relief`, `card`, `swatch`, `drape`, `fish`, `leaf`, `flower`, `fruit`, `berry`, `crowned`, `shell`, `crystal`, `gem`, `gem-step`, `rough`, `coil`, `mushroom`, `mushroom-under`, `cone`, `wing`, `wing-broad` (default: the preset's `specimen` if it is one of these, else `sphere`; for a cloth, `drape`) |
| `model` | URL of a `.glb` to wear the material instead of a shape |
| `lighting` | `studio`, `candle`, `raking` or `daylight`; or `unlit` (the material's colour alone, no lights or highlights: the albedo the studio's maps export writes) or `unlit-ao` (that colour darkened by the relief's ambient occlusion). The unlit view loads `@natural-textures/core/unlit` (about 1 KB) only then |
| `finish` | the surface's finish: `matte`, `satin`, `gloss`, or a number from `0` (matte) to `1` (gloss); left out, the preset's own (`as-made`). It remaps the roughness, the reflectance and any clear coat, not the colour or the relief; glass, liquids, gems and fur keep their own. Also the `finish` property |
| `fit` | `surface`: the material face on, filling the element's own box, with no stage, floor or shadow (the same as `shape="flat"`; see below) |
| `scale` | for a surface: a factor (`2` draws the material twice as large; default 1, about 240 CSS pixels to a unit) or the width one 2-unit tile is drawn at (`160px`, `30cm`, `mm`, `in`; write a preset's `realSize` there to draw it at real size) |
| `tier` | `high`, `low`, `fallback` (always the poster or loop given inside), or `auto` (default: the device decides, see below). Wins over everything but reduced motion and a missing WebGPU |
| `quality` | the older name: `high`, `low` or `auto` (`tier` wins when both are given) |
| `poster` | a still image's address, shown until the first frame and kept as below; an `<img slot="poster">` inside the tag does the same and is preferred (see Fallbacks) |
| `still` | hold everything still |
| `light` | what moves the light: `pointer` (default), `scroll`, `pointer scroll` (the scroll leads, the pointer nudges), `fixed`. See below |
| `turn` | `scroll`: the object turns half way round as the element passes through the window (not flat; not with reduced motion or `still`) |
| `reveal` | the first time it comes into view, the light comes up from dark and the object turns into place (once; skipped with reduced motion or `still`) |
| `mark` | a word pressed into the material as relief (`mark="Hello"`), keeping the preset's own `mark` settings; `mark=""` takes it away. A preset with a `mark` block draws it with no attribute (`@natural-textures/core/mark` is loaded only then) |

Events: `ready` (first frame drawn) and `error` (`event.detail.message`). Properties and methods: `preset`, `progress`, `setLight()`, `reveal()` (below), and, read only, `showing` (`live`, `poster`, `loop` or `none`), `tier` (`high`, `low` or `weak`) and `fitted` (`surface` or `specimen`). It sizes like an image (`display: block; aspect-ratio: 1`); override with CSS. It pauses off screen, honours reduced motion, and shows the poster (or nothing) without WebGL.

## Fallbacks: a poster and a loop

Write the fallback inside the tag, as ordinary page elements (the studio's **With fallback…** export writes this, with the files):

```html
<natural-texture src="/materials/metal/hammered-copper/preset.json" shape="slab" style="display:block;width:100%;max-width:640px;aspect-ratio:1">
  <img slot="poster" src="poster.jpg" alt="Hammered copper" style="width:100%;height:100%;object-fit:cover;display:block">
  <video slot="loop" src="loop.mp4" muted loop playsinline preload="none" hidden></video>
</natural-texture>
```

- The poster is shown at once, even before the element's script has run (its inline style fills the tag's box), and it never sizes the box, so nothing moves when the material arrives.
- What is shown (`showFor` in `src/attrs.ts`): without WebGPU (no `navigator.gpu`, or the browser finds no adapter, or the device fails to start), or on a device too weak for a live material, the loop where motion is allowed, else the poster. With reduced motion the still poster, never the loop, unless `still` is set (the live material is still anyway). Otherwise the live material, fading in over the poster once its first frame is drawn (at once under reduced motion). A tag with no fallback is live wherever WebGPU can be had, and shows nothing where it cannot.
- The loop is `hidden` and `preload="none"`: it is not shown or downloaded until the element plays it. Your page's `<img>` and `<video>` load their own files; the element fetches nothing for them and makes no other request of its own (the `poster` attribute is the one exception: the element puts that address in an `<img>` it makes).
- Reduced motion turned on or off while the page is open is followed.

## The tier, chosen by the device

With no `tier`, the element takes core's `deviceTier(readSignals())`: low on a coarse pointer or a screen under 600 CSS pixels on its shorter side (the stage's older rule), at 4 logical cores or fewer (`navigator.hardwareConcurrency`), or at 2 GB or less (`navigator.deviceMemory`, Chromium only); weak at 1 GB or less, or at 2 cores or fewer with 2 GB or less or a touch screen. Then, half a second after its first frame, while in view, it draws every frame for a second and times them: if the middle frame took longer than a thirtieth of a second (gaps of a quarter second or more are stalls, not counted), it steps down once, high to low, or low to weak where it has a fallback to show. Nothing else is asked: no user-agent lists, no network. The low tier is the stage's: pixel ratio 1, no antialiasing, no shadow map, relief shaded without displacement. `tier="high"`, `"low"` or `"fallback"` always wins (and turns the measuring off), as does `still`.

Only the engine's base is loaded with the element; the family a preset needs (`@natural-textures/core/fabric` for linen, `/solid` for granite…) is imported when that preset is loaded, so a page pays only for the materials it shows. A preset with a `blend` block (one material growing over another: rust, moss, frost, gold leaf…) has its layer drawn too, from `@natural-textures/core/blend`, imported only then.

Pool and picture presets use their own specimens (a dish, a plane), so `shape` and `model` do not apply to them. A cloth hangs on `drape` (its default) and lies still on any other shape, as in the studio; `model` does not apply to it. Presets are validated; a bad one fires `error`.

## The studio's shapes

`relief` (a carved panel, built from the preset's `relief` block, lit with the key raking across it), `card`, `swatch` (cloth on a board, looked down on), `drape`, `fish`, `leaf`, `flower`, `fruit`, `berry`, `crowned`, `shell`, `crystal`, `gem`, `gem-step`, `rough`, `coil`, `mushroom`, `mushroom-under`, `cone`, `wing` and `wing-broad` are the studio's own geometry, from `@natural-textures/core/shapes` (one implementation for both). Each is imported only when an element shows one: a page with spheres never downloads it. In the standalone build that is a chunk of about 7 KB (gzipped), and the relief panel another 10.5 KB (`@natural-textures/core/relief`). Thin shapes (leaf, flower, swatch, drape, wing, wing-broad) are drawn from both sides; a relief and a swatch face the visitor and do not turn by themselves; the camera looks down a little on a swatch and on the cut stones.

## Light, scroll and reveal

`light="scroll"` sweeps the light across the material as the element passes through the window (from the upper left as it comes in at the bottom to the lower right as it leaves at the top) and swings the key light round with it, so relief rakes as the page scrolls. An element fixed to the window (`position: fixed`) follows how far the page is scrolled instead. `reveal` and `turn="scroll"` are above. The listeners are passive; the work is done in the stage's one animation frame, only while the element is in view (IntersectionObserver), and nothing is drawn once the light has arrived. With reduced motion the light still follows the scroll or the pointer, but there is no reveal animation and no turning.

From script (GSAP's ScrollTrigger, or anything else):

```js
const el = document.querySelector('natural-texture');
el.progress = 0.25;    // 0..1 through its pass, in place of the page's scroll; el.progress = null hands it back
el.setLight(-0.5, 0.8); // the light held at x, y (each -1..1 across the element; y up); el.setLight(null) gives it back
el.reveal();           // plays the reveal now
el.addEventListener('ready', () => {}); // first frame drawn

// for example, with ScrollTrigger:
ScrollTrigger.create({ trigger: el, start: 'top bottom', end: 'bottom top', onUpdate: (st) => { el.progress = st.progress; } });
```

`progress` reads back the value in use (measured from the page when none is set). The key light and the turn ease to a new scroll position or `progress` (an exponential ease with a time constant of 0.1 s, `FOLLOW` in `src/attrs.ts`, frame-rate independent, its frames stopping when it arrives), so a wheel's steps do not jump; a `progress` set every frame trails by about that much while it moves. With reduced motion, or `still`, they go there at once. In the engine this is `stage.aimLight(x, y)` (and `stage.aimLight()` to follow the pointer again).

## As a surface: `fit="surface"` (or `shape="flat"`)

The material edge to edge over the whole element, at a fixed scale (about 240 CSS pixels to a unit of the material, so a bigger box shows more of it and nothing is stretched or repeated), with no object, floor or black surround. The light follows the pointer; there is no turning or dragging, and the element takes no pointer events, so the page under it scrolls and its text can be selected. With `flat` the element has no square of its own: size it, usually to fill a section behind its content:

```html
<section style="position:relative;isolation:isolate">
  <natural-texture shape="flat" src="/materials/stone/granite/preset.json" style="position:absolute;inset:0;z-index:-1"></natural-texture>
  <h1>A heading</h1>
</section>
```

(`position:fixed;inset:0;z-index:-1` straight inside `<body>` covers the whole window.) The same goes for a card, a button (the element inside a `<button>`; it takes no clicks) or text filled with the material (see `examples/surfaces.html` and docs/DESIGNERS.md). `scale` sets how large it is drawn. A cloth is laid flat and taut. A liquid (its pool), fur (its coat), a picture (its plane) and a cut stone (`specimen` `gem` or `gem-step`: its facets are the look) are not shown as a surface: they keep their own specimen on the usual stage, with no error and nothing in the console (`flatFits` says which; `el.fitted` reads `specimen`). With `light="scroll"` it is a hero whose relief rakes as the page scrolls past it. It draws only while the light is moving, and, like every stage, not at all off screen; with reduced motion nothing moves by itself. In the engine this is `createStage(el, { flat: true })` with `createCover` from `@natural-textures/core/flat` as the specimen.

Requires WebGPU (see `@natural-textures/core`'s README for the browsers). Peer dependency: `three`. MIT licence.

## Without a bundler

`dist/standalone/natural-texture.js` is the element with three.js and the engine inside it (about 180 KB gzipped in version 1; three.js's WebGPU build is about 93 KB larger gzipped on a page, and this file has not been measured again; each family a chunk beside it, fetched when a preset needs it). One `<script type="module" src=".../standalone/natural-texture.js">` is all a page needs. The studio's **Copy embed** writes that line and the tag; see `docs/DESIGNERS.md`.
