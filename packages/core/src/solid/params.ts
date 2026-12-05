// A stone, wood or metal structure as the numbers tsl/solid.ts reads, defaults filled in. Pure: no three.js.
import { FINISHES, type SolidStructure, type StoneStructure, type MetalStructure } from '../solid';

/** What the shader is given: four colours (#rrggbb) and three groups of four numbers, laid out as tsl/solid.ts reads them. */
export interface SolidParams {
  colors: [string, string, string, string];
  a: [number, number, number, number];
  b: [number, number, number, number];
  d: [number, number, number, number];
  /** Diffuse wrap for subsurface softness, 0 for none. */
  wrap: number;
  /** A clear gloss coat to add (lacquer), 0 for none. */
  clearcoat: number;
  /** Stone's newer parts (tsl/earth.ts): the defines to compile in, six vec4s (uStE..uStJ) and six colours (uStK0..5). */
  ex?: { defines: string[]; v: number[][]; colors: string[]; translucency: number };
  /** Metal's newer parts (tsl/forge.ts): the defines to compile in, four vec4s (uMtE..uMtH) and a colour (uMtK0). */
  mx?: { defines: string[]; v: number[][]; colors: string[] };
}

// (metal's newer parts: each field, the define that compiles its code in)
const MX: [keyof MetalStructure, string][] = [['film', 'MT_FILM'], ['grain', 'MT_GRAIN'], ['damascus', 'MT_DAMASCUS'], ['leaf', 'MT_LEAF'], ['wearThrough', 'MT_THROUGH'], ['smudges', 'MT_SMUDGE']];
function metalEx(s: MetalStructure): SolidParams['mx'] {
  const defines = MX.filter(([k]) => ((s[k] as number) ?? 0) > 0).map(([, d]) => d);
  if (!defines.length) return undefined;
  return {
    defines: ['MT_X', ...defines],
    v: [
      [s.film ?? 0, s.filmThickness ?? 60, s.filmVariation ?? 10, s.filmRecess ?? 0],
      [s.grain ?? 0, s.grainSize ?? 200, s.damascus ?? 0, s.damascusSize ?? 10],
      [s.leaf ?? 0, s.leafSize ?? 5, s.wrinkles ?? 0.3, s.wearThrough ?? 0],
      [s.wornMetal ?? 0, s.smudges ?? 0, 0, 0],
    ],
    colors: [s.wornColor ?? '#8a3a24'],
  };
}
const MUNIT = 'film filmRecess grain damascus leaf wrinkles wearThrough wornMetal smudges';
const MRANGE = 'filmThickness:0:600 filmVariation:0:300 grainSize:10:2000 damascusSize:1:60 leafSize:1:40';

// (stone's newer parts: each field, the define that compiles its code in; then their packing into six vec4s)
const EX: [keyof StoneStructure, string][] = [['aggregate', 'ST_AGG'], ['voids', 'ST_VOIDS'], ['bands', 'ST_BANDS'], ['granular', 'ST_GRAN'], ['sparkle', 'ST_GRAN'],
  ['ripples', 'ST_RIPPLE'], ['clods', 'ST_CLODS'], ['cracks', 'ST_CRACKS'], ['trowel', 'ST_TROWEL'], ['boards', 'ST_BOARDS'], ['facets', 'ST_FACETS']];
function stoneEx(s: StoneStructure): SolidParams['ex'] {
  const defines = [...new Set(EX.filter(([k]) => ((s[k] as number) ?? 0) > 0).map(([, d]) => d))];
  const translucency = s.translucency ?? 0;
  if (!defines.length && !translucency) return undefined;
  const ac = s.aggregateColors?.length ? s.aggregateColors : ['#d8d4cc', '#8a8580', '#4a4744', '#b9a089'];
  return {
    defines: defines.length ? ['ST_X', ...defines] : [],
    v: [
      [s.aggregate ?? 0, s.aggregateSize ?? 12, s.skin ?? 0, s.proud ?? 0],
      [s.voids ?? 0, s.voidSize ?? 20, s.voidStretch ?? 0, s.voidFill ?? 0],
      [s.bands ?? 0, s.crossBed ?? 0, s.granular ?? 0, s.sparkle ?? 0],
      [s.ripples ?? 0, s.rippleSize ?? 6, s.clods ?? 0, s.clodSize ?? 5],
      [s.cracks ?? 0, s.crackSize ?? 3, s.trowel ?? 0, s.boards ?? 0],
      [s.boardWidth ?? 5, s.facets ?? 0, s.facetSize ?? 4, translucency],
    ],
    colors: [0, 1, 2, 3].map((i) => ac[i % ac.length]).concat(s.bandColor ?? '#c9b49a', s.fillColor ?? '#efe9dc'),
    translucency,
  };
}

