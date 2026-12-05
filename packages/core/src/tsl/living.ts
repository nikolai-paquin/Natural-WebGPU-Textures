// What the living kinds share, in TSL: the same functions as SOLID (../glsl/solid-core.ts), LIVING (../glsl/living.ts)
// and CRACK's ckCell (../glsl/crack.ts), under the same names, checked against them by the parity harness
// (packages/core/test/parity/living.parity.ts). Written for this project from the sources cited; no third-party
// shader code.
//
// How V1's GLSL maps onto this file:
//  - An `out` parameter is a member of a returned struct (lvCell2 and lvCell4 return Cell2 { f, o }; ckCell returns
//    CkCell { f, o, n2 }).
//  - V1's one-entry cache of a kind's shapes (lvKey, lvLast: the colour reused the height's evaluation at the marched
//    point) is not carried over: a WGSL function cannot keep state between calls. The colour evaluates the shapes
//    once more (living/node.ts).
//  - The functions that read a material's uniforms (lvTurn reads uLvD, lvContact the depth layer's map) are made per
//    material by livingFns().
//  - UNROLLED: every loop of a fixed, small count (the cell searches, lvContact's taps, and in noise.ts and depth.ts
//    the octaves, the chisel's rows, the bisections and the shadow's taps) is written out when the graph is built, a JS
//    loop making each pass's nodes, not a WGSL loop, so the cell's index arithmetic is constant in each pass and the
//    GPU's compiler need not unroll the loop itself (Chrome's WGSL compiler keeps a loop a loop when it writes the
//    shader for Metal). Measured side by side on the M4 Max: the tanned leathers 15% and 10% faster (1030 to 1185 fps,
//    880 to 965), pictures unchanged. Only the march, whose count and early exit differ per pixel, and dpScratch's
//    sets (see there) stay loops.
//  - ckCell's array of the nine sites is not kept: its second loop works each site out again from its hash, the same
//    numbers, so the shader holds no array (which some GPUs spill to memory).
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot, cross, normalize, abs, fract, floor, sqrt, sin, cos, max as max_, min, select, inverseSqrt, dFdx, dFdy, fwidth, smoothstep, sign, struct } from 'three/tsl';
import { hash31 } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

// ---- SOLID ----
/** struct Solid: colour, roughness, metalness, height, gradient, a fibre direction and its anisotropy. */
export const Solid = struct({ color: 'vec3', rough: 'float', metal: 'float', height: 'float', grad: 'vec3', dir: 'vec3', aniso: 'float' }, 'Solid') as N;
export const solidInit = Fn(([c, rough]: N[]) => Solid(c, rough, 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0))
  .setLayout({ name: 'solidInit', type: 'Solid', inputs: [V3('c'), F('rough')] }) as N;
// Bump mapping without UVs or tangents: Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU" (JGT 2010).
// The height's change across the pixel, against the position's, gives the surface gradient to take off the normal.
// (written inline, not as a WGSL function: it takes derivatives, which belong in the caller's own scope)
export const solidBump = (N0: N, pos: N, h: N): N => {
  const dpx: N = dFdx(pos), dpy: N = dFdy(pos);
  const r1: N = (cross as N)(dpy, N0), r2: N = (cross as N)(N0, dpx), det: N = (dot as N)(dpx, r1);
  const g: N = sign(det).mul(r1.mul(dFdx(h)).add(r2.mul(dFdy(h))));
  return (normalize as N)(abs(det).mul(N0).sub(g));
};
// A line every whole number of v, of width w (in v's units), widened by the pixel and dimmed to keep its average:
// a thin line seen from afar becomes a faint tone instead of breaking into dashes. (inline: it takes fwidth)
export const solidLine = (v: N, w: N): N => {
  const fw = fwidth(v), d = abs(fract(v.add(0.5)).sub(0.5));
  return float(1.0).sub(smoothstep(0.0, fw.add(w), d)).mul(w).div(fw.add(w));
};

