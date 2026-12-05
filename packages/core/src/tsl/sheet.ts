// Thin sheets, paper and leather, in TSL: the same functions as SHEET_HEIGHT and SHEET_COLOUR in ../glsl/sheet.ts,
// under the same names, checked against them by the parity harness (packages/core/test/parity/sheet.parity.ts).
// Worked out in the mesh's UVs (world units on the studio's shapes), as cloth and scales are, so the pattern lies in
// the sheet and follows it round a fold. The type (paper or leather) is the `type` argument of sheetFns: only the
// chosen type's code is built. The uniforms (packed by sheet/params.ts) are as V1's:
//   paper    uShA (fibres, fibres per unit, formation, tooth), uShB (cockle, flecks, inclusions, laid),
//            uShC (corrugation, flutes per unit, deckle, foil)
//   leather  uShA (grain, grain cells per unit, creases, pores), uShB (polish, nap, nap cos, nap sin),
//            uShC (tiles, tiles per unit, tile roundness, the glaze worn off the tiles)
//   both     uShD (mottle, -, roughness, -), uShBox (the UVs' least u, v and greatest u, v), uShE (edges are the
//            sheet's own 0 or 1, -, -, -), colours uShC0 body, uShC1 fibres, uShC2 flecks, uShC3 inclusions,
//            uShC4 mottle, uShC5 foil.
//
// How V1's GLSL maps onto this file:
//  - The shapes the colour reads again (the fibres, the inclusions, the formation, the stamp and the deckle of paper;
//    the grain, the wrinkles and the tiles of leather) are worked out once by paperAt / leatherAt and kept in a struct
//    (ShPaper, ShLeather); the height and the colour are both made from it (V1 evaluated them twice). paperHeight and
//    leatherHeight give V1's height from it, for the bake and the parity cases.
//  - The fibre and cell searches stay loops over a runtime index, as V1's, so the cell's hash is worked out from the
//    loop variable on the GPU and not folded by the compiler; the three octaves of shFbm are written out.
// Written for this project from the sources cited above each part; no third-party shader code.
import {
  Fn, Loop, If, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot as dot_, length as length_, abs as abs_, floor, fract, mod, mix as mix_,
  smoothstep, step, clamp, min as min_, max as max_, sqrt, sin, cos, exp, sign, atan, normalize, select, struct,
} from 'three/tsl';
import { hash21, vnoise } from './noise';
import { dpLine } from './depth';
import { Solid } from './living';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, min: N = min_;
const dot: N = dot_, length: N = length_, abs: N = abs_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** The sheet's uniforms (sheet/node.ts makes them; the parity cases give their own). */
export interface ShUniforms { uShA: N; uShB: N; uShC: N; uShD: N; uShE: N; uShBox: N; uShC0: N; uShC1: N; uShC2: N; uShC3: N; uShC4: N; uShC5: N }
export type SheetType = 'paper' | 'leather';

/** Paper's shapes at a point: the height, the fibre on top, the inclusion, the formation, the stamp and the deckle. */
export const ShPaper = struct({ h: 'vec2', f: 'vec2', inc: 'vec2', form: 'float', stamp: 'float', deckle: 'float' }, 'ShPaper') as N;
/** Leather's shapes at a point: the height, the grain's cell, the wrinkles and the tile. */
export const ShLeather = struct({ h: 'vec2', g: 'vec3', w: 'float', t: 'vec4' }, 'ShLeather') as N;

export const shHash2 = Fn(([c]: N[]) => vec2(hash21(c), hash21(c.add(17.31))))
  .setLayout({ name: 'shHash2', type: 'vec2', inputs: [V2('c')] }) as N;

// Three octaves of value noise, each faded to its mean once finer than the footprint (px in p's units), as fbm3f does.
export const shFbm = Fn(([p0, px]: N[]) => {
  const p = vec2(p0).toVar(), s = float(0.0).toVar();
  let a = 0.5, f = 1.0;
  for (let i = 0; i < 3; i++) {
    s.addAssign(float(a).mul(mix(0.5, vnoise(p), float(1.0).sub(smoothstep(0.25, 0.6, px.mul(f))))));
    p.assign(p.mul(2.07).add(13.7)); f *= 2.07; a *= 0.5;
  }
  return s.div(0.875);
}).setLayout({ name: 'shFbm', type: 'float', inputs: [V2('p'), F('px')] }) as N;

