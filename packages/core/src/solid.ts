// The hard solids of a preset (`structure.type`: "stone", "wood" or "metal"): what their fields mean, how they are
// checked (the validator needs them, so this is in the base entry). Pure: no three.js, no WebGL, so it is tested on its
// own. The shader's colours and numbers are solid/params.ts, the shading tsl/solid.ts; solid/node.ts joins them.

/** Stone: marble veins, granite crystals, slate bedding and cleft. Values run 0 to 1 unless noted. */
export interface StoneStructure {
  type: 'stone';
  /** How large the veins, clouds and bands are: features per unit, 0.2 to 20. Default 2. */
  scale?: number;
  /** Strength of the veins (marble). Default 0. */
  veins?: number;
  veinColor?: string;
  /** How far the veins wander and fold. Default 0.5. */
  warp?: number;
  /** Strength of the crystal speckle (granite). Default 0. */
  grain?: number;
  /** Crystals per unit, 4 to 400. Default 60. */
  grainSize?: number;
  /** The two grain minerals besides the body colour: [light, dark]. */
  grainColors?: string[];
  /** Share of the dark crystals that are glossy mica. Default 0. */
  mica?: number;
  /** Bedding: faint parallel bands (slate). Default 0. */
  layers?: number;
  /** Cleft: the low, stepped relief of a split face. Default 0. */
  cleft?: number;
  /** 0 honed or split, 1 polished mirror-flat. Default 0. */
  polish?: number;
  /** Softness of light through the stone's edge (marble): diffuse light wrapped past the shadow line. Default 0. */
  subsurface?: number;
  // The fields below are drawn and checked by the solid entry (tsl/earth.ts, solid/params.ts), not the base.
  /** Aggregate: angular chips of stone or glass of two sizes in a matrix (terrazzo, concrete, pebbles in soil). Default 0. */
  aggregate?: number;
  /** Large chips per unit, 1 to 100. Default 12. */
  aggregateSize?: number;
  /** One to four chip colours. */
  aggregateColors?: string[];
  /** How far a skin of cement paste covers the chips: 0 cut flat and polished (terrazzo), 1 hidden under it (cast concrete). Default 0. */
  skin?: number;
  /** How far the chips stand out, rounded (pebbles, exposed aggregate). Default 0. */
  proud?: number;
  /** Voids: holes of many sizes (bugholes, vesicles, travertine's pores). Default 0. */
  voids?: number;
  /** Large voids per unit, 2 to 200. Default 20. */
  voidSize?: number;
  /** 0 round, 1 drawn out long along the bedding. Default 0. */
  voidStretch?: number;
  /** Share of the voids filled flush with fillColor. Default 0. */
  voidFill?: number;
  fillColor?: string;
  /** Bands: laminae of differing tone in bandColor (travertine, onyx, sandstone). Default 0. */
  bands?: number;
  bandColor?: string;
  /** Cross-bedding: the bands in sets, each set's laminae leaning at its own angle. Default 0. */
  crossBed?: number;
  /** Granular: grains as rounded domes with dark pores between, coloured as the crystals (grainSize, grainColors). Default 0. */
  granular?: number;
  /** Share of the grains that are flat glassy facets and glint. Default 0. */
  sparkle?: number;
  /** Wind ripples, a long gentle slope and a steep lee. Default 0. */
  ripples?: number;
  /** Ripples per unit, 1 to 40. Default 6. */
  rippleSize?: number;
  /** Clods: lumps with cracks between, pale dry tops, dark damp hollows (soil). Default 0. */
  clods?: number;
  /** Clods per unit, 1 to 40. Default 5. */
  clodSize?: number;
  /** Hairline cracks in a network of segments. Default 0. */
  cracks?: number;
  /** Crack cells per unit, 0.5 to 40. Default 3. */
  crackSize?: number;
  /** Soft trowelled sheen in sweeping arcs. Default 0. */
  trowel?: number;
  /** Board marks: the grain and joints of timber formwork printed in. Default 0. */
  boards?: number;
  /** Boards per unit, 1 to 30. Default 5. */
  boardWidth?: number;
  /** Conchoidal facets: shell-shaped hollows with sharp arrises (obsidian, flint). Default 0. */
  facets?: number;
  /** Facets per unit, 1 to 40. Default 4. */
  facetSize?: number;
  /** Light carried through the stone and out toward the viewer (jade, onyx, alabaster). Default 0. */
  translucency?: number;
}

export const FINISHES = ['raw', 'oiled', 'lacquered'] as const;

/** Wood: growth rings, pores and rays round a tree axis. */
export interface WoodStructure {
  type: 'wood';
  /** Growth rings per unit, 2 to 80. */
  ringsPerUnit: number;
  /** The pale wood laid down early in each year. Defaults to surface.color. */
  earlyColor?: string;
  /** The darker, denser band at the end of each year. */
  lateColor?: string;
  /** How irregular the ring spacing is. Default 0.5. */
  warp?: number;
  /** Figure: ripple and colour streaks across the grain (figured walnut). Default 0. */
  figure?: number;
  /** Open pores streaked along the grain (oak, ash). Default 0. */
  pores?: number;
  /** Rays: pale, glossy flecks across the rings (oak). Default 0. */
  rays?: number;
  /** How far the highlight is stretched across the fibres. Default 0.4. */
  anisotropy?: number;
  /** `raw`, `oiled` (deeper colour, soft sheen) or `lacquered` (a clear gloss coat). Default raw. */
  finish?: (typeof FINISHES)[number];
}

