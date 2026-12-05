// Sawn and weathered wood (`structure.type` "lumber"): what its fields mean, how they are checked, and the numbers
// tsl/lumber.ts reads. Pure: no three.js. Kept in the lumber entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/lumber.ts for each one's make and its sources. */
export const LUMBER_KINDS = ['plank', 'end', 'drift', 'barn', 'spalt', 'parquet', 'shingle', 'osb'] as const;
export type LumberKind = (typeof LUMBER_KINDS)[number];

/** A board of any species with its figure, end grain, driftwood, barn boards, spalted wood, herringbone parquet,
 * split shingles or oriented strand board. `surface.color` is the early wood (or the weathered face), `surface.roughness`
 * its own; colors are the late wood, an accent and the deep colour. Values 0 to 1; each kind field is read only by the
 * kinds named. */
export interface LumberStructure {
  type: 'lumber';
  kind: LumberKind;
  /** Features per unit: the plank's figure, worm holes, boards, zone lines, blocks, courses, flakes. Default by kind. */
  scale?: number;
  /** How much neighbouring years, boards, blocks and flakes differ in tone. Default 0.5. */
  variation?: number;
  /** The late wood (or the weathered undertone), an accent (streaks, paint, stain, moss) and the deep colour (pores,
   * gaps, holes, zone lines). */
  colors?: string[];
  /** The way the grain runs, 0 to 1 of a turn from the right. Default 0.25 (up). */
  direction?: number;
  /** Growth rings per unit, 2 to 60. Default by kind. */
  rings?: number;
  /** Open pores along the grain. Default by kind. */
  pores?: number;
  /** Ray flecks. Default 0.2. */
  rays?: number;
  /** Light scattered through: wraps past the shadow line. Default 0. */
  translucency?: number;
  /** Plank: curl or fiddleback, bands across the grain that take the light in turn. Default 0. */
  curl?: number;
  /** Plank: bird's-eye, small dimples with the rings pulled round them. Default 0. */
  eyes?: number;
  /** Plank: wild swirling figure, the rings pulled about (olive). Default 0. */
  swirl?: number;
  /** Plank: quartersawn, the rings in straight stripes (zebrawood). Default 0. */
  stripe?: number;
  /** Plank: interlocked grain, a ribbon stripe that changes with the view. Default 0. */
  ribbon?: number;
  /** Plank: irregular growth. The pith wanders, so the arches stand off centre, lopsided, crowding and opening; wide
   * and narrow years in runs; the late wood stronger in some years than others. Default 0 (a straight, even log). */
  disorder?: number;
  /** Plank: knots, the rings closing round each, its core dark. Default 0. */
  knots?: number;
  /** End grain: radial drying checks. Default 0.5. */
  checks?: number;
  /** End grain: the saw's kerf marks. Default 0.4. */
  saw?: number;
  /** Driftwood: how deep the soft wood is eroded. Default 0.8. */
  erosion?: number;
  /** Driftwood: worm holes and galleries. Default 0.4. */
  holes?: number;
  /** Driftwood: ridges bleached paler. Default 0.5. */
  bleach?: number;
  /** Barn boards: nails still in (the rest holes), and their rust. Default 0.6. */
  nails?: number;
  /** Barn boards: old paint left in the hollows. Default 0.3. */
  paint?: number;
  /** Barn boards, parquet, shingles: the gaps between. Default 0.5. */
  gaps?: number;
  /** Spalted: black zone lines. Default 0.7. */
  lines?: number;
  /** Spalted: stained and bleached zones. Default 0.5. */
  zones?: number;
  /** Spalted: soft punky patches. Default 0.2. */
  punky?: number;
  /** Parquet: the finish worn dull along the paths. Default 0.4. */
  wear?: number;
  /** Parquet: the blocks' bevelled edges. Default 0.4. */
  bevel?: number;
  /** Shingles: how far each cups across. Default 0.5. */
  cup?: number;
  /** Shingles: moss by the butts. Default 0.3. */
  moss?: number;
  /** OSB: resin-darkened flakes. Default 0.3. */
  resin?: number;
}