// ---- LIVING ----
/** struct Lv: a kind's shapes kept for its colour (h the height; id, a, b, c, e the kind's own). */
export const Lv = struct({ h: 'vec2', id: 'float', a: 'float', b: 'float', c: 'float', e: 'vec3' }, 'Lv') as N;
export const lvNew = Fn(() => Lv(vec2(0.5), 0.0, 0.0, 0.0, 0.0, vec3(0.0))).setLayout({ name: 'lvNew', type: 'Lv', inputs: [] }) as N;
export const lsq = (x: N): N => x.mul(x);
export const lvRot = Fn(([o, a]: N[]) => {
  const c = cos(a).toVar(), s = sin(a).toVar();
  return vec2(c.mul(o.x).add(s.mul(o.y)), c.mul(o.y).sub(s.mul(o.x)));
}).setLayout({ name: 'lvRot', type: 'vec2', inputs: [V2('o'), F('a')] }) as N;
/** lvTurn with the direction given (V1 read uLvD.xy; livingFns binds it). */
export const lvTurnD = Fn(([q, d]: N[]) => vec2(dot(q, d), dot(q, vec2(d.y.negate(), d.x))))
  .setLayout({ name: 'lvTurn', type: 'vec2', inputs: [V2('q'), V2('d')] }) as N;
export const lvPlane = Fn(([p]: N[]) => vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))))
  .setLayout({ name: 'lvPlane', type: 'vec2', inputs: [V3('p')] }) as N;
// (a smooth wave of period 1, -1 to 1, shaped like a cosine but made of a fract and a cubic, slope at most 6:
// cheaper than sin or a noise; for the kinds' disorder, where a few at unrelated rates never line up)
export const lvWave = Fn(([x]: N[]) => {
  const f = abs(fract(x).mul(2.0).sub(1.0)).toVar();
  return f.mul(f).mul(float(6.0).sub(f.mul(4.0))).sub(1.0);
}).setLayout({ name: 'lvWave', type: 'float', inputs: [F('x')] }) as N;

/** Cell2 { f: (F1, F2, id, 0), o: the offset from p to the nearest point }. */
export const Cell2 = struct({ f: 'vec4', o: 'vec2' }, 'Cell2') as N;
// (two-dimensional Worley cells, Worley, "A Cellular Texture Basis Function", SIGGRAPH 1996: one jittered point per
// square, nine searched; F1, F2, the nearest one's id, and the offset from p to it in o)
export const lvCell2 = Fn(([p]: N[]) => {
  const i = floor(p).toVar(), f = fract(p).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar(), o = vec2(0.0).toVar();
  for (let k = 0; k < 9; k++) {
    const fk = float(k), ky = floor(fk.div(3.0).add(0.01));
    const c = vec2(fk.sub(ky.mul(3.0)).sub(1.0), ky.sub(1.0)).toVar(), q = i.add(c).toVar();
    const r = c.add(0.15).add(vec2(hash31(vec3(q, 3.1)), hash31(vec3(q, 7.7))).mul(0.7)).sub(f).toVar();
    const d = dot(r, r).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(hash31(vec3(q, 11.3))); o.assign(r); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  }
  return Cell2(vec4(sqrt(d1), sqrt(d2), id, 0.0), o);
}).setLayout({ name: 'lvCell2', type: 'Cell2', inputs: [V2('p')] }) as N;
// (the same, cheaper: each point jittered only within the middle half of its square, so the nearest is always among
// the four squares round p and only those are searched, as the depth layer's dpCell4 does in three dimensions; the
// points sit more evenly, so it suits a second, finer set of features rather than the main one)
export const lvCell4 = Fn(([p]: N[]) => {
  const b = floor(p.sub(0.5)).toVar(), f = p.sub(b).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar(), o = vec2(0.0).toVar();
  for (let k = 0; k < 4; k++) {
    const fk = float(k), ky = floor(fk.div(2.0).add(0.01));
    const c = vec2(fk.sub(ky.mul(2.0)), ky).toVar(), q = b.add(c).toVar();
    const r = c.add(0.25).add(vec2(hash31(vec3(q, 3.1)), hash31(vec3(q, 7.7))).mul(0.5)).sub(f).toVar();
    const d = dot(r, r).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(hash31(vec3(q, 11.3))); o.assign(r); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  }
  return Cell2(vec4(sqrt(d1), sqrt(d2), id, 0.0), o);
}).setLayout({ name: 'lvCell4', type: 'Cell2', inputs: [V2('p')] }) as N;
// For features bedded into a surface rather than laid on it (a wart, a clast, a barnacle, a pebble):
// lvSmax, the larger of two heights with a fillet k wide where they meet, so a feature's foot runs into the ground
// round it instead of standing on it in a step: the polynomial smooth minimum, max(a, b) + h^2 k / 4 with
// h = max(k - |a - b|, 0) / k (Quilez, "Smooth minimum", iquilezles.org 2013, written from its formula).
// lvLobe, about -1 to 1 round a feature at angle a: a few low harmonics with phases from its id, to make an outline
// irregular (a lobed, not a round, edge) for the price of three sines rather than a noise lookup.
export const lvLobe = Fn(([a, id]: N[]) => sin(a.mul(2.0).add(id.mul(44.0))).mul(0.5)
  .add(sin(a.mul(3.0).add(id.mul(53.0))).mul(0.3)).add(sin(a.mul(5.0).add(id.mul(91.0))).mul(0.2)))
  .setLayout({ name: 'lvLobe', type: 'float', inputs: [F('a'), F('id')] }) as N;
