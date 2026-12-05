# Using a material on your site (no code needed)

Natural Textures puts a real-looking material on a web page: stone, cloth, wood, metal, glass, wax, liquids, fur, paper, leather, ceramics, gems and shell, textiles, bark, cork and bamboo, water, ink and lava, snow and mud, paint, lacquer and enamel, rust, rubber and carbon fibre. It responds to the pointer (the light follows it, and you can drag to turn the object). You choose and tune a material in the studio, press **Copy embed**, and paste what you get into your page.

> **Not published yet.** The address inside the embed (`cdn.jsdelivr.net/npm/@natural-textures/element…`) starts working when the package is published to npm. Until then, use [Before it is published](#before-it-is-published) below; everything else on this page already works.

## 1. Pick and tune a material

Open the studio (`npm run dev`, then http://localhost:5183).

1. Choose a material in the list on the left.
2. Change it with the sliders on the right: colour, roughness, depth, wear. A dot marks what you changed.
3. Choose the shape (sphere, slab, knot, drape, swatch, crystal, leaf, flower, fruit, fish, relief, card, or **Flat (background)**, see [As a background](#as-a-background)) and the lighting (studio, candle, raking, daylight) with the chips over the stage. A cloth hangs on the drape and lies still on any other shape (flat: laid taut); liquids always pool. **Copy embed** writes whichever shape you chose.

## 2. Copy the embed

In the inspector's **Export** group press **Copy embed** (or ⌘K, "Copy embed"). You get two things:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@natural-textures/element@0.1/dist/standalone/natural-texture.js"></script>
<natural-texture shape="slab" lighting="raking" style="display:block;width:100%;max-width:640px;aspect-ratio:1">
  <script type="application/json">{ …your material's settings… }</script>
</natural-texture>
```

- The first line loads the engine. It is needed **once per page**, however many materials you show.
- The `<natural-texture>` tag is the material. Your settings are written inside it, so there is no other file to upload.

## 3. Paste it

| Tool | Where it goes |
|---|---|
| Webflow | An **Embed** element (Add panel → Components → Embed). Custom code needs a paid site plan. |
| Framer | An **Embed** component, set to HTML. |
| Squarespace | A **Code** block. |
| WordPress | A **Custom HTML** block. |
| Plain HTML, Astro, Eleventy | Straight into the page. |
| React, Vue, Svelte, Astro, Next | Developers: **Copy code…** in the Export group has a snippet for each (and for three.js and React Three Fiber), with the setting each needs; see [GETTING-STARTED.md](GETTING-STARTED.md). |

These tools have not each been tested with it; the tag is plain HTML and needs only that the tool lets you add a script.

## Sizing and placing it

The tag behaves like an image: it is a square that fills its width unless you say otherwise. Change the `style` on the tag.

| You want | Style |
|---|---|
| A fixed size | `width:480px` |
| A wide banner | `width:100%;aspect-ratio:16/9` |
| A set height | `width:100%;height:420px;aspect-ratio:auto` |
| Behind a heading | Put the tag and the heading in one box with `position:relative`; give the tag `position:absolute;inset:0;width:100%;height:100%;aspect-ratio:auto` and the heading `position:relative` |

The stage is black (around the object, the stage is see-through and draws nothing but the object and its floor's glow). Put it on a black or very dark section and it has no visible edge. A flat background (below) has no such edge: it covers its whole box.

## As a background

`shape="flat"` turns the tag into a background: the material edge to edge over the whole box, with no object, no floor and no black around it. It suits a section behind a heading, a hero banner, a sidebar or a whole page. The light still follows the pointer, so relief and its shadows still read; there is nothing to drag (clicks and scrolling go to your page, and text over it can be selected).

Put the tag first inside the section, and give the section and the tag these styles:

```html
<section style="position:relative;isolation:isolate">
  <natural-texture shape="flat" lighting="studio" style="position:absolute;inset:0;z-index:-1">
    <script type="application/json">{ …your material's settings… }</script>
  </natural-texture>
  <h1>Your heading</h1>
</section>
```

- `position:relative` on the section and `position:absolute;inset:0` on the tag make it fill the section, whatever its size and shape. `isolation:isolate` with `z-index:-1` keeps it behind the section's content and in front of the section's own background colour.
- For the whole page, use `position:fixed;inset:0;z-index:-1` on the tag (straight inside `<body>`), so it covers the window and stays put as the page scrolls.
- The material keeps its size: a wider or taller box shows more of the surface, never a stretched one, and nothing repeats. About 240 pixels of the screen are one unit of the material (a slab in the studio is about two units tall).
- **Copy embed** with the shape set to Flat writes the tag with this style and a note; you only add the section's style.
- Cloth is laid flat and taut (no folds; it does not hang). Liquids, fur, picture materials and cut gems are not shown flat: with `shape="flat"` they keep their own specimen (a pool, a coat on its shape, a framed picture) on the usual black stage, so pick another material for a background. Glass is see-through flat too, so your page shows through it.
- Choose text colours that read over the material where the light is brightest; the light follows the pointer (or the scroll: below).

## As a surface: a card, a button, a word

`fit="surface"` is the background above, named for what it is: the material face on, filling the tag's own box, with no stage, floor or shadow. It works for any box, not only a section. Put the tag first inside the box, and give the box `position:relative;isolation:isolate` and the tag `position:absolute;inset:0;z-index:-1`, then use the box as you would:

- **A section background**: as above.
- **A card's face**: the card is the box; its text sits over the material.
- **A button**: the tag inside a real `<button>` (it takes no clicks, so the button behaves as a button, keyboard and all).
- **Text filled with the material**: the box holds the tag and, over it, the words in black on pure white with `mix-blend-mode: screen` (on a dark page: white words on pure black with `mix-blend-mode: multiply`). The material shows only through the letters, and the words stay real text, selectable and read aloud. The band round the words must be pure white (or pure black): a tinted colour lets the material's brightest highlights show through faintly.

`scale="2"` draws the material twice as large (`0.5` half); `scale="160px"` makes one tile of the material (two units, the tile the maps export) 160 pixels wide, and `scale="30cm"` 30 CSS centimetres. To draw a material at its real size, write its **Real size** (the inspector's Identity group, in metres) there: `scale="30cm"` for 0.300 m. See [examples/surfaces.html](../examples/surfaces.html) for all four on one page (`npm run examples`, then http://localhost:5191/examples/surfaces.html).

Checked in Chromium only (the one browser on this machine that can be driven): `mix-blend-mode` and the element are supported by current Safari and Firefox too, but they were not run.

Liquids, fur, picture materials and cut gems (ruby, sapphire, emerald, diamond, garnet: their facets are their look) are not shown as a surface: they keep their own specimen on the usual stage, quietly. In the studio, **On the page** has a **Surface** switch: with **Preview** on, it shows the material these four ways; Copy embed then writes `fit="surface"`.

## A fallback for every embed

A live material needs WebGPU and a capable device. WebGPU is in current Chrome and Edge, Safari 26 and Firefox on some systems (the root README's Requirements has the table, quoted from web.dev and the gpuweb status wiki, not tested here on any device), so give every embed a fallback. For everyone else, give the tag a fallback: in the Export group press **With fallback…**, and say the box the tag will have on your page (its shape for a specimen, the element's own square by default; its size in CSS pixels for a surface, which shows more of itself in a bigger box) and your page's colour. You get a zip with:

- `poster.jpg`: the tag's own first frame in that box, drawn by the tag itself over your page's colour (1080 on its longer side; a surface at up to twice its box),
- `loop.mp4` (or `.webm` in Firefox): a 4-second loop that begins and ends on the poster's frame (the specimen turning once, as it turns on its own; a surface: the light going round from where it rests), about 0.6 MB, if you chose one,
- `index.html`: the embed, naming them by file name inside the tag, and `README.txt`.

Put the two files beside your page. What a visitor sees:

| The visitor has | They see |
|---|---|
| WebGPU and a capable device | the poster at once, then the live material fading in over it once it is drawn |
| no WebGPU | the loop (or the poster, if you chose none) |
| "reduce motion" turned on | the poster, still; never the loop (unless the tag is `still`, when the live material is shown, as it does not move) |
| a weak device (little memory, two cores and a touch screen, or frames slower than 30 a second in its first second) | the loop where motion is allowed, else the poster |

The poster fills the tag's box from the first moment, before the engine has loaded, so nothing on the page moves when the material arrives; and as it is the tag's own first frame, the material does not jump when it fades in over it (in a box of the shape, or for a surface the size, it was made for). Your page loads the poster and the loop itself, as any picture or video; the loop is not even downloaded until it plays. `tier="fallback"` on the tag always shows the fallback; `tier="high"` or `tier="low"` sets the drawing quality and stops the device check.

## What a material costs

Under the stage, the label says what the material costs to draw: **Light** (240 frames a second or more on the reference machine, an M4 Max laptop), **Medium** (120 to 239) or **Heavy** (under 120), with the measured figure, and a sentence on what that means for a mid-range phone. Phones were not measured: that sentence is an estimate from the desktop figure, and says so. Most materials are light; the heaviest are loose-woven cloth (cotton gauze, washed linen, burlap). For a heavy one, export the embed with a fallback. The figures come from `npm run fps`; `node scripts/cost.mjs` writes them for the studio.

On a page the tag chooses its drawing quality by itself: the low tier (no antialiasing, no shadow, relief shaded rather than displaced, pixel ratio 1) on a touch screen, a small screen, a device with 4 cores or fewer or 2 GB of memory or less, and one step lower again if its first second of drawing runs under 30 frames a second. `tier="high"` overrides it.

## Light that follows the scroll

By default the light follows the pointer. On a page people scroll more than they point, so the light can follow the scroll instead: add `light="scroll"` to the tag. As the section passes up through the window the light sweeps across it, from the upper left as it comes in at the bottom to the lower right as it leaves at the top, and the main light swings round with it, so every ridge, bead and brushstroke throws its shadow first one way and then the other. It suits a background most (a hero whose surface comes alive as the visitor scrolls past), and works on any shape.

```html
<section style="position:relative;isolation:isolate">
  <natural-texture shape="flat" light="scroll" reveal style="position:absolute;inset:0;z-index:-1">
    <script type="application/json">{ …your material's settings… }</script>
  </natural-texture>
  <h1>Your heading</h1>
</section>
```

- `light="pointer scroll"`: both. The scroll leads and the pointer nudges the light a little way from there.
- `light="fixed"`: the light stays where it is (up and to the right); nothing moves it.
- `reveal`: the first time the tag comes into view (about a sixth of the way up the window), its light comes up from near dark over a second and a half, and an object turns into place. It plays once.
- `turn="scroll"`: the object (not a flat background) turns half way round as the page scrolls it past, facing you half way up the window. It stops turning by itself.
- Materials with real relief show this best: charred wood, impasto paint, hammered copper, carved stone, leather. A nearly smooth one (polished marble, plain paper) changes little.
- For a whole-page background (`position:fixed`), the tag does not move, so the light follows how far down the page is scrolled instead.
- With "reduce motion" turned on, the light still follows the scroll (it is not motion on the page), but there is no reveal (the material is shown lit at once) and nothing turns.
- The light and the turn ease after the scroll: each scroll moves where they are going, and they glide there over about a tenth of a second (an exponential ease, the same at any frame rate), so a wheel's steps do not show as jumps. With "reduce motion" they go there at once instead. A still tag (`still`) also jumps.
- It draws only while the light or the object is moving, and nothing at all while the tag is off screen or once they have arrived; the page's scrolling is never held up by it.

Developers driving a page with GSAP or another scroll library can drive the tag from script (see `packages/element/README.md`): `el.progress = 0.4` sets how far through its pass it is (in place of the page's scroll; `null` hands it back), `el.setLight(x, y)` puts the light anywhere (each -1 to 1 across the tag; `setLight(null)` gives it back), and `el.reveal()` plays the reveal now. A `progress` set every frame (ScrollTrigger's `onUpdate`) is eased the same way, so it trails the scroll by about a tenth of a second while it moves; with a library that already smooths the scroll (`scrub: 1`) that is a little more smoothing on top, not a jump.

### Setting it in the studio

The inspector's **On the page** group sets these for **Copy embed**: **Light follows** (Pointer, Scroll, Both, Fixed), **Turn with scroll** and **Reveal on entry**. They belong to the embed, not to the material: Copy embed writes each one only when it differs from the tag's default (`light="scroll"`, `light="pointer scroll"`, `light="fixed"`, `turn="scroll"`, `reveal`), and the preset file does not keep them. A turn is not written for a flat background or a liquid's pool, which do not turn.

To see what they do before you paste: switch on **Preview**. The tag itself appears over the lower right corner of the stage, with your material, shape, lighting and these settings. **Scroll position** (0 as the tag comes in at the bottom of the window, 1 as it leaves at the top) is the tag's `progress`, so dragging it moves the light and the turn exactly as scrolling the page would, eased the same way. **Play reveal** plays the reveal on it.

## A word or a logo in the material

Any material drawn with relief (stone, metal, wood, ceramic, gem, paper, leather, timber, paint and the other made surfaces, the natural organics, cloth, and glass with relief) can carry a word or your logo as real relief: carved into marble, debossed into leather, cast in bronze letters, foil-stamped onto a card. It is pressed into the surface, not printed on it, so it catches the light, throws its own shadows as the pointer moves, and gathers dust in its hollows or is rubbed bright on its edges like the rest of the material.

In the studio, open the **Mark** group in the inspector:

- **Word**: type it (a line break starts a second line; up to 64 characters). **Font** is any font your page already has, written as you would in CSS (`Georgia, serif`, or the name of a web font your site loads); nothing is bundled. **Weight** and **Italic** as in any font menu.
- Or a logo: **Choose SVG…**, **Paste SVG…**, or drop an `.svg` file on the inspector. Its shape (whatever it paints, in any colour) becomes the mark. Keep it simple: at most 40 000 characters of SVG, with a `viewBox`. **Clear** takes it away.
- **How it is made**: emboss (pushed up softly), deboss (pressed in, as a hot stamp in leather), carve (V-cut letters, as in stone), cast (raised, crisp, as bronze letters) or foil (a metal leaf stamped in; pick its **Foil colour**).
- **Depth**, **Bevel** (a sharp step to a wide soft slope), **Size** (its longer side, in the material's units: a slab is about 2 tall) and **Across** / **Up** to move it from the middle.

**Copy embed** carries the mark inside the tag, logo and all; nothing else needs hosting. On the page you can also set the word from the tag itself:

```html
<natural-texture shape="slab" lighting="raking" mark="Hello">
  <script type="application/json">{ …your material's settings… }</script>
</natural-texture>
```

`mark="…"` gives the word (keeping the material's own mark settings, or a debossed word if it has none); `mark=""` takes the mark away. As a background (`shape="flat"`), the mark sits in the middle of the section. Your logo is only ever drawn as a picture, never run as code on your page, and nothing is fetched for it. A word set in a web font waits for that font to load; if the font is missing the browser's fallback is used. The mark costs a few percent of the frame rate.

## One material growing over another

Any stone, metal, wood, ceramic, gem, paper, leather, glass-with-relief or cloth material can have a second one creeping over it: rust over steel, moss over stone, frost over a window, gold leaf flaking off wood, paint peeling off plaster, and lichen, dust, snow and verdigris. It is not a fade between two pictures: the layer grows where the material itself would gather it (in its hollows, on its edges, from the top down), it has a real thickness that catches the light and throws a small shadow at its edge, and it leaves a ring round itself (rust stains the steel brown, gold leaf shows the red bole under it where it has torn).

In the studio, open the **Blend** group in the inspector:

- **Growing over it**: choose rust, moss, lichen, frost, dust, snow, patina, gilt (gold leaf) or paint; **None** takes it away.
- **Amount**: drag from 0 (none) to 1 (covering everything). It spreads about evenly along the slider.
- **Starts**: in the hollows, on the edges and high points, from the top, or anywhere.
- **Patch size**, **Thickness**, **Breakup** (0 follows the material's relief exactly, 1 is its own noise alone) and **Colour**.

Examples to start from: Rusting Steel, Mossy Stone, Frosted Pane and Flaking Gilt. **Copy embed** carries the blend inside the tag; the page downloads about 4 KB more for it. The layers are a fixed list, not any two materials: two of the engine's materials cannot share one drawing program in general, so the growth layers are written once and laid over whatever is under them. A blend costs about 4 to 15% of the frame rate (about 25% over glass).

## Finish and unlit

Beside **Studio** (the lighting) over the stage are two more menus:

- **Finish**: **As made** (the material as its preset draws it), **Matte**, **Satin** or **Gloss**. It changes how glossy the surface is, not its colour or its relief: a matte oak is waxed-and-rubbed dull, a gloss one lacquered; a matte chrome is bead-blasted. Glass, liquids, gems and fur keep their own (the menu says "no effect here"). The embed carries it as `finish="matte"`, and the maps and model exports use it.
- **Lit / Unlit / Unlit + AO**: the unlit view shows the material's colour alone, with no lights, shadows or highlights (key **U**), exactly the colour the maps and the model export write; **Unlit + AO** darkens it in the hollows of its relief. A still exported in the unlit view is unlit too. The embed carries it as `lighting="unlit"` (or `"unlit-ao"`).

## Brand work: your colour, your mark, finished pictures

- **Brand colour** (the first group of the inspector, or ⌘K, Match a colour): give a hex (or pick it from the swatch) and press **Match**. The whole material moves to it, not as a flat tint: its dominant colour (measured from its colour map) lands on yours, and every other colour in it (secondary tones, sheen, veins, grout, threads) moves the same way, by the same turn of hue and in proportion in lightness and strength, so a darker vein stays as much darker. It is one edit like any other: undo, the Edited badge, Copy embed and Share carry it. Where a colour is physical (a bare metal, which is its own colour; blued steel's or a silver's tarnish film; nacre, opal, a soap film or dichroic glass, whose colours are made by thin layers) or comes from a picture, it says so instead of matching. A dyed or coated metal (anodised aluminium) does match: the dye takes your colour and stays metallic, and the bare metal showing on its worn edges keeps its own. The dust, stains and blends on a material keep their own colours, so the measured colour can sit a hair off yours; the line under the control says by how much.
- **Mark treatments**: in the **Mark** group, **Treatment** is deboss (the default), emboss, foil (metal leaf in a colour, gold by default, in a slight press with its own roughness), stitch (the outline sewn in thread, with a stitch length; for cloth and leather) and etch (frosted and shallow; for glass, metal and stone), with carve and cast. The ones made for the material's family are offered.
- **Composed stills** (Export, **Still…**): a **Layout** of the stage as before, a **swatch card** (the material face on with its name and the hex of its dominant colour), a **flat lay** (cut samples overlapping, seen from above, with soft shadows) or a **row** of 2 to 6 materials you pick; and a **Format**: square 1080 × 1080, portrait 1080 × 1350, story 1080 × 1920, banner 1920 × 1080, a 3:1 banner 3000 × 1000, and A4 (2480 × 3508) or US Letter (2550 × 3300) at 300 dpi for print. **Transparent** leaves the background out; shadows stay as partial transparency.

## Exporting a picture, a video or maps

The **Export** group (and ⌘K) also makes files of the material as you have tuned it:

- **Still…**: a PNG of the stage at its size on screen (1x), twice that (2x), or 3840 pixels across (4k). Choose **Transparent** to leave out the backdrop and the soft glow on the floor: the PNG is then see-through round the object, with its shadow kept as a soft partial transparency. Glass and liquids still show the dark room through themselves, as they do on the stage.
- **Loop…**: a short video (2 to 8 seconds) of the object turning once, the light going once round it, or both, at 720 to 1440 pixels. It runs into itself, so it loops without a jump. It is recorded in real time (keep the tab in front while it records; a line under the inspector shows how far it is). It is an MP4 where the browser can record one (Chrome, Edge, Safari), else a WebM (Firefox). A browser that cannot record video says so; export a still instead.
- **Maps for 3D tools…**: the standard maps for Blender, Unreal, Substance and the like, as square PNGs of 1024, 2048 or 4096 pixels, in one zip (or as separate files) with a small JSON note naming each map and the settings: colour (albedo, sRGB), normal (tangent space, **OpenGL convention, green up**: flip the green channel for DirectX tools such as Unreal or 3ds Max), roughness, and where the material has them height (0.5 is the mean surface), metalness and ambient occlusion. They are drawn by the material's own shader, laid flat and seen square on, covering 2 units of the surface (about one specimen across).

What the maps keep, and what they lose:

- Faithful, seen square on: stone, wood, metal, ceramics, paper, leather, timber, made surfaces and coatings, the organics' surfaces, and blends over any of these.
- A stretched highlight (brushed metal, wood's figure) needs a direction that the maps do not carry.
- Lose part of themselves: gems and shell (their play of colour changes with the view; the maps hold it as seen square on), cloth (the weave is laid flat: no drape, folds or fibre halo), anything with sheen or a clear coat (a second layer the maps do not hold), glass, wax and other see-through materials (only their surface: the light through them is not a map), liquids (only a still surface, no waves) and fur (only the skin under the coat).
- **Seamless** (on by default; the dialog can turn it off): each map wraps edge to edge, so it can be tiled. The materials are generated, not repeating, so the engine draws the surface a little past the right and bottom edges and joins that band (an eighth of the tile) onto the left and top edges: the fine detail meets along the line where the two sides already look most alike (a boundary cut, as in image quilting), while the broad shading fades over the band keeping its contrast; on wood, whose grain runs across the top edge, the grain lines are instead slid into line with their partners as they fade, so they bend a little there rather than show twice. Every map is joined the same way, so colour, normal, height and the rest still agree. Materials with a regular pattern are drawn over a whole number of its repeats, so the pattern lines up across the wrap: woven and knitted cloth, corduroy, tulle and lace (the lace's net only nearly), sequins, quilting, terry, embroidery, bamboo, rattan, plywood, carbon fibre, rubber studs, neoprene, fluted glass, board-marked concrete, gold leaf, corrugated card, and scales laid square to the tile (their gentle wandering is switched off in the maps to make the rows repeat, and the JSON note says so). What varies from one repeat to the next (each scale's or sequin's own colour or tilt, a lace flower's shape, wear) is still blended near the edges, so a scale may show half one colour, half another there. What it cannot do: a feature that crosses the join (a crack, a vein, a cell) can end against a different one from the other side; a marble vein may stop short in a faint smudge; patterns whose repeat is not exact (scales laid at an angle, crocodile tiles, butterfly-wing scales) may show doubled near the edges, and the JSON note says so. A wall bigger than the tile still shows the tile repeating: the wrap hides the edge, not the repeat. For that, see [Large surfaces without a visible repeat](NO-REPEAT.md): the **Tiled check** shows the tile repeated 6 × 6, the **No-repeat kit** option adds a shader and a three.js snippet that hide the repeat, and **Area** 2x or 4x exports a larger tile at the same detail. Off, the edges do not match (the export before this option).
- A picture material's maps are its own files; for your own picture use **Download maps** in its group.
- **Model (GLB)…**: the shape on the stage as a binary glTF, for Blender, Unity, Unreal, Cinema 4D or any viewer that opens `.glb`, with its maps baked onto the model itself by the material's own shader (1024, 2048 or 4096 pixels). **Lit** gives a standard PBR material: colour, normal (OpenGL convention, as glTF wants; the model carries its tangents), occlusion-roughness-metalness packed in one image as glTF asks (red occlusion, green roughness, blue metalness) and glow where it has one. **Unlit** gives the colour alone (the glTF unlit extension), optionally with the relief's shading darkened in (**Unlit + AO**), for a scene where you light it yourself. **Finish** is the one the stage shows or the preset's own. glTF has no place for a height map: it comes as a PNG beside the GLB in a zip, or choose **Relief: in the mesh** to have the relief built into the model's shape (a finer, larger mesh). The model is laid out afresh for its maps (a new UV layout); the JSON note says what it loses: the stage's lights and room reflection, parallax and self-shadow (your tool lights it instead), play of colour in gems and shell, light through glass, a cloth's fibre halo, a stretched highlight's direction. A hanging cloth is exported as it first hangs, not as you pulled it. Liquids (a simulation in a dish), fur (thousands of shells), the flat background and picture materials cannot be exported as a model: export their maps instead.

## Options on the tag

| Attribute | What it does |
|---|---|
| `shape="sphere"`, `"slab"`, `"knot"`, `"flat"` | The object the material is shown on; `flat` makes it a background ([As a background](#as-a-background)). |
| `shape="relief"`, `"card"`, `"swatch"`, `"drape"`, `"fish"`, `"leaf"`, `"flower"`, `"fruit"`, `"crystal"`, `"gem"`, `"gem-step"`, `"rough"`, `"coil"`, `"mushroom"`, `"mushroom-under"`, `"cone"`, `"wing"`, `"wing-broad"` (and `"berry"`, `"crowned"`, `"shell"`) | The studio's other shapes: a carved relief panel (stone, wood and metal; lit raking across its face), a card of paper or leather, a swatch of cloth on a board, a hanging curtain (a cloth hangs on it; on any other shape a cloth lies still), a fish's body, a leaf, an open flower, a fruit, a crystal cluster, a cut stone (a round brilliant or a step cut), a rough stone, a coiled shell, a mushroom (from above or from below), a pine cone, an insect's wing (long or broad); a strawberry, a pomegranate, a snail's shell. Each is fetched only when a page shows it (about 7 KB; the relief panel about 11 KB). With no `shape`, the material's own shape from the studio is used. |
| `light="pointer"`, `"scroll"`, `"pointer scroll"`, `"fixed"` | What moves the light: the pointer (the default), the scroll, both, or nothing ([Light that follows the scroll](#light-that-follows-the-scroll)). |
| `reveal` | The light comes up, and the object turns into place, the first time it scrolls into view. |
| `turn="scroll"` | The object turns as the page scrolls (not a flat background). |
| `lighting="studio"`, `"candle"`, `"raking"`, `"daylight"` | The light: studio (a high key from the right, a soft fill from the pointer), candle (one warm flame at the pointer), raking (a low light across the face) or daylight (sun from the upper left under a blue sky). Each has its own room to reflect, mostly dark with a few bright panels, so polished surfaces show crisp reflections and rough ones are shaped by the light rather than a sheen ([STAGE.md](STAGE.md#the-four-lightings)). Raking light shows relief best. `"unlit"` shows the colour alone, no lights or highlights (`"unlit-ao"`: with the relief's shading darkened in). |
| `finish="matte"`, `"satin"`, `"gloss"` or `"0.3"` | The surface's finish (0 matte to 1 gloss); left out, as the preset makes it. Not for glass, liquids, gems or fur. |
| `still` | Draws one frame and stops: no motion, least battery. |
| `fit="surface"`, `scale="2"` | The material as a surface filling the tag's box; `scale` sets how large ([As a surface](#as-a-surface-a-card-a-button-a-word)). |
| `tier="low"`, `"high"`, `"fallback"` | Cheaper drawing for a page with many materials (`low`), full quality (`high`), or always the fallback. Left out, the tag chooses by the device ([What a material costs](#what-a-material-costs)). `quality="low"` is the older spelling. |
| `<img slot="poster">`, `<video slot="loop">` inside the tag | The fallback: shown at once, and kept without WebGPU, under reduced motion and on weak devices ([A fallback for every embed](#a-fallback-for-every-embed)). `poster="picture.webp"` on the tag is the older, shorter way to give a poster. |
| `src="…/preset.json"` | A material's file by address, in place of settings written inside the tag. |
| `mark="Hello"` | A word pressed into the material ([A word or a logo](#a-word-or-a-logo-in-the-material)); `mark=""` takes a mark away. |
| `model="thing.glb"` | Your own 3D model in place of the shape. Not yet tried with a real model. |

## What it does for your visitors

- Honours "reduce motion": the material is drawn still (nothing turns by itself or with the scroll, and there is no reveal; the light may still follow the pointer or the scroll).
- Pauses when scrolled off screen.
- Makes no network calls besides loading itself.
- Shows the poster (or the loop, or nothing) when the browser has no WebGPU; it does not break the page, and writes nothing to the console.

## What it costs

The first material on a page downloads about 180 KB in version 1 (most of it three.js, the 3D library; version 2's three.js is about 93 KB larger gzipped on a page, and this total has not been measured again), then 3 to 35 KB for its family. Later materials on the same page reuse it. On a strong laptop most materials draw at 100 to 700 frames a second; cloth and carved reliefs are the heaviest. Keep to a few live materials on screen at once, and use `still` or `quality="low"` for the rest.

## Before it is published

Until the package is on npm, host the engine yourself. It is one folder.

1. Run `npm run build -w packages/element`.
2. Upload the folder `packages/element/dist/standalone/` to your site (all of its files, kept together).
3. In the embed, change the script's `src` to where you put it, for example `/standalone/natural-texture.js`.

To see it working on this machine: `npm run examples`, then open http://localhost:5191/examples/embed.html. That page ([examples/embed.html](../examples/embed.html)) shows a hero lit by the scroll, a pasted embed, marks, cards, the studio's shapes (a fish turning with the scroll, a relief panel revealed, a card) and materials behind headings, and is a good thing to copy from.

## Not possible from the embed yet

- Your own picture turned into a relief works in the studio ("Yours"), but its maps are files, so it needs hosting and a developer for now.
- Pouring liquids is in the studio only.
- Your own 3D model (the studio's "Your model") is left out of the embed: the tag's `model="thing.glb"` attribute takes one, but the file needs hosting.
