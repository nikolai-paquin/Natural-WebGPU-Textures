// The no-repeat sampling in TSL: NOREPEAT in ../glsl/norepeat.ts, function for function, checked against it by the
// parity harness (packages/core/test/parity/norepeat.parity.ts). The models are those named there: hex tiling after
// Mikkelsen, "Practical Real-Time Hex-Tiling", JCGT 11(3), 2022; the blend keeping its contrast after Heitz & Neyret,
// "High-Performance By-Example Noise using a Histogram-Preserving Blending Operator", HPG 2018; the lattice hash pcg2d
// from Jarzynski & Olano, "Hash Functions for GPU Rendering", JCGT 9(3), 2020. Written for this project; no
// third-party shader code.
//
// What changes from V1: its uniforms (uNrA, uNrB, uNrC) are parameters, so the functions can be given a layout; V1's
// globals (nrQ, nrR, nrW, set by nrSetup) are a returned struct, NrSet, each sample's turn kept as (cos, sin); and the
// sampling (nrSample, nrNormal, nrSharpen), which reads textures, is built in JavaScript for each map by the material
// (norepeat/index.ts), its three samples written out (a tiny body, no hash of the pass number in it).
import { Fn, If, float, int, uint, vec2, vec3, vec4, ivec2, uvec2, floor, mix, max, clamp, dot, cos, sin, select, log, exp, struct } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (a float vector to an int one: TSL's typings do not take a float node here)
const iv2 = ivec2 as N;

// (the random numbers for a lattice point: pcg2d, Jarzynski & Olano 2020. WGSL shifts a vector by a vector only)
export const nrPcg = Fn(([v0]: N[]) => {
  const v: N = uvec2(v0).mul(uint(1664525)).add(uint(1013904223)).toVar();
  v.x.addAssign(v.y.mul(uint(1664525))); v.y.addAssign(v.x.mul(uint(1664525)));
  v.assign(v.bitXor(v.shiftRight(uvec2(uint(16), uint(16)))));
  v.x.addAssign(v.y.mul(uint(1664525))); v.y.addAssign(v.x.mul(uint(1664525)));
  v.assign(v.bitXor(v.shiftRight(uvec2(uint(16), uint(16)))));
  return v;
}).setLayout({ name: 'nrPcg', type: 'uvec2', inputs: [{ name: 'v0', type: 'uvec2' }] }) as N;

export const nrRand = Fn(([p, seed]: N[]) => {
  // (moved into positive numbers before the cast, as a negative int's conversion to uint is not defined in GLSL ES)
  const a = nrPcg(uvec2(p.add(int(16777216))).add(uvec2(uint(seed).mul(uint(7919)), uint(0)))).toVar();
  const b = nrPcg(a.bitXor(uvec2(uint(0x9e3779b9), uint(0x85ebca6b))));
  return vec4(vec2(a), vec2(b)).mul(1.0 / 4294967296.0);
}).setLayout({ name: 'nrRand', type: 'vec4', inputs: [{ name: 'p', type: 'ivec2' }, { name: 'seed', type: 'float' }] }) as N;

// (smooth value noise on the integer lattice, four fields at once, -1..1: the variation field)
export const nrValue = Fn(([p, seed]: N[]) => {
  const i = floor(p), f = p.sub(i), u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const c = iv2(i).toVar();
  return mix(mix(nrRand(c, seed), nrRand(c.add(ivec2(1, 0)), seed), u.x), mix(nrRand(c.add(ivec2(0, 1)), seed), nrRand(c.add(ivec2(1, 1)), seed), u.x), u.y).mul(2.0).sub(1.0);
}).setLayout({ name: 'nrValue', type: 'vec4', inputs: [{ name: 'p', type: 'vec2' }, { name: 'seed', type: 'float' }] }) as N;

/** nrVary(uv, B): the variation field, -1..1 in each channel (B is V1's uNrB). */
export const nrVary = Fn(([uv, B]: N[]) => {
  const p = uv.div(max(B.z, 0.01)).toVar();
  const v = nrValue(p, B.w.add(101.0)).mul(0.7).add(nrValue(p.mul(2.13).add(5.3), B.w.add(202.0)).mul(0.3)).mul(B.y);
  return select(B.y.lessThanEqual(0.0), vec4(0.0), v);
}).setLayout({ name: 'nrVary', type: 'vec4', inputs: [{ name: 'uv', type: 'vec2' }, { name: 'B', type: 'vec4' }] }) as N;

// (one hexagon centre's sample: where it reads (xy) and its turn (cos, sin in zw). d along the grain, e across it,
// k the lattice's scale; s = (seed, rotation 0 or 1, the share of the offset across the grain))
export const nrCorner = Fn(([v, uv, k, d, e, s]: N[]) => {
  const h = nrRand(v, s.x).toVar();
  const c0 = vec2(float(v.x).add(float(v.y).mul(0.5)), float(v.y).mul(0.8660254)).mul(k), o0 = h.xy.mul(vec2(clamp(s.z, 0.0, 1.0), 1.0));
  // (the centre and the offset back from the grain's frame into the UV's)
  const c = e.mul(c0.x).add(d.mul(c0.y)).toVar(), o = e.mul(o0.x).add(d.mul(o0.y));
  const a = h.z.mul(6.2831853).mul(s.y), ca: N = cos(a), sa: N = sin(a);
  // (turned about the hexagon's centre, then moved by a random offset of up to a tile: V1's mat2(ca, sa, -sa, ca))
  const r: N = uv.sub(c);
  return (vec4 as N)(vec2(ca.mul(r.x).sub(sa.mul(r.y)), sa.mul(r.x).add(ca.mul(r.y))).add(c).add(o), ca, sa);
}).setLayout({ name: 'nrCorner', type: 'vec4', inputs: [{ name: 'v', type: 'ivec2' }, { name: 'uv', type: 'vec2' }, { name: 'k', type: 'vec2' }, { name: 'd', type: 'vec2' }, { name: 'e', type: 'vec2' }, { name: 's', type: 'vec3' }] }) as N;

/** The three samples of the hex tiling: each one's place and turn (xy, then cos and sin) and their weights. */
export const NrSet = struct({ q0: 'vec4', q1: 'vec4', q2: 'vec4', w: 'vec3' }, 'NrSet') as N;

/** nrSetup(uv, A, B, C) → NrSet (A, B, C are V1's uNrA, uNrB, uNrC). Outside hex mode, one sample at uv, unturned. */
export const nrSetup = Fn(([uv, A, B, C]: N[]) => {
  // (the triangle lattice in skewed coordinates: s = B^-1 p, B = [(1, 0), (1/2, sqrt 3 / 2)], edge A.y tiles; in the
  // grain's frame g (x across the grain, y along it), y divided by the stretch. pi / 2 gives g = uv)
  const d = vec2(cos(C.y), sin(C.y)).toVar(), e = vec2(d.y, d.x.negate()).toVar();
  const g = vec2(dot(e, uv), dot(d, uv)), k = vec2(1.0, max(C.x, 1.0)).mul(max(A.y, 1e-3)).toVar();
  const p = g.div(k), s = vec2(p.x.sub(p.y.mul(0.57735027)), p.y.mul(1.15470054)).toVar(), b = floor(s), f = s.sub(b).toVar();
  const o = iv2(b).toVar(), lower = f.x.add(f.y).lessThan(1.0).toVar();
  const w = select(lower, vec3(float(1.0).sub(f.x).sub(f.y), f.x, f.y), vec3(f.x.add(f.y).sub(1.0), float(1.0).sub(f.y), float(1.0).sub(f.x)));
  const sd = vec3(B.w, A.w, C.z).toVar();
  const q0 = nrCorner(select(lower, o, o.add(ivec2(1, 1))), uv, k, d, e, sd);
  const q1 = nrCorner(o.add(ivec2(1, 0)), uv, k, d, e, sd), q2 = nrCorner(o.add(ivec2(0, 1)), uv, k, d, e, sd);
  const hex = A.x.greaterThanEqual(0.5).and(A.x.lessThanEqual(1.5)).toVar();
  return NrSet(select(hex, q0, vec4(uv, 1.0, 0.0)), q1, q2, select(hex, w, vec3(1.0, 0.0, 0.0)));
}).setLayout({ name: 'nrSetup', type: 'NrSet', inputs: [{ name: 'uv', type: 'vec2' }, { name: 'A', type: 'vec4' }, { name: 'B', type: 'vec4' }, { name: 'C', type: 'vec4' }] }) as N;

// The weights sharpened and biased toward the higher sample (h: three heights or luminances, 0..1), so a feature
// where two samples overlap comes from one of them (Mikkelsen 2022, section 4). Sums to 1.
export const nrSharpenW = Fn(([w, h, sharp]: N[]) => {
  // (in logarithms, less their largest, so the largest term is 1 and the sum never underflows)
  const l = log(max(w, 1e-8)).mul(sharp.mul(7.0).add(1.0)).add(log(h.add(0.05)).mul(sharp.mul(5.0))).toVar();
  const x = exp(l.sub(max(l.x, max(l.y, l.z)))).toVar();
  return x.div(x.x.add(x.y).add(x.z));
}).setLayout({ name: 'nrSharpenW', type: 'vec3', inputs: [{ name: 'w', type: 'vec3' }, { name: 'h', type: 'vec3' }, { name: 'sharp', type: 'float' }] }) as N;

// (the divisor that keeps the blend's spread: Heitz & Neyret 2018, mixed by keep)
export const nrKeep = (w: N, keep: N): N => mix(1.0, w.dot(w).max(1e-4).sqrt(), keep);

/** The texture reads, for one pixel: nrSample, nrNormal and nrSharpen of V1, built for each map. `set` is nrSetup's
 * result (as a variable), dx and dy the unturned UV's derivatives (taken in the main scope), keep V1's uNrB.x. Each of
 * the three samples is read only where its weight is above 1e-4, at the mip level the unturned UV would pick
 * (textureGrad with the gradients turned with it), so a branch per sample is allowed. */
export function nrSampler(set: N, dx: N, dy: N, keep: N) {
  const q = [set.get('q0'), set.get('q1'), set.get('q2')];
  // (a vector turned by a sample's turn, R v, and back, R^T v; zw holds cos and sin)
  const turn = (i: number, v: N): N => vec2(q[i].z.mul(v.x).sub(q[i].w.mul(v.y)), q[i].w.mul(v.x).add(q[i].z.mul(v.y)));
  const back = (i: number, v: N): N => vec2(q[i].z.mul(v.x).add(q[i].w.mul(v.y)), q[i].z.mul(v.y).sub(q[i].w.mul(v.x)));
  const at = (t: N, i: number): N => t.sample(q[i].xy).grad(turn(i, dx), turn(i, dy));
  const wOf = (w: N, i: number): N => (i === 0 ? w.x : i === 1 ? w.y : w.z);
  return {
    /** nrSharpen: the weights sharpened by the map's red (a height) or its luminance; returns the new weights. */
    sharpen(t: N, luma: boolean, sharp: N, w: N): N {
      const h: N = vec3(0.5).toVar();
      for (let i = 0; i < 3; i++) If(wOf(w, i).greaterThan(1e-4), () => {
        const c = at(t, i);
        (i === 0 ? h.x : i === 1 ? h.y : h.z).assign(luma ? dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) : c.r);
      });
      return nrSharpenW(w, h, sharp);
    },
    /** nrSample: the three samples blended about the map's mean, the spread restored (0..1). */
    sample(t: N, w: N): N {
      const m = t.sample(vec2(0.5)).level(16.0).toVar(), s = vec4(0.0).toVar();
      for (let i = 0; i < 3; i++) If(wOf(w, i).greaterThan(1e-4), () => { s.addAssign(at(t, i).sub(m).mul(wOf(w, i))); });
      return clamp(m.add(s.div(nrKeep(w, keep))), 0.0, 1.0);
    },
    /** nrNormal: a tangent-space normal map's samples turned back and blended as slopes; decoded, -1..1. */
    normal(t: N, w: N): N {
      const d = vec2(0.0).toVar();
      for (let i = 0; i < 3; i++) If(wOf(w, i).greaterThan(1e-4), () => {
        const n = at(t, i).xyz.mul(2.0).sub(1.0).toVar();
        d.addAssign(back(i, n.xy).mul(wOf(w, i)).div(max(n.z, 0.1)));
      });
      return vec3(d.div(nrKeep(w, keep)), 1.0).normalize();
    },
  };
}
