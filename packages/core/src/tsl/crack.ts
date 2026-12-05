// Cracks that are not a honeycomb, in TSL: the same functions as CRACK in ../glsl/crack.ts, checked against them by
// the parity harness (packages/core/test/parity/shared.parity.ts). Shared by the kinds that split, wrinkle or fuse
// (terrain's mud, hide's wrinkles, confection's toffee and marzipan, bakery's rind, mineral's cracks, polymer's beads,
// and every kind that lays scales or plates out as uneven cells).
// Where it comes from:
//  - Uneven cells: a power diagram (Aurenhammer, "Power diagrams: properties, algorithms and applications", SIAM J.
//    Comput. 1987), each site of a jittered lattice (Worley, "A Cellular Texture Basis Function", SIGGRAPH 1996)
//    given its own weight, so the cells differ in size while their walls stay straight. The distance to a wall is
//    the distance to the line where two sites' power distances are equal, so it is exact, not F2 - F1. ckCell was
//    ported with the living helpers (./living.ts) and is re-exported here, so a family finds all of CRACK in one place.
//  - Generations: a drying layer cracks first in long straight cracks that run until they meet another, then each
//    plate they leave splits again, and again, each time in narrower cracks that start and stop on the older ones
//    and meet them nearly square: T-junctions, plates of uneven size (Bohn, Pauchard & Couder, "Hierarchical crack
//    pattern as formed by successive domain divisions", Phys. Rev. E 71, 2005; Goehring, "Evolving fracture patterns:
//    columnar joints, mud cracks and polygonal terrain", Phil. Trans. R. Soc. A 371, 2013). So the second
//    generation is drawn inside each first-generation plate in its own frame (turned and shifted by the plate's id):
//    its cracks stop at the plate's rim instead of crossing it. It is laid as columns split across at staggered
//    places, so its cracks meet each other in T-junctions and close to a right angle. Only part of it opens.
// Nothing here reads a uniform, a derivative or the depth layer: call it from anywhere, with plain nodes.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot, abs, fract, floor, sin, cos, min, select, smoothstep } from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { ckCell, CkCell } from './living';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_;

/** ckCell(q, j, wt, s) → CkCell { f: (wall, next wall, id, id across), o, n2 } (V1's out o and n2 are members). */
export { ckCell, CkCell };

// A crack net over q (cells per unit 1): x the distance to the nearest first-generation crack, y to the nearest
// second-generation one (r of them per first-generation plate side), both in q's units; z the plate's id; w how open
// the second generation is here, 0 to 1, for a share sh2 of it: a smooth field rather than a choice per wall, so a
// later crack starts and stops along its length and nothing jumps where a closed wall would have been. The domain is
// warped first so no crack is ruler-straight for long. (V1 returned early when sh2 <= 0; here the later generation
// sits in a branch, so it costs nothing then either.)
/** ckNet(q, r, sh2) → vec4 (first-generation distance, second's, plate id, how open the second is). */
export const ckNet = Fn(([q0, r, sh2]: N[]) => {
  // (one octave of warp, and a ragged one from a single noise along a fixed slant: cheaper than two pairs)
  const q = vec2(q0).toVar();
  const rg = vnoise3(vec3(q.mul(6.0), 2.0)).sub(0.5).toVar();
  q.addAssign(vec2(vnoise3(vec3(q.mul(0.7), 1.0)), vnoise3(vec3(q.mul(0.7), 5.0))).mul(0.22).add(vec2(rg, rg.negate()).mul(0.05)));
  const A = ckCell(q, 0.95, 0.28, 7.7).get('f').toVar();
  const out = vec4(A.x, 9.0, A.z, 0.0).toVar();
  If(sh2.greaterThan(0.0), () => {
    // (the plate's own frame: turned and shifted by its id, so its sub-cracks end at its rim)
    const an = A.z.mul(6.2832).toVar();
    const cs = vec2(cos(an), sin(an)).toVar();
    const q2 = vec2(dot(q, cs), dot(q, vec2(cs.y.negate(), cs.x))).mul(r).add(vec2(A.z, fract(A.z.mul(13.7))).mul(31.0)).toVar();
    // (the later cracks: columns whose walls wander a little, each column split across at its own spacing and phase,
    // so the cross cracks of neighbouring columns do not line up and meet the column walls in T-junctions; cheaper
    // than a second cell search, and square by construction)
    q2.addAssign(vec2(0.12, -0.08).mul(rg));
    const cx = floor(q2.x).toVar();
    const x0 = cx.add(hash31(vec3(cx, 1.0, 3.3)).sub(0.5).mul(0.3)).toVar();
    const x1 = cx.add(1.0).add(hash31(vec3(cx.add(1.0), 1.0, 3.3)).sub(0.5).mul(0.3)).toVar();
    const col = select(q2.x.lessThan(x0), cx.sub(1.0), select(q2.x.greaterThan(x1), cx.add(1.0), cx));
    const dx = min(abs(q2.x.sub(x0)), abs(q2.x.sub(x1)));
    const hc = hash31(vec3(col, 2.0, 3.3)).toVar(), sp = hc.mul(0.6).add(0.75).toVar();
    const ry = q2.y.div(sp).add(fract(hc.mul(17.3)));
    const dy = float(0.5).sub(abs(fract(ry).sub(0.5))).mul(sp);
    const op = smoothstep(float(0.75).sub(sh2.mul(0.6)), float(0.87).sub(sh2.mul(0.6)), vnoise3(vec3(q2.mul(0.6), 9.0)));
    out.assign(vec4(A.x, min(dx, dy).div(r), A.z, op));
  });
  return out;
}).setLayout({ name: 'ckNet', type: 'vec4', inputs: [{ name: 'q', type: 'vec2' }, { name: 'r', type: 'float' }, { name: 'sh2', type: 'float' }] }) as N;
