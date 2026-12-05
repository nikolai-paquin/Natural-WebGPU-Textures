// What the three made-surface entries (floor, polymer, technical) share on the three.js-free side: the fields every
// made kind may read besides its own, and how they are packed into the living numbers' free places (tsl/made.ts reads
// them). Pure: no three.js.
import { livingParams, validateLiving, type KindMake, type LivingParams } from './params';

/** The fields every made kind may read besides its own. Values 0 to 1 unless noted. */
export interface MadeFields {
  /** Features per unit. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in size, tone and place. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Grains, facets or a grating that catch a light (sandpaper's grit, a holographic foil). Default by kind. */
  sparkle?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** The marks of use: heel and rubber scuffs, rubbed and dulled paths, smudges. Default by kind. */
  scuffs?: number;
  /** Light carried through the body and out again (silicone, latex, a resin), in the body's colour. Default by kind. */
  glow?: number;
}

/** One made kind's make: the living make, then its sparkle, scuffs and glow by default, whether its clear coat's gloss
 * varies pixel by pixel (lvCoat), and the glint's exponent. */
export type MadeMake = KindMake & { sp?: number; sc?: number; gw?: number; co?: boolean; ex?: number };

/** A made structure as shader inputs: the living numbers, then the shared made fields in their free places: scuffs in
 * uLvA.z, the glow in uLvA.w, sparkle in uLvC.z, the glint's exponent in uLvD.z. */
export function madeParams(s: Record<string, unknown>, color: string, roughness: number, m: MadeMake): LivingParams {
  const n = (k: string, d: number) => (typeof s[k] === 'number' ? (s[k] as number) : d);
  const p = livingParams({ direction: 0, ...s }, color, roughness, m);
  const sp = n('sparkle', m.sp ?? 0), gw = n('glow', m.gw ?? 0);
  p.v[0][2] = n('scuffs', m.sc ?? 0); p.v[0][3] = gw;
  p.v[2][2] = sp; p.v[3][2] = m.ex ?? 400;
  p.glint = sp > 0;
  p.glow = gw > 0;
  p.coat = !!m.co;
  return p;
}

/** The shared made fields that run 0 to 1. */
export const MADE_UNIT = 'variation direction sparkle translucency scuffs glow'.split(' ');

/** The checks every made kind shares (validateLiving's, with the shared fields). */
export const validateMade = (s: Record<string, unknown>, kinds: readonly string[], own: string, scale: [number, number]) => validateLiving(s, kinds, [...MADE_UNIT, ...own.split(' ')], scale);
