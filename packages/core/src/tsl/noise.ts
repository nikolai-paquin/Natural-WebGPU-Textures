// Value noise and its layered form, in TSL: the same functions as NOISE and NOISE3 in ../glsl/noise.ts, line for line,
// checked against them number for number by the parity harness (packages/core/test/parity/noise.parity.ts,
// `node scripts/parity.mjs`). Written for this project; no third-party shader code.
//
// Each function is given a layout (name, return type, parameter types), so three emits it as one real WGSL function
// that every caller calls, rather than pasting its body in at each call (V1 once took 20 seconds to compile granite
// because every call was inlined). The names are those of the GLSL, so the generated WGSL reads the same.
// Parameters of a WGSL function cannot be assigned to, so a parameter the GLSL changes is first copied to a variable.
// GLSL's mod (x - y * floor(x / y), never negative for a positive y) is what three's `mod` emits in WGSL too; fract
// and floor agree in both languages for negative numbers.
import { Fn, Loop, If, float, int, vec2, vec3, dot, fract, floor, mix, mod, smoothstep, sqrt, struct } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
// (TSL's typings do not follow a node through a layout function, so the nodes here are typed loosely)
type N = any;

/** hash21(vec2) → 0..1, vnoise(vec2) → 0..1 smooth, fbm(vec2) → 0..1 in five octaves. */
export const hash21 = Fn(([p0]: N[]) => {
  const p = vec2(p0).toVar();
  p.assign(fract(p.mul(vec2(123.34, 456.21))));
  p.addAssign(dot(p, p.add(45.32)));
  return fract(p.x.mul(p.y));
}).setLayout({ name: 'hash21', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] }) as N;

export const vnoise = Fn(([p]: N[]) => {
  const i: N = floor(p), f: N = fract(p);
  const u: N = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(mix(hash21(i), hash21(i.add(vec2(1.0, 0.0))), u.x),
             mix(hash21(i.add(vec2(0.0, 1.0))), hash21(i.add(vec2(1.0, 1.0))), u.x), u.y);
}).setLayout({ name: 'vnoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] }) as N;

export const fbm = Fn(([p0]: N[]) => {
  const p = vec2(p0).toVar(), a = float(0.5).toVar(), s = float(0.0).toVar();
  // (the octaves written out when the graph is built, not a WGSL loop: see UNROLLED in living.ts)
  for (let k = 0; k < 5; k++) { s.addAssign(a.mul(vnoise(p))); p.assign(p.mul(2.03).add(17.1)); a.mulAssign(0.5); }
  return s.div(0.96875);
}).setLayout({ name: 'fbm', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] }) as N;

// Solid (3D) noise, after Perlin, "An Image Synthesizer" (SIGGRAPH 1985): a texture defined through space rather
// than on the surface, so any shape cut from it has no seams and needs no UVs. Value noise on the integer lattice,
// summed in octaves (fbm). fbm3f is the same sum with each octave faded to its mean once it is finer than about half
// a pixel (px = the pixel's footprint in p's units), the band-limiting Perlin and Norton & Rockwood ("Clamping",
// SIGGRAPH 1982) describe, so distant surfaces settle to an even tone instead of sparkling.
// cell3 is cellular noise after Worley, "A Cellular Texture Basis Function" (SIGGRAPH 1996): one jittered point per
// lattice cube, searched over the 27 neighbours; it returns the nearest distance F1, the second F2, and a random
// number for the nearest point's cell (its id). Written for this project.

/** hash31(vec3) → 0..1, vnoise3(vec3) → 0..1, fbm3f(vec3 p, float px) → 0..1 (five octaves, filtered), cell3(vec3 p) → Cell3 { f: (F1, F2, id), near: the offset from p to the nearest point }. */

// (hash31m: the hash of a point already taken mod 997; vnoise3 takes its corners' mod once per axis, not once per
// corner, the same numbers for a quarter of the work, since mod works on each axis alone)
export const hash31m = Fn(([p0]: N[]) => {
  const p = vec3(p0).toVar();
  p.assign(fract(p.mul(vec3(0.1379, 0.2357, 0.1871))));
  p.addAssign(dot(p, p.zxy.add(31.73)));
  return fract(p.x.add(p.y).mul(p.z).mul(3.17));
}).setLayout({ name: 'hash31m', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] }) as N;

export const hash31 = Fn(([p]: N[]) => hash31m(mod(p, 997.0)))
  .setLayout({ name: 'hash31', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] }) as N;

export const vnoise3 = Fn(([p]: N[]) => {
  const i: N = floor(p), f: N = fract(p);
  const u: N = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const m0: N = mod(i, 997.0).toVar(), m1: N = mod(i.add(1.0), 997.0).toVar();
  const a = mix(hash31m(m0), hash31m(vec3(m1.x, m0.yz)), u.x), b = mix(hash31m(vec3(m0.x, m1.y, m0.z)), hash31m(vec3(m1.xy, m0.z)), u.x);
  const c = mix(hash31m(vec3(m0.xy, m1.z)), hash31m(vec3(m1.x, m0.y, m1.z)), u.x), d = mix(hash31m(vec3(m0.x, m1.yz)), hash31m(m1), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}).setLayout({ name: 'vnoise3', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] }) as N;

export const fbm3f = Fn(([p0, px]: N[]) => {
  const p = vec3(p0).toVar(), a = float(0.5).toVar(), s = float(0.0).toVar(), f = float(1.0).toVar();
  // (written out octave by octave, as fbm above)
  for (let k = 0; k < 5; k++) {
    const keep = float(1.0).sub(smoothstep(0.25, 0.6, f.mul(px)));
    s.addAssign(a.mul(mix(float(0.5), vnoise3(p), keep)));
    p.assign(p.yzx.mul(2.03).add(vec3(17.1, 5.3, 11.7))); f.mulAssign(2.03); a.mulAssign(0.5);
  }
  return s.div(0.96875);
}).setLayout({ name: 'fbm3f', type: 'float', inputs: [{ name: 'p', type: 'vec3' }, { name: 'px', type: 'float' }] }) as N;

// The GLSL's `out vec3 near` becomes a second member of a returned struct, as the V2 plan (3.2) settles for every out
// parameter: a struct keeps both results named and whole, where packing six numbers into a wider type (there is no
// vec6; a mat3 would waste three) would leave every caller to remember which column is which.
/** What cell3 returns: f = (F1, F2, id), near = the offset from p to the nearest point. */
export const Cell3 = struct({ f: 'vec3', near: 'vec3' }, 'Cell3') as N;

export const cell3 = Fn(([p]: N[]) => {
  const i: N = floor(p), f: N = fract(p);
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar(), near = vec3(1.0).toVar();
  // z, y, x from -1 to 1 inclusive, as the GLSL's three nested int loops
  const span = { start: int(-1), end: int(1), type: 'int', condition: '<=' };
  (Loop as N)(span, span, span, ({ i: z, j: y, k: x }: N) => {
    const c = vec3(float(x), float(y), float(z)), k = i.add(c);
    const o = c.add(0.1).add(vec3(hash31(k), hash31(k.add(19.3)), hash31(k.add(41.9))).mul(0.8)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(hash31(k.add(73.1))); near.assign(o); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  });
  return Cell3(vec3(sqrt(d1), sqrt(d2), id), near);
}).setLayout({ name: 'cell3', type: 'Cell3', inputs: [{ name: 'p', type: 'vec3' }] }) as N;
