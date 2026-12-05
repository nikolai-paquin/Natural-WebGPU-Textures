# Material presets (version 1)

A material is one folder, `materials/<family>/<id>/`, holding `preset.json` and any maps it needs. The types and the validator are in `packages/core/src/preset.ts`; this page and that file change together, and so does `packages/schema/src/fields.ts`, which describes every field for the studio's inspector and the `material` command line ([AGENTS.md](AGENTS.md)).

The format is the same in version 2 (WebGPU): no field changed. Where a section below says "in code", the shader code of a structure is TSL in `packages/core/src/tsl/<name>.ts`, and its `validate…` and `…Params` functions are plain TypeScript. The shared building blocks are exported on their own from `@natural-textures/core/tsl`. Version 1's GLSL strings and its `@natural-textures/core/glsl` entry are gone.

```json
{
  "version": 1,
  "id": "brushed-gold",
  "name": "Brushed Gold",
  "family": "metal",
  "description": "One line for the label under the specimen.",
  "technique": "PBR baseline",
  "surface": { "color": "#e2b25c", "roughness": 0.32, "metalness": 1, "anisotropy": 0.6 },
  "behaviour": { "type": "rigid" },
  "response": { "type": "light" }
}
```

| Field | Meaning |
|---|---|
| `$schema` | Optional, ignored by the engine: `"../../../docs/preset.schema.json"`, the JSON Schema written from `@natural-textures/schema`, for completion and checking in an editor |
| `version` | The preset format, now `1` |
| `id` | Lowercase letters, digits and hyphens. Must equal the folder name |
| `family` | `fabric`, `stone`, `wood`, `metal`, `glass`, `wax`, `liquid`, `animal`, `fish`, `fruit`, `leaf`, `paper`, `leather`, `ceramic`, `gem`, `plant`, `paint`, `weather`, `synthetic` or `food`. Must equal the parent folder |
| `name`, `description`, `technique` | Shown on the studio's label. `technique` is two or three words on how it is made |
| `specimen` | Optional. The shape it looks best on, a short lowercase name (`sphere`, `slab`, `knot`, `drape` (a simulated curtain), `swatch` (a piece of cloth lying on a tilted board, seen close), `card` (a sheet of paper or leather with some body, its edges rounded soft, turned a little from the visitor), `berry` (a conical strawberry with a leafy calyx), `crowned` (a round fruit with a pomegranate's crown), `shell` (a snail's coiled shell, a tube on a logarithmic helicospiral), `gem` (a round brilliant in Tolkowsky's proportions, flat facets, lying tipped on its pavilion; the camera looks down on it), `gem-step` (a step-cut stone, an emerald cut, the same), `rough` (an uncut stone: a rounded lump broken flat along a few cleavage planes), `coil` (a planispiral shell, a nautilus's, from Raup's coiling model, its aperture open; u along the coil, v round the whorl), `mushroom` (a domed cap on a bent stem, tipped toward the visitor), `mushroom-under` (the same seen from below, gills toward the visitor; both have the cap's top, the gills and the stem as three UV charts: round (0, 0), round (5, 0), and from u 8 on), `cone` (a pine cone of real scales on 8 and 13 spirals), `wing` (a dragonfly's long narrow wing) or `wing-broad` (a moth's broad forewing; both thin, seen from both sides, UVs their own plane) or `relief` in the studio; `pool` for liquids, which the studio uses for every `viscous` preset unless `pour` is chosen, a jug pouring it with `@natural-textures/fluid`; the gate shoots every viscous preset on `pour` as well, as `<id>-pour`). The studio opens the material on it when the address names no shape, and the gate shoots it there. Defaults to `sphere` in the studio and `knot` in the gate |
| `finish` | Optional. The surface's finish: `as-made` (the default), `matte`, `satin`, `gloss`, or a number from 0 (matte) to 1 (gloss). After the material's own shading has settled its roughness, the finish remaps it into that finish's range (matte 0.78 to 1, satin 0.38 to 0.66, gloss 0.03 to 0.3), so rougher and smoother places (scratches, worn edges, pores, damp hollows) keep their difference; it also scales the reflectance (matte halves it, which takes the bright grazing rim off a rough surface) and any clear coat (matte strips it, satin halves it), and softens or sharpens a sheen a little. Colour and relief are not touched. No effect on glass, crystal, wax, ice, liquids, gems and fur (a frosted glass is another material, not a finish), nor on picture presets. The studio's Finish menu and the element's `finish` attribute set the same thing for a view without changing the preset (`packages/core/src/finish.ts`) |
| `realSize` | Optional. How wide the 2-unit tile the studio's maps export draws is in the real world, in metres (0.005 to 100), so a game engine can lay the maps at the right scale. Not drawn by the engine. Left out, the export works it out from the structure where it knows real sizes (a brick course 75 mm; a corrugation 76 mm; a weave at about 30 threads a centimetre) or else from a family default (`packages/schema/src/size.ts`; rough, to within about a factor of two). See [GAME-ENGINES.md](GAME-ENGINES.md) |
| `surface` | How it answers light (below) |
| `picture` | Optional. Shows the material as a relief panel carved from a picture (below) |
| `relief` | Optional. The carved panel the studio's `relief` specimen is built from: motif, seed, depth, edges, ground, border (Relief panels, below). For stone, wood and metal |
| `mark` | Optional. A word or a logo (SVG) pressed in, raised, carved, cast, foil-stamped, stitched round or etched, as relief (Marks: words and logos, below). For every type that draws the depth layer |
| `depth`, `wear` | Optional. How far the structure's relief really stands out, and the marks of making and of use laid over it (Depth and wear, below). Drawn by the structure types with relief: stone, wood, metal, cloth (`weave`, `loom` and `textile`), scales, paper, leather, clay, glaze, gems, timber, coatings, natural organics (`nature`), living surfaces (`hide`, `shell`, `orchard`, `foliage`), the ground (`terrain`, `litter`, `frozen`), food (`bakery`, `confection`, `pantry`), made surfaces (`interior`, `polymer`, `technical`), wood, bark, fungi and cordage (`lumber`, `grove`, `fungus`, `cordage`), reptiles, bare skins, feathers and tanned leathers (`reptile`, `skin`, `plumage`, `tanned`), insects, the sea and what flows (`insect`, `marine`, `flow`), minerals, rocks and rough gems (`mineral`, `rock`, `jewel`), laid and packed stone (`masonry`), made metal (`metalwork`), and glass with any of its newer fields (flutes, cracks, stain, dichroic, droplets, rime, soap, or frost with a depth block) |
| `structure` | Optional. Its fine detail, worked out in the shader: `weave`, `stone`, `wood`, `metal`, `glass`, `crystal`, `wax`, `ice`, `leaf`, `petal`, `fruit`, `scales`, `honey`, `mercury`, `molten`, `fur`, `paper`, `leather`, `clay`, `glaze`, `gem`, `textile`, `timber`, `fluid`, `coating`, `nature`, `masonry`, `metalwork`, `loom`, `hide`, `shell`, `orchard`, `foliage`, `terrain`, `litter`, `frozen`, `bakery`, `confection`, `pantry`, `interior`, `polymer`, `technical`, `lumber`, `grove`, `fungus`, `cordage`, `reptile`, `skin`, `plumage`, `tanned`, `insect`, `marine`, `flow`, `mineral`, `rock` or `jewel` (below). An unknown type is refused |
| `behaviour.type` | `rigid`, `cloth`, `soft` or `viscous`. A `viscous` one may give `viscosity`, `waveSpeed` and `surfaceTension`, 0 to 1 (see Liquids below) |
| `response.type` | What the pointer does: `light`, `press`, `pull`, `heat`, `stir` or `brush` |

## Surface

Colours are `#rrggbb`. Other values run 0 to 1 unless noted.

| Field | Meaning |
|---|---|
| `color` (required) | Base colour |
| `roughness` (required) | 0 mirror-smooth, 1 fully matte |
| `metalness` | 1 for bare metal, 0 otherwise |
| `sheen`, `sheenColor`, `sheenRoughness` | The soft glow at grazing angles on cloth and powdery surfaces |
| `clearcoat`, `clearcoatRoughness` | A clear glossy layer on top (lacquer, glaze, wet) |
| `transmission` | How much light passes through |
| `ior` | Index of refraction, 1 to 2.5 (water 1.33, glass 1.5, diamond 2.42) |
| `thickness` | How far light travels inside, in specimen units |
| `attenuationColor`, `attenuationDistance` | The colour light takes on inside, and how soon |
| `dispersion` | How far the colours of light split on the way through: fringes at glass edges, fire in crystal |
| `iridescence` | Thin-film colour shift |
| `anisotropy` | Stretched highlights, as on brushed metal or hair |
| `emissive`, `emissiveIntensity` | Light the material gives off itself |

## Weave

