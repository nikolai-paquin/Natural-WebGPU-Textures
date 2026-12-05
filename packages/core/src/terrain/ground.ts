// What the three ground entries (terrain, litter, frozen) share on the three.js-free side: the fields every ground
// kind may read besides its own, and how they are packed into the living numbers' free places (tsl/ground.ts reads
// them). Pure: no three.js.
import type { LivingParams } from '../living/params';

/** The fields every ground kind (terrain, litter, frozen) may read besides its own. Values 0 to 1. */
export interface GroundFields {
  /** Features per unit. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the wind, the flow or the grain runs, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Grains that glint in a light (quartz, salt, ice, glass). Default by kind. */
  sparkle?: number;
  /** How damp the ground is: darker and glossier, in patches (Lekner & Dorf 1988). Default by kind. */
  damp?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
}

/** The shared ground fields packed into the living numbers' free places (see tsl/ground.ts): water and rain in
 * uLvA.z, w; sparkle and damp in uLvC.z, w; the glint's exponent and caustics in uLvD.z, w. */
export function groundParams(s: Record<string, unknown>, p: LivingParams, sparkle: number, damp: number, glintExp: number): LivingParams {
  const n = (k: string, d: number) => (typeof s[k] === 'number' ? (s[k] as number) : d);
  const sp = n('sparkle', sparkle);
  p.v[0][2] = n('water', 0); p.v[0][3] = n('rain', 0);
  p.v[2][2] = sp; p.v[2][3] = n('damp', damp);
  p.v[3][2] = glintExp; p.v[3][3] = n('caustics', 0.5);
  p.glint = sp > 0;
  return p;
}

/** The shared ground fields that run 0 to 1. */
export const GROUND_UNIT = 'variation direction sparkle damp translucency'.split(' ');
