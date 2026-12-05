// What the three food entries share (bakery, confection, pantry), in TSL: the same functions as FOOD in
// ../glsl/food.ts, checked against them by the parity harness (packages/core/test/parity/shared.parity.ts): browning
// that follows the relief, a dusting of flour or sugar, and bubbles held in a clear body. The glint is the ground's
// (./ground.ts: grGlint, lvFlash), as V1's FOOD needed GROUND first.
// The extra numbers every food kind may use, packed by living/food.ts beside the living ones:
//   uLvA.z browning (bakery) or the glow (confection), uLvA.w the dusting;  uLvC.z sparkle;  uLvD.z the glint's
//   exponent. uLvK3 is the dusting's colour, or the glow's (confection).
// Where the looks come from:
//  - Browning: the Maillard reaction and caramelisation colour a crust once its surface has dried and passed about
//    140 C, so the parts that dry and heat first, the ridges, edges, blister tops and the ear of a cut, brown first
//    and most, and the hollows and a cut opened late in the oven stay pale (Purlis, "Browning development in bakery
//    products: a review", J. Food Eng. 2010; Cauvain, "Technology of Breadmaking", 3rd ed. 2015, ch. on baking;
//    McGee, "On Food and Cooking", 2004, ch. 10). The colour runs from the raw dough through gold and brown toward
//    char, as a ramp of three colours.
//  - Dusting: flour or icing sugar shaken over settles in patches, deepest in the hollows and thinnest on the high
//    points where it slides off; its edge speckled.
//  - Bubbles: gas held in a clear sugar glass or a gel, seen at differing depths along the refracted view, so they
//    part and shift as the view moves (as glsl/frozen.ts's glacier ice); a bright rim where light is turned back at
//    the bubble's wall past the critical angle, a darker middle.
// V1's lvGlowK is the kind's LivingLook's glow. No derivatives and no reads of the depth layer: px is the footprint
// the harness hands the kind's colour, rv the refracted view the kind works out from the v it is handed.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, float as float_, vec2 as vec2_, fract, max as max_, mix as mix_, step, smoothstep } from 'three/tsl';
import { vnoise3 } from './noise';
import { dpCell4 } from './depth';
import { lsq } from './living';
import type { LvUniforms } from './tanned';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, max: N = max_, mix: N = mix_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });

// Bubbles in a clear body at f per unit, seen along the refracted view rv: x the bright rim, y inside; amount 0 to 1.
/** fdBubbles(p, rv, f, amount, px) → vec2 (rim, inside). */
export const fdBubbles = Fn(([p, rv, f, amount, px]: N[]) => {
  const dz = vnoise3(p.mul(f).mul(0.23));
  const B = dpCell4(p.add(rv.mul(dz.mul(0.06).add(0.015))).mul(f)).toVar();
  const r = lsq(fract(B.z.mul(7.3))).mul(0.22).add(0.07).toVar();
  const keep = step(float(1.0).sub(amount.mul(0.7)), fract(B.z.mul(3.1))).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(f).div(r))));
  const d = B.x.div(r).toVar(), e = px.mul(f).div(r).add(0.08).toVar();
  const inside = float(1.0).sub(smoothstep(float(1.0).sub(e), e.add(1.0), d)).toVar();
  return vec2(inside.mul(smoothstep(0.35, 0.95, d)), inside).mul(keep);
}).setLayout({ name: 'fdBubbles', type: 'vec2', inputs: [V3('p'), V3('rv'), F('f'), F('amount'), F('px')] }) as N;

/** The food functions that read one material's uniforms: fdBake (uLvK0..2) and fdDust (uLvA.w). */
export function foodFns(u: LvUniforms) {
  const { uLvA, uLvK0, uLvK1, uLvK2 } = u;

  // The browning ramp: b 0 the raw dough (uLvK0), 0.5 golden (uLvK1), 1 deep brown (uLvK2), past 1.2 toward char.
  const fdBake = Fn(([b0]: N[]) => {
    const b = max(b0, 0.0).toVar();
    const c = mix(uLvK0, uLvK1, smoothstep(0.0, 0.55, b)).toVar();
    c.assign(mix(c, uLvK2, smoothstep(0.45, 1.05, b)));
    return mix(c, uLvK2.mul(0.3), smoothstep(1.05, 1.5, b));
  }).setLayout({ name: 'fdBake', type: 'vec3', inputs: [F('b')] }) as N;

  // How much of a dusting lies here, 0 to 1: patches, deeper in the hollows, thin on the high points (h the large
  // relief, 0 to 1), speckled at the edge.
  const fdDust = Fn(([p, h, crevice, px]: N[]) => {
    const pa = vnoise3(p.mul(2.3).add(4.0)).mul(0.7).add(vnoise3(p.mul(7.0)).mul(0.3));
    const sp = mix(float(0.5), vnoise3(p.mul(140.0)), float(1.0).sub(smoothstep(0.2, 0.6, px.mul(140.0))));
    return uLvA.w.mul(smoothstep(0.5, 0.8, pa.add(crevice.mul(0.4)).sub(h.sub(0.5).mul(0.4)).add(sp.sub(0.5).mul(0.3))));
  }).setLayout({ name: 'fdDust', type: 'float', inputs: [V3('p'), F('h'), F('crevice'), F('px')] }) as N;

  return { fdBake, fdDust };
}