export const BRUSHES = ['linear', 'circular'] as const;

/** Metal: brushing, hammering, tarnish and patina. */
export interface MetalStructure {
  type: 'metal';
  /** Strength of the brushed grooves and their stretched highlight. Default 0. */
  brush?: number;
  /** `linear` (along x) or `circular` (round the z axis). Default linear. */
  brushStyle?: (typeof BRUSHES)[number];
  /** Brush lines per unit, 20 to 4000. Default 600. */
  brushScale?: number;
  /** Depth of hammered dimples. Default 0. */
  hammer?: number;
  /** Dimples per unit, 1 to 60. Default 8. */
  hammerSize?: number;
  /** Tarnish: the metal darkened in patches, still metallic. Default 0. */
  tarnish?: number;
  /** Patina cover: a matte crust in hollows and patches, bare metal on raised parts. Default 0. */
  patina?: number;
  patinaColor?: string;
  // The fields below are drawn and checked by the solid entry (tsl/forge.ts, solid/params.ts), not the base.
  /** Film: a thin oxide or sulphide coloured by interference (temper colours, blueing, a silver's tarnish). Default 0. */
  film?: number;
  /** The film's thickness in nanometres, 0 to 600: about 40 straw, 50 purple, 60 to 70 blue. Default 60. */
  filmThickness?: number;
  /** How far the thickness wanders over the surface, in nanometres, 0 to 300. Default 10. */
  filmVariation?: number;
  /** How much thicker the film grows in recesses, where it is never rubbed. Default 0. */
  filmRecess?: number;
  /** Grain: a sand-cast or bead-blasted skin of rounded grains and pits. Default 0. */
  grain?: number;
  /** Grains per unit, 10 to 2000. Default 200. */
  grainSize?: number;
  /** Damascus: layers of two steels folded, forged and etched dark and bright. Default 0. */
  damascus?: number;
  /** Layers per unit, 1 to 60. Default 10. */
  damascusSize?: number;
  /** Leaf: squares of beaten leaf laid in overlapping rows over a bole. Default 0. */
  leaf?: number;
  /** Leaves per unit, 1 to 40. Default 5. */
  leafSize?: number;
  /** Wrinkles: fine creases in the leaf. Default 0.3. */
  wrinkles?: number;
  /** How far rubbing on edges and high points wears the finish through to wornColor. Default 0. */
  wearThrough?: number;
  /** What is under the finish: gold leaf's red bole, an anodised part's bare aluminium. Default #8a3a24. */
  wornColor?: string;
  /** 1 when what is worn through to is metal (bare aluminium), 0 when not (bole). Default 0. */
  wornMetal?: number;
  /** Fingerprints and wiped smears of skin oil: a milky haze that blurs the reflection (tsl/smudge.ts). Default 0. */
  smudges?: number;
}

export type SolidStructure = StoneStructure | WoodStructure | MetalStructure;
export const SOLIDS = ['stone', 'wood', 'metal'] as const;

const HEX = /^#[0-9a-f]{6}$/i;
const UNITS: Record<string, string[]> = {
  stone: ['veins', 'warp', 'grain', 'mica', 'layers', 'cleft', 'polish', 'subsurface'],
  wood: ['warp', 'figure', 'pores', 'rays', 'anisotropy'],
  metal: ['brush', 'hammer', 'tarnish', 'patina'],
};
const RANGES: Record<string, [string, number, number, boolean][]> = {
  stone: [['scale', 0.2, 20, false], ['grainSize', 4, 400, false]],
  wood: [['ringsPerUnit', 2, 80, true]],
  metal: [['brushScale', 20, 4000, false], ['hammerSize', 1, 60, false]],
};
const COLOURS: Record<string, string[]> = { stone: ['veinColor'], wood: ['earlyColor', 'lateColor'], metal: ['patinaColor'] };

/** What is wrong with a stone, wood or metal structure, one line each; empty when it is sound. */
export function validateSolid(s: Record<string, unknown>): string[] {
  const e: string[] = [], type = String(s.type);
  for (const k of UNITS[type] ?? []) { const v = s[k]; if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 1)) e.push(`structure.${k} must be 0 to 1`); }
  for (const [k, lo, hi, need] of RANGES[type] ?? []) {
    const v = s[k];
    if ((v !== undefined || need) && (typeof v !== 'number' || !(v >= lo && v <= hi))) e.push(`structure.${k} must be ${lo} to ${hi}`);
  }
  for (const k of COLOURS[type] ?? []) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  if (type === 'stone' && s.grainColors !== undefined) {
    const g = s.grainColors;
    if (!Array.isArray(g) || g.length !== 2 || !g.every((c) => HEX.test(String(c)))) e.push('structure.grainColors must be two #rrggbb colours');
  }
  if (type === 'wood' && s.finish !== undefined && !FINISHES.includes(s.finish as never)) e.push(`structure.finish must be one of ${FINISHES.join(', ')}`);
  if (type === 'metal' && s.brushStyle !== undefined && !BRUSHES.includes(s.brushStyle as never)) e.push(`structure.brushStyle must be one of ${BRUSHES.join(', ')}`);
  return e;
}