// Fibres, after the way a sheet is formed: fibres settle from the slurry flat in the sheet's plane, at random turns,
// overlapping into a felted mat (Kallmes & Corte, "The Structure of Paper I: The Statistical Geometry of an Ideal Two
// Dimensional Fiber Network", Tappi 1960: straight fibres with centres and angles uniformly at random). One straight
// fibre per cell of a unit grid, kept with chance keep, its centre anywhere in its cell and at most half a cell to
// either side of it: so the four cells round q are all that can reach it, a covering search of four. Its cover at q
// is a line of width w (cell units), widened by the footprint fw and dimmed to keep its average (a fibre finer than a
// pixel fades to a faint tone, not dashes). Returns (cover, a random number for the fibre).
export const shFibres = Fn(([q, w, fw, keep, lo]: N[]) => {
  const b = floor(q.sub(0.5)).toVar(), best = float(0.0).toVar(), id = float(0.0).toVar();
  Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }: N) => {
    const k = float(i).toVar();
    const c = b.add(vec2(mod(k, 2.0), floor(k.mul(0.5)))).toVar(), h = shHash2(c).toVar();
    const a = float(3.14159).mul(hash21(c.add(5.13))).toVar(), L = float(0.45).sub(w).mul(mix(lo, 1.0, h.y)).toVar();
    const d = vec2(cos(a), sin(a)).toVar(), r = q.sub(c).sub(h).toVar();
    const t = clamp(dot(r, d), L.negate(), L).toVar(), dist = length(r.sub(d.mul(t)));
    const cov = float(1.0).sub(smoothstep(0.0, w.add(fw), dist)).mul(w).div(w.add(fw)).mul(step(hash21(c.add(9.7)), keep)).toVar();
    If(cov.greaterThan(best), () => { best.assign(cov); id.assign(fract(h.x.mul(7.3).add(h.y))); });
  });
  return vec2(best, id);
}).setLayout({ name: 'shFibres', type: 'vec2', inputs: [V2('q'), F('w'), F('fw'), F('keep'), F('lo')] }) as N;

// (bends straight pieces into arcs: for inclusions, petals and threads that curl)
export const shBend = Fn(([q]: N[]) => q.add(vec2(sin(q.y.mul(2.7)), sin(q.x.mul(2.3))).mul(0.22)))
  .setLayout({ name: 'shBend', type: 'vec2', inputs: [V2('q')] }) as N;

// Worley's cellular noise (1996) in the plane: one jittered point per cell, the nine cells round q searched; F1, F2
// and a random number for the nearest cell.
export const shCell = Fn(([q]: N[]) => {
  const i = floor(q).toVar(), f = fract(q).toVar(), n = vec2(0.0).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar();
  Loop({ start: int(0), end: int(9), type: 'int', condition: '<' }, ({ i: j }: N) => {
    const k = float(j).toVar();
    const c = vec2(mod(k, 3.0).sub(1.0), floor(k.div(3.0)).sub(1.0)).toVar();
    const o = c.add(0.12).add(shHash2(i.add(c)).mul(0.76)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); n.assign(i.add(c)); }).ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  });
  return vec3(sqrt(d1), sqrt(d2), hash21(n.add(3.7)));
}).setLayout({ name: 'shCell', type: 'vec3', inputs: [V2('q')] }) as N;

// The grain side of a hide: cells (the pattern the fibre bundles and the shrinking of the grain layer leave, which
// tanners call the pebble or grain) as Worley cells through a gentle warp, so they are irregular and of differing
// size, slightly long across the hide. Returns (F1, distance into the cell from its border as F2 - F1, its id).
export const shGrain = Fn(([q]: N[]) => {
  const w = vec2(vnoise(q.mul(0.31)), vnoise(q.mul(0.31).add(11.3))).sub(0.5);
  const c = shCell(q.mul(vec2(1.0, 1.15)).add(w.mul(1.1))).toVar();
  return vec3(c.x, c.y.sub(c.x), c.z);
}).setLayout({ name: 'shGrain', type: 'vec3', inputs: [V2('q')] }) as N;