export const lvSmax = Fn(([a, b, k]: N[]) => {
  const h = max(k.sub(abs(a.sub(b))), 0.0).div(max(k, 1e-5)).toVar();
  return max(a, b).add(h.mul(h).mul(k).mul(0.25));
}).setLayout({ name: 'lvSmax', type: 'float', inputs: [F('a'), F('b'), F('k')] }) as N;

// ---- CRACK's ckCell ----
/** CkCell { f: (distance to the nearest wall, to the next, the cell's id, the id across the nearest wall), o: the
 * offset from q to the cell's site, n2: the id across the next nearest wall }. */
export const CkCell = struct({ f: 'vec4', o: 'vec2', n2: 'float' }, 'CkCell') as N;
// Power-diagram cells over q (Aurenhammer, "Power diagrams: properties, algorithms and applications", SIAM J. Comput.
// 1987, over a jittered lattice as Worley 1996): j the sites' jitter (0 a square lattice, 1 anywhere in their
// square), wt their weights' spread (0 even, up to about 0.3), s a seed. Each wall is where two sites' power distances
// are equal; its distance from q is their difference over twice the sites' separation, so it is exact, not F2 - F1.
export const ckCell = Fn(([q, j, wt, s]: N[]) => {
  const b = floor(q).toVar(), f = q.sub(b).toVar();
  // (site k of the nine round q: its offset from q and its weight)
  const site = (fk: N) => {
    const ky = floor(fk.div(3.0).add(0.01)), g = vec2(fk.sub(ky.mul(3.0)).sub(1.0), ky.sub(1.0)).toVar();
    const h = hash31(vec3(b.add(g), s)).toVar();
    return { g, x: g.add(0.5).add(vec2(h, fract(h.mul(37.13))).sub(0.5).mul(j)).sub(f), w: wt.mul(fract(h.mul(71.71))) };
  };
  // (both searches written out site by site when the graph is built, not as loops: see UNROLLED below)
  const d1 = float(1e9).toVar(), n = float(0.0).toVar(), a = vec3(0.0).toVar();
  for (let k = 0; k < 9; k++) {
    const fk = float(k), r = site(fk), x = vec2(r.x).toVar(), w = float(r.w).toVar();
    const d = dot(x, x).sub(w).toVar();
    If(d.lessThan(d1), () => { d1.assign(d); n.assign(fk); a.assign(vec3(x, w)); });
  }
  const w1 = float(9.0).toVar(), w2 = float(9.0).toVar(), m1 = float(n).toVar(), m2 = float(n).toVar();
  for (let k = 0; k < 9; k++) {
    const fk = float(k);
    If(fk.notEqual(n), () => {
      const r = site(fk), c = vec3(r.x, r.w).toVar(), e = c.xy.sub(a.xy);
      const d = dot(c.xy, c.xy).sub(c.z).sub(dot(a.xy, a.xy)).add(a.z).mul(0.5).mul(inverseSqrt(dot(e, e))).toVar();
      If(d.lessThan(w1), () => { w2.assign(w1); m2.assign(m1); w1.assign(d); m1.assign(fk); })
        .ElseIf(d.lessThan(w2), () => { w2.assign(d); m2.assign(fk); });
    });
  }
  const cellOf = (m: N) => { const ky = floor(m.div(3.0).add(0.01)); return vec2(m.sub(ky.mul(3.0)).sub(1.0), ky.sub(1.0)); };
  const n2 = hash31(vec3(b.add(cellOf(m2)), s.add(1.7)));
  return CkCell(vec4(w1, w2, hash31(vec3(b.add(cellOf(n)), s.add(1.7))), hash31(vec3(b.add(cellOf(m1)), s.add(1.7)))), a.xy, n2);
}).setLayout({ name: 'ckCell', type: 'CkCell', inputs: [V2('q'), F('j'), F('wt'), F('s')] }) as N;

