// Rope, twine, basketry and netting (`structure.type` "cordage"): what its fields mean, how they are checked, and the
// numbers tsl/cordage.ts reads. Pure: no three.js. Kept in the cordage entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/cordage.ts for each one's make and its sources. */
export const CORDAGE_KINDS = ['rope', 'twine', 'wicker', 'mat', 'net'] as const;
export type CordageKind = (typeof CORDAGE_KINDS)[number];

/** Three-strand rope (on the knot), turns of two-ply twine, a willow basket's randing, a plaited rush mat or a knotted
 * fishing net (on the drape). `surface.color` is the fibre, rods or strips, `surface.roughness` its own. Values 0 to
 * 1; each kind field is read only by the kinds named. */
export interface CordageStructure {
  type: 'cordage';
  kind: CordageKind;
  /** Features per unit: the rope's lay, turns of twine, stakes, strips, meshes. Default by kind. */
  scale?: number;
  /** How much neighbouring strands, turns, rods and strips differ in tone. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the cords, rods or strips run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default 0. */
  translucency?: number;
  /** Rope: stray fibres. Twine: how tightly the plies twist. Wicker: how thick the rods are. Net: how thick the twine
   * is. Default 0.5. */
  fibres?: number;
  /** Twine: turns laid across the others. Net: bars broken and frayed. Mat: gaps between the strips. Default by kind. */
  breaks?: number;
  /** Twine: hairs standing off it. Default 0.5. */
  hairs?: number;
}

// (each kind's make: its define, whether read in the UVs, features per unit, other colours, sheen, whether it cuts
// its outline, its own fields)
const MAKE: Record<CordageKind, KindMake> = {
  rope: { d: 'CD_ROPE', uv: true, k: 2, c: [0.8, '#e8dcc0', '#2a2014'], sh: 0.4, f: [['fibres', 0.5]] },
  twine: { d: 'CD_TWINE', k: 11, c: [0.8, '#e0d0a8', '#1e160e'], sh: 0.5, f: [['fibres', 0.5], ['breaks', 0.15], ['hairs', 0.5]] },
  wicker: { d: 'CD_WICKER', k: 6, c: ['#6a4428', '#8a8a62', '#140e08'], f: [['fibres', 0.5]] },
  mat: { d: 'CD_MAT', k: 9, c: ['#8a9a5a', '#c8b47a', '#1a160c'], f: [['fibres', 0.5], ['breaks', 0.3]] },
  net: { d: 'CD_NET', uv: true, k: 6, c: [0.6, '#5a6a6a', '#000000'], sh: 0.3, cut: true, f: [['fibres', 0.5], ['breaks', 0.4]] },
};

/** A cordage structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function cordageParams(s: CordageStructure, color: string, roughness: number): LivingParams {
  const kind = CORDAGE_KINDS.includes(s.kind) ? s.kind : 'rope';
  return livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
}

const UNIT = 'variation direction translucency fibres breaks hairs'.split(' ');

/** What is wrong with a cordage structure, one line each; empty when it is sound. */
export function validateCordage(s: Record<string, unknown>): string[] {
  return validateLiving(s, CORDAGE_KINDS, UNIT, [0.2, 100]);
}