// (each kind's make: its define, features per unit, other colours (late wood, accent, deep), clear coat, translucency,
// fibres, its own fields; its rings and pores by default)
const MAKE: Record<LumberKind, KindMake & { r: number; po: number }> = {
  plank: { d: 'LB_PLANK', k: 6, c: [0.62, 1.2, 0.3], an: true, f: [['curl', 0], ['eyes', 0], ['swirl', 0], ['stripe', 0]], r: 9, po: 0.4 },
  end: { d: 'LB_END', k: 1, c: [0.6, 1.2, 0.18], f: [['checks', 0.5], ['saw', 0.4]], r: 14, po: 0 },
  drift: { d: 'LB_DRIFT', k: 5, c: ['#6e6458', '#4a4a3a', '#1e1a16'], f: [['erosion', 0.8], ['holes', 0.4], ['bleach', 0.5]], r: 7, po: 0.2 },
  barn: { d: 'LB_BARN', k: 2, c: ['#7a6450', '#8a2e22', '#120e0c'], f: [['nails', 0.6], ['paint', 0.3], ['gaps', 0.5]], r: 8, po: 0.2 },
  spalt: { d: 'LB_SPALT', k: 2.5, c: [0.85, '#b88a72', '#16120e'], an: true, f: [['lines', 0.7], ['zones', 0.5], ['punky', 0.2]], r: 10, po: 0.15 },
  parquet: { d: 'LB_PARQUET', k: 7, c: [0.65, '#8a5a32', '#1a120c'], an: true, f: [['gaps', 0.5], ['wear', 0.4], ['bevel', 0.4]], r: 26, po: 0.5 },
  shingle: { d: 'LB_SHINGLE', k: 3, c: ['#8a6a4e', '#5a6a2a', '#0e0c0a'], an: true, f: [['cup', 0.5], ['gaps', 0.5], ['moss', 0.3]], r: 16, po: 0.1 },
  osb: { d: 'LB_OSB', k: 5, c: [0.7, 0.55, '#2a1c10'], an: true, f: [['resin', 0.3]], r: 20, po: 0.1 },
};

/** A lumber structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function lumberParams(s: LumberStructure, color: string, roughness: number): LivingParams {
  const kind = LUMBER_KINDS.includes(s.kind) ? s.kind : 'plank';
  const m = MAKE[kind], r = s as unknown as Record<string, unknown>;
  const n = (key: string, d: number) => (typeof r[key] === 'number' ? (r[key] as number) : d);
  const p = livingParams({ direction: 0.25, ...r }, color, roughness, m);
  p.v[0][2] = n('pores', m.po); p.v[0][3] = n('rays', 0.2);
  p.v[2][2] = n('rings', m.r); p.v[2][3] = n('ribbon', 0);
  // (the plank's irregular growth and knots, in uLvD's spare slots)
  // (each only compiled in where it is used: LV_DISORDER, LB_KNOTS)
  if (kind === 'plank') {
    p.v[3][2] = n('knots', 0); p.v[3][3] = n('disorder', 0);
    p.define += `${p.v[3][3] > 0 ? '\n#define LV_DISORDER' : ''}${p.v[3][2] > 0 ? '\n#define LB_KNOTS' : ''}${p.v[1][2] > 0 ? '\n#define LB_SWIRL' : ''}`;
  }
  return p;
}

const UNIT = 'variation direction translucency pores rays curl eyes swirl stripe ribbon disorder knots checks saw erosion holes bleach nails paint gaps lines zones punky wear bevel cup moss resin'.split(' ');

/** What is wrong with a lumber structure, one line each; empty when it is sound. */
export function validateLumber(s: Record<string, unknown>): string[] {
  const e = validateLiving(s, LUMBER_KINDS, UNIT, [0.2, 100]);
  if (s.rings !== undefined && !(typeof s.rings === 'number' && s.rings >= 2 && s.rings <= 60)) e.push('structure.rings must be 2 to 60');
  return e;
}
