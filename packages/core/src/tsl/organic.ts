// Living surfaces (leaf, petal, fruit skin; scales are tsl/scales.ts), in TSL: the same functions as ORGANIC in
// ../glsl/organic.ts, under the same names, checked against them by the parity harness
// (packages/core/test/parity/organic.parity.ts). Written for this project; no third-party shader code.
//
// Leaves and petals are read in their own UV space: u across the blade (0.5 the midrib), v from the base (0) to the
// tip (1). A negative v marks the attached part (a leaf's stalk, a flower's middle). Fruit is read from the object's
// own position (a sphere of radius 1).
//
// ogCell(vec2 p) → (F1, F2, id): two-dimensional cellular noise after Worley, "A Cellular Texture Basis Function"
// (SIGGRAPH 1996), one jittered point per lattice square, nine squares searched (9 hashes x 3). F2 - F1 is small along
// the cell walls, so it draws a leaf's reticulate vein network; F1 alone gives a dome per cell.
//
// ogLeaf, ogPetal, ogFruit(uv, p, px, A, B, c0..c4) → Organic. px is the pixel's footprint in uv (x) and in p (y), so
// lines can widen and fade instead of breaking into dashes far away. A, B and the colours are laid out as
// organic/params.ts organicParams says. Organic.back is how much light the point lets through (0 to 1), in the colour
// Organic.tint; Organic.height is a bump in object units; bloom is finished off in organic/node.ts once the bent
// normal is known, as it changes with the angle of view.
// Cost: leaf 2 ogCell, 1 fbm and 3 vnoise; petal 4 vnoise; fruit 1 cell3 and 1 fbm3f and 1 vnoise3. No texture lookups.
//
// How V1's GLSL maps onto this file:
//  - The Organic struct is built at the end of each function from plain variables (V1 assigned its members as it
//    went); ogInit's defaults are those variables' first values.
//  - ogCell's nine squares are written out when the graph is built (a 3 x 3 search: the square's offset is a whole
//    number added to the point's own square, exact in any precision).
//  - ogPetal's early return for the flower's middle is an If / Else over the same variables.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, dot, abs, fract, floor, sqrt, sin, pow, clamp, max as max_, mix as mix_, smoothstep, step, normalize, select, struct } from 'three/tsl';
import { hash21, vnoise, fbm, vnoise3, fbm3f, cell3 } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, max: N = max_, mix: N = mix_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const V4 = (name: string) => ({ name, type: 'vec4' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** struct Organic: colour, the colour light takes through it, bump height, roughness scale, light let through, and
 * film, silver, bloom and id (bloom finished off in the harness). */
export const Organic = struct({ color: 'vec3', tint: 'vec3', height: 'float', rough: 'float', back: 'float', film: 'float', silver: 'float', bloom: 'float', id: 'float' }, 'Organic') as N;

export const ogCell = Fn(([p]: N[]) => {
  const i = floor(p).toVar(), f = fract(p).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar();
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    const c = vec2(x, y), k = i.add(c).toVar();
    const o = c.add(0.1).add(vec2(hash21(k), hash21(k.add(19.3))).mul(0.8)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(hash21(k.add(73.1))); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}).setLayout({ name: 'ogCell', type: 'vec3', inputs: [V2('p')] }) as N;
// (a line of half-width w at d = 0, widened by the footprint fw and dimmed to keep its average)
export const ogLine = Fn(([d, w, fw]: N[]) => float(1.0).sub(smoothstep(w, w.add(fw).add(1e-4), abs(d))).mul(w).div(w.add(fw.mul(0.5))))
  .setLayout({ name: 'ogLine', type: 'float', inputs: [F('d'), F('w'), F('fw')] }) as N;
// The studio leaf's half-width at t along it (base 0, tip 1): rounded at the base, pointed at the tip. specimens.ts
// builds the blade with the same curve, so u * w(v) is true distance from the midrib.
export const ogLeafW = Fn(([t]: N[]) => pow(sin(pow(clamp(t, 0.0, 1.0), 0.7).mul(3.14159)), 0.8).mul(0.55))
  .setLayout({ name: 'ogLeafW', type: 'float', inputs: [F('t')] }) as N;

const OG_INPUTS = [V2('uv'), V3('p'), V2('px'), V4('A'), V4('B'), V3('c0'), V3('c1'), V3('c2'), V3('c3'), V3('c4')];

export const ogLeaf = Fn(([uv, p, px, A, B, c0, c1, c2, c3, c4]: N[]) => {
  void p; void B;
  const t = uv.y.toVar(), s = uv.x.mul(2.0).sub(1.0).toVar(), w = ogLeafW(t).toVar(), as = abs(s).toVar();
  const q = vec2(s.mul(w), t.mul(2.0)).toVar();
  const ax = abs(q.x).toVar(), fw = px.x.mul(2.0).toVar();
  // Midrib: wide at the base, thinning to the tip. Secondary veins: leave the midrib at a slant and curve up towards
  // the tip, staggered side to side, fading before the margin where real ones loop into each other. Finer veins:
  // the walls of two sizes of Worley cells, the larger (tertiary) bolder, the smaller (areoles) faint.
  const mid = ogLine(q.x, float(0.028).mul(float(1.0).sub(t.mul(0.7))).add(0.004), fw).toVar();
  const f = A.x.mul(4.2).toVar();
  const ph = q.y.sub(ax.mul(0.85)).sub(ax.mul(0.45).mul(ax)).add(vnoise(q.mul(5.0)).sub(0.5).mul(0.1)).mul(f).add(select(s.greaterThan(0.0), 0.5, 0.0)).toVar();
  const sec = ogLine(fract(ph.add(0.5)).sub(0.5), float(0.085).mul(float(1.0).sub(as.mul(0.6))), fw.mul(f))
    .mul(float(1.0).sub(smoothstep(0.75, 0.97, as))).mul(step(0.04, t)).toVar();
  const ter = ogCell(q.mul(6.0).mul(A.x).add(3.1)).toVar(), ret = ogCell(q.mul(17.0).mul(A.x)).toVar();
  const net = max(ogLine(ter.y.sub(ter.x), 0.035, fw.mul(6.0).mul(A.x)).mul(0.4), ogLine(ret.y.sub(ret.x), 0.05, fw.mul(17.0).mul(A.x)).mul(0.18)).toVar();
  const vein = max(mid, A.y.mul(max(sec, net))).toVar();
  const major = max(mid, A.y.mul(sec)).toVar();
  // Colour: deeper along the middle, paler towards the margin and tip, mottled a little; veins paler again.
  const margin = max(as, smoothstep(0.8, 1.0, t)).toVar();
  const n = fbm(q.mul(2.3).add(11.0)).toVar();
  const col = mix(c0, c1, smoothstep(0.25, 1.0, margin)).mul(n.mul(0.24).add(0.88)).toVar();
  // Autumn: the green goes first at the margins and in patches; red, orange and yellow there, with brown spots.
  const aut = select(A.w.greaterThan(0.0), smoothstep(0.42, 0.62, margin.mul(0.55).add(n.mul(0.55)).add(A.w.mul(0.5)).sub(0.38)), 0.0).toVar();
  const warm = mix(c4, vec3(0.78, 0.4, 0.05), smoothstep(0.35, 0.75, vnoise(q.mul(3.0).add(5.0)))).toVar();
  const spot = smoothstep(0.7, 0.8, vnoise(q.mul(11.0))).mul(aut).toVar();
  warm.assign(mix(warm, vec3(0.32, 0.17, 0.07), max(spot, smoothstep(0.92, 1.0, margin).mul(0.6))));
  col.assign(mix(mix(col, vec3(0.5, 0.48, 0.08), smoothstep(0.0, 0.5, aut).mul(0.5)), warm, aut));
  const color = mix(col, mix(c2, col, aut.mul(0.25)), vein.mul(0.7)).toVar();
  // Relief: veins raised, each areole a faint dome. Light through: blocked by the thicker veins, deeper where autumn.
  const height = vein.mul(0.004).add(major.mul(0.004)).add(smoothstep(0.0, 0.5, ret.x).mul(float(1.0).sub(vein)).mul(0.0008)).toVar();
  const rough = vein.mul(0.5).add(1.0).toVar();
  const back = A.z.mul(float(1.0).sub(vein.mul(0.85))).mul(smoothstep(0.1, 0.5, ret.x).mul(0.3).add(0.85)).toVar();
  const tint = mix(c3, color.mul(1.5), aut).toVar();
  If(uv.y.lessThan(0.0), () => { color.assign(c2.mul(0.85)); height.assign(0.0); back.assign(A.z.mul(0.3)); tint.assign(c3); });
  return Organic(color, tint, height, rough, back, 0.0, 0.0, 0.0, 0.0);
}).setLayout({ name: 'ogLeaf', type: 'Organic', inputs: OG_INPUTS }) as N;

export const ogPetal = Fn(([uv, p, px, A, B, c0, c1, c2, c3, c4]: N[]) => {
  const color = vec3(c0).toVar(), tint = vec3(c0).toVar(), height = float(0.0).toVar(), rough = float(1.0).toVar();
  const back = float(0.0).toVar(), bloom = float(0.0).toVar();
  If(uv.y.lessThan(0.0), () => {
    // (the middle: a cushion of stamens, little bumps)
    const b = vnoise(p.xz.mul(70.0).add(p.y.mul(20.0))).toVar();
    color.assign(c4.mul(b.mul(0.6).add(0.6))); height.assign(b.mul(0.004)); rough.assign(1.3);
  }).Else(() => {
    const t = uv.y.toVar(), s = uv.x.mul(2.0).sub(1.0).toVar(), fw = px.x.mul(2.0).toVar();
    const margin = max(abs(s), pow(t, 6.0)).toVar();
    // Base to edge, with a slight watery mottling.
    const col = mix(c0, c1, smoothstep(0.15, 0.95, t)).mul(vnoise(vec2(s.mul(4.0), t.mul(3.0))).mul(0.16).add(0.92)).toVar();
    // Fine veins: lines of constant u, which fan out from the narrow base as the petal widens, wandering a little.
    const f = A.x.mul(16.0).toVar(), v = s.mul(f).add(vnoise(vec2(s.mul(6.0), t.mul(4.0))).mul(0.6)).toVar();
    const vein = A.y.mul(ogLine(fract(v.add(0.5)).sub(0.5), 0.12, fw.mul(f))).mul(float(1.0).sub(t.mul(0.6))).toVar();
    // Streaks: broken lines of colour running out from the throat, strongest near the base.
    const st = A.w.mul(smoothstep(0.55, 0.8, vnoise(vec2(s.mul(9.0).mul(A.x), t.mul(1.8))))).mul(float(1.0).sub(smoothstep(0.35, 0.9, t))).mul(smoothstep(0.02, 0.12, t)).toVar();
    const pic = B.x.mul(smoothstep(0.86, 0.95, margin.add(vnoise(vec2(s, t).mul(18.0)).sub(0.5).mul(0.06)))).toVar();
    col.assign(mix(col, c2, max(st, pic)));
    color.assign(col.mul(float(1.0).sub(vein.mul(0.25))));
    height.assign(vein.mul(0.0015));
    back.assign(A.z.mul(float(1.0).sub(vein.mul(0.4))).mul(float(1.0).sub(max(st, pic).mul(0.5))));
    tint.assign(c3);
    bloom.assign(B.y);
  });
  return Organic(color, tint, height, rough, back, 0.0, 0.0, bloom, 0.0);
}).setLayout({ name: 'ogPetal', type: 'Organic', inputs: OG_INPUTS }) as N;

export const ogFruit = Fn(([uv, p, px, A, B, c0, c1, c2, c3, c4]: N[]) => {
  void c2;
  const color = vec3(c0).toVar(), tint = vec3(c3).toVar(), height = float(0.0).toVar(), rough = float(1.0).toVar();
  const back = float(A.z).toVar(), bloom = float(0.0).toVar();
  If(B.z.lessThan(0.5), () => {
    // Citrus: the peel is pitted over its oil glands (a pit at each Worley point), faintly lumpy between.
    const c = cell3(p.mul(26.0).mul(A.x)).get('f').toVar();
    const pit = float(1.0).sub(smoothstep(0.0, 0.42, c.x)).toVar();
    height.assign(A.y.mul(0.004).mul(fbm3f(p.mul(9.0), px.y).mul(0.4).sub(pit)));
    color.assign(c0.mul(float(1.0).sub(A.y.mul(0.3).mul(pit))).mul(vnoise3(p.mul(3.0)).mul(0.12).add(0.94)));
    rough.assign(pit.mul(0.6).add(1.0));
  }).ElseIf(B.z.lessThan(1.5), () => {
    // Apple: red blush over the ground colour on one side, broken into streaks that run stem to base.
    const side = fbm3f(p.mul(1.4), px.y).mul(0.55).add(normalize(p).x.mul(0.5).add(0.5).mul(0.35)).toVar();
    const streak = vnoise3(p.mul(vec3(11.0, 1.4, 11.0)).mul(A.x)).mul(vnoise3(p.mul(4.0).add(9.0)).add(0.5)).toVar();
    const blush = A.w.mul(smoothstep(0.3, 0.6, side.add(A.w.mul(0.2)))).mul(streak.mul(0.6).add(0.55)).toVar();
    const c = cell3(p.mul(13.0).mul(A.x)).get('f').toVar();
    const speck = A.y.mul(0.7).mul(float(1.0).sub(smoothstep(0.03, px.y.mul(13.0).add(0.06), c.x))).mul(step(0.5, c.z)).toVar();
    color.assign(mix(mix(c0, c1, sat(blush)), c4, speck));
    height.assign(speck.mul(-0.001));
    tint.assign(mix(c3, c1, sat(blush).mul(0.5)));
  }).Else(() => {
    // Plum: dark skin, slightly redder in patches, with a dusty wax bloom rubbed away in places.
    color.assign(mix(c0, c1, smoothstep(0.4, 0.8, fbm3f(p.mul(1.8), px.y)).mul(0.35)));
    const wipe = fbm3f(p.mul(2.2).mul(A.x).add(4.0), px.y).toVar();
    bloom.assign(B.x.mul(smoothstep(0.42, 0.6, wipe)).mul(vnoise3(p.mul(30.0)).mul(0.5).add(0.75)));
    const c = cell3(p.mul(10.0).mul(A.x)).get('f').toVar();
    const speck = A.y.mul(0.6).mul(float(1.0).sub(smoothstep(0.03, px.y.mul(10.0).add(0.07), c.x))).mul(step(0.6, c.z)).toVar();
    color.assign(mix(color, c4, speck));
  });
  If(uv.y.lessThan(0.0), () => {
    // (the stalk: woody brown, or a green button on citrus)
    color.assign(select(B.z.lessThan(0.5), vec3(0.22, 0.3, 0.08), vec3(0.24, 0.16, 0.08)));
    rough.assign(1.6); height.assign(0.0); bloom.assign(0.0); back.assign(0.0);
  });
  return Organic(color, tint, height, rough, back, 0.0, 0.0, bloom, 0.0);
}).setLayout({ name: 'ogFruit', type: 'Organic', inputs: OG_INPUTS }) as N;
