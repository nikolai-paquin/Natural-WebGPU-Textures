// Fired clay and glaze (`structure.type` "clay" or "glaze"): what their fields mean, how they are checked, and the
// numbers tsl/ceramic.ts reads. Pure: no three.js. Kept in the ceramic entry, validator included (registered with the
// structure, so the base entry carries none of it).

/** Fired clay, bare: terracotta, brick, raku's burnt body. Values run 0 to 1 unless noted. */
export interface ClayStructure {
  type: 'clay';
  /** How large the tone's drifts and clouds are: features per unit, 0.2 to 20. Default 2. */
  scale?: number;
  /** Colour wandering with the kiln's flame, toward flashColor. Default 0.3. */
  firing?: number;
  flashColor?: string;
  /** Grog: crushed fired clay mixed in, angular grains standing proud or plucked out. Default 0.3. */
  grog?: number;
  /** Grog grains per unit, 10 to 400. Default 80. */
  grogSize?: number;
  grogColor?: string;
  /** Sand: fine pale and dark specks and grit. Default 0.5. */
  grit?: number;
  /** Salts bloomed white on the surface, low down and in hollows. Default 0. */
  efflorescence?: number;
  /** Wire-cut drag marks: striations along x and grooves torn behind caught grains (brick). Default 0. */
  drag?: number;
  /** Smoke: carbon soaked into the open clay in dark clouds (raku). Default 0. */
  smoke?: number;
}

/** A glass coat over a clay body: porcelain, celadon, crackle glaze, raku. `surface.color` is the glaze's colour (at
 * the coat's usual thickness over white), `surface.roughness` its gloss. */
export interface GlazeStructure extends Omit<ClayStructure, 'type'> {
  type: 'glaze';
  /** The clay body under the coat. Default #ece6da (porcelain). */
  bodyColor?: string;
  /** How thick the coat is: 0 a thin wash, 1 thick. Default 0.7. */
  coat?: number;
  /** 0 clear (the body shows through, tinted by thickness), 1 opaque. Default 0.3. */
  opacity?: number;
  /** How far the glaze pools, deeper in colour, in hollows and grooves. Default 0.5. */
  pooling?: number;
  /** How far it breaks thin, the body showing, over edges and ridges. Default 0.5. */
  thinEdges?: number;
  /** Soft drips where the glaze sagged in the kiln. Default 0. */
  runs?: number;
  /** Pinholes: small craters where bubbles burst through. Default 0.2. */
  pinholes?: number;
  /** Crackle: the coat crazed in a network of stained cracks at two scales. Default 0. */
  crackle?: number;
  /** Large crackle cells per unit, 1 to 80. Default 10. */
  crackleSize?: number;
  crackleColor?: string;
  /** Lustre: patches of iridescent metallic film (raku copper). Default 0. */
  lustre?: number;
  lustreColor?: string;
  /** Share of the surface left bare, the glaze crawled back from it. Default 0. */
  bare?: number;
  /** Throwing rings: the potter's low spiral ridges round the upright axis, the glaze pooling in them. Default 0. */
  throwing?: number;
}

export type CeramicStructure = ClayStructure | GlazeStructure;
export const CERAMICS = ['clay', 'glaze'] as const;

/** What the shader is given (see tsl/ceramic.ts for the layout) and the defines to compile in. */
export interface CeramicParams {
  colors: [string, string, string, string, string, string];
  v: [number, number, number, number][];
  defines: string[];
}

/** A clay or glaze structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function ceramicParams(s: CeramicStructure, color: string, roughness: number): CeramicParams {
  const g = s.type === 'glaze' ? s : ({} as Partial<GlazeStructure>);
  const glaze = s.type === 'glaze';
  const grog = s.grog ?? 0.3, drag = s.drag ?? 0, crackle = g.crackle ?? 0, pin = glaze ? (g.pinholes ?? 0.2) : 0, throwing = g.throwing ?? 0;
  return {
    colors: [color, glaze ? (g.bodyColor ?? '#ece6da') : color, s.flashColor ?? '#6e3b22', s.grogColor ?? '#d9b79a', g.crackleColor ?? '#3a2f28', g.lustreColor ?? '#b87333'],
    v: [
      [s.scale ?? 2, s.firing ?? 0.3, grog, s.grogSize ?? 80],
      [s.grit ?? 0.5, s.efflorescence ?? 0, drag, s.smoke ?? 0],
      [glaze ? (g.coat ?? 0.7) : 0, g.opacity ?? 0.3, g.pooling ?? 0.5, g.thinEdges ?? 0.5],
      [g.runs ?? 0, pin, crackle, g.crackleSize ?? 10],
      [g.lustre ?? 0, g.bare ?? 0, throwing, roughness],
    ],
    defines: [[glaze, 'CE_GLAZE'], [grog > 0, 'CE_GROG'], [drag > 0, 'CE_DRAG'], [glaze && crackle > 0, 'CE_CRACKLE'], [pin > 0, 'CE_PIN'], [throwing > 0, 'CE_THROW']]
      .filter(([on]) => on).map(([, d]) => d as string),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
// (per type: the 0 to 1 fields, the ranged fields as name:low:high, the colours)
const CLAY = ['firing grog grit efflorescence drag smoke', 'scale:0.2:20 grogSize:10:400', 'flashColor grogColor'];
const GLAZE = ['coat opacity pooling thinEdges runs pinholes crackle lustre bare throwing', 'crackleSize:1:80', 'bodyColor crackleColor lustreColor'];

/** What is wrong with a clay or glaze structure, one line each; empty when it is sound. */
export function validateCeramic(s: Record<string, unknown>): string[] {
  const e: string[] = [], specs = s.type === 'glaze' ? [CLAY, GLAZE] : [CLAY];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  for (const [units, ranges, colours] of specs) {
    for (const k of units.split(' ')) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
    for (const r of ranges.split(' ')) { const [k, lo, hi] = r.split(':'); if (bad(k, +lo, +hi)) e.push(`structure.${k} must be ${lo} to ${hi}`); }
    for (const k of colours.split(' ')) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  }
  return e;
}
