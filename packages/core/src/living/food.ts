// What the three food entries (bakery, confection, pantry) share on the three.js-free side: the fields every food kind
// may read besides its own, and how they are packed into the living numbers' free places (tsl/food.ts reads them).
// Pure: no three.js.
import { livingParams, validateLiving, type KindMake, type LivingParams } from './params';

/** The fields every food kind may read besides its own. Values 0 to 1 unless noted. */
export interface FoodFields {
  /** Features per unit. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in size, tone and place. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Grains and crystals that glint in a light (sugar, salt, crystals in cheese). Default by kind. */
  sparkle?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** A dusting of flour, icing sugar or cocoa over it, in `colors[2]`. Default by kind. */
  dusting?: number;
}

/** One food kind's make: the living make, then its sparkle, dusting, and (confection) glow by default. */
export type FoodMake = KindMake & { sp?: number; du?: number; gl?: number };

/** A food structure as shader inputs: the living numbers, then the shared food fields in their free places: browning
 * or the glow in uLvA.z (`third`, read by the entry), dusting in uLvA.w, sparkle in uLvC.z, the glint's exponent in
 * uLvD.z. `glow` asks the harness for light carried through the body. */
export function foodParams(s: Record<string, unknown>, color: string, roughness: number, m: FoodMake, third: number, glow = false): LivingParams {
  const n = (k: string, d: number) => (typeof s[k] === 'number' ? (s[k] as number) : d);
  const p = livingParams({ direction: 0, ...s }, color, roughness, m);
  const sp = n('sparkle', m.sp ?? 0);
  p.v[0][2] = third; p.v[0][3] = n('dusting', m.du ?? 0);
  p.v[2][2] = sp; p.v[3][2] = 600;
  p.glint = sp > 0;
  p.glow = glow && third > 0;
  return p;
}

/** The shared food fields that run 0 to 1. */
export const FOOD_UNIT = 'variation direction sparkle translucency dusting'.split(' ');

/** The checks every food kind shares (validateLiving's, with the shared fields). */
export const validateFood = (s: Record<string, unknown>, kinds: readonly string[], own: string, scale: [number, number]) => validateLiving(s, kinds, [...FOOD_UNIT, ...own.split(' ')], scale);