// The grain's height: each cell a soft, rounded pebble (falling off from its point, so pebbles lean and differ),
// cut by a fold where it meets the next; w widens and deepens the fold (where the hide was creased, the folds
// between cells open into a line of wrinkles, as on a real hide, rather than a groove cut across the cells).
export const shPebble = Fn(([g, w]: N[]) => smoothstep(0.0, w.add(0.22), g.y)
  .mul(float(1.0).sub(min(g.x.mul(g.x).mul(1.6), 1.0)).mul(0.5).add(0.5)).mul(float(1.0).sub(w.mul(0.5))))
  .setLayout({ name: 'shPebble', type: 'float', inputs: [V3('g'), F('w')] }) as N;

// Wrinkles: wandering lines where two octaves of value noise cross their middle (rotated off the lattice, so its
// straight runs do not show).
export const shWrinkle = Fn(([r]: N[]) => float(1.0).sub(abs(vnoise(r).mul(0.65).add(vnoise(r.mul(2.3).add(5.0)).mul(0.35)).mul(2.0).sub(1.0))))
  .setLayout({ name: 'shWrinkle', type: 'float', inputs: [V2('r')] }) as N;

// (GLSL's mat2(a, b, c, d) * v, columns (a, b) and (c, d), written out: the rotations the fibres and wrinkles are
// turned by. Written out because three's mat2() of four numbers did not give V1's numbers in the parity cases)
const rot = (a: number, b: number, c: number, d: number, v: N): N => vec2(v.x.mul(a).add(v.y.mul(c)), v.x.mul(b).add(v.y.mul(d)));

