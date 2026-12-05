// Feathers seen close (`structure.type` "plumage"): what its fields mean, how they are checked, and the numbers
// tsl/plumage.ts reads. Pure: no three.js. Kept in the plumage entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/plumage.ts for each one's make and its sources. */
export const PLUMAGE_KINDS = ['down', 'vane'] as const;
export type PlumageKind = (typeof PLUMAGE_KINDS)[number];

/** A bed of down, or vane feathers (flight or tail) laid side by side. `surface.color` is the body (the down, the
 * vane), `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface PlumageStructure {
  type: 'plumage';
  kind: PlumageKind;
  /** Features per unit: tufts, feathers across. Default by kind. */
  scale?: number;
  /** How much neighbouring tufts and feathers differ in tone. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the feathers run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Down: how deep the loft. Default 0.6. */
  loft?: number;
  /** Down: how far the darker middle of each tuft spreads. Default 0.4. */
  core?: number;
  /** Vane: splits where the barbs have parted. Default 0.3. */
  splits?: number;
  /** Vane: dark chevron bars across the vane (a pheasant's tail). Default 0. */
  bars?: number;
  /** Vane: how far the colour shades to the second along the feather (a macaw's). Default 0. */
  shift?: number;
  /** Vane: a sheen toward grazing angles. Default 0.2. */
  gloss?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, its own fields)
const MAKE: Record<PlumageKind, KindMake> = {
  down: { d: 'PL_DOWN', k: 5, c: ['#9a948a', '#ffffff', '#3a3632'], sh: 0.8, tl: 0.4, f: [['loft', 0.6], ['core', 0.4]] },
  vane: { d: 'PL_VANE', k: 1.2, c: ['#2a5aa8', '#f0e8d8', '#100c0a'], an: true, tl: 0.2, f: [['splits', 0.3], ['bars', 0], ['shift', 0], ['gloss', 0.2]] },
};

/** A plumage structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function plumageParams(s: PlumageStructure, color: string, roughness: number): LivingParams {
  const kind = PLUMAGE_KINDS.includes(s.kind) ? s.kind : 'down';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (a barred vane, a pheasant's: its bars broken barb by barb, its sheen and its downy base, compiled in only there)
  if (kind === 'vane' && p.v[1][1] > 0) p.define += '\n#define PL_BARRED';
  return p;
}

const UNIT = 'variation direction translucency loft core splits bars shift gloss'.split(' ');

/** What is wrong with a plumage structure, one line each; empty when it is sound. */
export function validatePlumage(s: Record<string, unknown>): string[] {
  return validateLiving(s, PLUMAGE_KINDS, UNIT, [0.2, 100]);
}