/** The living functions that read one material's uniforms: lvTurn (into the kind's direction, uLvD) and, given the
 * depth layer's functions, lvContact. */
export function livingFns(uLvD: N, depth?: { dpBakeTap: N; uniforms: { uDepth: N; uDepthV: N } }) {
  const lvTurn = (q: N): N => lvTurnD(q, uLvD.xy);
  // lvContact, 0 open to 1 enclosed: the dirt, damp and shadow round the foot of whatever rises near p, read from the
  // baked relief, not the height function: six taps on two rings (R and R/2) in the plane at p, each counting how far
  // the relief there rises over p, as an angle (the horizon test of horizon-based ambient occlusion, Bavoil, Sainz &
  // Dimitrov, "Image-Space Horizon-Based Ambient Occlusion", SIGGRAPH 2008 talk, cut to one sample per direction on a
  // height field). 0 before the map is baked and on the low tier, which has no map.
  const lvContact = depth ? Fn(([p, n, R]: N[]) => {
    const { uDepth, uDepthV } = depth.uniforms, tap = depth.dpBakeTap;
    const out = float(0.0).toVar();
    If(uDepthV.w.greaterThanEqual(0.5), () => {
      const t = (normalize as N)((cross as N)(n, select(abs(n.y).lessThan(0.95), vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0)))).toVar(), bb = (cross as N)(n, t).toVar();
      const rel = (m: N) => m.r.mul(2.0).sub(1.0).mul(uDepth.x).add(m.g.mul(2.0).sub(1.0).mul(uDepth.y));
      const h0 = rel(tap(p, 0.0)).toVar(), o = float(0.0).toVar();
      for (let i = 0; i < 6; i++) {
        const fi = float(i), hi = float(i > 2 ? 1.0 : 0.0);
        const a = fi.mul(2.0944).add(hi.mul(1.0472)).toVar(), r = (i > 2 ? R.mul(0.5) : R).toVar();
        const m = tap(p.add(t.mul(cos(a)).add(bb.mul(sin(a))).mul(r)), 0.0);
        o.addAssign(min(max(rel(m).sub(h0).div(r).mul(1.2), 0.0), 1.0));
      }
      out.assign(o.div(6.0));
    });
    return out;
  }).setLayout({ name: 'lvContact', type: 'float', inputs: [V3('p'), V3('n'), F('R')] }) as N : null;
  return { lvTurn, lvContact };
}