const UNIT = 'aggregate skin proud voids voidStretch voidFill bands crossBed granular sparkle ripples clods cracks trowel boards facets translucency';
const RANGE = 'aggregateSize:1:100 voidSize:2:200 rippleSize:1:40 clodSize:1:40 crackSize:0.5:40 boardWidth:1:30 facetSize:1:40';
const HEX = /^#[0-9a-f]{6}$/i;
/** What is wrong with stone's or metal's newer fields, one line each (the base's validateSolid checks the older ones). */
export function validateStoneEx(s: Record<string, unknown>): string[] {
  const metal = s.type === 'metal';
  if (s.type !== 'stone' && !metal) return [];
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  for (const k of (metal ? MUNIT : UNIT).split(' ')) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  for (const r of (metal ? MRANGE : RANGE).split(' ')) { const [k, lo, hi] = r.split(':'); if (bad(k, +lo, +hi)) e.push(`structure.${k} must be ${lo} to ${hi}`); }
  for (const k of metal ? ['wornColor'] : ['bandColor', 'fillColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  if (metal) return e;
  const a = s.aggregateColors;
  if (a !== undefined && !(Array.isArray(a) && a.length >= 1 && a.length <= 4 && a.every((c) => HEX.test(String(c))))) e.push('structure.aggregateColors must be one to four #rrggbb colours');
  return e;
}

/** A solid structure as shader inputs, filling in the defaults. `color` and `roughness` are the surface's. */
export function solidParams(s: SolidStructure, color: string, roughness: number): SolidParams {
  if (s.type === 'stone') {
    const [g1, g2] = s.grainColors ?? ['#c9a99a', '#2a2a2c'];
    return {
      colors: [color, s.veinColor ?? '#6d6f73', g1, g2],
      a: [s.scale ?? 2, s.veins ?? 0, s.warp ?? 0.5, s.grain ?? 0],
      b: [s.grainSize ?? 60, s.mica ?? 0, s.layers ?? 0, s.cleft ?? 0],
      d: [s.polish ?? 0, roughness, 0, 0],
      wrap: Math.max((s.subsurface ?? 0) * 0.6, (s.translucency ?? 0) * 0.8),
      clearcoat: 0,
      ex: stoneEx(s),
    };
  }
  if (s.type === 'wood') {
    const finish = FINISHES.indexOf(s.finish ?? 'raw');
    return {
      colors: [s.earlyColor ?? color, s.lateColor ?? color, color, color],
      a: [s.ringsPerUnit, s.warp ?? 0.5, s.figure ?? 0, s.pores ?? 0],
      b: [s.rays ?? 0, s.anisotropy ?? 0.4, finish, 0],
      d: [0, finish === 1 ? roughness * 0.85 : roughness, 0, 0],
      wrap: 0,
      clearcoat: finish === 2 ? 1 : 0,
    };
  }
  return {
    colors: [color, s.patinaColor ?? '#4f9a86', color, color],
    a: [s.brush ?? 0, s.brushScale ?? 600, s.brushStyle === 'circular' ? 1 : 0, s.hammer ?? 0],
    b: [s.hammerSize ?? 8, s.patina ?? 0, s.tarnish ?? 0, 0],
    d: [0, roughness, 0, 0],
    wrap: 0,
    clearcoat: 0,
    mx: metalEx(s),
  };
}
