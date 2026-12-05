// A leaf, petal, fruit or scales structure as the numbers tsl/organic.ts reads, defaults filled in. Pure: no three.js.
import { FRUITS, type OrganicStructure, type ScalesStructure } from '../organic';

/** What the shader is given: five colours (#rrggbb) and two groups of four numbers, laid out as tsl/organic.ts
 * reads them, plus whether the thing is a thin sheet (light through it) and the sheen to switch on. */
export interface OrganicParams {
  /** base (surface.color), then per type: leaf edge, vein, glow, autumn; petal edge, streak, glow, centre;
   * fruit blush, bloom, glow, speck; scales back, patch, -, -. */
  colors: [string, string, string, string, string];
  /** scale, veins | pores | rings, translucency | edge, autumn | streaks | blush | patches */
  a: [number, number, number, number];
  /** picotee | bloom | film, velvet | silver, fruit kind (0 citrus, 1 apple, 2 plum), 0 */
  b: [number, number, number, number];
  /** A thin sheet lit through from behind (leaf, petal), rather than a body lit just past its shadow line. */
  sheet: boolean;
  /** Sheen to switch on (velvet, bloom), and its colour. */
  sheen: number;
  sheenColor: string;
}

/** An organic structure as shader inputs, filling in the defaults. `color` is the surface's. */
export function organicParams(s: OrganicStructure, color: string): OrganicParams {
  const scale = s.scale ?? 1;
  if (s.type === 'leaf') {
    return {
      colors: [color, s.edgeColor ?? color, s.veinColor ?? color, s.glowColor ?? '#b4d23c', s.autumnColor ?? '#c8401a'],
      a: [scale, s.veins ?? 0.6, s.translucency ?? 0.7, s.autumn ?? 0], b: [0, 0, 0, 0], sheet: true, sheen: 0, sheenColor: color,
    };
  }
  if (s.type === 'petal') {
    const edge = s.edgeColor ?? color;
    return {
      colors: [color, edge, s.streakColor ?? edge, s.glowColor ?? color, s.centreColor ?? '#d8a838'],
      a: [scale, s.veins ?? 0.4, s.translucency ?? 0.6, s.streaks ?? 0], b: [s.picotee ?? 0, s.velvet ?? 0.5, 0, 0],
      sheet: true, sheen: s.velvet ?? 0.5, sheenColor: edge,
    };
  }
  if (s.type === 'fruit') {
    const bloom = s.bloom ?? 0, bloomColor = s.bloomColor ?? '#9aa0b8';
    return {
      colors: [color, s.blushColor ?? '#a01818', bloomColor, s.glowColor ?? color, s.speckColor ?? '#e8d89a'],
      a: [scale, s.pores ?? 0.5, s.translucency ?? 0.3, s.blush ?? 0], b: [bloom, 0, FRUITS.indexOf(s.kind), 0],
      sheet: false, sheen: bloom, sheenColor: bloomColor,
    };
  }
  return {
    colors: [color, s.backColor ?? color, s.patchColor ?? '#e05a14', color, color],
    a: [scale, s.rings ?? 0.3, s.edge ?? 0.5, s.patches ?? 0], b: [s.film ?? 0.6, s.silver ?? 0.7, 0, 0],
    sheet: false, sheen: 0, sheenColor: color,
  };
}

/** The scale outlines, in the order tsl/scales.ts numbers them (SC_SHAPE). */
export const SCALE_SHAPES = ['cycloid', 'ctenoid', 'ganoid', 'keeled', 'shell', 'pointed'] as const;
// (per outline: row pitch and radius in scales, how steeply the plate rises to its free edge, how much its rim is
// bevelled down into a gap: overlapping fish scales are thin tilted tiles, ganoid and reptile plates thick and domed)
const SHAPE_TABLE: Record<string, [number, number, number, number]> = {
  cycloid: [0.5, 0.66, 1, 0], ctenoid: [0.5, 0.66, 1, 0], ganoid: [0.5, 0.53, 0.35, 1],
  keeled: [0.5, 0.6, 0.7, 0.6], shell: [0.52, 0.66, 0.8, 0.2], pointed: [0.5, 0.62, 0.9, 0.3],
};

