// Leathers whose surface is more than grain (`structure.type` "tanned"): what its fields mean, how they are checked,
// and the numbers tsl/tanned.ts reads. Pure: no three.js. Kept in the tanned entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/tanned.ts for each one's make and its sources. */
export const TANNED_KINDS = ['ostrich', 'tooled'] as const;
export type TannedKind = (typeof TANNED_KINDS)[number];

/** Ostrich leather or tooled (carved) leather. `surface.color` is the body (the dyed or tanned hide),
 * `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface TannedStructure {
  type: 'tanned';
  kind: TannedKind;
  /** Features per unit: follicles, scrolls. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the hide or the design runs, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default 0. */
  translucency?: number;
  /** Ostrich: the share of sites with a quill follicle. Default 0.7. */
  quills?: number;
  /** Ostrich: how dense the crown area is against the flanks. Default 0.5. */
  crown?: number;
  /** Ostrich: the pebbled grain between follicles. Default 0.5. */
  grain?: number;
  /** Ostrich: the follicles' tops burnished. Default 0.4. */
  polish?: number;
  /** Tooled: the stippled matting over the background. Default 0.7. */
  matting?: number;
  /** Tooled: the dark antique stain in the cuts and hollows. Default 0.6. */
  antique?: number;
  /** Tooled: seeder stamps in the design. Default 0.3. */
  stamps?: number;
  /** Tooled: spiral scrolls cut into the design. Default 0.4. */
  scrolls?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, its own fields)
const MAKE: Record<TannedKind, KindMake> = {
  ostrich: { d: 'TN_OSTRICH', k: 5, c: ['#4a2614', '#c88a52', '#160a04'], f: [['quills', 0.7], ['crown', 0.5], ['grain', 0.5], ['polish', 0.4]] },
  tooled: { d: 'TN_TOOLED', k: 3, c: ['#2a160a', '#d8a870', '#0e0804'], f: [['matting', 0.7], ['antique', 0.6], ['stamps', 0.3], ['scrolls', 0.4]] },
};

/** A tanned structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function tannedParams(s: TannedStructure, color: string, roughness: number): LivingParams {
  const kind = TANNED_KINDS.includes(s.kind) ? s.kind : 'ostrich';
  return livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
}

const UNIT = 'variation direction translucency quills crown grain polish matting antique stamps scrolls'.split(' ');

/** What is wrong with a tanned structure, one line each; empty when it is sound. */
export function validateTanned(s: Record<string, unknown>): string[] {
  return validateLiving(s, TANNED_KINDS, UNIT, [0.2, 100]);
}