/** The type's functions, reading the uniforms u. */
export function sheetFns(type: SheetType, u: ShUniforms) {
  const { uShA, uShB, uShC, uShD, uShE, uShBox, uShC0, uShC1, uShC2, uShC3, uShC4, uShC5 } = u;

  // Embossed tiles (a crocodile's belly and flank): across the belly, columns of large near-square tiles; toward each
  // flank (out from the sheet's middle, the UVs' box) the tiles grow smaller and rounder column by column, down to
  // small round scales in staggered rows, as a crocodilian's ventral scutes give way to its flank scales (the belly cut
  // of a skin; Grigg & Kirshner, "Biology and Evolution of Crocodylians", 2015, on the scale rows). The change is
  // gradual, never a seam: out from the belly each column is narrower than the last, its width falling as exp(-a / L)
  // with the distance a past the belly (so the column coordinate is the integral of 1 / width, L (e^(a / L) - 1),
  // closed form), down to a third; each column's rows as tall as it is wide, their stagger growing with the distance
  // out, the tiles rounder the smaller they are. The rows wander a little. Returns (distance in from the tile's edge
  // in large-tile units, its id, its squared distance from the middle (0 there, 1 at the middle of a side), the
  // distance from its sense-organ pit: the single small pore near the rear of each crocodile scale that tells true
  // crocodile leather from imitations).
  const shTiles = Fn(([p]: N[]) => {
    const t = p.mul(uShC.y).toVar();
    t.addAssign(vec2(vnoise(t.mul(0.3).add(1.0)), vnoise(t.mul(0.3).add(8.0))).sub(0.5).mul(0.3)
      .add(vec2(0.0, vnoise(vec2(t.x.mul(1.1), t.y.mul(0.35)).add(4.0)).sub(0.5).mul(0.35))));
    const X = t.x.sub(uShBox.x.add(uShBox.z).mul(0.5).mul(uShC.y)).toVar(), a = abs(X).sub(1.5).toVar();
    // (the column: across the belly three of width 1; past it, u = L (e^(a / L) - 1) until the width is a third, then
    // even columns of a third)
    const L = 1.8, U3 = 2.0 * L, A3 = L * 1.0986;
    const uu = select(a.lessThan(0.0), X.add(1.5), select(a.lessThan(A3), exp(a.div(L)).sub(1.0).mul(L), a.sub(A3).mul(3.0).add(U3))).toVar();
    const col = floor(uu).toVar(), out = step(0.0, a).toVar();
    // (the column's width at its middle, and how far out it is, 0 on the belly to 1 at the smallest scales)
    const w = select(out.lessThan(0.5), 1.0, select(col.add(0.5).lessThan(U3), float(1.0).div(col.add(0.5).div(L).add(1.0)), 1.0 / 3.0)).toVar();
    const far = out.mul(smoothstep(1.0, 0.33, w));
    // (out on the flank each column's rows are set by half a row against the last's, as the small scales are, with a
    // random part that grows outward; across the belly the rows run on, each slid along a little)
    const v = t.y.div(w).add(out.mul(mod(col, 2.0).mul(0.5).add(far.mul(0.3).mul(hash21(vec2(col, sign(X).add(5.0))).sub(0.5))))).toVar();
    const row = floor(v).toVar(), rh = hash21(vec2(row, out.mul(7.0).add(3.1).add(col.mul(out)))).toVar();
    uu.addAssign(float(1.0).sub(out).mul(0.22).mul(rh.sub(0.5)));
    col.assign(floor(uu));
    const fu = fract(uu).toVar();
    const l = abs(vec2(fu, fract(v)).sub(0.5)).toVar();
    const n = float(1.0).div(w);
    const r = min(uShC.z.mul(0.42).add(0.04).add(n.sub(1.0).mul(0.17)), 0.5).toVar();
    const q = l.sub(float(0.5).sub(r)).toVar();
    const inside = r.sub(length(max(q, 0.0))).sub(min(max(q.x, q.y), 0.0)).mul(w);
    const id2 = vec2(col.add(sign(X).mul(17.0).mul(out)), row.add(out.mul(31.0)));
    const pp = vec2(fu, fract(v)).sub(vec2(0.5, float(0.78).sub(rh.mul(0.1))));
    return vec4(inside, hash21(id2.add(0.7)), dot(l, l).mul(4.0), length(pp).mul(w));
  }).setLayout({ name: 'shTiles', type: 'vec4', inputs: [V2('p')] }) as N;

  // The foil stamp: a seal in the middle of the sheet (the UVs' box), a rounded frame, a ring and a disc inside it.
  // Returns its signed distance in UV units, negative on the foil.
  const shStamp = Fn(([uv]: N[]) => {
    const m = uShBox.xy.add(uShBox.zw).mul(0.5);
    const s = min(uShBox.z.sub(uShBox.x), uShBox.w.sub(uShBox.y)).mul(0.5).toVar();
    const l = uv.sub(m).div(s).toVar(), a = abs(l).sub(vec2(0.62, 0.74)).add(0.1).toVar();
    const frame = abs(length(max(a, 0.0)).add(min(max(a.x, a.y), 0.0)).sub(0.1)).sub(0.022);
    const r = length(l).toVar(), ring = abs(r.sub(0.32)).sub(0.02), disc = r.sub(0.22);
    return min(frame, min(ring, disc)).mul(s);
  }).setLayout({ name: 'shStamp', type: 'float', inputs: [V2('uv')] }) as N;

  // The deckle: where a hand-made sheet ends, in the frame of its mould, the fibres thin out to a ragged, feathered edge.
  // Its distance in from the sheet's edge (the UVs' box, on a shape whose UVs are the sheet) less the ragged margin, in
  // UV units: below 0 there is no paper. 1 everywhere when the shape's UVs are not a sheet.
  const shDeckle = Fn(([uv]: N[]) => {
    const res = float(1.0).toVar();
    If(uShE.x.greaterThanEqual(0.5), () => {
      const lo = uv.sub(uShBox.xy).toVar(), hi = uShBox.zw.sub(uv).toVar();
      const ex = min(lo.x, hi.x).toVar(), ey = min(lo.y, hi.y).toVar(), along = select(ex.lessThan(ey), uv.y, uv.x).toVar();
      const rag = uShC.z.mul(float(0.008).add(vnoise(vec2(along.mul(12.0), 1.3)).mul(0.028)).add(vnoise(vec2(along.mul(61.0), 5.1)).mul(0.012))
        .add(vnoise(vec2(along.mul(230.0), 9.0)).mul(0.006)));
      res.assign(min(ex, ey).sub(rag));
    });
    return res;
  }).setLayout({ name: 'shDeckle', type: 'float', inputs: [V2('uv')] }) as N;

  // Mottle: soft blotches of another tone (a skin's uneven take-up of tan or dye, parchment's patches), with a finer
  // cloud inside them.
  const shMottle = Fn(([c, p, px]: N[]) => {
    const m = smoothstep(0.38, 0.8, shFbm(p.mul(2.2).add(5.0), px.mul(2.2))).mul(shFbm(p.mul(11.0).add(2.0), px.mul(11.0)).mul(0.5).add(0.75));
    return mix(c, uShC4, uShD.x.mul(min(m, 1.0)));
  }).setLayout({ name: 'shMottle', type: 'vec3', inputs: [V3('c'), V2('p'), F('px')] }) as N;

  // Paper: the sheet's cockle (large), and its formation, fibres, tooth, laid lines, flutes, inclusions, the foil's
  // deboss and the deckle's thinning (fine). Tooth is two octaves of value noise at the scale of the fibre flocs that
  // stand from the face; formation is the patchy clumping of fibres, flocs a few millimetres across (seen against the
  // light as a cloudy look, and in raking light as a faint unevenness).
  // (paperAt: the height with the shapes the colour reads again)
  const paperAt = Fn(([p3, px]: N[]) => {
    const p = p3.xy.toVar();
    const mac = shFbm(p.mul(1.6).add(3.1), px.mul(1.6)).sub(0.5).mul(uShB.x.mul(0.9)).add(0.5).toVar(), mic = float(0.5).toVar();
    const form = shFbm(p.mul(22.0), px.mul(22.0)).toVar();
    mic.addAssign(uShA.z.mul(0.3).mul(form.sub(0.5)));
    const tq = 360.0;
    mic.addAssign(uShA.w.mul(float(0.4).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(tq)))).mul(vnoise(p.mul(tq)).sub(0.5))
      .add(float(0.25).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(tq * 2.3)))).mul(vnoise(p.mul(tq * 2.3).add(7.0)).sub(0.5)))));
    const f = vec2(0.0).toVar(), inc = vec2(0.0).toVar(), stamp = float(1.0).toVar(), deckle = float(1.0).toVar();
    If(uShA.x.greaterThan(0.0), () => {
      const k = uShA.y;
      const f1 = shFibres(p.mul(k), 0.03, px.mul(k), 1.0, 0.4).toVar();
      const f2 = shFibres(rot(0.6, 0.8, -0.8, 0.6, p).mul(k).mul(1.37).add(9.1), 0.03, px.mul(k).mul(1.37), 1.0, 0.4).toVar();
      mic.addAssign(uShA.x.mul(0.45).mul(max(f1.x, f2.x).sub(0.02)));
      f.assign(select(f1.x.greaterThan(f2.x), f1, f2));
    });
    If(uShB.w.greaterThan(0.0), () => {
      // (laid lines: the close wires of the mould, the sheet a little thinner over each; chain lines: the wires that tie
      // them, about an inch apart)
      const lk = 75.0, keep = float(1.0).sub(smoothstep(0.3, 0.7, px.mul(lk)));
      mic.addAssign(uShB.w.mul(keep.mul(0.12).mul(sin(p.y.mul(lk * 6.2832))).sub(dpLine(p.x.mul(3.2).add(0.3), 0.05, px.mul(3.2)).mul(0.3))));
    });
    If(uShC.x.greaterThan(0.0), () => {
      // (the liner glued over the flutes' crests and sagging a little between them)
      const c = abs(cos(p.y.mul(3.14159).mul(uShC.y))).toVar();
      mac.addAssign(uShC.x.mul(0.5).mul(c.mul(c).sub(0.5)).mul(float(1.0).sub(smoothstep(0.3, 0.7, px.mul(uShC.y)))));
    });
    If(uShB.z.greaterThan(0.0), () => {
      inc.assign(shFibres(shBend(p.mul(6.0).add(4.4)), 0.08, px.mul(6.0), uShB.z.mul(0.8), 0.15));
      mic.addAssign(inc.x.mul(0.5));
    });
    If(uShC.w.greaterThan(0.0), () => {
      stamp.assign(shStamp(p));
      mac.subAssign(uShC.w.mul(0.5).mul(float(1.0).sub(smoothstep(-0.004, 0.004, stamp))));
    });
    If(uShC.z.greaterThan(0.0), () => {
      deckle.assign(shDeckle(p));
      mic.subAssign(float(1.0).sub(smoothstep(0.0, 0.05, deckle)).mul(0.4));
    });
    return ShPaper(vec2(mac, mic), f, inc, form, stamp, deckle);
  }).setLayout({ name: 'paperAt', type: 'ShPaper', inputs: [V3('p3'), F('px')] }) as N;

  // Leather: the grain's cells domed, with fine creases between them (the grain layer folds there, F2 - F1 small);
  // wrinkles across the grain; a gentle unevenness in the large; pores, the hair follicles, as small pits inside the
  // cells; and embossed tiles, raised in the middle with deep grooves between, carrying the grain on their tops.
  // (leatherAt: the height with the shapes the colour reads again)
  const leatherAt = Fn(([p3, px]: N[]) => {
    const p = p3.xy.toVar();
    const k = uShA.y, qpx = px.mul(k).toVar(), keep = float(1.0).sub(smoothstep(0.25, 0.7, qpx)).toVar();
    // (a hide is never quite flat: a gentle, large unevenness)
    const mac = shFbm(p.mul(1.3).add(7.0), px.mul(1.3)).sub(0.5).mul(0.35).add(0.5).toVar(), mic = float(0.5).toVar();
    const w = uShA.z.mul(smoothstep(0.75, 0.97, shWrinkle(rot(0.8, 0.6, -0.6, 0.8, p).mul(k).mul(0.09)))).toVar();
    const g = vec3(0.0).toVar(), t = vec4(0.0).toVar();
    If(uShA.x.greaterThan(0.0), () => {
      g.assign(shGrain(p.mul(k)));
      mic.addAssign(uShA.x.mul(keep).mul(shPebble(g, w.mul(0.4)).sub(0.55).mul(0.55).add(g.z.sub(0.5).mul(0.06))));
    });
    mic.subAssign(w.mul(0.15).mul(float(1.0).sub(keep)));
    If(uShA.w.greaterThan(0.0), () => {
      const pq = p.mul(k).mul(2.2).add(3.3).toVar(), pc = floor(pq).toVar(), h = shHash2(pc).toVar();
      const d = length(fract(pq).sub(0.3).sub(h.mul(0.4))), r = h.y.mul(0.07).add(0.08).toVar();
      mic.subAssign(uShA.w.mul(0.45).mul(step(hash21(pc.add(1.7)), 0.55)).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(2.2).div(r.mul(6.0)))))
        .mul(float(1.0).sub(smoothstep(r.mul(0.3), r, d))));
    });
    If(uShB.y.greaterThan(0.0), () => {
      mic.addAssign(uShB.y.mul(0.12).mul(vnoise(p.mul(520.0)).sub(0.5)).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(520.0)))));
    });
    If(uShC.x.greaterThan(0.0), () => {
      t.assign(shTiles(p));
      // (steep groove walls, then a broad top rising only a little toward the middle)
      const tpx = px.mul(uShC.y).toVar(), groove = smoothstep(0.0, tpx.add(0.06), t.x), dome = float(1.0).sub(min(t.z, 1.0));
      mac.addAssign(uShC.x.mul(groove.mul(0.9).mul(dome.mul(0.3).add(0.7)).mul(t.y.mul(0.2).add(0.9)).sub(0.65)));
      // (the pore of each scale's sense organ, a small round pit)
      mac.subAssign(uShC.x.mul(0.12).mul(float(1.0).sub(smoothstep(0.022, 0.04, t.w))).mul(float(1.0).sub(smoothstep(0.3, 0.8, tpx.mul(12.0)))));
    });
    return ShLeather(vec2(mac, mic), g, w, t);
  }).setLayout({ name: 'leatherAt', type: 'ShLeather', inputs: [V3('p3'), F('px')] }) as N;

  // The sheet's look at the point the depth layer found, from the shapes there: p the UVs, px the footprint, crevice 0
  // on ridges to 1 in hollows, V the direction to the eye in the UVs' frame (x along u, y along v, z out).
  const paperOf = Fn(([sh, p, px, _crevice, _V]: N[]) => {
    const col = vec3(uShC0).toVar(), rough = float(uShD.z).toVar(), metal = float(0.0).toVar();
    // (formation: thicker flocs a touch darker, thin places paler; tooth a fine speckle of light and shade)
    col.mulAssign(uShA.z.mul(0.2).mul(sh.get('form').sub(0.5)).add(1.0));
    col.mulAssign(uShA.w.mul(0.08).mul(vnoise(p.mul(360.0)).sub(0.5)).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(360.0)))).add(1.0));
    If(uShD.x.greaterThan(0.0), () => { col.assign(shMottle(col, p, px)); });
    If(uShA.x.greaterThan(0.0), () => {
      const f = sh.get('f').toVar();
      col.assign(mix(col, uShC1.mul(f.y.mul(0.2).add(0.9)), min(uShA.x.mul(1.6).mul(f.x), 1.0)));
      rough.mulAssign(float(1.0).sub(uShA.x.mul(0.2).mul(f.x)));
    });
    If(uShB.y.greaterThan(0.0), () => {
      // (flecks: short dark slivers of bark and unbleached fibre)
      const fl = shFibres(p.mul(70.0).add(2.2), 0.09, px.mul(70.0), uShB.y.mul(0.5), 0.2).toVar();
      col.assign(mix(col, uShC2.mul(fl.y.mul(0.6).add(0.7)), min(fl.x.mul(1.5), 1.0)));
    });
    If(uShB.z.greaterThan(0.0), () => {
      // (inclusions: bits of petal, leaf and thread, each a little different in colour)
      const inc = sh.get('inc').toVar();
      const ic = mix(uShC3, mix(uShC3, vec3(0.36, 0.33, 0.17), 0.75), step(0.6, inc.y)).mul(fract(inc.y.mul(13.0)).mul(0.5).add(0.75));
      col.assign(mix(col, ic, min(inc.x.mul(1.4), 1.0)));
    });
    If(uShB.w.greaterThan(0.0), () => { col.mulAssign(float(1.0).sub(uShB.w.mul(0.06).mul(dpLine(p.x.mul(3.2).add(0.3), 0.05, px.mul(3.2))))); });
    If(uShC.x.greaterThan(0.0), () => { col.mulAssign(float(1.0).sub(uShC.x.mul(0.05).mul(float(1.0).sub(abs(cos(p.y.mul(3.14159).mul(uShC.y))))))); });
    If(uShC.z.greaterThan(0.0), () => {
      // (toward the deckle the sheet thins: paler, and the light comes through it)
      const e = float(1.0).sub(smoothstep(0.0, 0.05, sh.get('deckle')));
      col.assign(mix(col, min(col.mul(1.07).add(0.02), vec3(1.0)), e));
    });
    If(uShC.w.greaterThan(0.0), () => {
      // (the foil: a metal leaf pressed into the sheet by a heated die; it picks up a little of the paper's tooth, and
      // in a few specks did not take)
      const fw = max(px, 1e-4), on = float(1.0).sub(smoothstep(fw.negate(), fw, sh.get('stamp'))).mul(uShC.w).toVar();
      on.mulAssign(float(1.0).sub(smoothstep(0.82, 0.92, vnoise(p.mul(140.0).add(3.0))).mul(0.9).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(140.0))))));
      const foil = uShC5.mul(vnoise(p.mul(30.0)).mul(0.18).add(0.9));
      col.assign(mix(col, foil, on));
      metal.assign(on);
      rough.assign(mix(rough, uShA.w.mul(0.12).add(0.14), on));
    });
    return Solid(col, rough, metal, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
  }).setLayout({ name: 'paperOf', type: 'Solid', inputs: [{ name: 'sh', type: 'ShPaper' }, V2('p'), F('px'), F('crevice'), V3('V')] }) as N;

  const leatherOf = Fn(([sh, p, px, _crevice, V]: N[]) => {
    const col = vec3(uShC0).toVar(), rough = float(uShD.z).toVar();
    const k = uShA.y, qpx = px.mul(k), keep = float(1.0).sub(smoothstep(0.25, 0.7, qpx)).toVar(), top = float(0.6).toVar();
    If(uShD.x.greaterThan(0.0), () => { col.assign(shMottle(col, p, px)); });
    If(uShA.x.greaterThan(0.0), () => {
      // (each cell a shade of its own; the folds between darker, where the finish lies thicker and the light does not reach)
      const g = sh.get('g').toVar(), w = sh.get('w').toVar();
      top.assign(mix(0.6, smoothstep(0.02, 0.2, g.y).mul(float(1.0).sub(min(g.x.mul(g.x).mul(1.6), 1.0).mul(0.5))), keep));
      col.mulAssign(mix(float(1.0).sub(w.mul(0.1)), g.z.mul(0.08).add(0.96).mul(float(1.0).sub(w.mul(0.3).add(0.2).mul(uShA.x).mul(float(1.0).sub(smoothstep(0.0, w.mul(0.3).add(0.12), g.y))))), keep));
      col.mulAssign(float(1.0).sub(uShA.x.mul(0.1).mul(float(1.0).sub(keep))));
    });
    // (rubbed high points burnished: glossier and a little darker; the creases stay dry and matte)
    rough.assign(mix(rough, rough.mul(0.5), uShB.x.mul(top)));
    rough.assign(mix(rough, min(rough.mul(1.35), 1.0), float(0.6).mul(float(1.0).sub(top))));
    col.mulAssign(float(1.0).sub(uShB.x.mul(0.12).mul(top)));
    If(uShC.x.greaterThan(0.0), () => {
      // (tiles: their tops worn paler and glossier, the grooves deep and dark)
      const t = sh.get('t').toVar();
      const tpx = px.mul(uShC.y).toVar(), groove = smoothstep(0.0, tpx.add(0.06), t.x).toVar(), dome = float(1.0).sub(min(t.z, 1.0)).toVar();
      col.mulAssign(mix(0.35, 1.0, groove).mul(t.y.mul(0.24).add(0.88)).mul(uShC.x.mul(0.3).mul(dome).add(1.0)));
      rough.assign(mix(min(rough.mul(1.5), 1.0), rough.mul(float(1.0).sub(dome.mul(0.4))), groove));
      // (the pore dark; and the glaze, rolled on with agate and polished, worn through on the high middles of the
      // tiles in patches, there paler and duller)
      col.mulAssign(float(1.0).sub(float(0.35).mul(float(1.0).sub(smoothstep(0.02, 0.04, t.w))).mul(float(1.0).sub(smoothstep(0.3, 0.8, tpx.mul(12.0))))));
      const worn = uShC.w.mul(dome).mul(groove).mul(smoothstep(0.4, 0.75, shFbm(p.mul(3.0).add(4.0), px.mul(3.0)).add(t.y.sub(0.5).mul(0.25)))).toVar();
      col.assign(mix(col, col.mul(1.35).add(0.03), worn));
      rough.assign(mix(rough, min(rough.add(0.35), 1.0), worn));
    });
    If(uShB.y.greaterThan(0.0), () => {
      // A nap: the short fibres raised by buffing lean the way they were last brushed; looked at along their lean you
      // see their sides (lighter), against it their cut ends in shadow (darker), as with velvet's pile, so brushed
      // patches show as lighter and darker shapes that turn as the sheet does. The lean: napAngle, turned over in
      // patches where a hand has brushed it the other way, wandering a little. No gloss (see the material).
      const turned = smoothstep(0.42, 0.58, vnoise(p.mul(1.4).add(2.0))), wob = vnoise(p.mul(3.0).add(6.0)).sub(0.5).mul(0.7);
      const a = atan(uShB.w, uShB.z).add(turned.mul(3.14159)).add(wob).toVar();
      const shade = dot(normalize(V.xy.add(1e-5)), vec2(cos(a), sin(a))).mul(length(V.xy));
      col.mulAssign(uShB.y.mul(shade.mul(0.3).add(vnoise(p.mul(500.0)).sub(0.5).mul(0.1).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(500.0)))))).add(1.0));
      rough.assign(mix(rough, 1.0, uShB.y));
    });
    return Solid(col, rough, 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
  }).setLayout({ name: 'leatherOf', type: 'Solid', inputs: [{ name: 'sh', type: 'ShLeather' }, V2('p'), F('px'), F('crevice'), V3('V')] }) as N;

  const at = type === 'paper' ? paperAt : leatherAt, of = type === 'paper' ? paperOf : leatherOf;
  /** V1's paperHeight / leatherHeight (p3, px) → vec2: the type's height, for the bake. */
  const height = Fn(([p3, px]: N[]) => at(p3, px).get('h'))
    .setLayout({ name: `${type}Height`, type: 'vec2', inputs: [V3('p3'), F('px')] }) as N;
  /** V1's paper / leather (p, px, crevice, V) → Solid: the shapes worked out again and the look from them. */
  const colour = (p: N, px: N, crevice: N, V: N): N => of(at(vec3(p, 0.0), px), p, px, crevice, V);
  return { at, height, colourOf: of, colour, shTiles, shStamp, shDeckle, shMottle };
}