`"structure": { "type": "weave", ... }` makes the material a woven or knitted cloth, from the yarn up, drawn in the shader with no texture files: which yarn lies on top at each point (from the pattern), its rounded cross-section, the dive where it passes under, the direction its fibres run (silk and satin's long floats shine along them), ply lines, slubs and colour from yarn to yarn; or, knitted, each stitch's two plump legs leaning into a V over the stitch below. The yarns are a true height field drawn by the shared depth layer (Depth and wear, below), read in the cloth's UVs: up close they stand above the gaps and shadow each other, darkened in the hollows between them; as they shrink below a few pixels they fade into their average colour and a matching roughness, so cloth seen small does not shimmer. Around the yarns, the cloth as a piece: creases and pressed folds (the large relief, moved into the mesh where it is dense enough, as on the simulated drape and the swatch), frayed and hemmed edges, open gaps you see through, light through the sheet, and a halo of stray fibres. The surface's `roughness` is the fibres' own (natural fibres are matte; their gloss is weak unless `lustre` says otherwise); its `sheen` fields, if any, are the cloth's base sheen. `color` is used for `warpColor` when that is left out.

```json
"structure": { "type": "weave", "pattern": "twill", "over": 3, "under": 1, "threadsPerUnit": 40, "warpColor": "#1a2850", "weftColor": "#9c9686", "relief": 0.7, "twist": 0.55 }
```

| Field | Meaning |
|---|---|
| `pattern` (required) | Woven: `plain` (over one, under one: linen, poplin), `basket` (plain in pairs: oxford, hopsack), `twill` (a diagonal: denim, serge, tweed) or `satin` (long floats: satin, sateen). Knitted: `stockinette` (columns of V stitches), `rib` (1 × 1: knit columns standing out from sunken purl ones) or `garter` (ridges of purl loops across the cloth); for these `threadsPerUnit` is stitches per unit, `warpColor` and `weftColor` the yarn's two plies, `irregularity` the stitches' thickness variation |
| `over`, `under` | Twill and satin: how many threads the warp passes over, then under, 1 to 7. Twill defaults to 2/2; denim is 3/1. Satin defaults to 4/1 (a five-end satin); its crossings are spread so no two touch |
| `threadsPerUnit` (required) | Threads per unit of UV, both ways, 4 to 400. The studio's shapes have UVs in world units; a multiple of 20 keeps the weave whole across the sphere's and the knot's UV seams |
| `warpColor`, `weftColor` | The lengthwise threads (along v, hanging down the drape) and the crosswise ones (along u). Weft defaults to warp |
| `relief` | How much the yarns stand out: their rounding and the shade where they dive under. Default 0.5 |
| `gap` | Open space between neighbouring yarns, where the crossing yarn shows, darker (loose linen) |
| `irregularity` | Slub: yarns that run thicker or thinner, swell for a stretch and wander sideways (linen) |
| `twist` | Ply lines wound round each yarn, and the slant of its fibres |
| `variation` | Colour wander from yarn to yarn and along the fibres, lengthwise streaks in the warp, and with `fuzz` light and dark heather flecks (heathered wool, ring-dyed denim) |
| `fuzz` | Fibre flyaway: ragged, speckled, softer yarns, a sheen of loose fibres and a soft halo towards the silhouette (wool, brushed cotton) |
| `lustre` | How strongly the fibres shine along their length, the highlight stretched across them (silk, satin). Strong lustre also turns the colour towards the weft's at grazing angles, so a weft of another colour makes a shot silk |
| `pile` | A cut pile standing on the cloth (velvet): nearly black seen straight on, glowing at a slant and at the folds' edges, with no gloss of its own, brushed one way and another in patches. Pair it with a bright `sheenColor` |
| `wear` | Dye rubbed off on the ridges of folds (worn denim); `wear.fading` does the same more finely and is preferred. Default 0 |
| `fleckColor` | A third fibre colour spun into the yarn as flecks (heathered and marl wool). Defaults to `weftColor` |
| `fuzzLength` | How long the stray fibres standing off the cloth are; with `fuzz` (how many) it draws the fibre halo: fibres seen crossing the yarns up close and standing off the folds' edges, glowing against the light, a soft haze far off. Shells of the cloth's own mesh, one instanced draw; not on the low tier |
| `crumple` | Washed, handled cloth: a network of soft, irregular creases at three scales, sharp fold lines with pillows between, in the shading and (on the drape and the swatch) the mesh |
| `pressed` | A few straight, sharp fold lines left by an iron |
| `sag` | How softly the simulated cloth hangs: 0 stiff in broad folds (canvas, denim), 1 liquid in many (silk). Default 0.5 |
| `fray` | The cut edges frayed: the yarns along the edge pulled out, the crossing ones hanging free as a fringe of threads of uneven length, the woven edge ragged (woven cloth) |
| `hem` | A straight band along the cut edges, folded and sewn, with a row of stitches; this wide, 0 for none (woven cloth) |
| `openness` | Open gaps between the yarns that the eye and the light pass through, cut out of the cloth and of its shadow (gauze, muslin; woven cloth) |
| `translucency` | Light through the sheet: each light behind the cloth shows through it, diffused, so a fold lit from behind glows |

In code, `validateWeave`, `PATTERNS`, `weavePattern` and `warpUp` (from `@natural-textures/core/fabric`, which also registers the weave and its checks with `createMaterial`) give the pattern the shader uses; `createCloth` (with `drapeOf(sag)` for its stiffness) is the simulated drape and `createFuzz(mesh)` the fibre halo; the shader code is documented at the top of `packages/core/src/tsl/weave.ts`, `knit.ts` and `cloth.ts`.

## Loom: cloth patterned in its threads

`"structure": { "type": "loom", "pattern": ..., "threadsPerUnit": ..., ... }` is a woven or knitted cloth with every field of a `weave` (above, meaning the same) and more that the loom, the dyer and the needle add, in the `loom` engine entry (`@natural-textures/core/loom`, `packages/core/src/tsl/loom.ts`). It is drawn by the same shader as a weave, so it hangs on the same simulated drape (a page showing it on a cloth also imports `/fabric`) and has the same relief, halo and wear. Every pattern comes from the threads: which yarn lies on top and what colour it is, never a picture laid over a plain cloth. Values run 0 to 1 unless noted.

```json
"structure": { "type": "loom", "pattern": "twill", "over": 2, "under": 2, "threadsPerUnit": 90, "warpSett": "#1b1a19 4 #e4dccb 4", "weftSett": "#1b1a19 4 #e4dccb 4" }
```

| Field | What it does |
|---|---|
| `warpSett`, `weftSett` | Yarn-dyed stripes: the lengthwise (crosswise) yarns' colours in order, written as a tartan's thread count, `"#rrggbb n"` pairs (n yarns, 1 to 400), up to eight, repeating. Both make checks that mix where stripes cross (gingham, tartan, flannel); a 2/2 twill over four dark and four light both ways makes houndstooth; one light yarn in many dark makes a pinstripe. They override `warpColor` and `weftColor`. Far off each yarn's colour is the sett's mean over the pixel, so fine stripes do not shimmer. Woven cloth |
| `drift` | A sett's stripes wandering a yarn or two either way along the cloth, as the reed's dents and the beating vary, the weft not quite square to the warp (default 0). Woven cloth |
| `reverse` | Herringbone: the twill's diagonal turns back every this many lengthwise yarns (whole number, 2 to 64; 0 none) |
| `ripstop` | A doubled yarn woven in pairs (a 2 × 2 basket) every this many yarns each way, standing proud in a grid (even, 4 to 64; 0 none) |
| `figure` | `none`, `floral` (a palmette, vines and leaves in a half-drop, mirrored: damask, brocade) or `diamond` (lozenges: a geometric jacquard). Inside the motif the cloth is woven turned over (a warp-faced satin or twill becomes weft-faced, stepping the other way), stepped at the yarns as a jacquard loom lifts them; with one yarn colour the figure shows only as the light turns on its floats (damask) |
| `figureScale`, `figureColor` | Motifs per unit (0.2 to 40, default 3); the crosswise yarn inside the motif (a brocade's gold, a jacquard's second colour; default `weftColor`) |
| `crinkle` | Crepe: the cloth pebbled about eight yarns across where hard-twisted yarns relaxed, in the relief and the shade |
| `pucker` | Seersucker: blisters in every other stripe of the warp sett (its odd-numbered stripes, the yarns held slack); the whole cloth without a sett |
| `loops` | Bouclé: loops of yarn standing off the cloth, each one of `warpColor`, `weftColor` or `fleckColor`, how many |
| `tufts` | Clumps of fibre standing up over the cloth (fleece, chenille), how many; with `pile` for the velvety shading |
| `dye`, `dyeColor`, `dyeScale` | Resist dye: `ikat` (the lengthwise yarns tied in bundles and dyed before weaving, diamonds and arrowheads whose edges are feathered yarn by yarn where the bundles slipped on the loom) or `shibori` (the woven cloth bound at points and dyed: pale rings of radial pleats, the dye uneven and wicked a little along each yarn); the dye's colour (default `#1d2b4f`) and motifs per unit (0.2 to 40, default 3). Woven cloth |
| `stitch`, `stitchColor` | Sashiko: rows and columns of running stitch in a thick thread, this many per unit (0 to 100; 0 none), each row and column started on or off by chance (hitomezashi), the thread standing on the cloth and diving through it; its colour (default `#ece6d8`) |
| `cable` | Cable knit: two strands this many stitches wide (2 to 8) crossing over each other every few courses on a purl ground, their stitches leaning with them. Knits only |
| `openness` | On a knit: round eyelets in a staggered grid, cut through, the yarn pulled firm round each (athletic mesh). On woven cloth it means what it does on a weave |

Puckers, loops, stitches and cables stand well above the yarns, so the fine relief is drawn deeper for them, the yarns keeping their own depth. In code, `validateLoom`, `loomParams`, `parseSett`, `LOOM_FIGURES` and `LOOM_DYES` come from `@natural-textures/core/loom`, which registers the type (and its checks) with `createMaterial`; the shader code is documented at the top of `packages/core/src/tsl/loom.ts`.

## Stone, wood and metal

`"structure": { "type": "stone" | "wood" | "metal", ... }` draws a hard solid in the shader with no texture files. The pattern is solid noise in the object's own coordinates (as if the shape were carved from a block), so it has no seams and needs no UVs, and it stays fixed to the object as it turns. Each type sets the colour, roughness and metalness per pixel and has a height function from which the shared depth layer draws its relief (Depth and wear, below); fine detail fades to its average with distance so it does not sparkle. The surface's `roughness` is the base the structure works from; `color` is the body colour. Values run 0 to 1 unless noted. The studio's shapes are about 2 units across.

### Stone

```json
"structure": { "type": "stone", "scale": 1.3, "veins": 0.85, "veinColor": "#5e646b", "warp": 0.75, "polish": 0.85, "subsurface": 0.6 }
```

| Field | Meaning |
|---|---|
| `scale` | How large the veins, clouds and bands are: features per unit, 0.2 to 20. Default 2 |
| `veins`, `veinColor` | Marble veins: thin, folded lines with a finer feathered set and a soft halo. Default 0, grey |
| `warp` | How far the veins (and slate's bands) wander and fold. Default 0.5 |
| `grain`, `grainSize`, `grainColors` | Granite crystals: `grainSize` per unit (4 to 400, default 60), each crystal the body colour or one of two minerals `[light, dark]`, with darker seams between them |
| `mica` | Share of the dark crystals that are glossy mica flecks |
| `layers` | Slate bedding: faint parallel bands |
| `cleft` | The low, stepped relief of a split face |
| `polish` | 0 honed or split, 1 polished: pulls the roughness down towards a mirror and grinds the relief nearly flat |
| `subsurface` | Softness where light enters the stone (marble): wrap lighting, the diffuse light carried a little past the shadow line |
| `translucency` | Light carried through the stone and out toward the viewer (jade, onyx, alabaster): a deeper wrap and a glow where you look toward the light through the stone (Barré-Brisebois & Bouchard 2011) |

The built and earthy stones (`packages/core/src/tsl/earth.ts`) add the fields below, each compiled in only when a preset uses it, and checked by the solid entry (`validateStoneEx`), not the base. Values run 0 to 1 unless noted.

| Field | Meaning |
|---|---|
| `aggregate`, `aggregateSize` (1 to 100, default 12), `aggregateColors` (one to four) | Angular chips of stone or glass, large and small, in a matrix (terrazzo, concrete, pebbles in soil) |
| `skin` | 0 the chips cut flat and polished (terrazzo, glossier than the matrix), 1 hidden under a skin of cement paste (cast concrete), worn through here and there |
| `proud` | How far the chips stand out, rounded (pebbles, exposed aggregate) |
| `voids`, `voidSize` (2 to 200, default 20), `voidStretch`, `voidFill`, `fillColor` | Holes of two sizes (bugholes, vesicles, travertine's pores): round, or drawn out along the bedding and gathered in its softer beds; a share filled flush with a later mineral |
| `bands`, `bandColor`, `crossBed` | Laminae of differing tone, each with a thin parting, wandering by `warp`; cross-bedded, in sets whose laminae lean at their own angle (sandstone) |
| `granular`, `sparkle` | Grains as rounded domes with dark pores between, coloured as the crystals are (`grainSize`, `grainColors`); a share of them flat glassy facets that glint as the light moves |
| `ripples`, `rippleSize` (1 to 40, default 6) | Wind ripples: a long gentle slope up to each crest, a steep lee, dark heavy grains in the troughs |
| `clods`, `clodSize` (1 to 40, default 5) | Lumps of soil with cracks between, dry pale tops and damp dark hollows |
| `cracks`, `crackSize` (0.5 to 40, default 3) | Hairline cracks in a network of segments meeting at angles |
| `trowel` | A soft sheen in sweeping arcs where a steel float burnished the paste |
| `boards`, `boardWidth` (1 to 30, default 5) | Board marks: the grain, butt joints and joint fins of timber formwork printed into concrete |
| `facets`, `facetSize` (1 to 40, default 4) | Conchoidal facets: shell-shaped hollows with ripple rings and sharp arrises (obsidian, flint) |

### Wood

```json
"structure": { "type": "wood", "ringsPerUnit": 16, "earlyColor": "#c4a57c", "lateColor": "#8f6c47", "pores": 0.8, "rays": 0.5, "finish": "oiled" }
```

The tree's axis runs along the object's y (the slab's long side), behind it and leaning slightly, so a flat face shows flat-sawn arches and stripes.

| Field | Meaning |
|---|---|
| `ringsPerUnit` (required) | Growth rings per unit, 2 to 80 |
| `earlyColor`, `lateColor` | The pale wood of each spring and the darker band at the year's end. Early defaults to `color`, late to `color` |
| `warp` | How irregular the ring spacing is. Default 0.5 |
| `figure` | A ripple across the grain and streaks of colour (figured walnut). Default 0 |
| `pores` | Open pores streaked along the grain, mostly in the early wood (oak, ash) |
| `rays` | Pale, slightly glossy flecks across the rings (oak) |
| `anisotropy` | How far the highlight is stretched across the fibres. Default 0.4 |
| `finish` | `raw`, `oiled` (deeper colour, a little glossier) or `lacquered` (deeper colour under a clear gloss coat). Default `raw` |

### Metal

```json
"structure": { "type": "metal", "hammer": 0.45, "hammerSize": 4, "tarnish": 0.4, "patina": 0.75, "patinaColor": "#3f8a78" }
```

Set `surface.metalness` to 1; the structure lowers it where patina lies.

| Field | Meaning |
|---|---|
| `brush`, `brushStyle`, `brushScale` | Brushed grooves and the highlight stretched across them: `linear` (along x) or `circular` (round the z axis), `brushScale` lines per unit (20 to 4000, default 600). Lines finer than a pixel become extra roughness |
| `hammer`, `hammerSize` | Hammered dimples, `hammerSize` per unit (1 to 60, default 8) |
| `tarnish` | The metal darkened in patches, still metallic; towards 1 it goes on to an old bronze's dark brown-black. `wear.edgeWear` rubs it off the edges and high points |
| `patina`, `patinaColor` | A matte crust (verdigris, rust) in hollows, dimples and patches, the metal bare on raised parts and edges and wherever `wear.edgeWear` rubs |
| `film`, `filmThickness`, `filmVariation`, `filmRecess` | A thin oxide or sulphide film coloured by interference (Airy's formula for a film on a metal, at three wavelengths): temper colours, blueing, a silver's tarnish. Its thickness in nanometres (0 to 600, default 60: about 40 straw, 50 purple, 60 to 70 blue), how far that wanders (0 to 300 nm, default 10), and how much thicker it grows in hollows; `wear.edgeWear` rubs it thin on edges and high points |
| `grain`, `grainSize` | A sand-cast or bead-blasted skin of rounded grains and pits, `grainSize` per unit (10 to 2000, default 200) |
| `damascus`, `damascusSize` | Pattern-welded steel: layers of two steels folded, forged and etched, the dark ones matte and a little lower; `damascusSize` layers per unit (1 to 60, default 10) |
| `leaf`, `leafSize`, `wrinkles` | Squares of beaten leaf laid in overlapping rows (`leafSize` per unit, 1 to 40, default 5) with fine seams, creases (`wrinkles`, default 0.3) and small breaks showing `wornColor` |
| `smudges` | Fingerprints and wiped smears of skin oil (ridges about 0.45 mm apart in loops round a core, smeared streaks): a milky haze that raises the roughness and blurs the reflection, plainest on a mirror; rubbed edges stay clean (`packages/core/src/tsl/smudge.ts`, shared with `metalwork`) |
| `wearThrough`, `wornColor`, `wornMetal` | How far rubbing (`wear.edgeWear`) wears the finish through on edges and high points to what is under it: `wornColor` (default `#8a3a24`, a gilder's red bole), metal when `wornMetal` is 1 (anodised aluminium's bare metal) |

The newer fields (film to smudges) are drawn by `packages/core/src/tsl/forge.ts` and checked by the solid entry; a metal that uses none of them compiles as before.

In code, `validateSolid` checks a structure and `solidParams` lays it out for the shader (both, with `SOLIDS`, `FINISHES` and `BRUSHES`, from `@natural-textures/core/solid`, which also registers the three and their checks with `createMaterial`); the shader code is documented in `packages/core/src/tsl/solid.ts`.

## Clay and glaze

`"structure": { "type": "clay", ... }` is bare fired clay (terracotta, brick) and `"glaze"` a glass coat over a clay body (porcelain, celadon, crackle glaze, raku), both in the `ceramic` engine entry (`@natural-textures/core/ceramic`, `packages/core/src/tsl/ceramic.ts`), drawn in the object's own coordinates as the stones are, with their relief and wear from the shared depth layer. Values run 0 to 1 unless noted.

```json
"structure": { "type": "glaze", "bodyColor": "#c9c2b4", "coat": 0.95, "opacity": 0.32, "pooling": 0.95, "thinEdges": 0.75, "throwing": 0.55 }
```

| Field | Meaning |
|---|---|
| `scale` | Size of the tone's drifts, 0.2 to 20. Default 2 |
| `firing`, `flashColor` | Colour wandering with the kiln's flame (flashing). Default 0.3 |
| `grog`, `grogSize` (10 to 400, default 80), `grogColor` | Crushed fired clay mixed in: angular grains standing proud, a few plucked out. Default 0.3 |
| `grit` | Sand: fine pale and dark specks and grit. Default 0.5 |
| `efflorescence` | Salts bloomed white, low down and in hollows |
| `drag` | Wire-cut drag marks: striations along x and grooves torn behind caught grains (brick) |
| `smoke` | Carbon soaked into the open clay in dark clouds (raku) |

A glaze also takes these; its `surface.color` is the glaze's colour at the coat's usual thickness over a white body, `surface.roughness` its gloss. The colour is Beer-Lambert absorption through the coat's thickness over the body, an opacity term mixing in the glaze's own colour.

| Field | Meaning |
|---|---|
| `bodyColor` | The clay under the coat. Default `#ece6da` |
| `coat` | Thickness: 0 a thin wash, 1 thick. Default 0.7 |
| `opacity` | 0 clear (the body shows through, tinted by depth), 1 opaque. Default 0.3 |
| `pooling`, `thinEdges` | Deeper colour where it pools in hollows and grooves; lighter, the body showing, where it breaks thin over edges and ridges. Default 0.5 each |
| `runs` | Soft drips where it sagged in the kiln |
| `pinholes` | Small craters where bubbles burst through. Default 0.2 |
| `crackle`, `crackleSize` (1 to 80, default 10), `crackleColor` | The coat crazed in a stained network, large cells and a finer, paler one between |
| `lustre`, `lustreColor` | Patches of iridescent metallic film (raku copper), its colour thin-film interference with the angle seen |
| `bare` | Share left bare where the glaze crawled back, a rolled bead along the edge |
| `throwing` | The potter's spiral ridges round the upright axis, the glaze pooling in them |

## Depth and wear

```json
"depth": { "amount": 0.55, "macro": 0.25, "micro": 0.8 },
"wear": { "pitting": 0.75, "pitSize": 70, "toolMarks": 0.3, "tool": "chisel", "toolScale": 34, "toolAngle": 90, "dust": 0.2 }
```

Stone, wood, metal, cloth (`weave`, `loom`, `textile`), scales, paper, leather, clay, glaze, gems, timber, coatings, natural organics (`nature`), living surfaces (`hide`, `shell`, `orchard`, `foliage`), the ground (`terrain`, `litter`, `frozen`), food (`bakery`, `confection`, `pantry`), made surfaces (`interior`, `polymer`, `technical`), wood, bark, fungi and cordage (`lumber`, `grove`, `fungus`, `cordage`), reptiles, bare skins, feathers and tanned leathers (`reptile`, `skin`, `plumage`, `tanned`), insects, the sea and what flows (`insect`, `marine`, `flow`), minerals, rocks and rough gems (`mineral`, `rock`, `jewel`), laid and packed stone (`masonry`), made metal (`metalwork`) and glass with its newer fields draw these (the schema's `DEPTH_TYPES`). Every structure that draws relief has one height field, made of a large part (lumps, steps, dimples: a tenth of a unit across or more) and a fine part (grit, crystals, grain, tooling), to which the wear adds its own marks. From it the shared depth layer (`packages/core/src/tsl/depth.ts`) makes everything that gives a surface depth instead of a printed pattern: the shape itself moved by the large relief where its mesh is dense enough (a rough stone has a rough outline), the rest ray-marched as parallax occlusion so hollows hide what is behind them and shadow themselves toward the key light, the normal from the slope, and ambient and specular occlusion in the hollows with a little polish and light on the edges and high points. In the low quality tier the relief is shaded only. The stage adds a real shadow from its key light, on the floor and across the specimen's own folds.

| Field | Meaning |
|---|---|
| `depth.amount` | How deep the relief is: 0 flat, 1 deeply worked (the large relief up to 0.06 units, the fine up to 0.012). Default 0.5 |
| `depth.mode` | `auto` (the mesh moved where it is dense enough, the rest ray-marched), `displace` (the mesh only), `parallax` (ray-marched only) or `normal` (shaded only, as the low tier always is). Default `auto` |
| `depth.macro`, `depth.micro` | Strength of the large and of the fine relief, 0 to 1. Default 1 each |
| `wear.toolMarks`, `wear.tool` | Marks of the tool that worked the face: `chisel` (rows of short overlapping grooves, as on a dressed limestone ground), `claw` (toothed strokes), `bush-hammer` (dense pits, crushed and pale), `rasp` (short sharp scratches) or `smear` (broad soft strokes of a wet tool on clay). Default `chisel` |
| `wear.toolScale`, `wear.toolAngle` | Strokes per unit (2 to 200, default 24) and their direction in degrees (0 across, 90 upright, the default) |
| `wear.chips` | Flakes gone from the edges and high points, uneven polygons, paler and rougher inside |
| `wear.scratches`, `wear.scratchAngle`, `wear.scratchSpread` | Fine lines, a few long: bright and smooth on metal, pale on stone. Their main direction in degrees (default 30) and how far each strays from it (0 to 1, default 0.5) |
| `wear.edgeWear` | Edges and high points rubbed by handling: polished, lighter, and on metal rubbed back through tarnish and patina to bright metal |
| `wear.dust`, `wear.dustColor` | A pale matte deposit in the hollows and on faces that pointed up as the object stood. Default `#d9d3c7` |
| `wear.stains`, `wear.stainColor` | Soft darker blotches, and runs that start somewhere and fade as they drip down. Default `#3b3128` |
| `wear.pitting`, `wear.pitSize` | Pores and corrosion pits of many sizes, steep-sided; `pitSize` per unit, 5 to 400 (default 60) |
| `wear.finishVariation` | The gloss broken into soft patches of more and less polish, and fine grit |
| `wear.raisedGrain` | Wood weathered so the soft early wood sinks and the hard late wood and fibres stand proud |
| `wear.checks` | Long cracks along the grain (up the object), opening and closing |
| `wear.dents` | Soft round dents from knocks (part of the large relief, so they move the mesh) |
| `wear.fading` | Cloth: colour worn pale on the ridges of creases and folds and on the high yarns, as indigo wears off denim |
| `wear.pilling` | Cloth: small balls of tangled fibre on the face, more where it rubs (wool) |
| `wear.threadPulls` | Cloth: now and then a snagged yarn drawn up proud of its neighbours |

Strengths run 0 to 1 and default to 0. A preset without `depth` draws its relief at the defaults; without `wear`, unmarked. Each mark is compiled into the shader only when the preset uses it. On cloth, `depth.amount` scales the yarns' relief (about half a yarn's width at the default) and the creases' (up to about 4 cm); the dust, stains and uneven finish apply as on stone (an uneven finish is a dry, chalky face on cloth), the tool marks, chips, scratches, pits, checks, dents and rubbed edges do not.

For a family's code: `validateDepth` (from `@natural-textures/core`) checks the two blocks; `depthLayer(material, depth, wear, { height, id, ... })` (`packages/core/src/depth/node-layer.ts`) and `depthParams` join the layer to a `MeshPhysicalNodeMaterial`; its shader code is `packages/core/src/tsl/depth.ts` (also exported from `@natural-textures/core/tsl`). A family gives it a height node `(p, px) => vec2` (large and fine relief, each 0..1 about 0.5), colours at the point the layer returns, and uses its wear and normal; `packages/core/src/solid/node.ts` and `living/node.ts` show how.

## Relief panels

```json
"specimen": "relief",
"relief": { "motif": "geometric", "seed": 2, "depth": 0.6, "edge": "crisp", "ground": "tooled", "border": "raised", "tools": "ground" }
```

The `relief` specimen is a carved or modelled panel built as real geometry by `@natural-textures/core/relief`: a dense grid (384 points up its height, 192 on the low quality tier) raised by a height field composed on the CPU, so its levels stand out, hide one another and cast true shadows from the stage's key light (which the studio brings round to rake across a relief's face). The height field is laid down back to front from signed-distance shapes (after Inigo Quilez's articles on 2D distance functions and smooth minimum): each shape has its own level and its own modelling, domed or dished, and is laid over what is there across an edge profile, so a leaf passes over another leaf and a stem over one leaf and under the next. The panel has a thickness, a rounded front arris, sides, a back, and an outline a little irregular, like a cast or a hand-cut slab. Its vertices carry each point's level, its cavity (how far it lies below its surroundings) and whether it is ground or form, which the depth and wear layer reads: hollows darker and dustier, high points and edges rubbed by `wear.edgeWear`, tool marks on the ground or on the forms. Any stone, wood or metal preset can be shown on it; these fields only shape the panel. All of them may be left out.

| Field | Meaning |
|---|---|
| `relief.motif` | What is carved, drawn in code: `botanical` (broad veined leaves at three depths on two crossing stems, tendrils, berries and buds), `fern` (fronds and fiddleheads packed close, as an Art Deco ground), `drapery` (a curtain, a swag and two tails of heavy cloth, rolls and sharp creases, knots at the gathers), `geometric` (an Art Deco sunburst: ridged rays, stepped half-rings, a chevron frieze, stepped corner blocks) or `waves` (rows of breakers, each lip curling into a spiral with claws of foam). Default `botanical` |
| `relief.seed` | Lays the motif out another way, a whole number 0 to 999. Default 1 |
| `relief.depth` | How far the highest forms stand out, 0 (about 0.02 units, a low relief) to 1 (about 0.16). Default 0.5 |
| `relief.edge` | `crisp` (a chisel-cut step with a fine undercut groove at its foot, so the edge throws a shadow line), `bevel`, or `soft` (the roll of modelled clay). Default `crisp` |
| `relief.ground` | The ground behind the forms: `flat`, `tooled` (fine upright chisel strokes) or `smeared` (a modeller's broad thumb and tool strokes over a gently uneven slab). Default `flat` |
| `relief.border` | A frame round the panel: `none`, `raised` (a cushioned band) or `stepped` (a band with a lower step inside it). Default `raised` |
| `relief.tools` | Where the wear's `toolMarks` fall: on the `ground` only, on the `forms` only, or on `all`. Default `ground` |

The block is checked by `validateRelief` from `@natural-textures/core/relief` (the studio and the gate run it on every preset), not by the base `validatePreset`, so the base entry stays small; `createRelief` clamps whatever it is given. In code: `createRelief(block, { resolution, thickness, picture })` returns a `BufferGeometry` with `position`, `normal`, `uv` (scene units) and `relief` (level, cavity, 1, tool mask); `reliefField` and `pictureField` give the height field alone; `reliefGeometry(field)` builds a panel from any field. Building a 384-point panel takes about 30 to 60 ms in Node on a laptop.

## Marks: words and logos

```json
"mark": { "text": "VERITAS", "font": "Georgia, serif", "weight": 400, "mode": "carve", "depth": 0.5, "bevel": 1, "size": 1.2 }
```

A word, set in a font the page already has, or a designer's logo given as SVG, made into relief in the shared depth layer (Depth and wear, above), not printed on: it is marched for parallax, shadows itself toward the key light, takes dust in its hollows and is rubbed on its edges and shoulders by `wear.edgeWear`, as the surface round it is. Any type that draws the depth layer takes it: stone, wood, metal, clay and glaze, gems, timber, glass with relief, paper, leather, cloth and textiles. Drawn by `@natural-textures/core/mark` (`packages/core/src/mark/`, `tsl/mark.ts`): the mark is drawn once on a 2D canvas in the page (the word with `fillText`, after `document.fonts` has loaded the face asked for; the SVG through an `<img>`), made into a signed distance field by the exact linear-time transform of Felzenszwalb and Huttenlocher (2012), kept as a half-float texture, and its height is a profile of that distance across the edge, so edges are smooth at any size. On a solid it lies on the face toward the viewer (the object's +z: a slab's front, a sphere's near side) with its middle at the object's middle; on paper, leather and cloth it lies in the UVs with its middle at the middle of the sheet, on the faces toward +z (best on the studio's `card`, or flat; on a sphere, whose UVs' middle is at its side, it is not seen); on the flat stage it is in the middle of the whole background, across the tiles. Give `text` or `svg`, not both; everything else may be left out.

| Field | Meaning |
|---|---|
| `mark.text` | The word or letters, up to 64 characters; a line break (`\n`) starts a second line |
| `mark.svg` | A logo as the text of an SVG, at most 40 000 characters (it travels inside the preset, so a pasted embed carries it). What it paints, of any colour, is the mark. It is untrusted input and is treated so: only ever decoded as an image (from a blob URL made from its text), where its scripts do not run and nothing outside it is fetched, and never put into the page. It needs a `viewBox` or a `width` and `height` |
| `mark.font` | The CSS font family list the word is set in, from the fonts the page has (none are bundled; a web font the page declares is waited for). Default `Georgia, "Times New Roman", serif` |
| `mark.weight` | Font weight, 100 to 900. Default 600 |
| `mark.italic` | The font's italic. Default false |
| `mark.mode` | The treatment (the studio calls it so): `emboss` (pushed up from behind, a soft roll), `deboss` (pressed in by a die: a softened lip, a flat floor, the surface's own grain pressed flatter and darker in it), `carve` (a V-cut, as letters cut in stone), `cast` (raised with steep walls and a rounded shoulder, as letters cast in bronze), `foil` (a metal leaf stamped a little into the surface: bright, its own roughness, rubbed through by `wear.edgeWear`), `stitch` (the outline sewn as a line of thread: the mark's edge traced once into polylines by marching squares, cut into whole stitches by arc length and kept as a second small texture, so each stitch is a round thread with a needle hole at each end, in a slight groove; for cloth and leather) or `etch` (frosted and shallow: a skin taken off, rougher and a little paler in a fine grain, and on glass the light through it blurred; for glass, metal and stone). Default `deboss`. Any treatment draws on any material with the depth layer; the studio offers those made for the family (`MARK_FIT` in the schema) and the one a preset has |
| `mark.depth` | How deep or high, 0 to 1 (up to 0.05 units: a deep carving). Default 0.5 |
| `mark.bevel` | How wide the sloping edge is, 0 (a sharp step) to 1 (about a sixteenth of the letters' height: a carve's V then meets in the middle of each stroke). Default by mode: emboss 0.6, deboss 0.3, carve 1, cast 0.25, foil 0.15, stitch 0.35 (the thread's thickness), etch 0.1 (the frosting's soft edge) |
| `mark.size` | The mark's longer side, in units of the surface (the studio's shapes are about 2 across), 0.05 to 4. Default 1 |
| `mark.x`, `mark.y` | Where its middle lies, right and up from the middle of the face, in units, -3 to 3. Default 0 |
| `mark.foilColor` | The foil's colour, for `foil`. Default `#d4a640` |
| `mark.foilRoughness` | The foil's roughness, 0 (a mirror) to 1, for `foil`. Default 0.2 |
| `mark.stitchLength` | One stitch and its gap, in thread widths (the thread is as wide as the bevel), 2 to 12, for `stitch`; each outline holds a whole number of stitches. Default 5 |
| `mark.threadColor` | The thread's colour, for `stitch`. Default `#e8dfc8` |

The block is checked by `validateMark` from `@natural-textures/core/mark` (the studio, the gate and `material validate` run it), not by the base `validatePreset`, so the base entry stays small. In code, a page imports that entry and joins the mark to the material: `const mark = await createMark(preset.mark); mesh.material = mark ? mark.apply(createMaterial(preset)) : createMaterial(preset);` (one mark serves any number of materials; `mark.dispose()` frees its texture). The `<natural-texture>` element does this itself for a preset with a `mark`, and its `mark` attribute sets the word. A material without a mark is drawn exactly as before: the mark's shader code is joined only to a marked material. The older `structure.foil` of paper (a fixed seal in the middle of the card) is unchanged.

## Blends: one material growing over another

```json
"blend": { "layer": "moss", "amount": 0.5, "mode": "hollows", "scale": 2.5, "thickness": 0.8, "breakup": 0.5, "color": "#5a6e22" }
```

A second material creeping over the first by an amount: rust over steel, moss over stone, frost over a window, gold leaf flaking off wood, paint peeling off plaster. It is not a cross-fade of two pictures. The layer is part of the material's height field in the shared depth layer (Depth and wear, above), so it is displaced, marched for parallax, shadows itself at its edge toward the key light and is occluded in its hollows like the base's own relief. It grows from where the base's own relief puts it (its hollows, or its high points), from the top down or evenly, broken up by its own noise (and, for gold leaf and paint, broken into whole flakes with cracks between them, the cells of a Worley field), and inside it its own fine relief (granules, fuzz, crystals, wrinkles) replaces the base's. Round its edge a ring shows what it did to the base: a brown stain round rust, a damp ring round moss, red bole where gold leaf has torn away, dirt under lifted paint. Any type that draws the depth layer takes it: stone, wood, metal, clay and glaze, gems, timber, glass with relief, paper, leather, cloth, textiles, coatings and the organics; on anything else (a liquid, fur, a plain or picture material) it is left off. Drawn by `@natural-textures/core/blend` (`packages/core/src/blend/`, `tsl/blend.ts`).

It is restricted on purpose: the layer is one of a short list written once, not any second preset. Two presets' structure shaders cannot in general share one program (each family patches three.js's shader its own way, and two procedural heights a pixel would roughly halve the frame rate), so the general case is not offered.

| Field | Meaning |
|---|---|
| `blend.layer` | `rust`, `moss`, `lichen`, `frost`, `dust`, `snow`, `patina` (verdigris), `gilt` (gold leaf over red bole, flaking) or `paint` (a film peeling in flakes with a lifted, pale edge). Required; `none` is accepted and draws nothing (the studio writes it on the way to taking the blend away) |
| `blend.amount` | How far it has spread, 0 (none: the material exactly as without the block) to 1 (covering everything). Default 0.5 |
| `blend.mode` | Where it starts as the amount rises: `hollows`, `edges` (the base's high points and ridges), `top` (the object's top first, as snow and dust settle) or `even` (its own noise alone). Default by layer: rust `edges`, moss `hollows`, lichen `even`, frost `edges`, dust `top`, snow `top`, patina `hollows`, gilt `hollows` (the leaf holds in the hollows and wears off the high places), paint `hollows` |
| `blend.scale` | Patches (or flakes) per unit of surface, 0.5 to 20 (the studio's shapes are about 2 across). Default by layer: rust 3, moss 2.5, lichen 4, frost 5, dust 2, snow 1.5, patina 3, gilt 14, paint 6 |
| `blend.thickness` | How thick it stands, 0 (a stain) to 1 (0.04 units: a drift of snow). It is carried in the depth layer's relief map, which holds up to about the base's own relief depth again: over a nearly flat base a thick layer is drawn thinner than asked. Default by layer: rust 0.45, moss 0.8, lichen 0.25, frost 0.12, dust 0.1, snow 1, patina 0.15, gilt 0.2, paint 0.4 |
| `blend.breakup` | How much its own noise breaks up the spread, 0 (it follows the base's relief exactly) to 1 (it ignores it). Default 0.5 |
| `blend.color` | Its main colour (the shading varies it). Default by layer |

The block is checked by `validateBlend` from `@natural-textures/core/blend` (the studio, the gate and `material validate` run it), not by the base `validatePreset`. In code: `const m = createMaterial(preset); joinBlend(m, preset.blend);` before the material is first drawn (it returns false and changes nothing on a material without the depth layer). The `<natural-texture>` element does this itself. A material without a blend is drawn exactly as before. Cost: two octaves of value noise and one more for the layer's fine relief at each evaluation of the height (one a pixel on a solid, three on a sheet or a smooth relief), and an 8-cell Worley search for gold leaf and paint: 4 to 15% of the frame rate on the four example presets, about 25% over glass.

## Glass, crystal, wax and ice

`"structure": { "type": "glass" | "crystal" | "wax" | "ice", ... }` makes a material that carries light. The light seen through it is the stage's own gallery of soft light panels (a dark room, as glass is photographed), refracted in at the front and out at a back taken to be a sphere, split by colour by `surface.dispersion`, and coloured by `attenuationColor` over `attenuationDistance` along the path through, which is `thickness` (in object units, about the shape's width) face-on and thinner towards the edges. What the ray meets inside (cloud, veils, cracks, bubbles, specks) is drawn from solid noise in the object's own coordinates. `surface.transmission` scales how much is seen through (default 1); `color` is the colour of the cloudy or waxy body as lit. No extra render pass is drawn. A crystal on a cut stone's shape (`specimen` `gem` or `gem-step`) is drawn as a cut stone instead: the light is followed from the crown through the stone's own faces, totally reflected by the pavilion and out through the crown again (three meetings at most), split into three colours as it leaves by `dispersion` (as three and glTF take it: half the spread of index is (`ior` − 1) / 40 × `dispersion`; a diamond's 0.044 between the B and G lines is about 0.62), absorbed on the way by `attenuationColor` over `attenuationDistance` along the whole path (so deep where the path is long, paler at thin edges), and lit where it leaves by the gallery, its panels' warmth taken most of the way to grey and its dim walls taken to black (as stones are graded and photographed under daylight-balanced lamps in a dark field), and by the stage's lamps (the flashes, about a degree across, so dispersion parts their colours on the facets). The room mirrored in the crown is drawn the same way, at half strength. On a cut stone `feathers` are small ragged fractures at depth, each a mirror that flashes when it catches a panel or a lamp, and `veils` are fine wisps at depth (an emerald's jardin), not the large planes through the middle a rough crystal has. `thickness` is not used there. A clear wax on the `card` is drawn as a cast sheet: what is behind it seen straight through and blurred by its frosted faces (only the gallery's panels show, as soft light; its dim walls stand for the dark backdrop), a lamp behind it a soft bright patch, and its polished edges glow with the light it carries. Values run 0 to 1 unless noted; `scale` (features per unit, 0.2 to 20, default 2) sizes the bubbles, noise and waviness in each.

```json
"structure": { "type": "glass", "scale": 2.5, "waviness": 0.35, "bubbles": 0.3 }
```

| Type | Field | Meaning |
|---|---|---|
| glass | `frost` | A frosted or tumbled finish: the light through it and off it blurred, a little milky |
| glass | `bubbles` | Seeds: small bubbles drawn out in streaks |
| glass | `waviness` | The gentle unevenness of a hand-blown surface |
| crystal | `facets`, `facetSize` | How strongly a smooth shape is cut into flat faces, and how many (1 to 12, default 4) |
| crystal | `veils` | Faint cloudy planes inside |
| crystal | `inclusions` | Small dark specks inside |
| crystal | `film` | A thin-film rainbow on the faces |
| crystal | `tip`, `tipColor` | How much the colour deepens towards the tips (away from the shape's origin), and to what |
| crystal | `feathers` | Healed fractures inside that flash as the crystal turns |
| crystal | `silk`, `zoning` | On a cut stone only: a silk of fine rutile needles in three directions across the stone, and bands of deeper and paler colour seen through it |
| wax | `glow`, `glowColor` | Light carried through thin parts and edges, seen from behind and round the rim turned to a light (the pointer's spotlight moves it); its colour, by default `color` |
| wax | `wrap` | How far diffuse light wraps past the shadow line (default 0.5) |
| wax | `bloom` | A soft haze on the surface |
| wax | `clarity` | How much one sees into it: 0 opaque wax (default), 1 clear resin |
| wax | `inclusions` | Small dark specks inside (resin) |
| ice | `cloud` | Whiteness towards the middle (default 0.5) |
| ice | `bubbles` | Trapped bubbles in streaks (default 0.4) |
| ice | `cracks` | Bright internal cracks (default 0.3) |
| ice | `frost` | Frosted patches on the surface, wet between them |
| glass | `flutes`, `fluteSize` | Half-round reeds pressed into the face, running up it, `fluteSize` per unit (2 to 80, default 16): each a little lens that squeezes and repeats the view behind |
| glass | `cracks`, `crackSize` | A network of cracks through the glass, `crackSize` shards per unit (0.5 to 40, default 4): each crack a plane that mirrors the room and flashes when a light stands at its angle, each shard a little askew |
| glass | `stain`, `stainSize`, `stainColors`, `cameColor` | Stained glass: pieces of coloured glass (`stainSize` per unit, 0.5 to 20, default 2.5; one to four `stainColors`) in raised lead cames (`cameColor`, default `#4a4a4c`) |
| glass | `dichroic`, `dichroicThickness` | A coat of thin layers that reflects one colour and passes the rest, both shifting toward blue at a slant; its thickness 0 to 1 sets the colour (default 0.5) |
| glass | `droplets`, `dropletSize`, `runs` | Condensation: drops standing on the pane, each a low spherical cap that bends the view behind like a lens, among a mist of fine drops that scatters light; `dropletSize` large drops per unit (1 to 60, default 8); `runs` how many have run down, sweeping a clear trail and stopping as a drop at its foot (default 0.3) |
| glass | `rime`, `rimeSize` | Fern frost: dendrites of ice branching at sixty degrees from scattered seeds, finer branches off the branches, white and raised; `rimeSize` seeds per unit (0.3 to 10, default 1.5) |
| glass | `soap`, `soapThickness` | A soap film (with `ior` 1, `transmission` 1): interference colours of a single film, thin and black at the top where it has drained, thicker below, stirred into slow swirls (stopped under reduced motion and off screen); `soapThickness` 0 to 1 is about 150 to 1050 nm at the bottom (default 0.5) |

Glass with any of the seven above, or with `frost` and a `depth` block, also takes the depth and wear blocks (`packages/core/src/tsl/glass.ts`): flutes, cames, cracks and etching are real relief, displaced, marched and self-shadowed, and their slope bends what is seen through. Their fields are checked by the lucent entry.

In code, `validateLucent` checks a structure and `lucentParams` lays it out for the shader (both, with `LUCENTS`, from `@natural-textures/core/lucent`, which also registers the four and their checks with `createMaterial`); the shader code is documented in `packages/core/src/tsl/lucent.ts`. A light-carrying material marks itself with `userData.lucent` (through the registry's `carryLight`), which the stage reads to give it the gallery to refract and to lighten its floor shadow.

## Gems and shell

`"structure": { "type": "gem", "kind": "nacre" | "opal" | "labradorite" | "chatoyant" | "malachite" | "pearl" | "agate", ... }` is a gem or shell whose colour moves with the light, in the `gem` engine entry (`@natural-textures/core/gem`, `packages/core/src/tsl/gem.ts`), drawn in the object's own coordinates as the stones are, with relief and wear from the shared depth layer. What changes with the light is a lobe added to each of the stage's lights in its own lighting, so it moves when the pointer's light or the object moves: nacre and pearl a stack of thin layers tilted a little from the face (iridescent bands; a pearl's soft orient), opal Bragg reflection from domains of ordered silica spheres (patches of one spectral colour each), labradorite thin lamellae at one angle per crystal (a blue, green or gold flash, striped by twinning), tiger's eye and malachite fibres (a band of light across them, swapping between neighbouring stripes, or running round malachite's rings). `agate` has no flash: fortification bands of chalcedony following the outline of the cavity they filled (each cavity a warped cell, `domains` per unit), milky lines between some bands, a hollow lined with quartz crystals in the middle and the rind (`inclusionColor`) where cavities meet; set `play` to 0. `surface.color` is the body colour, `surface.roughness` the polished face's. Values run 0 to 1 unless noted.

```json
"structure": { "type": "gem", "kind": "opal", "play": 1, "sharpness": 0.6, "film": 0.5, "spread": 0.9, "domains": 3.5 }
```

| Field | Meaning |
|---|---|
| `kind` | How it makes its colour (above). Default `nacre` |
| `scale` | Bands and stripes per unit, 0.2 to 20 (default 2) |
| `play` | Strength of the light-dependent colour (default 0.7) |
| `sharpness` | 0 a broad soft glow, 1 a sharp flash only at the right angle (default 0.5) |
| `film`, `spread` | The layers' thickness or opal's sphere spacing, 0 thin (blue) to 1 thick (red, then paler), and how widely it varies (defaults 0.5) |
| `tilt` | How far layers, domains or fibres lean from the face: the flashes spread wider (default 0.5) |
| `bands`, `bandColor`, `warp` | Growth bands, malachite's rings, tiger's eye's stripes, labradorite's twin stripes (a pearl's rim overtone), their other colour (default a darker body) and how far they wander |
| `domains` | Opal's patches, labradorite's crystals, malachite's clusters, agate's cavities per unit, 0.5 to 60 (default 6) |
| `translucency` | Light carried into the body, past the shadow line and through thin parts (default 0.2) |
| `polish` | 0 a natural face with growth ridges and lumps, 1 cut and polished (default 0.8) |
| `inclusions`, `inclusionColor` | Dark needles and flecks of matrix |

In code, `validateGem` and `gemParams` come from `@natural-textures/core/gem`, which registers the type (and its checks) with `createMaterial`; `GEM_HEIGHT` and `GEM_COLOUR` are the shader code.

## Textiles: corduroy, felt, lace, tulle, sequins, embroidery, quilted, terry

`"structure": { "type": "textile", "kind": "corduroy" | "felt" | "lace" | "tulle" | "sequins" | "embroidery" | "quilted" | "terry", ... }` is cloth that is not a plain interlacing of two yarns, in the `textile` engine entry (`@natural-textures/core/textile`, `packages/core/src/tsl/textile.ts`). It is read in the cloth's UVs as a weave is, so with `"behaviour": { "type": "cloth" }` it hangs on the same simulated drape (a page showing it so imports `/fabric` too), and its relief, self-shadow and wear come from the shared depth layer: corduroy's wales of cut pile (dark looked into, bright at a slant, crushed pale along the crests), felt's fibres matted every way, tulle's hexagonal net and lace's flowers of cloth stitch outlined in a raised cord on it (the holes cut through, light through them), sequins sewn in overlapping rows each tilted its own way, satin-stitch embroidery with French knots, fishbone leaves and stem stitch on a linen ground, a quilt's diamonds puffed into pillows (the large relief, moved into the drape's mesh), terry's loops. `surface.color` is the cloth's colour. Values run 0 to 1 unless noted.

```json
"structure": { "type": "textile", "kind": "corduroy", "scale": 30, "pile": 0.7, "relief": 0.4, "wear": 0.35, "sag": 0.4 }
```

| Field | Meaning |
|---|---|
| `kind` | Which cloth (above). Required |
| `scale` | Wales, fibre streaks, net meshes, sequins, embroidered repeats, quilted diamonds or loops per unit, 0.5 to 400 (defaults 24, 40, 70, 90, 28, 2.5, 4, 80) |
| `groundColor` | What shows beneath or between: corduroy's grooves, the sequins' backing, the embroidery's linen, felt's flecks (default the colour darkened) |
| `threadColor` | Quilting stitches, embroidered stems, the thread through each sequin (default the colour lightened) |
| `colors` | One to four colours: the sequins' metals; the embroidery's petals, knots and leaves (default the surface colour) |
| `pile` | A pile or loose fibre standing up (default 0.8 corduroy, 0.3 others) |
| `fuzz` | Loose fibres softening it and glowing at the outline (default 0.3) |
| `relief` | How far it stands up (default 0.6) |
| `variation` | Colour wander between wales, discs, fibres (default 0.3) |
| `lustre` | Shine along the fibres or floss; the sequins' polish (default 0.3) |
| `motif` | Lace: how large the flowers; embroidery: how much the repeats vary (default 0.5) |
| `openness` | The net's threads against its meshes (0 thick, 1 gossamer); corduroy's grooves (default 0.5) |
| `wear` | Corduroy's pile crushed pale along the crests (default 0) |
| `translucency` | A fold lit from behind glows (default 0) |
| `sag` | How softly it hangs, as a weave's (default 0.5) |

In code, `validateTextile` and `textileParams` come from `@natural-textures/core/textile`, which registers the type (and its checks) with `createMaterial`; `TEXTILE` is the shader code. Satin, burlap and tweed are weaves (`pattern` satin, plain with `openness`, twill with `fleckColor`).

## Timber and plant: charred wood, burl, pine, plywood, cork, bark, bamboo, cane

`"structure": { "type": "timber", "kind": "char" | "burl" | "pine" | "plywood" | "cork" | "bark" | "bamboo" | "rattan", ... }` is a wood or plant surface with more to it than growth rings, in the `timber` engine entry (`@natural-textures/core/timber`, `packages/core/src/tsl/timber.ts`), drawn in the object's own coordinates as the solids are, with deep relief and wear from the shared depth layer: charred wood split into an alligator skin of blocks with ash in the cracks (yakisugi), burl's eyes with the grain swirled round them, knotty pine with the rings bent round its knots and amber resin, the plies of a plywood edge with the grain crossed and dark glue lines, cork board's granules and lenticels, bark's plates and deep furrows with lichen, bamboo culms with their node rings, flat cane woven over and under. The ring kinds (char, burl, pine, plywood) also take the wood's fields (`ringsPerUnit`, `earlyColor`, `lateColor`, `warp`, `figure`, `pores`, `rays`, `anisotropy`, `finish`: see Wood). `surface.color` is the body colour (the char's black, the cork's tan). Use family `wood` or `plant`.

```json
"structure": { "type": "timber", "kind": "char", "scale": 7, "cracks": 0.75, "ash": 0.35, "ringsPerUnit": 14, "earlyColor": "#8a6a48", "lateColor": "#5a4030" }
```

| Field | Meaning |
|---|---|
| `kind` | Which surface (above). Required |
| `scale` | Char blocks, burl eyes, knots, plies, cork granules, bark plates, culms or cane strips per unit, 0.5 to 60 (defaults 7, 9, 2.5, 14, 9, 5, 7, 7) |
| `cracks` | Char's cracks, bark's furrows, cork's lenticels, plywood's core voids, the gaps in woven cane (default 0.5) |
| `ash` | Ash in the char's cracks, lichen on bark, spots on bamboo, pale crumbs in cork (default 0.3) |
| `resin` | Pine's resin round knots and in streaks; char brushed back to brown wood on its ridges (default 0.3) |
| `variation` | Colour wander block to block, plate to plate, culm to culm, ply to ply (default 0.3) |
| `accentColor`, `deepColor` | The ash, eyes, resin, lichen, spots or nodes; inside the cracks, furrows, lenticels, knots, glue lines and gaps (defaults by kind) |

In code, `validateTimber` and `timberParams` come from `@natural-textures/core/timber`, which registers the type (and its checks) with `createMaterial`; `TIMBER_HEIGHT` and `TIMBER_COLOUR` are the shader code.

## Leaf, petal, fruit and scales

`"structure": { "type": "leaf" | "petal" | "fruit" | "scales", ... }` makes a living surface, drawn per pixel with no picture files and no extra render pass. Leaves and petals are read in their own UVs (across the blade, and from its base to its tip) and are meant for the studio's `leaf` and `flower` specimens, which are built so; their stalk or middle is coloured apart. They are thin sheets: a light behind them shows through, coloured by `glowColor` and blocked by the veins (after Habel, Kusternig & Wimmer 2007). Fruit is drawn from the object's own position, best on the `fruit` or `sphere` specimen; light scatters a little past its shadow line in `glowColor`. Scales are laid in the UVs (u head to tail), best on the `fish` specimen, and also on the `sphere`, `slab`, `knot` and `relief`: a height field of real overlapping plates, each rising from a buried root to a free edge that steps down onto the scale behind it, drawn by the shared depth layer (below) so a dense specimen has a stepped outline, the free edges shadow the scales beneath toward the key light, and the overlaps darken. They take the `depth` block (its `amount` sizes the relief in proportion to the scales) and the `wear` block's scratches, pits and uneven finish. `surface.color` is the main colour (a leaf's blade, a petal's base, the fruit's ground colour, a fish's belly). Values run 0 to 1 unless noted; `scale` (0.2 to 20, default 1) sizes the veins, pores or scales.

```json
"structure": { "type": "leaf", "veins": 0.7, "translucency": 0.8, "veinColor": "#7aa848", "autumn": 0 }
```

| Type | Field | Meaning |
|---|---|---|
| leaf | `veins`, `veinColor` | How strongly the secondary veins and the fine network between them show (the midrib always does; default 0.6), and their paler colour (default `color`) |
| leaf | `edgeColor` | The blade's colour towards its margin and tip (default `color`) |
| leaf | `translucency`, `glowColor` | Light through the blade from a light behind (default 0.7), and its colour (default `#b4d23c`) |
| leaf | `autumn`, `autumnColor` | Patchy red, orange and brown spreading in from the margins (default 0), and the red (default `#c8401a`) |
| petal | `veins` | Fine parallel veins fanning from the base (default 0.4) |
| petal | `edgeColor` | The colour at the outer edge; `color` is the base's (default `color`) |
| petal | `streaks`, `picotee`, `streakColor` | Broken streaks out from the throat, a sharp band round the edge, and their colour (default `edgeColor`) |
| petal | `velvet` | Soft face-on, bright at grazing angles, as conical cells make a rose (default 0.5) |
| petal | `translucency`, `glowColor` | As for a leaf (defaults 0.6 and `color`) |
| petal | `centreColor` | The middle of the studio's flower (default `#d8a838`) |
| fruit | `kind` | Required: `citrus` (pitted, waxy peel), `apple` (streaked blush, lenticels) or `plum` (dusty bloom) |
| fruit | `pores`, `speckColor` | Oil-gland pits (citrus) or lenticel specks (apple, plum) (default 0.5), and the specks' colour (default `#e8d89a`) |
| fruit | `blush`, `blushColor` | Apple: red streaked over one side (default 0, colour `#a01818`); plum: `blushColor` is its redder patches |
| fruit | `bloom`, `bloomColor` | Plum, grape: a pale wax bloom, paler towards grazing, rubbed off in patches (default 0, colour `#9aa0b8`) |
| fruit | `translucency`, `glowColor` | Warmth just past the shadow line (default 0.3, colour `color`) |
| scales | `shape` | `cycloid` (round fish scales, default), `ctenoid` (comb-toothed edge), `ganoid` (thick diamond plates), `keeled` (reptile, a ridge down the middle), `shell` (fan-ribbed) or `pointed` |
| scales | `angle` | Which way the free edges point, in degrees: 0 along u, -90 down a sphere or slab (-180 to 180, default 0) |
| scales | `irregularity`, `flow` | Each scale's own size, turn, place and lift (default 0.4); rows bending and shearing over the body (default 0.3) |
| scales | `dome`, `keel` | Rounded across (default 0.5); a central ridge (default 0, 0.8 when keeled) |
| scales | `ridges`, `rings`, `crenulation` | Radial grooves from the focus or a shell's ribs (default 0.4); growth rings (default 0.3); notches or comb teeth along the free edge (default 0.4) |
| scales | `margin`, `grain` | A thin pale translucent band along each free edge (default 0.4); a rough pitted keratin grain (default 0) |
| scales | `edge` | How dark the hollow is under each free edge (default 0.5) |
| scales | `film` | Thin-film colour shifting with the view, a little different on each scale (default 0.6) |
| scales | `silver` | The mirror of guanine in the skin: 1 a herring, low a pearly koi, 0 a reptile (default 0.7) |
| scales | `wetness`, `slime` | A clear wet coat with its own smoother surface, pooled in the overlaps (0 dry, default 0); glossy streaks of slime (default 0) |
| scales | `backColor` | The colour along the back, darkening up the body; `color` is the belly's (default `color`) |
| scales | `speckles`, `speckleColor` | Dark pigment dots toward each scale's root (default 0, `#2f3a1c`) |
| scales | `patches`, `patchColor`, `patchScale`, `bands` | Patches of whole scales in another colour, as on a koi (default 0, `#e05a14`), their size (0.2 to 5, default 1), laid as bands round the body instead (default 0) |
| scales | `tipWear`, `tipColor`, `tipBand` | Rims and free edges worn or coloured (default 0, `#d8562a`), kept to a band across the body (default 0) |
| scales | `grime`, `grimeColor` | Dirt and algae in the overlaps (default 0, `#3b4128`) |
| scales | `spots`, `bars`, `markColor` | Marks laid over the scales on the back, smooth across them: dark spots, some drawn into an X (a salmon's), and wavy bars that fork and join (a mackerel's) (default 0, 0, `#14181c`) |
| scales | `damage` | A few scales missing, lifted, chipped or regrown smaller (default 0) |
| scales | `taper`, `belly` | Scales growing smaller along the body toward +u, toward -u when negative (-1 to 1, default 0); broadening into wide plates once round the body along v, widest at the UVs' least v (default 0) |
| scales | `stretch`, `scars` | Patches of stretched skin showing between the scales (default 0); healed scars across the scales, smooth and pale, and on keeled scales dull patches about to be shed (default 0) |
| scales | `plates` | Large armoured plates standing among the scales, keeled and bevelled, their rims chipped: in uneven rows each shifted its own way, of every size from a third to well over a cell, each plate's own shape and turn, the larger reaching back over the row behind, the one nearer the head on top; how many of the rows' cells hold one (default 0) |
| scales | `tilt` | Each scale seated at its own slight tilt in its pocket, so each catches the light differently (default 0) |
| scales | `grade` | Scales growing smaller across the body toward +v, toward -v when negative, as toward a fish's belly; with `taper`, along and across at once, the rows turning a little as they go (-1 to 1, default 0) |
| scales | `dislocations` | Rows that split and merge here and there: pairs of dislocations in the lattice, two rows running in between the others and ending (default 0) |
| scales | `mottle` | Each scale its own tone and hue, lighter and darker in slow patches; scales regrown after damage plain, pale and without silver (default 0) |

In code, `validateOrganic` checks a structure and `organicParams` lays it out for the shader (both, with `ORGANICS` and `FRUITS`, from `@natural-textures/core/organic`, which also registers the four and their checks with `createMaterial`); the shader code is documented in `packages/core/src/tsl/organic.ts`.

## Liquids: honey, mercury and molten metal

`"structure": { "type": "honey" | "mercury" | "molten", ... }` with `"behaviour": { "type": "viscous" }` makes a liquid, shown in the studio as a shallow round pool in a dark dish (the `pool` specimen, used for every viscous preset and seen from about 40° above). Its surface is a height field (`HeightField` in `packages/core/src/liquid/waves.ts`): moving the pointer over it pushes it down along the path and drags a wake, faster for a faster pointer; pressing holds a deeper dent. In a still stage it shows the same scripted stir every time. No extra render pass is drawn.

```json
"structure": { "type": "honey", "bubbles": 0.35 },
"behaviour": { "type": "viscous", "viscosity": 0.92, "waveSpeed": 0.15, "surfaceTension": 0.15 }
```

| Where | Field | Meaning |
|---|---|---|
| behaviour | `viscosity` | 0 runny (ripples last long), 1 thick (a dent creeps back slowly and the pointer leaves a trench). Default 0.2 |
| behaviour | `waveSpeed` | How fast ripples run across the pool. Default 0.6 |
| behaviour | `surfaceTension` | Rounds off the shortest ripples, and how much the surface bulges up from its rim (mercury's rounded edge). Default 0.3 |
| honey | `bubbles`, `scale` | Tiny bubbles drifting in it (default 0.3), and how many per unit (0.2 to 20, default 6) |
| mercury | `skin`, `scale` | A faint dull skin in patches (default 0), and its patches' size (default 2) |
| molten | `temperature` | The open melt's temperature in kelvin, 900 to 2500 (default 1500): its glow is Planck's law at that heat, deep red, orange, then yellow. Stirring raises it where stirred |
| molten | `crust`, `scale` | How much of the still surface is crusted over in dark plates with glowing cracks (default 0.5), and plates per unit (default 3). Stirring melts the crust away |
| molten | `glow` | How much it lights its dish's lip (default 0.5) |

Honey's colour is light absorbed on its way down to the dish and back (Beer–Lambert): `surface.attenuationColor` over `attenuationDistance` (in pool radii; the pool is 0.3 deep in the middle), so it is paler at the thin rim; `surface.color` is its body as lit, `ior` bends the dish and light panels seen through it. Mercury is `surface` alone: `metalness` 1, low `roughness`. Molten metal's `surface.color`, `metalness` and `roughness` are the open melt's; `emissiveIntensity` scales its glow.

In code, `validateLiquid` (with `LIQUIDS`) checks a liquid and `liquidParams`, `liquidMotion` and `planck` lay it out (all from `@natural-textures/core/liquid`, which also registers the three and their checks with `createMaterial`); `validateViscous` (from `@natural-textures/core`) checks the viscous behaviour; `createLiquid` (from the same entry, see `packages/core/src/liquid/liquid.ts`) makes the pool from a behaviour and a material; the shader code is documented in `packages/core/src/tsl/liquid.ts`.

### Water, milk, oil, chocolate, ink and lava

`"structure": { "type": "fluid", "kind": "water" | "milk" | "oil" | "chocolate" | "ink" | "lava", ... }`, also with `"behaviour": { "type": "viscous" }`, is a liquid in the same pool, drawn by the liquid entry (`packages/core/src/liquid/fluid.ts`, `tsl/fluid.ts`). Small waves run over it on their own (four to six sines of differing direction and wavelength, travelling at the speed deep-water waves of their length do), on top of the stirred surface. Water and ink are seen through to a pale basin floor down the refracted view, with Beer–Lambert colour (`surface.attenuationColor` over `attenuationDistance`) both ways and caustics, the light the waves gather onto the floor (the inverse of the refracted beam's spread, from the waves' curvature). Ink is marched through in four steps: plumes that widen as they sink and curl into tendrils. Oil is a thin film on dark water, its interference colours (shared with glass and gems, `tsl/film.ts`) in the room's light and as a lobe per lamp. Milk is an opaque scattering body, bluish where the rim is thin; chocolate an opaque body with a tempered gloss and soft folds; lava a crust of plates wrinkled into ropes, its cracks glowing by Planck's law. The clock (ripples, caustics, plumes, swirls, the crust's drift) is the pool's: still under reduced motion and when the stage is not drawing. Values run 0 to 1 unless noted.

```json
"structure": { "type": "fluid", "kind": "ink", "scale": 3, "ripples": 0.3, "plume": 0.55, "inkColor": "#1a2a6e" },
"behaviour": { "type": "viscous", "viscosity": 0.05, "waveSpeed": 0.7, "surfaceTension": 0.4 }
```

| Field | Meaning |
|---|---|
| `kind` | Required: which liquid (above) |
| `scale` | Features per unit, 0.2 to 20 (default 4): the waves' size, the oil's swirls, chocolate's folds, lava's plates |
| `ripples` | The waves running on their own (default 0.5; lava and chocolate 0) |
| `floorColor` | Water, ink: the basin's floor (default a pale stone); oil: the water under it |
| `inkColor`, `plume` | Ink: its colour (default `#141a3a`) and how far the plumes have spread (default 0.5) |
| `film`, `slick` | Oil: how thick the film is, 0 thin to 1 thick and washed out (default 0.5), and how much of the water it covers (default 0.7) |
| `temperature` | Lava: the melt's temperature in kelvin, 900 to 2500 (default 1350) |
| `crust` | Lava: how much is crusted over (default 0.7); chocolate: how deep its folds (default 0.4) |

In code, `validateFluid`, `fluidParams` and `FLUID_KINDS` come from `@natural-textures/core/liquid`, which registers the type (and its checks) with `createMaterial`; `FLUID` is the shader code.

## Paint, weather and made surfaces

`"structure": { "type": "coating", "kind": "impasto" | "lacquer" | "enamel" | "snow" | "mud" | "peel" | "rust" | "limewash" | "softtouch" | "rubber" | "carbon" | "neoprene", ... }` is a coat laid on something, what weather leaves, or a moulded or laminated synthetic, in the `coating` engine entry (`@natural-textures/core/coating`, `packages/core/src/tsl/coating.ts`), drawn in the object's own coordinates with its relief and wear from the shared depth layer. The kinds whose marks run one way (strokes, tows, wales) lay them out on the face toward the viewer, best on the `slab`. `surface.color` is the body colour (the paint, the lacquer, the snow, the mud, the rust, the rubber), `surface.roughness` its own. Use family `paint`, `weather`, `synthetic`, or `metal` for rust. Values run 0 to 1 unless noted.

```json
"structure": { "type": "coating", "kind": "impasto", "scale": 2.2, "direction": 0.15, "knife": 0.3, "colors": ["#e9e1c8", "#2d5a8c"] }
```

| Kind | Fields | What it is |
|---|---|---|
| all | `scale`, `variation`, `colors` | Features per unit (0.2 to 200, by kind); how much neighbours differ; one or two more colours, by kind (the field list in the studio names each) |
| `impasto` | `direction`, `knife` | Oil paint in two layers of strokes: brush strokes thin where they start, piled where the brush lifted, ridged by the bristles; a share of palette-knife plateaux with squeezed lips; each stroke its own mixture of the three paints, streaked |
| `lacquer` | `marks`, `flakes`, `flakeDepth`, `sparkle` | Coats levelled and polished to a mirror (three's clear coat), fine polishing marks in patches; gold flakes deep in the coat that shift under the face and glint per light; edges rubbed through to the undercoat by `wear.edgeWear` |
| `enamel` | `ground`, `ripple` | Glass fused on metal: opaque (specks, pinholes) or clear over an engine-turned ground that is deeper in colour in its grooves and glints under the enamel per light; thin and dark at sharp edges; `wear.chips` go down to the steel |
| `snow` | `drift`, `ripples`, `sparkle` | Rounded drifts, wind ripples, grains bonded at two sizes; blue in the hollows; grains that glint per light; light wrapped past the shadow line |
| `mud` | `cracks`, `wetness`, `curl` | A drying layer split into plates that curl up at their rims, finer cracks within; the cracks and hollows wet, dark and glossy |
| `peel` | `peeled`, `curl` | Paint giving way flake by flake along its crack network, the edges lifting, weathered wood below |
| `rust` | `bloom`, `pits` | Blooms of flaky, raised scale round pits in bare steel, dark at their hearts, an orange stain spreading past them; the steel metallic |
| `limewash` | `strokes`, `showThrough` | Chalky crossing brush strokes on rough plaster, drying in clouds, the wall showing where thin |
| `softtouch` | | A fine spark-eroded mould texture under a soft broad highlight and sheen |
| `rubber` | `studs`, `bloom` | Raised coin studs over a moulded grain; a whitish wax bloom in patches |
| `carbon` | `lustre` | A 2/2 twill of tows under a clear coat, each tow's highlight drawn out along it (three's anisotropy, turned per pixel) |
| `neoprene` | `foam` | Rows of knit stitches over the foam's soft swells, with a sheen |

In code, `validateCoating`, `coatingParams` and `COATING_KINDS` come from `@natural-textures/core/coating`, which registers the type (and its checks) with `createMaterial`; `COATING_HEIGHT` and `COATING_COLOUR` are the shader code.

## Natural organics

`"structure": { "type": "nature", "kind": "feather" | "moss" | "beetle" | "lichen" | "coral" | "seashell" | "wing" | "horn" | "bone" | "eggshell" | "citrus" | "peacock", ... }` is a living or once-living surface, in the `nature` engine entry (`@natural-textures/core/nature`, `packages/core/src/tsl/nature.ts`), drawn in the object's own coordinates with its relief and wear from the shared depth layer. Use family `organic`. `surface.color` is the main colour (the vane, the moss, the wing case's pigment, the lichen, the coral, the shell, the wing's pigment, the horn, the bone, the egg, the flesh), `surface.roughness` its own. Feathers are laid out round the upright axis and suit the `sphere`; the wing's veins radiate from below left and suit the `card`; the seashell's ribs radiate from a point up and toward the viewer, and the citrus's cut face lies across x and y, both best on the `sphere`. Values run 0 to 1 unless noted.

```json
"structure": { "type": "nature", "kind": "beetle", "scale": 9, "iridescence": 1, "hue": 0.42, "pores": 0.5 }
```

| Kind | Fields | What it is |
|---|---|---|
| all | `scale`, `variation`, `colors`, `translucency` | Features per unit (0.2 to 200, by kind); how much neighbours differ in size, tone and place; one or two more colours, by kind (the field list in the studio names each); light wrapped past the shadow line |
| `feather` | `direction`, `ragged`, `bars`, `iridescence`, `hue` | Contour feathers lying over one another like shingles, each a vane with a pale rachis and fine barbs, the highlight drawn out across them; vanes split between barbs at their edges; iridescent barbules toward the tips, their colour a lobe per light. `"depth": { "mode": "displace" }` keeps the overlaps clean ; `bars` lays dark bars across each feather with a fine vermiculation between, in the tips' colour, as on an owl (default 0) |
| `moss` | `damp`, `dry` | A cushion of small leafy shoots at two sizes in broad swells; dark, glossy damp hollows; patches of shoots dried brown at the tips |
| `beetle` | `pores`, `iridescence`, `hue` | Two wing cases meeting in a suture, rows of punctures beside it; colour from a multilayer, green face-on, gold where thicker, blue toward the rim, with a coloured lobe per light |
| `lichen` | `cover`, `cups` | Colonies of two sizes on stone, lobed raised rims, old middles cracked into areoles, fruiting cups on some areoles, the stone between |
| `coral` | `meander`, `pores` | Brain coral's meandering walls with septa across the valleys (`meander` 1), or separate polyp cups (0); porous all over |
| `seashell` | `ribs`, `bands`, `iridescence`, `hue` | Ribs radiating from the umbo, growth lines and checks round it, colour bands along them; nacre where `wear.edgeWear` rubs the outer layer away |
| `wing` | `direction`, `loss`, `iridescence`, `hue` | Rows of overlapping scales with scalloped tips and ridges, a structural blue that darkens off-angle, dark veins radiating from the base; patches of scales lost to the grey membrane |
| `horn` | `direction`, `bands`, `ribs` | Polished keratin under a clear coat: dark and pale streaks along the grain seen at two depths (the deeper along the refracted view), faint growth rings across |
| `bone` | `broken`, `pores` | Ivory cortex with pin pores and canals along y; broken open to a spongy lattice of plates and rods, stained deep inside |
| `eggshell` | `pores`, `speckles` | A chalky cuticle with fine pores; blotches and dots, some sharp, some blurred under the surface |
| `citrus` | `segments` (5 to 16), `damp` | A cut face: segments of uneven width, thin membranes, juice sacs drawn out along the radius, glistening and translucent; pith core and ring, zest with oil glands |
| `peacock` | `direction`, `ragged`, `iridescence` | A peacock's train: eye feathers in staggered rows, the ones ahead over those behind, each eye a navy heart in rings of blue, bronze, gold and green, all structural colour (a lobe per light) over a dark pigment; loose barbs between; laid out round the upright axis, for the `sphere` |

In code, `validateNature`, `natureParams` and `NATURE_KINDS` come from `@natural-textures/core/nature`, which registers the type (and its checks) with `createMaterial`; `NATURE_HEIGHT` and `NATURE_COLOUR` are the shader code.

## Living surfaces: hides, hard parts, fruit and leaves

Four engine entries draw living surfaces kind by kind with real relief from the shared depth layer, on one shared harness (`packages/core/src/living/node.ts`): `hide` (`@natural-textures/core/hide`, `tsl/hide.ts`), `shell` (`/shell`, `tsl/shell.ts`), `orchard` (`/orchard`, `tsl/orchard.ts`) and `foliage` (`/foliage`, `tsl/foliage.ts`). Each is `"structure": { "type": <entry>, "kind": ..., ... }`. Every kind reads `scale` (features per unit, by kind), `variation` (how much neighbours differ, default 0.5), `colors` (up to three more colours, by kind: the studio's field list names each) and `translucency` (light wrapped past the shadow line); the kinds that lie one way read `direction` (a share of a full turn from the right). The rest are 0 to 1 and read only by the kinds named. Most are drawn in the object's own coordinates; those marked (UVs) in the mesh's UVs, and those marked (cut) cut their own outline from the mesh, in their shadow too. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "hide", "kind": "wrinkle", "scale": 10, "creases": 0.8, "folds": 0.7, "mud": 0.45, "colors": ["#36322e", "#a08868"] }
```

| Type | Kind | Fields | What it is |
|---|---|---|---|
| hide | `wrinkle` | `creases`, `folds`, `mud`, `tubercles`, `direction` | Thick hide: a net of deep wrinkles in two generations running mostly along `direction`, fine cross-wrinkles inside each island, broad folds across, dried mud in the channels, sparse bristles; `tubercles` pack coarse rounded pebbles between the folds and make the net shallow and few (a rhino's). For the `slab` |
| hide | `denticle` | `ridges`, `scars`, `countershade`, `direction` | Shark skin: tiny ribbed denticles in staggered overlapping rows pointing along `direction` (default 0, head to tail on the `fish`), pale belly below, healed scars |
| hide | `octopus` | `papillae`, `chromatophores`, `spots`, `wrinkles` | Wet skin on a pale ground: papillae of every size, a dense speckle of brown-black and red chromatophores opened wider in patches into a mottle, pale leucophore spots, fine wrinkles |
| hide | `starfish` | `spines`, `net`, `papulae` | A net of ossicles under the skin, blunt pale-tipped spines at its nodes, soft papulae in the meshes |
| hide | `urchin` | `bosses`, `pores`, `sutures` | A sea urchin's test round the upright axis: ten bands, columns of large tubercles in sunken areoles, narrow bands of paired pores, the plates' sutures. For the `sphere` |
| hide | `sponge` | `pores`, `oscula`, `fibres` | Open pores of two sizes, a few large oscula, fuzzy fibres between |
| shell | `tortoise` | `mottle`, `seams`, `growth` | Clear amber with dark blotches seen at two depths, scute seams and growth lines, under a clear polish |
| shell | `dense` | `grain`, `pores`, `crazing`, `yellowing`, `direction` | A dense bone-like material: fine lamellae laid one way, pores along them, the polish crazed, yellowed with age |
| shell | `antler` (UVs) | `gutters`, `pearls`, `worn`, `direction` | Long gutters along the beam (u), raised pearls between in patches, rubbed smooth and pale in places. For the `knot` |
| shell | `spiral` | `bands`, `growth`, `sutures`, `flecks` | A snail's coil seen from its apex: a logarithmic spiral, the whorls widening each turn and meeting at a darker suture, dark bands following the coil, growth lines and pale checks across, flecks; the apex worn |
| shell | `crab` | `granules`, `grooves`, `tips` | Granules and clustered tubercles with pale tips, grooves between the regions |
| shell | `quill` | `bands`, `direction` | Banded tapering quills lying side by side and over each other along `direction`, the highlight drawn out along each |
| orchard | `achene` | `pits`, `calyx` | Achenes in dimples on two families of spirals, glossy flesh swelling between, paler toward the calyx of narrow green sepals (a strawberry) |
| orchard | `rind` | `stripes`, `spot`, `netting` | Ragged dark stripes from stalk to base (`scale` is how many), the pale ground spot, a faint netting (a watermelon) |
| orchard | `fruitlet` | `bracts`, `ripeness` | Fruitlets in 8 and 13 spirals, each with a pointed bract and a scar; gold from the base up (a pineapple) |
| orchard | `fuzz` | `hair`, `blush`, `suture`, `spots`, `fuzzColor` | Short hairs in tufts under a sheen lobe of `fuzzColor`; a blush on the sunny side and a suture (a peach) or coarse matted hair (a kiwi) |
| orchard | `banana` (UVs) | `spots`, `bruises`, `ridge`, `fibres` | Long faces meeting at ridges along v, fine fibres, greener ends, sugar spots of every size in drifts, bruises, a waxy sheen. For the `card` |
| orchard | `pomegranate` | `facets`, `burn`, `crown` | A leathery, faintly angular rind: a red blush mottled over a yellow-pink ground, maroon blotches, fine pits and pale dots, russet patches, scuffs, the calyx crown round the top |
| orchard | `bloom` | `bloom`, `specks` | A translucent skin under a pale wax bloom, rubbed off in patches, corky specks (a grape) |
| orchard | `pebble` | `pebbles`, `glands`, `patches` | A pebbled rind: swellings of every size, dimples over oil glands (a lemon) or coarse warts with greener patches (an avocado) |
| orchard | `husk` | `fibres`, `eyes` | Coarse coir fibres from top to base, loose and frayed, three eyes at the base (a coconut) |
| foliage | `frond` (UVs, cut) | `brown` | A fern frond: lobed pinnae alternating along the rachis, the gaps open, some browning at the tips. For the `leaf` |
| foliage | `parallel` (UVs, cut) | `dry`, `pleats`, `splits` | A palm leaflet: parallel veins converging at the tip, pleats along them, splits from the margin, a dry tip. For the `leaf` |
| foliage | `palmate` (UVs, cut) | `autumn`, `tar` | A maple leaf cut from the `card`: five toothed lobes with a vein up each, the autumn colours from the margin in, tar spots |
| foliage | `radial` (UVs, cut) | `beads`, `notch`, `rim`, `holes` | A round leaf cut from the `card`, veins radiating and forking: water beads standing on it (a lotus), or a notch, an upturned rim and holes (a lily pad) |
| foliage | `succulent` (UVs) | `bloom`, `margin`, `rubbed` | A fleshy blade under a glaucous bloom rubbed off in places, its margin reddened. For the `leaf` |
| foliage | `cactus` | `ribs`, `areoles`, `spines` | Ribs round the upright axis, woolly areoles along each crest with a star of spines. For the `sphere` |
| foliage | `netted` (UVs) | `glands`, `bloom`, `damage` | A eucalyptus leaf: midrib, shallow secondaries and an intramarginal vein, oil glands, a bloom, insect spots and a miner's trail. For the `leaf` |
| foliage | `petal` (UVs) | `flames` | A satin petal: fine parallel veins fanning from the base, colour streaked and feathered along them (`colors[0]`), a pale base blotch (`colors[1]`), slightly cupped. For the `flower` |
| foliage | `seedhead` (UVs, cut) | `short` | A sunflower's head cut from the `card`: florets on Vogel's golden-angle spiral (`scale` hundreds of them), flowering at the rim, ray petals round it |
| foliage | `needles` | `dry`, `direction` | A litter of fallen pine needles in pairs, lying every way in five layers with shadow between, green to russet-brown. For the `slab` |

In code, each entry exports its validator, params function and kinds (`validateHide`, `hideParams`, `HIDE_KINDS`, and the same for `shell`, `orchard`, `foliage`) and registers its type with `createMaterial`; `HIDE_HEIGHT`, `HIDE_COLOUR` and the others are the shader code.

## Ground: bare earth, plant litter, snow and ice

Three engine entries draw the ground kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`, which gains a per-light glint for them): `terrain` (`@natural-textures/core/terrain`, `tsl/terrain.ts`), `litter` (`/litter`, `tsl/litter.ts`) and `frozen` (`/frozen`, `tsl/frozen.ts`); what they share is in `tsl/ground.ts`. Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z), so they suit the `slab`. Every kind reads `scale`, `variation`, `colors` (up to two more colours, by kind: the studio's field list names each), `direction` (the way the wind, the flow or the grain runs: a share of a full turn from the right), `sparkle` (grains that glint, one sharp lobe per light), `damp` (darker, more saturated and glossier in patches, after Lekner & Dorf 1988) and `translucency`. `terrain` also reads `water` (water standing in the hollows, as its level in the relief: the surface there is the water's, flat and glossy, the ground under it darkened and tinted by its depth), `waterColor`, `rain` (rings spreading on the water, beads of water on the wet ground) and `caustics`; `litter` reads `groundColor`, the soil between. The rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "terrain", "kind": "rock", "fissures": 0.6, "water": 0.42, "rain": 0.9, "damp": 0.85 }
```

| Type | Kind | Fields | What it is |
|---|---|---|---|
| terrain | `dunes` | `dunes`, `ripples` | Transverse dunes: a long windward slope with impact ripples across the wind, a sharp brink, a steep slip face with grain-flow tongues |
| terrain | `ripples` | `ripples`, `shells` | Wave ripples left by the swash: symmetric, sharp-crested, forking; shell fragments; heavy minerals in the troughs |
| terrain | `cracks` | `cracks`, `curl`, `ridges`, `crust` | A drying layer split into straight-sided plates curling up at their rims, finer cracks in them; with `ridges`, a salt pan's raised polygon borders instead of gaps |
| terrain | `mud` | `cracks`, `curl`, `crust`, `splits` | A dried mud flat: wide old cracks round plates of uneven size, each crack wider and narrower along it; a later generation of narrower cracks (`splits`, the share that opened, default 0.6) splits each plate, ending on the older cracks at T-junctions and meeting them near square; plates curled up at their rims under a fine dusty skin |
| terrain | `clods` | `cracks`, `cut`, `mottle` | Wet clay ground: smooth lumps smeared one way, glossy where smeared (`cut`), rounded clods standing on it (`cracks`: how high), a few shrinkage cracks, mottled rust and grey |
| terrain | `dirt` | `stones`, `ruts` | Trodden earth in broad swells and hollows, small angular stones set in it, ruts across it |
| terrain | `rock` | `fissures`, `pits`, `barnacles`, `weed` | Weathered rock: lumps, fissures, solution pits; barnacles above the water line, algae and coralline crust below it |
| terrain | `pebbles` | `sand` | A river bed: rounded stones of the palette settled in sand rippled by the current |
| terrain | `lava` | `ropes`, `vesicles`, `oxide` | Pahoehoe: a glassy skin dragged into ropes bowed downstream, broken gas vesicles of two sizes, oxidised patches |
| terrain | `ash` | `clumps`, `flecks` | Powdery ash in soft swells, caked clumps, flecks of charcoal and white ash |
| terrain | `shingle` | `sorting`, `wrack`, `shells`, `chalk` | A flint shingle beach: flattened pebbles packed edge to edge and leaning one way, grey, brown and black, some with a white cortex rind, a few chalk pebbles, grit and shell bits between, strands of wrack |
| terrain | `charcoal` | `cracks`, `rings`, `lustre` | Lump charcoal checked into near-cubic blocks of uneven size along and across the grain, some split again by hairlines, grey ash in the checks, the rings faint, a silky graphite lustre |
| litter | `grass` | `dry`, `lean` | A lawn's blades in layers, tapering, keeled, leaning one way, tips dried |
| litter | `straw` | `tangle`, `nodes` | Golden hollow stalks laid mostly one way, glossy along their length, with nodes |
| litter | `hay` | `tangle`, `green`, `nodes` | Finer stalks tangled every which way, part green, with seed heads |
| litter | `leaves` | `needles`, `twigs`, `decay` | The forest floor: ovate leaves in layers, cupped, veined, at every stage of decay, needles and twigs among them |
| litter | `peat` | `fibres` | A dark matrix pressed into layers, full of fibres and rootlets |
| litter | `tundra` | `lichen`, `moss`, `shrubs`, `cotton` | Arctic tundra: frost polygons (troughs low and wet, middles raised), moss cushions over peat, pale clumps of reindeer lichen fraying into the moss at their edges, dwarf shrubs' small leaves green to russet with a few berries, lichen-crusted stones heaved up in the polygons' middles, cotton-grass heads mostly in the troughs |
| frozen | `powder` | `drift`, `flakes` | Fresh snow: pillows and drifts, whole six-armed crystals lying on top, blue in the hollows |
| frozen | `packed` | `tracks`, `glaze` | Packed snow: sintered grains, a tyre's tread pressed in, glazed patches, grey slush in the tread |
| frozen | `glacier` | `bubbles`, `fractures`, `cups` | Blue glacier ice, seen into (the living harness's clear option, `translucency` how far): deep blue clear ice, white bubbly bands, bubbles and trails at two depths and fracture planes leaning into it seen along the refracted view, melt cups, a wet clear coat, cryoconite holes |
| frozen | `hoarfrost` | `needles`, `cover` | Feathery frost crystals grown out from the dark ground (`colors[0]`), white and glinting |
| frozen | `permafrost` | `lenses`, `stones`, `rime` | Frozen silt cut open: lenses and veins of clear ice (`colors[0]`), small stones, rime |
| frozen | `lake` | `bubbles`, `cracks`, `snow`, `scratches` | Black lake ice: stacked bubbles at differing depths seen along the refracted view, a net of cracks going white down into it, snow dust in drifts and in the cracks, skate scratches |
| frozen | `icicles` | `length`, `ripples`, `drips`, `cloud` | Icicles hanging from an ice-sheeted ledge at the slab's top, each its own thickness and length, tapering to a clear drop, rippled; clear (the clear option), the rock (`colors[0]`) behind seen through each turned and drawn in as through a lens, bright edges, a beaded milky core (`cloud`) |
| frozen | `hail` | `hailstones`, `size`, `layers`, `melt` | Hailstones of two sizes on dark ground (`colors[0]`), the large lumpy, an opaque core in soft milky and clear rings (`layers`) under a clear rim through which the wet ground shows, melting wet |

In code, each entry exports its validator, params function and kinds (`validateTerrain`, `terrainParams`, `TERRAIN_KINDS`, and the same for `litter` and `frozen`) and registers its type with `createMaterial`; `TERRAIN_HEIGHT`, `TERRAIN_COLOUR` and the others are the shader code.

## Food: baked things and cheese, confection, the dry store

Three engine entries draw food kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`, which gains a per-light glow for them: light carried through the body and out again): `bakery` (`@natural-textures/core/bakery`, `tsl/bakery.ts`), `confection` (`/confection`, `tsl/confection.ts`) and `pantry` (`/pantry`, `tsl/pantry.ts`); what they share is in `tsl/food.ts` and `living/food.ts`. Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z), so they suit the `slab` (the jelly is shown on the sphere). Every kind reads `scale`, `variation`, `colors` (up to three more colours, by kind: the studio's field list names each), `direction`, `sparkle` (grains and crystals that glint, one sharp lobe per light), `translucency` and `dusting` (flour, icing sugar or cocoa in patches, deeper in the hollows, in `colors[2]`). `bakery` also reads `browning` (the Maillard ramp from the dough's colour through gold, `colors[0]`, and brown, `colors[1]`, toward char, the high parts and edges first); `confection` reads `glow` (light carried through, in `colors[2]`, brightest where thin). The rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "bakery", "kind": "crust", "browning": 0.8, "scoring": 0.65, "dusting": 0.2 }
```

| Type | Kind | Fields | What it is |
|---|---|---|---|
| bakery | `crust` | `scoring`, `blisters`, `crackle` | A hearth loaf's crust: scores with an ear and pale torn crumb, blisters, crackle, flour |
| bakery | `laminated` | `layers`, `flakes`, `egg` | A croissant's layers lying over one another in bowed bands, each edge curled, the dough's sheets as fine steps behind it, flakes, blisters, egg wash glossy on the crests |
| bakery | `crumb` | `holes`, `gloss`, `stretch` | An open crumb's cut face: holes of every size, their walls glossy |
| bakery | `biscuit` | `docking`, `blisters`, `sugar` | A docked biscuit: a grid of holes, low blisters, sugar crystals |
| bakery | `waffle` | `pockets`, `ridges`, `syrup` | A waffle: square pockets, dark ridges, syrup in some pockets |
| bakery | `rind` | `cloth`, `mould`, `cracks`, `spots` | A clothbound rind: the weave pressed in, in patches; a dusty mould bloom (`colors[0]`) over much of it; soft wrinkles; a few short cracks in patches; colonies (`colors[1]`) |
| bakery | `blue` | `veins`, `cavities`, `crumble` | Blue cheese broken: crumbly paste, openings, the mould's veins (`colors[0]`, `colors[1]`) |
| bakery | `parmesan` | `facets`, `crystals` | A grana's broken face: granular, torn into rounded crumbly lumps of every size with hollows where some broke out (`facets`: how rough), fine crumbs, faint flaking along the grain, tyrosine crystals as small white specks (`colors[0]`) |
| confection | `chocolate` | `segments`, `bloom`, `snap` | A moulded bar: chamfered segments, fat bloom (`colors[0]`), a snapped end (`colors[1]`) |
| confection | `caramel` | `bubbles`, `shards`, `cuts` | Caramel cut in squares, or (`shards` above 0) toffee broken with a hammer: uneven pieces each a conchoidal fracture face, a shallow shell rippled with arcs round where the break began, meeting its neighbours in sharp steps, a few standing up as shards; amber glass with bubbles |
| confection | `butter` | `strokes`, `chatter` | Butter smeared by a knife: scooped strokes, crests, lips, chatter |
| confection | `marzipan` | `grain`, `cracks`, `specks` | Almond paste: matte, finely grainy, soft lumps and dents, flecked, a few short shallow drying cracks in patches |
| confection | `icing` | `piping`, `cracks` | Royal icing piped in shell borders, a satin coat between |
| confection | `jelly` | `flutes`, `bubbles` | A clear gel in a fluted mould, glowing from inside |
| confection | `comb` | `capped`, `fill`, `walls` | Honeycomb: wax cells (`colors[0]`), caps (`colors[1]`), honey (the body) to its own level |
| pantry | `crystals` | `heap` | Sugar: near-cubic clear grains heaped, glinting |
| pantry | `flakes` | `hoppers` | Sea salt: flakes and stepped hopper pyramids |
| pantry | `powder` | `grain`, `clumps`, `scoop` | Ground coffee, cocoa or matcha: swells, clumps, a scoop's pressed hollow |
| pantry | `beans` | `crease`, `oil` | Coffee beans heaped, some showing the crease (`colors[0]`) and silverskin (`colors[1]`) |
| pantry | `grains` | `elongation`, `taper`, `germ` | Rice (taper 0) or sesame (taper 1) in layers |
| pantry | `peppercorns` | `wrinkles`, `others` | Wrinkled corns, a share of another colour (`colors[1]`) |
| pantry | `tea` | `twist`, `tips` | Twisted tea leaves, golden tips (`colors[0]`) |
| pantry | `pasta` | `ridges`, `length` | Penne rigate heaped, the bores dark (`colors[0]`) |
| pantry | `quills` | `seams`, `checks` | A cinnamon quill's bark seen close: thin papery layers along it, each edge curled (`seams`: the pale scraped lines), fine striations, short checks across |
| pantry | `pods` | `wrinkles`, `frost` | Vanilla pods side by side, wrinkled, oily, frosted (`colors[1]`) |

In code, each entry exports its validator, params function and kinds (`validateBakery`, `bakeryParams`, `BAKERY_KINDS`, and the same for `confection` and `pantry`) and registers its type with `createMaterial`; `BAKERY_HEIGHT`, `BAKERY_COLOUR` and the others are the shader code.

## Made surfaces: floors and boards, plastics and films, technical textiles

Three engine entries draw manufactured surfaces kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`, which gains a clear coat whose gloss the kind varies pixel by pixel): `interior` (`@natural-textures/core/interior`, `tsl/interior.ts`), `polymer` (`/polymer`, `tsl/polymer.ts`) and `technical` (`/technical`, `tsl/technical.ts`); what they share is in `tsl/made.ts` and `living/made.ts`. Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z), so they suit the `slab` (silicone and latex are shown on the sphere). Every kind reads `scale`, `variation`, `colors` (up to three more colours, by kind: the studio's field list names each), `direction`, `sparkle` (grit that glints; for the holographic foil, how strongly its diffraction grating colours the light), `translucency`, `scuffs` (dark rubber strokes and dulled traffic paths) and `glow` (light carried through the body, for silicone and latex). The rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header. The clear plastics (acrylic, polycarbonate, frosted acrylic) are `glass` presets with their own index, dispersion and wear.

```json
"structure": { "type": "interior", "kind": "concrete", "fines": 0.55, "burnish": 0.6, "cracks": 0.5, "scuffs": 0.35 }
```

| Type | Kind | Fields | What it is |
|---|---|---|---|
| interior | `concrete` | `fines`, `burnish`, `cracks` | Polished concrete: fine aggregate cut flush, trowel arcs, pinholes, wandering hairline cracks |
| interior | `epoxy` | `flakes`, `coat`, `peel` | An epoxy floor: flakes (`colors`) at two depths under a deep clear coat that shifts them with the view |
| interior | `tile` | `chips`, `grout`, `lippage` | Honed terrazzo tiles in grout, each its own cut, out of level, arrises spalled |
| interior | `lino` | `marbling`, `stretch` | Linoleum: granules drawn out into streaks, flecks |
| interior | `vinyl` | `grain`, `emboss`, `bevel`, `prints` | Vinyl planks: a printed grain embossed in register, bevelled joints, a few prints repeating |
| interior | `chalk` | `wiping`, `ghosts`, `writing` | A chalkboard: eraser haze, ghosts of writing, fresh chalk (`colors[0]`) broken by the tooth |
| interior | `white` | `wiping`, `ghosts`, `writing` | A whiteboard: ghosts in three inks (`colors`), wipe streaks, fingerprints dulling the gloss |
| interior | `sand` | `loading`, `crease` | Sandpaper: faceted grit in a resin bond (`colors[0]`), loading (`colors[1]`), a crease |
| interior | `paper` | `print`, `emboss`, `seams`, `register` | Wallpaper: an ogee trellis and medallions in a half-drop, seams out of match |
| interior | `cork` | `pins`, `sheets`, `voids` | A cork pinboard: pressed granules, pin holes in clusters, sheltered rectangles |
| polymer | `silicone` | `mould`, `lint`, `texture` | Cast silicone, seen into (the clear option, `translucency` how far): deeper in colour face-on, the room through it blurred, a parting line with flash, the mould's texture, lint and dust |
| polymer | `latex` | `bloom`, `wrinkles` | Latex: glossy, wrinkled where slack, talc bloom wiped off in places |
| polymer | `foam` | `open` | Open-cell foam: round windows, thin struts, the cells behind |
| polymer | `sponge` | `open`, `spread` | A sponge: pores of many sizes |
| polymer | `styrofoam` | `fusion`, `torn` | Expanded polystyrene: rounded beads of uneven size pressed together, small triangular gaps where three meet (`fusion`: how deep the joints), torn beads |
| polymer | `bubble` | `popped`, `domes` | Bubble wrap over what is behind it (`colors[0]`, a board ruled in a faint grid): clear domes in a hexagonal layout, the grid seen magnified through each and broken at its wall, each dome's caustic on the board, some popped, the film between wrinkled. Pair it with `surface.transmission` |
| polymer | `holographic` | `pitch`, `pattern`, `crumple` | Holographic foil: a diffraction grating (the grating equation per light), swirling or in tiles |
| polymer | `mylar` | `crumple` | Crumpled mylar: a mirror broken by sharp creases |
| polymer | `corrugated` | `ribs`, `sag`, `crush` | Twin-wall corrugated board: ribs through the skin, sag, a crushed fold |
| polymer | `print` | `layers`, `seam`, `stringing`, `wobble` | 3D-print layers: beads, the seam's blobs, strings, the highlight along the layers |
| polymer | `tyre` | `grooves`, `sipes`, `wear`, `stones` | Tyre tread: staggered blocks, sipes, worn edges and abraded tops, stones (`colors[0]`) |
| technical | `webbing` | `ribs`, `twill`, `fuzz` | Nylon webbing: warp-faced, the weft as ribs, the highlight along the strap |
| technical | `velcro` | `loops` | Hook-and-loop tape: glossy hooks over a woven backing, or soft loops |
| technical | `turf` | `infill`, `splay`, `thatch` | Artificial turf: ribbed blades in two greens, thatch (`colors[1]`), crumb (`colors[2]`) |
| technical | `kevlar` | `tightness`, `fuzz`, `crimp` | Aramid cloth: flat golden tows in a plain weave, the highlight along each |
| technical | `fibreglass` | `mat`, `bubbles`, `dry` | Glass fibre in resin: chopped strand mat or woven roving, dry spots, voids, glossy |
| technical | `tarpaulin` | `scrim`, `creases` | A coated tarpaulin: the scrim's grid, creases whitened (`colors[0]`) |
| technical | `feltboard` | `punch`, `flecks`, `pills` | Needle-punched felt board: dimples, recycled flecks (`colors[0]`, `colors[1]`), pills |
| technical | `circuit` | `traces`, `parts`, `silk` | A circuit board: traces under the mask in relief, pads (`colors[0]`), vias, silkscreen (`colors[1]`) |

In code, each entry exports its validator, params function and kinds (`validateInterior`, `interiorParams`, `INTERIOR_KINDS`, and the same for `polymer` and `technical`) and registers its type with `createMaterial`; the shader code of each is in `packages/core/src/tsl/<entry>.ts`.

## Wood, bark, fungi and cordage: lumber, grove, fungus, cordage

Four engine entries draw sawn wood, bark and woody plant parts, fungi and soft plant matter, and rope and basketry kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`): `lumber` (`@natural-textures/core/lumber`, `tsl/lumber.ts`), `grove` (`/grove`, `tsl/grove.ts`), `fungus` (`/fungus`, `tsl/fungus.ts`) and `cordage` (`/cordage`, `tsl/cordage.ts`). Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z) and suited to the `slab`, except where a shape is named: the rope is read in the knot's UVs (its strands close round the tube when `scale` is a whole number), the net in the drape's and the leaf skeleton in the leaf's (both cut through, so light shows between), the fly agaric on the sphere and the pine cone round the fruit's axis. Every kind reads `scale`, `variation`, `colors` (up to three more colours, by kind: the studio's field list names each), `direction` and `translucency`. Lumber also reads `rings` (growth rings per unit, 2 to 60), `pores` and `rays`; its body colour is the early wood, `colors` the late wood, an accent and the deep colour. The rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "lumber", "kind": "plank", "rings": 18, "colors": ["#c49e6c", "#d8b07a", "#5a3a1e"], "curl": 0.75, "eyes": 0.2 }
```

| Type | Kind | Fields | What it draws |
|---|---|---|---|
| lumber | `plank` | `curl`, `eyes`, `swirl`, `stripe`, `ribbon`, `disorder`, `knots` | A board of any species: flat-sawn cathedrals or quartersawn stripes, pores, ray flecks, and its figure: fiddleback curl, bird's-eye, wild swirl (olive: the late wood soft, dark smoky streaks of uneven width along the rings), an interlocked ribbon that turns with the view. `disorder` (default 0, a straight even log) lets the pith wander, so the arches stand off centre, lopsided, crowding and opening, with wide and narrow years in runs; `knots` (default 0) adds knots with the rings closing round them |
| lumber | `end` | `checks`, `saw` | A cross-cut: rings round an off-centre pith, heartwood and sapwood, rays, radial drying checks, kerf marks |
| lumber | `drift` | `erosion`, `holes`, `bleach` | Driftwood: soft grain eroded deep, loose fibres, worm holes and galleries, silver-grey |
| lumber | `barn` | `nails`, `paint`, `gaps` | Barn boards: silver-grey, raised grain, gaps, nails and holes with rust run below, old paint in the hollows |
| lumber | `spalt` | `lines`, `zones`, `punky` | Spalted wood: black zone lines round warped territories, stained and bleached zones |
| lumber | `parquet` | `gaps`, `wear`, `bevel` | Herringbone parquet: blocks 1 by 5, each its own oak, gaps, lippage, the finish worn along paths |
| lumber | `shingle` | `cup`, `gaps`, `moss` | Split shingles in courses: random widths, keyways, thick butts, ridged faces, splits, moss |
| lumber | `osb` | `resin` | Oriented strand board: flakes in layers mostly one way, each its own tone and grain, voids |
| grove | `birch` | `peel`, `lenticels`, `dark` | Birch bark: white, dark lenticel dashes, strips peeling to the orange-tan beneath, black patches |
| grove | `plates` | `furrows`, `lichen` | Pine bark: plates flaking in terraces, deep furrows orange-red inside |
| grove | `palm` | `fibre`, `broken`, `disorder` | A palm trunk after its leaf bases have fallen: grey skin ringed by leaf scars, each a shallow band with a torn lip at its top, a little tilted and wavy; `fibre` fine cracks up the skin between the rings, `broken` the lips worn away in stretches. `disorder` (default 0, rings evenly spaced) spaces the rings unevenly and tilts and waves them more |
| grove | `roots` | `tangle` | Roots over soil: tubes of five sizes running mostly one way, the thick ones highest |
| grove | `cone` | `umbo`, `open` | A pine cone: scales on 8 and 13 spirals round the axis, each with its boss, gaps dark |
| grove | `pod` | `seeds` | A dried lotus pod: deep seed pits, some seeds still in, wrinkled sponge between |
| grove | `thatch` | `stray`, `moss` | Thatch: courses of reed, cut ends bristling, weathered grey, moss |
| fungus | `gills` | `thickness`, `spores` | A mushroom's underside, on the `mushroom-under` shape (its UVs): radial gills at three lengths round the stem, deep gaps; the cap's top and the stem white |
| fungus | `cap` | `warts` | A fly agaric, on the `mushroom` shape (its UVs): the cap glossy scarlet to orange with white veil warts of every size and radial fibrils, white gills under it, a white stem |
| fungus | `bracket` | `zones` | Turkey-tail fans overlapping, zoned brown, tan and blue-grey, velvety, pale wavy margins |
| fungus | `skeleton` | `fine`, `tears` | A leaf skeleton on the leaf: midrib, side veins and the finest net, cut away between |
| fungus | `kelp` | `frill`, `bladders` | Kelp on wet sand: glossy olive-brown ribbons with frilled edges, gas bladders |
| cordage | `rope` | `fibres` | Three-strand laid rope on the knot: strands, yarns leaning the other way, stray fibres |
| cordage | `twine` | `fibres`, `breaks`, `hairs` | Two-ply twine in close turns, a few turns across the rest, hairs |
| cordage | `wicker` | `fibres` | Willow randing: round rods in and out of the stakes, buff, brown and green-grey, buds |
| cordage | `mat` | `breaks` | A plaited mat: flat strips in a diagonal 2/2 twill, each float arched, fibres along |
| cordage | `net` | `fibres`, `breaks` | A knotted fishing net on the drape: diamond meshes, knots, broken and frayed bars, cut through |

In code, each entry exports its validator, params function and kinds (`validateLumber`, `lumberParams`, `LUMBER_KINDS`, and the same for `grove`, `fungus` and `cordage`) and registers its type with `createMaterial`; the shader code of each is in `packages/core/src/tsl/<entry>.ts`.

## Reptiles, bare skins, feathers and tanned leathers: reptile, skin, plumage, tanned

Four engine entries draw reptile skins and armour, bare skins, feathers seen close and leathers whose surface is more than grain, kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`): `reptile` (`@natural-textures/core/reptile`, `tsl/reptile.ts`), `skin` (`/skin`, `tsl/skin.ts`), `plumage` (`/plumage`, `tsl/plumage.ts`) and `tanned` (`/tanned`, `tsl/tanned.ts`). Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z) and suited to the `slab` or the `card`. Scales, warts, beads and follicles sit on uneven cells (a power diagram over jittered sites, `tsl/crack.ts`), so they differ in size and shape and no row runs straight for long. Every kind reads `scale`, `variation`, `colors` (up to three more colours, by kind: the studio's field list names each), `direction` and `translucency`; the rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "reptile", "kind": "carapace", "scale": 1.6, "rings": 0.7, "seams": 0.75, "rub": 0.5 }
```

| Type | Kind | Fields | What it draws |
|---|---|---|---|
| reptile | `lizard` | `tubercles`, `folds`, `shed`, `bands` | An agamid's back: beaded granules of uneven size, enlarged tubercles singly and in clusters, creases, old skin lifting in flakes, crossbands carried scale by scale |
| reptile | `chameleon` | `plates`, `bands`, `speckles`, `folds` | Round granules of mixed sizes, each its own shade, larger domed plates ringed by rosettes of granules, a row of conical tubercles; the green drifting gradually from yellow- to blue-green, a pale band and turquoise patches breaking into a mosaic granule by granule |
| reptile | `gator` | `keels`, `mud`, `algae`, `wear` | An alligator's back: keeled, pitted osteoderm scutes in rough transverse rows, deep folds with dried mud, algae, keels worn grey |
| reptile | `carapace` | `rings`, `seams`, `rays`, `rub` | A turtle's carapace: uneven scutes, growth annuli following each outline round a smooth areola, deep seams, a dark blotch (or pale rays), worn middles |
| reptile | `pangolin` | `striae`, `chips`, `lift`, `dirt`, `disorder` | Overlapping keratin shields in broken rows, striated along their length, free edges lifted, worn and chipped. `disorder` (default 0) bends the rows with the body's swell, grades the scales larger and smaller, turns and shades each its own way |
| reptile | `armadillo` | `hairs`, `folds`, `dirt`, `disorder` | Transverse bands of small elongated scutes, each band over the next, bristles and dirt in the folds. `disorder` (default 0) makes the bands of uneven width, bowed, and the scutes of uneven width |
| reptile | `shagreen` | `sanding`, `crown`, `dye` | Ray skin: close-packed round beads of mixed sizes, a few large crown beads, dyed and sanded white on top |
| skin | `frog` | `spots`, `ridges`, `granules`, `wet` | A frog's back: fine granules, dorsolateral folds, spots some pale-rimmed, mucus whose gloss comes and goes (the clear coat varies per pixel) |
| skin | `toad` | `warts`, `glands` | A toad's dry back: warts of every size capped with dark spicules, dark blotches, a large pitted gland, granular skin between |
| skin | `batwing` | `bones`, `fibres`, `vessels`, `scars` | A bat's wing membrane: finger bones, elastin fibres wrinkling it, vessels, healed punctures; light comes through |
| skin | `whale` | `barnacles`, `rakes`, `lice`, `mottle` | A whale's skin: fine creases, clusters of ribbed barnacles with orange lice, white rake scars, rings where barnacles fell, pale mottling |
| plumage | `down` | `loft`, `core` | Down: loose tufts of fine barbs from greyer middles, overlapping into a loft, lit by the sheen |
| plumage | `vane` | `splits`, `bars`, `shift`, `gloss` | Vane feathers side by side: rachis, barbs curving to the tip, splits, colour shading along the feather (a macaw's) or chevron bars (a pheasant's: broken barb by barb, soft-edged, barbs fringing the vane's edge and here and there parting, a downy base by the rachis in stretches, an iridescent sheen on the dark parts), a sheen toward grazing |
| tanned | `ostrich` | `quills`, `crown`, `grain`, `polish` | Ostrich leather: raised quill follicles with their holes, dense in the crown, pebbled grain between, the bumps burnished |
| tanned | `tooled` | `matting`, `antique`, `stamps`, `scrolls` | Carved leather: swivel-knife outlines, bevelled and matted background, veins, spiral scrolls, seeder stamps, antiqued in the hollows |

In code, each entry exports its validator, params function and kinds (`validateReptile`, `reptileParams`, `REPTILE_KINDS`, and the same for `skin`, `plumage` and `tanned`) and registers its type with `createMaterial`; the shader code of each is in `packages/core/src/tsl/<entry>.ts`.

## Insects, the sea and what flows: insect, marine, flow

Three engine entries draw what insects and spiders build and wear, the sea's creatures and what they leave, and water and slow liquids caught still, kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`, which gains a see-through body for them: a kind may set its own opacity per pixel, keeping what its surface reflects): `insect` (`@natural-textures/core/insect`, `tsl/insect.ts`), `marine` (`/marine`, `tsl/marine.ts`) and `flow` (`/flow`, `tsl/flow.ts`). Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z) and suited to the `slab`, except the web (on the `card`, in its UVs, everything but the threads cut away), the two wings (on the `leaf`, in its UVs; the dragonfly's membrane see-through and its torn places cut), and the cocoon, the nautilus, the sand dollar and the jellyfish (on the `sphere`; the sand dollar and the jellyfish drawn round an axis toward the viewer). Every kind reads `scale`, `variation`, `colors` (up to three more colours, by kind: the studio's field list names each), `direction` and `translucency`; the rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "marine", "kind": "barnacles", "scale": 5, "crowd": 0.62, "dead": 0.3, "ribs": 0.65, "algae": 0.35 }
```

| Type | Kind | Fields | What it draws |
|---|---|---|---|
| insect | `nest` | `bands`, `scallops`, `fibres`, `holes` | A hornet's paper envelope: overlapping scalloped shells in rows that do not line up, each built up in arcs of differently coloured pulp following its free edge, fibres in the paper, torn places showing the cells |
| insect | `web` | `spokes`, `spiral`, `dew`, `tears` | An orb web: radii at uneven angles from a tangled hub, the capture spiral laid sector by sector, glue beaded along it, dew, a frame, torn sectors; the rest cut away |
| insect | `dragonfly` | `haze`, `stigma`, `film`, `tears` | A dragonfly's wing, on the `wing` shape: the costa and nodus, long veins pleated, four-sided cells in front and polygons behind, the pterostigma, a clear membrane with thin-film colours, a frayed tip |
| insect | `cocoon` | `fibres`, `floss`, `lumps`, `stains` | A silk cocoon: layers of wandering looped threads over a glued felt, loose floss, lumps, brown stains; the silk's sheen |
| insect | `moth` | `lines`, `spot`, `scales`, `rubbed` | A moth's wing, on the `wing-broad` shape: scales in rows like tiles, each a shade apart, mottled; jagged cross-lines edged pale, a median band, a ringed discal spot, the dark fringe; scales rubbed off to the membrane and its sockets |
| marine | `barnacles` | `crowd`, `dead`, `ribs`, `algae` | Acorn barnacles on rock: cones of ribbed plates pressed into polygons where crowded, the opening closed by its plates in a slit, dead ones empty, young ones in the gaps, algae |
| marine | `oyster` | `lamellae`, `frills`, `borings`, `tubes` | An oyster's upper valve: frilled growth lamellae stacked round the umbo, purple rays, chalk where frills broke off, sponge borings, Spirorbis coils |
| marine | `nautilus` | `flames`, `growth`, `nacre`, `chips` | A nautilus, on the `coil` shape (its UVs): porcelain with wandering, forking flame stripes across the whorl, widening with the turn and fading from the last of the body whorl, growth lines, worn through to nacre, chips |
| marine | `sanddollar` | `petals`, `pores`, `tubercles`, `wear` | A bleached sand dollar's test: five petals edged by pore slits round the genital pores, tubercles over all, grooves, stains |
| marine | `jellyfish` | `canals`, `gonads`, `fringe`, `wear` | A moon jellyfish's bell: radial and ring canals, four horseshoe gonads, the tentacle fringe notched by rhopalia; see-through, carrying light |
| marine | `foam` | `bubbles`, `gaps`, `film`, `scum`, `disorder` | Sea foam: bubbles of three sizes packed together, white rims and clear middles, thin-film colours, rafts parted by a lace of dark water, scum and sand. `disorder` (default 0) spreads the bubbles' sizes wider and sorts them in patches, the large gathering by the open water |
| flow | `sea` | `waves`, `chop`, `whitecaps`, `streaks` | The open sea: twelve wave trains round the wind from swell to chop with sharpened crests, green through the crests, darker troughs, whitecaps and foam streaks down the wind as lace that opens into holes where it is old |
| flow | `rapids` | `white`, `rocks`, `standing`, `bubbles` | River rapids: crossing trains of standing waves, white water as lace with broken edges, solid where it breaks hardest, trailing in streaks down the flow, boulders with pillows above and eddies below |
| flow | `tar` | `folds`, `blisters`, `grit`, `dust` | Tar at a seep: a glossy skin folded down the slope, bubbles and burst craters, gravel and sand sunk in, dust dulling it (the clear coat varies per pixel), an oil film's colours |
| flow | `sap` | `runs`, `crust`, `inclusions` | Resin on bark: clear amber runs of every length and width from small pools at their wounds, wandering down with the furrows, thin where they run and pooled into a drop at their foot; the bark seen through thin resin, deep amber and glowing where thick (`surface.color` is what a unit of thickness lets through); `crust` how many runs are old and crystallised white and matt; bubbles and specks; the bark's plates and fissures |

In code, each entry exports its validator, params function and kinds (`validateInsect`, `insectParams`, `INSECT_KINDS`, and the same for `marine` and `flow`) and registers its type with `createMaterial`; the shader code of each is in `packages/core/src/tsl/<entry>.ts`.

## Minerals, rocks and rough gems: mineral, rock, jewel

Three engine entries draw minerals as they are collected, rocks as they are found, and gemstones rough or tumbled rather than cut, kind by kind with real relief from the shared depth layer, on the living surfaces' harness (`packages/core/src/living/node.ts`): `mineral` (`@natural-textures/core/mineral`, `tsl/mineral.ts`), `rock` (`/rock`, `tsl/rock.ts`) and `jewel` (`/jewel`, `tsl/jewel.ts`), sharing `tsl/lithic.ts` (glints, thin-film colours, and a point inside a clear stone seen along the refracted view, so veils, silk and cracks have depth and slide as the stone turns). Each is `"structure": { "type": <entry>, "kind": ..., ... }`, laid out in the plane (x + 0.7 z, y - 0.45 z) and suited to the `slab`, except the fluorite, the flint, the moonstone, the jasper and the rose quartz (on the `sphere`, read in three dimensions) and corundum and beryl (on the `crystal` cluster, the matrix round its foot). The geode's, the meteorite's, the ammonite's and the petrified wood's section lies on the slab's face; its sides are the rind, the fusion crust, the matrix or the bark. Every kind reads `scale`, `variation`, `colors` (up to three more colours, by kind: the studio's field list names each), `direction` and `translucency`; the rest are 0 to 1 and read only by the kinds named. Each entry's file in `packages/core/src/tsl/` names the sources of its looks in its header.

```json
"structure": { "type": "jewel", "kind": "corundum", "silk": 0.5, "fractures": 0.5, "zoning": 0.4, "matrix": 0.6 }
```

| Type | Kind | Fields | What it draws |
|---|---|---|---|
| mineral | `pyrite` | `crystals`, `striations`, `tarnish`, `rust` | A druse of pyrite cubes on shale: cubes lying on a face or standing on a corner, of many sizes, interpenetrating, each face striated parallel to one edge, a tarnish film, limonite |
| mineral | `bismuth` | `crystals`, `film`, `dull`, `steps` | Bismuth's hopper crystals: square terraces stepping down into each, the oxide skin's colour changing terrace by terrace, dull patches |
| mineral | `fluorite` | `bands`, `cleavage`, `haze`, `chips` | A polished fluorite sphere: purple, green and clear zones seen at two depths, octahedral cleavage cracks inside flashing as it turns, traces and chips |
| mineral | `geode` | `bands`, `points`, `hollow`, `rind` | A cut geode: banded chalcedony following the cavity, a wall of quartz points white at their feet and amethyst at their tips round a dark hollow, a knobbly rind on the sides |
| mineral | `meteorite` | `lamellae`, `plessite`, `crust`, `rust` | An etched iron meteorite: kamacite plates in three directions edged in taenite, plessite between, troilite nodules, rust; the fusion crust with thumbprints on the sides |
| mineral | `coal` | `bands`, `cleats`, `blocks`, `pyrite` | Bituminous coal: bright vitrain and dull durain bands, a cleat net breaking it into blocks at different levels, conchoidal ripples, calcite films, pyrite flecks |
| mineral | `flowstone` | `rims`, `bands`, `pools`, `wet` | Cave flowstone: draperies, small lobed rims, pools behind some, banded cream to brown, wet |
| rock | `flint` | `cortex`, `scars`, `ripples`, `specks` | A knapped flint nodule: chalky cortex in patches, conchoidal flake scars rippled round their points and meeting in ridges, a grey band, fossil specks |
| rock | `gneiss` | `bands`, `folds`, `augen`, `grain` | Banded gneiss: folded pale and dark bands, grains drawn out along them, feldspar augen with the bands bent round them |
| rock | `schist` | `crenulation`, `garnets`, `mica`, `stain` | Garnet mica schist: crenulated silvery mica with its sheen along the fold axes, garnets with the mica wrapped round them, quartz lenses, rust (and `folds`) |
| rock | `conglomerate` | `packing`, `sorting`, `sockets`, `cracks` | A conglomerate: rounded clasts of several rocks and many sizes in a sandy matrix, sockets, cracked clasts |
| rock | `tuff` | `pores`, `fiamme`, `lithics`, `tafoni` | A welded tuff: ash with vesicles, flame-ended fiamme, lithic fragments and pumice, glinting crystals, honeycomb pits |
| rock | `ammonite` | `ribs`, `sutures`, `shell`, `pyrite` | An ammonite in limestone: a logarithmic spiral of ribbed whorls, frilled sutures where the shell is gone, pyritised chambers, a gap in the rock round it |
| rock | `petrified` | `rings`, `checks`, `zones`, `bark` | A polished section of petrified wood: rings round an off-centre pith, red, yellow and grey zones, quartz-filled checks and heart, the bark |
| jewel | `corundum` | `silk`, `fractures`, `zoning`, `matrix` | Ruby or sapphire, rough or cut (worked out in three dimensions, so it follows any shape; on the cut `gem` with no matrix): parting steps, etch pits, silk in three directions and feathers inside, zoning, deeper along a longer path, matrix at the foot |
| jewel | `beryl` | `jardin`, `fractures`, `striations`, `matrix` | Emerald, rough or cut (on `gem-step` with no matrix): prisms striated along their length, a jardin of veils and fingerprints, fractures, cloudier at the foot, dark matrix |
| jewel | `diamond` | `crystals`, `trigons`, `frost`, `fire` | Rough diamonds in kimberlite: octahedra, some rounded, trigons on their faces, a frosted skin, glints with fire; olivine nodules |
| jewel | `garnet` | `crystals`, `fractures`, `mica`, `rust` | Garnets in mica schist: dodecahedra of three rhombs and six sides, cracked, rusty, the glittering schist wrapped round them |
| jewel | `moonstone` | `schiller`, `cleavage`, `centipedes`, `pits` | Tumbled moonstone: a blue sheen floating across a milky body as it turns, cleavage cracks and centipedes inside, pits |
| jewel | `jasper` | `veins`, `orbs`, `bands`, `pits`, `disorder` | Tumbled brecciated jasper: red and ochre fragments each banded its own way, white quartz veins, orbicules, dendrites, pits. `disorder` (default 0) tears the fragments' outlines, gives each band its own width and strength and the orbicules their own sizes and outlines |
| jewel | `rosequartz` | `fractures`, `rainbows`, `bruises`, `cloud` | Tumbled rose quartz, seen into (the clear option): clear pink, deeper where thick, a milky haze (`cloud`) at two depths under the surface, fractures flashing rainbow, white percussion bruises |

In code, each entry exports its validator, params function and kinds (`validateMineral`, `mineralParams`, `MINERAL_KINDS`, and the same for `rock` and `jewel`) and registers its type with `createMaterial`; the shader code of each is in `packages/core/src/tsl/<entry>.ts`.

## Masonry

`"structure": { "type": "masonry", "kind": "brick" | "sett" | "flagstone" | "pebbles" | "gravel" | "tile" | "zellige" | "mosaic" | "slates", ... }` is units laid or packed in a bed, in the `masonry` engine entry (`@natural-textures/core/masonry`, `packages/core/src/tsl/masonry.ts`), drawn in the object's own coordinates with real relief from the shared depth layer: units stand out of recessed joints, each at its own tilt, and shadow their neighbours. Laid out in the plane (x + 0.7 z, y - 0.45 z), so they suit the `slab`. `surface.color` is the units' main colour, `surface.roughness` their face's. Values run 0 to 1 unless noted.

```json
"structure": { "type": "masonry", "kind": "brick", "bond": "flemish", "scale": 7, "colors": ["#b25e3c", "#7c3a2c"], "jointColor": "#b8ad98" }
```

| Field | What it does |
|---|---|
| `kind` | `brick` (bricks in bond), `sett` (granite setts in courses whose joints fall where they will, the courses sagging), `flagstone` (straight-sided split flags of many sizes, crazy paving), `pebbles` (rounded stones packed in sand, the proudest on top), `gravel` (angular crushed stone of two sizes), `tile` (glazed tiles on a grid), `zellige` (hand-cut glazed tiles, warped and chipped, the glaze pooled), `mosaic` (tesserae in flowing courses, colour by zones) or `slates` (roof slates double-lapped in courses) |
| `scale` | Courses (rows) per unit, or stones across a unit for flagstones, pebbles and gravel, 0.5 to 80 (by kind) |
| `length` | A unit's length in courses, 0.3 to 6 (brick 3, sett 1.5, slate 2.4, others 1) |
| `bond` | Bricks and tiles: `running` (each course shifted half a unit), `stack`, `flemish` or `english` (default running for bricks, stack for tiles) |
| `variation` | How much units differ in tone, size, place and line (default 0.5) |
| `colors` | Up to three more unit colours, chosen unit by unit (a mosaic's by zones) |
| `joint`, `jointDepth`, `jointColor` | The joint's width as a share of a course; how far below the faces it lies; the mortar, grout, sand, or for slates the underlay (by kind) |
| `dome`, `tilt`, `ragged` | How far each face is domed or cushioned; how far each unit is set off level (uneven lips); broken, chipped, hand-cut edges, gravel's angularity (by kind) |
| `grit`, `glaze`, `worn` | Sandy or crystalline grit on the faces; a glaze over them (tiles, zellige, mosaic), pooled darker in hollows and thin on the rims; tops and arrises worn smooth and polished (by kind) |

In code, `validateMasonry`, `masonryParams`, `MASONRY_KINDS` and `BONDS` come from `@natural-textures/core/masonry`, which registers the type (and its checks) with `createMaterial`; `MASONRY_HEIGHT` and `MASONRY_COLOUR` are the shader code.

## Made metal

`"structure": { "type": "metalwork", "kind": "sheet" | "tread" | "corrugated" | "perforated" | "mesh" | "chainmail" | "knurl" | "engraved" | "mokume", ... }` is sheet, plate, wire and worked metal, in the `metalwork` engine entry (`@natural-textures/core/metalwork`, `packages/core/src/tsl/metalwork.ts`), read in the mesh's UVs as paper and leather are, with real relief from the shared depth layer: tread lugs stand proud and shadow the plate, corrugations are true waves (the mesh moves on the dense `slab`), and the holes of perforated sheet, wire mesh and chainmail are cut through (the floor shows through them, and the key light falls through them onto it). Suits the `card` (a thin sheet whose holes line up front and back) and the `slab`. `surface.color` is the metal, `surface.roughness` its polish; set `surface.metalness` to 1. Values run 0 to 1 unless noted.

```json
"structure": { "type": "metalwork", "kind": "corrugated", "scale": 4, "spangle": 0.6, "spangleSize": 6, "rust": 0.45 }
```

| Field | What it does |
|---|---|
| `kind` | `sheet` (a plain rolled sheet, for its finishes), `tread` (diamond plate: lugs in a herringbone), `corrugated` (a sine wave across, ridges along y), `perforated` (round holes on a 60 degree staggered pitch), `mesh` (plain-woven round wire), `chainmail` (European four-in-one rings), `knurl` (diamond knurling: pyramids between grooves at 30 degrees either side of y), `engraved` (hand-engraved scrolls and hatched ground) or `mokume` (layered alloys carved and forged flat, in wood-grain bands and rings) |
| `scale` | Lugs, waves, hole pitches, wires, rings, knurl teeth, scrolls or carved dimples per unit, 0.5 to 80 (sheet 4, tread 4, corrugated 5, perforated 12, mesh 10, chainmail 6, knurl 24, engraved 3, mokume 3) |
| `size` | The feature in its cell: a lug's width, a wave's depth, a hole's diameter, a wire's or ring's thickness, how fully a knurl is rolled (lower leaves flat crests), an engraved cut's width, how many layers of mokume (default 0.5) |
| `variation` | How much lugs, rings, wires and scrolls differ in tone, tilt, size and place (default 0.4) |
| `colors` | Up to three more metals: mokume's layers in turn (the second and fourth etched a little lower), or rings and wires of another metal among the first |
| `brush`, `brushScale` | Brushing or a mill finish along x, lines per unit (20 to 4000, default 600) |
| `spangle`, `spangleSize` | Hot-dip zinc's spangle: grains grown as six-armed dendrites, each glossy and grained its own way, `spangleSize` per unit (1 to 200, default 8); shading only. On a plain `sheet` the grains interlock and each is feathered like frost, its sheen drawn out its own way, with no relief between grains |
| `tarnish`, `tarnishColor` | A dark oxide or sulphide in the cuts, grooves, overlaps and patches, rubbed off where `wear.edgeWear` rubs (default `#1e1a16`) |
| `rust`, `rustColor` | Rust in the recesses and troughs and in patches, streaked downward; matte and no longer metal (default `#7a3a1a`) |
| `smudges` | Fingerprints and wiped smears, as on `metal` |
| `damage` | Use and accident, by kind: tread lugs each their own length, width, turn and bow; holes each a little their own size and out of round, the sheet slowly wavy; wires wandering off straight and here and there one broken; mail riveted, its rows sagging and wandering as a hung sheet falls, each ring at its own tilt, a few bent, sprung open at the rivet or missing; a knurl's chatter; a graver's cut wavering in width and depth (default 0) |
| `grime`, `grimeColor` | Dark oil and dirt packed into the recesses, the rings' overlaps, the wires' crossings and a ring round each hole, patchy, rubbed off the high points (default 0, `#24201a`) |
| `worn` | Rubbing faces worn back to bright polished metal through tarnish, rust and grime: rings' outer faces, lugs' crowns, an engraving's flats; a knurl's crests rubbed down flat in a band where the hand holds it (default 0) |

The relief's depths are the pattern's own (a wire's and a ring's thickness, a wave's depth): `depth.amount` 0.5 draws them true, and `macro` and `micro` scale the large (waves, a sheet's waviness) and the fine (everything else) part. In code, `validateMetalwork`, `metalworkParams` and `METALWORK_KINDS` come from `@natural-textures/core/metalwork`, which registers the type (and its checks) with `createMaterial`; `METALWORK_HEIGHT`, `METALWORK_COLOUR` and `SMUDGE` are the shader code.

## Fur

`"structure": { "type": "fur", ... }` grows a coat of hairs on the specimen, drawn as shells (the shape drawn again 24 times, or 12 in the low quality tier, each a little further out, keeping only the pixels inside a hair) after Lengyel, Praun, Finkelstein & Hoppe 2001, and lit as hairs (Kajiya & Kay 1989, with Marschner et al. 2003's two shifted highlights and light through the tips from behind). Hairs are laid out in the shape's UVs, so fur wants a shape with UVs: the `sphere` suits it best. Give the preset `"behaviour": { "type": "soft" }` and `"response": { "type": "brush" }`: dragging across the coat brushes the hairs along the stroke, a quick stroke laying them flat in a lighter track, and they spring part of the way back and hold the rest for a while (packages/core/src/fur/comb.ts). Dragging beside it still turns it. `surface.roughness` dims the highlights as it rises. Values run 0 to 1 unless noted.

```json
"structure": { "type": "fur", "length": 0.3, "density": 32, "rootColor": "#d6c8b4", "tipColor": "#b0521e", "guard": 0.08, "guardColor": "#f2ede4" }
```

| Field | Meaning |
|---|---|
| `length` | The longest hairs, in units of the specimen (the sphere's radius is 1): 0.02 to 0.6 (default 0.2) |
| `density` | Hairs per UV unit across, 10 to 200 (default 60); on the studio's sphere one UV unit is about one unit of its surface |
| `thickness` | Each hair's width at its root, as a share of the space between hairs (default 0.7); hairs taper to their tips |
| `curl` | Hairs turning in locks as they rise, as wool does (default 0) |
| `clumping` | Tips gathering into clumps of a few hairs, with dark partings between (default 0.2) |
| `stiffness` | How little the hairs droop under their weight and stir in the breeze (default 0.5) |
| `rootColor`, `tipColor` | The colour at the root (the undercoat) and at the tip (default `surface.color` for both) |
| `guard`, `guardColor` | Share of long guard hairs standing above the rest (default 0.1), and their tips' colour (default `tipColor`) |
| `pattern`, `patternColor`, `patternScale` | Markings in the hairs' colour: `stripes` (a tiger's, wandering across the u direction), `rosettes` (a leopard's broken rings round darker middles, and small solid spots), `zebra` (bold even stripes that fork and join), `patches` (a cow's large ragged patches), `net` (a giraffe's patches parted by a pale net: here the hair is the net's colour and `patternColor` the patches'), `dapple` (a dapple-grey's pale rounds in a soft net of `patternColor`), `spots` (a seal's or a fawn's scattered spots of uneven size) or `none` (default); their colour (default `#100c0a`) and size, 0.2 to 20 (default 1, about one marking a UV unit) |
| `bands`, `bandColor` | Agouti banding: a band of `bandColor` (default `patternColor`) across each hair a little below its tip, its place a little different hair to hair, as on a wolf's or a deer's hairs. 0 to 1, default 0 |

In code, `validateFur`, `furParams` and `createFur` (from `@natural-textures/core/fur`, which also registers fur and its checks with `createMaterial`) check a structure, lay it out for the shader and grow the coat on a mesh; the shader code is documented in `packages/core/src/tsl/fur.ts`.

## Paper and leather

`"structure": { "type": "paper", ... }` and `"leather"` are thin sheets, drawn in the shape's UVs as cloth and scales are (`packages/core/src/tsl/sheet.ts`), with their relief and wear from the shared depth layer. They look best on the studio's `card`, whose UVs are the sheet's plane: the paper's deckle runs round its edge and the foil is stamped in its middle (on another shape the deckle does nothing and the stamp sits in the middle of its UVs). Values run 0 to 1 unless noted. Patent leather's deep coat is `surface.clearcoat` (the coat lies smooth over the grain); a nap's sheen is `surface.sheen`.

```json
"structure": { "type": "paper", "fibres": 0.85, "fibreScale": 7, "formation": 0.7, "tooth": 0.3, "translucency": 0.6, "deckle": 0.4 }
"structure": { "type": "leather", "grain": 0.7, "grainSize": 70, "creases": 0.5, "pores": 0.5, "polish": 0.4 }
```

| Field | Meaning |
|---|---|
| `fibres`, `fibreScale`, `fibreColor` | Paper. How much the single fibres of the felted mat show (default 0.4); fibres per unit along their length, 3 to 200 (default 40: low for washi's long kozo fibres); their colour (default a quarter of the way from `surface.color` to white) |
| `formation` | Paper. The cloudy clumping of the fibres into thicker and thinner patches (default 0.4) |
| `tooth`, `cockle` | Paper. The fine grain of the face (default 0.5); the sheet's large, gentle waviness (default 0.2) |
| `flecks`, `fleckColor` | Paper. Dark slivers of bark and unbleached fibre, as in kraft (default 0, `#3a2a1c`) |
| `inclusions`, `inclusionColor` | Paper. Bits of petal, leaf and thread laid into the sheet (default 0, `#8a4a3a`; some take a dried-leaf hue) |
| `laid` | Paper. Laid and chain lines left by the wires of the mould (default 0) |
| `corrugation`, `flutes` | Paper. Flutes showing through the liner, as in cardboard (default 0); flutes per unit, 4 to 60 (default 14) |
| `deckle` | Paper. A ragged, feathered edge, the sheet thinner toward it, round a shape whose UVs are the sheet (default 0) |
| `foil`, `foilColor` | Paper. A foil-stamped seal in the middle of the sheet, debossed and mirror-bright (default 0, `#d4a640`) |
| `grain`, `grainSize` | Leather. The pebbled grain: rounded cells with folds between them (default 0.6); cells per unit, 4 to 300 (default 45) |
| `creases`, `pores` | Leather. Wrinkles that open the folds between cells into lines (default 0.4); hair follicles, small pits in the cells (default 0.4) |
| `polish` | Leather. High points burnished by use: glossier and a little darker (default 0.2) |
| `nap`, `napAngle` | Leather. A short raised nap (suede, nubuck): no gloss, its shade turning with the way it was brushed, in patches brushed the other way (default 0); the brushing's direction in degrees, 0 to 360 (default 90) |
| `tiles`, `tileSize`, `tileRound` | Leather. Embossed tiles raised in the middle with deep grooves between, as on crocodile: large near-square tiles down the middle of the sheet, each column toward the sides a little narrower than the last, the tiles growing smaller and rounder and their rows staggered, down to small round scales a third the size (gradually, with no seam between zones), each with its sense-organ pore (default 0); tiles per unit, 1 to 40 (default 6); 0 square to 1 round (default 0.4) |
| `tileWear` | Leather. The glaze worn through on the high middles of the tiles in patches, paler and duller there (default 0) |
| `mottle`, `mottleColor` | Both. Uneven tone in soft blotches, as on parchment and vellum (default 0, `#8a6a44`) |
| `translucency` | Both. Light carried a little past the shadow line, as through washi or vellum (default 0) |

In code, `validateSheet` checks a structure and `sheetParams` lays it out for the shader (both, with `SHEETS`, from `@natural-textures/core/sheet`, which also registers the two and their checks with `createMaterial`); the shader code is documented in `packages/core/src/tsl/sheet.ts`.

## Picture

A preset with `picture` is shown as a relief panel carved from its picture (the studio picks the panel itself and offers no other shape): the height is baked in the page from the picture's shading, as for Your picture (`apps/studio/src/bake.ts`), smoothed, and built into the same displaced panel as the `relief` specimen (Relief panels, above), coloured by the picture and lit by the stage, with the pointer's spotlight sweeping across it. The panel still turns when dragged. Files are names in the preset folder, written by `scripts/make-relief.mjs`-style scripts or `texture-bake normal`.

```json
"picture": { "map": "color.webp", "normal": "normal.webp", "gloss": 0.2, "relief": 1, "aspect": 1 }
```

| Field | Meaning |
|---|---|
| `map` (required) | The picture's colours |
| `normal` | A normal map baked from it, for `createSurfaceMaterial` and the downloaded maps (the studio carves the panel from the picture itself) |
| `gloss` | 0 matte to 1 gilt or wax, 0 to 1 |
| `relief` | How deep the panel is carved, 0 to 1 (the studio uses 0.6 of it as the panel's `relief.depth`) |
| `aspect` | Width over height, 0.2 to 5; 1 if left out |

In code, `createSurfaceMaterial` (see `packages/core/src/surface.ts`) still makes the older flat material, a picture lit as if it had depth, from the loaded textures; `createRelief(undefined, { picture })` from `@natural-textures/core/relief` makes the panel.

## Assets

Maps sit beside `preset.json`. Each one must be listed in `PROVENANCE.json` at the repo root:

```json
{ "assets": { "materials/stone/slate/normal.webp": { "source": "Photographed by the contributor, baked with texture-bake", "licence": "CC0" } } }
```

`poster.webp` in a material folder is written by the gate (a 480px picture of the stage, under 30 KB) and listed in `PROVENANCE.json` by it; do not edit it by hand.

A material folder must stay under 400 KB.