/** What the scales shader is given (organic/scales-node.ts lays them out as tsl/scales.ts reads them). */
export interface ScalesParams {
  shape: number;
  /** scales per UV unit, shape, irregularity, flow */
  a: [number, number, number, number];
  /** cos and sin of the angle, dome, keel */
  b: [number, number, number, number];
  /** ridges, rings, crenulation, grain */
  c: [number, number, number, number];
  /** margin, edge, film, silver */
  d: [number, number, number, number];
  /** wetness, speckles, patches, patchScale */
  e: [number, number, number, number];
  /** tipWear, tipBand, grime, damage */
  f: [number, number, number, number];
  /** slime, bands, spots, bars */
  g: [number, number, number, number];
  /** row pitch, radius, rise, bevel (from the shape) */
  s: [number, number, number, number];
  /** taper rate, belly, stretch, scars */
  h: [number, number, number, number];
  /** plates, the body's girth along v and its least v (set from the mesh), tilt */
  i: [number, number, number, number];
  /** dislocations, grade rate, mottle, the v grade pivots on (set from the mesh) */
  j: [number, number, number, number];
  /** belly, back, patch, speckle, tip, grime */
  colors: [string, string, string, string, string, string];
  /** the spots' and bars' colour */
  mark: string;
}

/** A scales structure as shader inputs, defaults filled in. `color` is the surface's (the belly's). */
export function scalesParams(s: ScalesStructure, color: string): ScalesParams {
  const shape = s.shape ?? 'cycloid', a = ((s.angle ?? 0) * Math.PI) / 180, v = (x: number | undefined, d: number) => x ?? d;
  return {
    shape: SCALE_SHAPES.indexOf(shape),
    a: [6 * v(s.scale, 1), SCALE_SHAPES.indexOf(shape), v(s.irregularity, 0.4), v(s.flow, 0.3)],
    b: [Math.cos(a), Math.sin(a), v(s.dome, 0.5), v(s.keel, shape === 'keeled' ? 0.8 : 0)],
    c: [v(s.ridges, 0.4), v(s.rings, 0.3), v(s.crenulation, 0.4), v(s.grain, 0)],
    d: [v(s.margin, 0.4), v(s.edge, 0.5), v(s.film, 0.6), v(s.silver, 0.7)],
    e: [v(s.wetness, 0), v(s.speckles, 0), v(s.patches, 0), v(s.patchScale, 1)],
    f: [v(s.tipWear, 0), v(s.tipBand, 0), v(s.grime, 0), v(s.damage, 0)],
    g: [v(s.slime, 0), v(s.bands, 0), v(s.spots, 0), v(s.bars, 0)],
    s: SHAPE_TABLE[shape] ?? SHAPE_TABLE.cycloid,
    // (taper as the rate of the exponential map in tsl/scales.ts: at 1, scales a quarter the size 2.8 units on)
    h: [0.5 * v(s.taper, 0), v(s.belly, 0), v(s.stretch, 0), v(s.scars, 0)],
    i: [v(s.plates, 0), 1, 0, v(s.tilt, 0)],
    // (grade as the imaginary part of the same map's rate: at 1, scales a quarter the size 2.8 units across)
    j: [v(s.dislocations, 0), -0.5 * v(s.grade, 0), v(s.mottle, 0), 0],
    colors: [color, s.backColor ?? color, s.patchColor ?? '#e05a14', s.speckleColor ?? '#2f3a1c', s.tipColor ?? '#d8562a', s.grimeColor ?? '#3b4128'],
    mark: s.markColor ?? '#14181c',
  };
}

const UNIT_KEYS = ['irregularity', 'flow', 'dome', 'keel', 'ridges', 'crenulation', 'margin', 'grain', 'wetness', 'speckles', 'tipWear', 'tipBand', 'grime', 'damage', 'slime', 'bands', 'spots', 'bars', 'belly', 'stretch', 'scars', 'plates', 'tilt', 'dislocations', 'mottle'];
/** What is wrong with a scales structure's own fields (those the base validator does not check); empty when sound. */
export function validateScales(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  for (const k of UNIT_KEYS) { const x = s[k]; if (x !== undefined && (typeof x !== 'number' || x < 0 || x > 1)) e.push(`structure.${k} must be 0 to 1`); }
  for (const [k, lo, hi] of [['angle', -180, 180], ['patchScale', 0.2, 5], ['taper', -1, 1], ['grade', -1, 1]] as const) { const x = s[k]; if (x !== undefined && (typeof x !== 'number' || x < lo || x > hi)) e.push(`structure.${k} must be ${lo} to ${hi}`); }
  for (const k of ['speckleColor', 'tipColor', 'grimeColor', 'markColor']) if (s[k] !== undefined && !/^#[0-9a-f]{6}$/i.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  if (s.shape !== undefined && !SCALE_SHAPES.includes(s.shape as never)) e.push(`structure.shape must be one of ${SCALE_SHAPES.join(', ')}`);
  return e;
}
