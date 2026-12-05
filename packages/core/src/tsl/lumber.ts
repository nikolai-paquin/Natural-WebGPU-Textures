// Sawn and weathered wood, in TSL: the same functions as LUMBER_HEIGHT and LUMBER_COLOUR in ../glsl/lumber.ts, checked
// against them by the parity harness (packages/core/test/parity/lumber.parity.ts). V1's define (LB_PLANK … LB_OSB) is
// the `kind` argument here, and the plank's LV_DISORDER, LB_KNOTS and LB_SWIRL are `flags`: only the chosen code is
// built. Worked out in the object's own coordinates, the grain in g = (along, across, depth), along the direction.
//
// Where the looks come from (each kind's make and sources in full in ../glsl/lumber.ts):
//  - Growth rings: Peachey, "Solid Texturing of Complex Surfaces" (SIGGRAPH 1985) and Perlin, "An Image Synthesizer"
//    (SIGGRAPH 1985): the distance from the tree's axis, perturbed by noise, modulo the ring width; early and late
//    wood, pores, rays and figure after Hoadley, "Understanding Wood" (2000), and Beals & Davis, "Figure in Wood"
//    (Forest Products Lab. 1977); olive's wild figure a strong domain warp (Quilez's domain warping of value noise).
//  - Irregular growth: Hoadley ch. 2 and 3 (sweep, crook, reaction wood); runs of wide and narrow years, Fritts,
//    "Tree Rings and Climate" (1976).
//  - End grain and its drying checks: Forest Products Laboratory, "Wood Handbook" (FPL-GTR-282, 2021, ch. 4 and 13).
//  - Weathering, driftwood and barn boards: Williams, "Weathering of Wood", in Rowell, "Handbook of Wood Chemistry and
//    Wood Composites" (2005, ch. 7); iron staining, Wood Handbook ch. 16.
//  - Spalting: Robinson, Richter & Laks, "Colonization of sugar maple by spalting fungi" (Forest Products J. 2007).
//  - Herringbone parquet: the staircase tiling of the plane by an L of two blocks, lattice (1, 1) and (5, -5).
//  - Split shingles: Cedar Shake & Shingle Bureau, "Design and Application Manual" (2017).
//  - Oriented strand board: APA, "OSB Performance by Design" (2016).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min as min_, abs as abs_, sin, cos, atan, exp, dot as dot_, normalize, mod, select as select_, struct } from 'three/tsl';
import { vnoise3, hash31, hash21 } from './noise';
import { dpLumps, dpCell4 } from './depth';
import { Lv, Solid, lsq, lvPlane, lvWave, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { LumberKind } from '../lumber/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_, min: N = min_, abs: N = abs_, dot: N = dot_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** The plank's optional parts, V1's defines from lumberParams: LV_DISORDER, LB_KNOTS, LB_SWIRL. */
export interface LumberFlags { disorder?: boolean; knots?: boolean; swirl?: boolean }

/** What lbGrain works out (V1 set them as globals lbLw, lbLwS, lbPore, lbRay, lbYear, lbFig, lbRib, lbEye, lbT). */
const LbGrain = struct({ lw: 'float', lws: 'float', pore: 'float', ray: 'float', year: 'float', fig: 'float', rib: 'float', eye: 'float', t: 'float' }, 'LbGrain') as N;

// A line at d of width w, widened by the footprint f and dimmed to keep its average (the spalted zone lines).
const lbLine = Fn(([d, w, f]: N[]) => one(smoothstep(w, w.add(f).add(1e-5), abs(d))).mul(min(1.0, w.div(max(f.mul(0.5), 1e-5)))))
  .setLayout({ name: 'lbLine', type: 'float', inputs: [F('d'), F('w'), F('f')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. `wearE` gives
 * the depth layer's uWearE (barn boards read its raised grain), read only inside a Fn body. */
export function lumberFns(kind: LumberKind, flags: LumberFlags, u: LvUniforms, wearE: () => N = () => vec3(0.0)) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const plank = kind === 'plank', disorder = plank && !!flags.disorder, knots = plank && !!flags.knots, swirl = plank && !!flags.swirl;
  // (the kind's disorder, uLvD.w, only where its params ask for it: elsewhere its code is not built)
  const DIS = uLvD.w;
  const lbG = (p: N): N => vec3(lvTurn(p.xy), p.z);

  // The grain at g = (along, across, depth), k rings per unit, seed per board, tilt how far the tree's axis leans
  // along it: the late wood (0..1), pores, rays, the year, figure and ribbon.
  const lbGrain = Fn(([g, k, px, seed, tilt]: N[]) => {
    const sw: N = plank ? uLvB.z : float(0.0), st: N = plank ? uLvB.w : float(0.0);
    const pith = vec2(mix(fract(seed.mul(7.3)).sub(0.5).mul(0.3), -9.0, st),
      mix(-0.75, -0.4, st).add(tilt.mul(g.x)).add(sin(g.x.mul(2.1).add(seed.mul(6.0))).mul(0.05))).toVar();
    if (disorder) {
      // (disorder, uLvD.w: a real log is no straight cone. Its pith wanders across the board and in and out of it along
      // the length, so the cathedrals stand off centre and their apexes crowd in one place and open out in another;
      // Hoadley 2000, ch. 2, on sweep and crook, and on the flat-sawn figure as the plane cutting the rings' stack)
      pith.addAssign(vec2(lvWave(g.x.mul(0.18).add(seed.mul(5.0))).mul(0.24).add(lvWave(g.x.mul(0.431).add(0.3)).mul(0.1)),
        lvWave(g.x.mul(0.302).add(seed.mul(3.0))).mul(0.1)).mul(DIS));
    }
    // (the rings pulled about at two sizes: the tree's own wander, and smaller swirls round the figure)
    const wq = g.mul(vec3(st.mul(1.1).add(0.35), 1.3, 1.3)).add(seed.mul(13.0)).toVar();
    const wf = sw.mul(2.5).add(1.0).toVar();
    const w = g.yz.add(vec2(vnoise3(wq.mul(wf)), vnoise3(wq.mul(wf).add(7.3))).sub(0.5).mul(sw.mul(0.2).add(0.12))).toVar();
    if (plank) If(sw.greaterThan(0.0), () => {
      w.addAssign(vec2(vnoise3(wq.mul(wf).mul(3.1).add(2.0)), vnoise3(wq.mul(wf).mul(3.1).add(5.0))).sub(0.5).mul(sw.mul(0.06)));
    });
    const r = length(w.sub(pith)).toVar();
    const eye = float(0.0).toVar(), fig = float(0.0).toVar(), rib = float(0.0).toVar();
    if (plank) {
      if (disorder) {
        // (eccentric rings: a leaning stem lays down wider rings on one side, reaction wood (Hoadley ch. 3), so each
        // arch is lopsided, broad on one flank and pinched on the other; the eccentricity r + e x is a conic about the
        // pith, and e drifts along the board)
        const d = w.sub(pith);
        r.addAssign(DIS.mul(lvWave(g.x.mul(0.111).add(seed.mul(9.0))).mul(0.12).add(0.22)).mul(d.x));
      }
      if (knots) {
        // (knots: a branch's base, buried as the trunk grew round it; the rings flow round it in closed loops, drawn
        // out along the grain (Hoadley ch. 4). One possible knot a cell of 1.3 by 0.7 units, kept in its middle; the
        // rings' radius pulled in round it by a few rings, so they close round it, and its core dark)
        const kq = g.xy.mul(vec2(1.0 / 1.3, 1.0 / 0.7)).add(seed.mul(3.0)).toVar(), kc = floor(kq).toVar();
        const kh = hash21(kc.add(3.7)).toVar();
        const ko = kq.sub(kc).sub(0.3).sub(vec2(fract(kh.mul(17.3)), fract(kh.mul(41.9))).mul(0.4)).mul(vec2(1.3, 0.7)).mul(vec2(0.42, 1.0)).toVar();
        const kd2 = dot(ko, ko).toVar(), ks = fract(kh.mul(7.7)).mul(0.0024).add(0.0016).toVar(), on = step(kh, uLvD.z.mul(0.45)).toVar();
        r.subAssign(on.mul(fract(kh.mul(29.0)).mul(1.5).add(2.2)).div(k).mul(exp(kd2.div(ks).negate())));
        eye.assign(on.mul(one(smoothstep(ks.mul(0.25), ks.mul(0.45), kd2))));
      }
      If(uLvB.y.greaterThan(0.0), () => {
        // (bird's-eye: one dimple a cell where the cell's number lets it, the rings pulled in round it)
        const ek = uLvA.x.mul(3.0).toVar();
        // (the nearest eye among four cells, each eye kept within the middle half of its cell)
        const eq = g.xy.mul(vec2(0.8, 1.0)).mul(ek).add(vec2(sin(g.y.mul(ek).mul(1.3).add(sin(g.x.mul(ek).mul(0.7)).mul(2.0))), sin(g.x.mul(ek).mul(1.1).add(1.0))).mul(0.6)).toVar();
        const eb = floor(eq.sub(0.5)).toVar(), o = vec2(9.0).toVar(), ez = float(0.0).toVar();
        for (let j = 0; j < 4; j++) {
          const cc = eb.add(vec2(j & 1, j >> 1)).toVar();
          const h = hash31(vec3(cc, 5.0)).toVar();
          const rr = cc.add(0.25).add(vec2(h, fract(h.mul(13.7))).mul(0.5)).sub(eq).toVar();
          If(dot(rr, rr).lessThan(dot(o, o)), () => { o.assign(rr); ez.assign(fract(h.mul(31.3))); });
        }
        const on = step(fract(ez.mul(7.1)), uLvB.y).toVar(), d2 = dot(o, o).div(ek.mul(ek)).toVar();
        r.subAssign(on.mul(0.01).mul(exp(d2.div(0.0004).negate())));
        const es = fract(ez.mul(13.7)).mul(0.9).add(0.3);
        eye.assign(on.mul(smoothstep(0.35, 0.75, exp(d2.div(es.mul(0.00003)).negate()).mul(vnoise3(vec3(g.xy.mul(400.0), ez.mul(9.0))).mul(0.8).add(0.6))))
          .mul(one(smoothstep(0.004, 0.012, px))));
      });
      // (curl: bands across the grain, wandering; ribbon: bands along it; each only where the board has it)
      const fk = uLvA.x;
      If(uLvB.x.greaterThan(0.0), () => {
        fig.assign(uLvB.x.mul(sin(float(6.2832).mul(g.x.mul(fk).mul(1.8).add(vnoise3(g.mul(vec3(1.0, 4.0, 4.0)).mul(fk).mul(0.3)).mul(0.7)))))
          .mul(vnoise3(g.mul(vec3(0.6, 2.0, 2.0)).add(21.0)).mul(0.65).add(0.35)).mul(one(smoothstep(0.2, 0.6, px.mul(fk).mul(1.8)))));
      });
      If(uLvC.w.greaterThan(0.0), () => {
        rib.assign(uLvC.w.mul(sin(float(6.2832).mul(g.y.mul(fk).mul(1.1).add(vnoise3(g.mul(vec3(0.25, 1.5, 1.5)).mul(fk).mul(0.2).add(4.0)).mul(0.5))))));
      });
    }
    const t = r.mul(k).toVar();
    t.addAssign(vnoise3(vec3(t.mul(0.17), seed.mul(5.0), 1.0)).mul(1.6)
      .add(vnoise3(vec3(g.x.mul(2.0), g.y.mul(30.0), g.z.mul(30.0))).mul(0.12).mul(one(smoothstep(0.2, 0.6, px.mul(30.0))))));
    if (disorder) {
      // (wide and narrow years come in runs, as wet and dry spells do (Fritts, "Tree Rings and Climate", 1976, ch. 1):
      // the year count is warped by two waves at unrelated rates on top of the noise above, slopes summing under one so
      // the rings never fold back; and the late wood's strength wanders year to year, a faint year now and then)
      t.addAssign(DIS.mul(lvWave(t.mul(0.059).add(seed.mul(7.0))).mul(0.9).add(lvWave(t.mul(0.18).add(seed.mul(3.0))).mul(0.25))));
    }
    const ring = fract(t).toVar(), year = floor(t).toVar();
    const ls = hash31(vec3(year, seed, 3.0)).mul(0.3).add(0.55).toVar(), tf = px.mul(k).mul(1.5).toVar();
    const lw = smoothstep(ls.sub(0.25), ls, ring).mul(smoothstep(ls, ls.add(0.04), ring).mul(0.65).add(0.35)).mul(one(smoothstep(0.96, 1.0, ring))).toVar();
    const yh = hash31(vec3(year, seed, 8.0)).toVar();
    lw.mulAssign(yh.mul(0.45).add(0.55));
    if (disorder) lw.assign(min(lw.mul(mix(1.0, fract(yh.mul(37.13)).mul(1.1).add(0.3), DIS.mul(0.7))), 1.0));
    const Lw = mix(lw, 0.25, smoothstep(0.12, 0.45, tf)).toVar();
    const LwS = mix(smoothstep(ls.sub(0.35), ls.add(0.05), ring).mul(one(smoothstep(0.8, 1.0, ring))), 0.3, smoothstep(0.1, 0.35, tf)).toVar();
    // (olive is diffuse-porous with no sharp line between the years (Hoadley 2000, ch. 2): the late wood fades in and
    // out rather than ending in a hard edge, so the close rings read as a soft grain, not as drawn lines)
    if (swirl) Lw.assign(mix(Lw, LwS.mul(yh.mul(0.45).add(0.55)), 0.6));
    // (pores: short fine streaks along the grain, larger in the early wood)
    const pf = 120.0, keep = one(smoothstep(0.3, 0.8, px.mul(pf)));
    const pn = vnoise3(vec3(g.x.mul(14.0), g.y.mul(pf), g.z.mul(pf)).add(seed));
    const pore = mix(0.1, smoothstep(0.6, 0.75, pn), keep).mul(uLvA.z).mul(one(Lw.mul(0.6))).toVar();
    const ray = float(0.0).toVar();
    If(uLvA.w.greaterThan(0.0), () => {
      ray.assign(smoothstep(0.76, 0.9, vnoise3(vec3(g.x.mul(9.0), g.y.mul(140.0), g.z.mul(140.0)).add(3.0).add(seed))).mul(uLvA.w).mul(one(smoothstep(0.3, 0.8, px.mul(140.0)))));
    });
    return LbGrain(Lw, LwS, pore, ray, year, fig, rib, eye, t);
  }).setLayout({ name: 'lbGrain', type: 'LbGrain', inputs: [V3('g'), F('k'), F('px'), F('seed'), F('tilt')] }) as N;

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, rk = uLvC.z;
    const g = lbG(p).toVar();
    const lump: N = kind === 'spalt' || kind === 'osb' ? float(0.0) : dpLumps(p, px).sub(0.5).toVar();
    if (plank) {
      const G = lbGrain(g, rk, px, 0.37, 0.22).toVar();
      // (olive keeps the year count whole, not floored, so the colour can lay its smoky streaks along the rings' contours)
      return Lv(vec2(lump.mul(0.2).add(0.5), float(0.5).add(G.get('lws').sub(0.3).mul(0.12)).sub(G.get('pore').mul(0.3)).add(G.get('fig').mul(0.18)).add(G.get('rib').mul(0.05)).sub(G.get('eye').mul(0.4))),
        swirl ? G.get('t') : G.get('year'), G.get('lw'), G.get('pore'), G.get('ray'), vec3(G.get('fig'), G.get('rib'), G.get('eye')));
    }
    if (kind === 'end') {
      // (the face across the trunk: rings round an off-centre pith, rays out from it, radial checks, kerf marks)
      const pl = lvPlane(p).toVar(), d = pl.sub(vec2(0.2, -0.35)).toVar();
      const th = atan(d.y, d.x).toVar(), r0 = length(d).toVar();
      const r = r0.mul(float(1.0).add(sin(th.mul(2.0).add(1.0)).mul(0.07)).add(vnoise3(vec3(cos(th), sin(th), 0.0).mul(2.0).add(3.0)).sub(0.5).mul(0.05)))
        .add(vnoise3(p.mul(6.0)).sub(0.5).mul(0.015)).toVar();
      const t = r.mul(rk).add(vnoise3(vec3(r.mul(rk).mul(0.17), 1.0, 2.0)).mul(1.4)).add(vnoise3(vec3(cos(th).mul(3.0), sin(th).mul(3.0), r.mul(4.0))).mul(0.25)).toVar();
      const ring = fract(t).toVar(), yr = floor(t).toVar(), ls = hash31(vec3(yr, 2.0, 3.0)).mul(0.3).add(0.45).toVar();
      const lw = mix(smoothstep(ls, ls.add(0.3), ring).mul(one(smoothstep(0.92, 1.0, ring))), 0.3, smoothstep(0.12, 0.45, px.mul(rk).mul(1.5))).toVar();
      // (rays: fine lines at even angles, so further apart outward; faded where finer than the pixel)
      const rf = 160.0;
      const ray = smoothstep(0.72, 0.86, vnoise3(vec3(th.mul(rf).div(6.2832).mul(6.0), r.mul(2.5), 5.0))).mul(uLvA.w)
        .mul(one(smoothstep(0.3, 0.9, px.mul(rf).div(max(r0, 0.05))))).toVar();
      // (radial checks: six wandering lines from the outside toward the pith, opening outward; a loop, not written
      // out: its hashes of constants would be folded when the shader is compiled)
      const chk = float(0.0).toVar();
      Loop({ start: int(0), end: int(6), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi = float(i).toVar(), h = hash31(vec3(fi, 4.0, 1.0)).toVar();
        If(h.lessThanEqual(uLvB.x.mul(1.2)), () => {
          const a = fract(fi.mul(0.618).add(h.mul(0.3))).mul(6.2832).add(vnoise3(vec3(r.mul(3.0), fi, 1.0)).sub(0.5).mul(0.3).div(max(r0, 0.2)));
          const da = abs(mod(th.sub(a).add(3.1416), 6.2832).sub(3.1416)).mul(r0).toVar();
          const start = fract(h.mul(7.0)).mul(0.4).add(0.25).toVar();
          const wd = uLvB.x.mul(0.04).mul(smoothstep(start, start.add(0.8), r0)).mul(fract(h.mul(13.0)).add(0.4)).mul(vnoise3(vec3(r0.mul(9.0), fi, 3.0)).mul(0.6).add(0.7)).toVar();
          chk.assign(max(chk, one(smoothstep(0.0, wd.add(0.003).add(px), da)).mul(smoothstep(0.0, 0.002, wd))));
        });
      });
      // (the saw's kerf marks: shallow arcs one way across; the pith a soft dark spot)
      const saw = sin(dot(pl, vec2(0.8, 0.6)).mul(70.0).add(vnoise3(p.mul(2.0)).mul(6.0))).mul(vnoise3(p.mul(4.0).add(8.0)).mul(0.7).add(0.3)).mul(one(smoothstep(0.2, 0.6, px.mul(12.0)))).toVar();
      const pith = one(smoothstep(0.01, 0.03, r0)).toVar();
      return Lv(vec2(float(0.5).add(lump.mul(0.15)).sub(chk.mul(0.75)), float(0.5).add(lw.sub(0.3).mul(0.12)).add(ray.mul(0.1)).add(uLvB.y.mul(0.12).mul(saw)).sub(pith.mul(0.3))),
        yr, lw, ray, chk, vec3(r0, pith, saw));
    }
    if (kind === 'drift') {
      // (driftwood: the grain eroded deep, fibres loose in ridges, broad soft channels along it; holes bored round and
      // long)
      const G = lbGrain(g, rk, px, 1.7, 0.3).toVar();
      const er = uLvB.x, fk = 40.0, fkeep = one(smoothstep(0.3, 0.8, px.mul(fk))).toVar();
      const fib = vnoise3(vec3(g.x.mul(1.5), g.y.mul(fk), g.z.mul(fk)));
      const ch = vnoise3(vec3(g.x.mul(0.7), g.y.mul(6.0), g.z.mul(6.0))).toVar();
      // (the nearest hole among four cells, each kept within the middle half of its cell)
      const hq = vec2(g.x.mul(0.5), g.y).mul(k).add(3.0).toVar(), hb = floor(hq.sub(0.5)).toVar(), o = vec2(9.0).toVar(), Wz = float(0.0).toVar();
      for (let j = 0; j < 4; j++) {
        const cc = hb.add(vec2(j & 1, j >> 1)).toVar();
        const h = hash31(vec3(cc, 6.0)).toVar();
        const rr = cc.add(0.25).add(vec2(h, fract(h.mul(13.7))).mul(0.5)).sub(hq).toVar();
        If(dot(rr, rr).lessThan(dot(o, o)), () => { o.assign(rr); Wz.assign(fract(h.mul(31.3))); });
      }
      const on = step(fract(Wz.mul(5.3)), uLvB.y), sh = select(fract(Wz.mul(3.7)).lessThan(0.4), float(0.3), float(1.0));
      const rad = fract(Wz.mul(9.1)).mul(0.12).add(0.07).toVar();
      const hole = on.mul(one(smoothstep(rad.mul(0.75), rad, length(o.mul(vec2(sh, 1.0)))))).toVar();
      const cb = fib.mul(fkeep).add(one(fkeep).mul(0.5)).toVar();
      return Lv(vec2(float(0.5).add(lump.mul(0.25)).add(er.mul(0.45).mul(ch.sub(0.5))).sub(hole.mul(0.6)),
        float(0.5).add(er.mul(G.get('lws').sub(0.35).mul(0.5).add(cb.sub(0.5).mul(0.3)))).sub(hole.mul(0.3))),
      ch, G.get('lw'), cb, hole, vec3(G.get('year'), G.get('pore'), 0.0));
    }
    if (kind === 'barn') {
      // (boards side by side, each its own tree; gaps; two rows of nails where the battens run behind, rust run down
      // from each; raised grain)
      const bx = g.y.mul(k).add(0.5).toVar(), bi = floor(bx).toVar(), fx = fract(bx).toVar(), sd = hash31(vec3(bi, 7.0, 1.0)).toVar();
      const ed = min(fx, one(fx)).div(k).toVar();
      const G = lbGrain(vec3(g.x.add(sd.mul(5.0)), fx.sub(0.5).div(k).add(sd.sub(0.5).mul(0.3)), g.z), rk, px, sd, 0.2).toVar();
      const gw = uLvB.z.mul(0.012).mul(fract(sd.mul(9.0)).add(0.4)).add(0.003).toVar();
      const gap = one(smoothstep(gw, gw.add(0.003).add(px), ed)).toVar();
      const round_ = smoothstep(0.0, 0.03, ed).toVar();
      const nail = float(0.0).toVar(), holeN = float(0.0).toVar(), rust = float(0.0).toVar();
      // (a loop, not written out: with the nail's number a constant, its hash is partly folded when the shader is
      // compiled and lands on another nail than V1's)
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi = float(i).toVar(), hn = hash31(vec3(bi, fi, 3.0)).toVar();
        const yN = fract(hn.mul(5.0)).sub(0.5).mul(0.04).add(select(fi.lessThan(1.5), float(-0.62), float(0.56)));
        const xN = fract(hn.mul(11.0)).sub(0.5).mul(0.08).add(select(mod(fi, 2.0).lessThan(0.5), float(0.25), float(0.75)));
        const dn = vec2(g.x.sub(yN), fx.sub(xN).div(k)).toVar();
        const there = step(fract(hn.mul(3.3)), 0.9).toVar(), keepN = step(fract(hn.mul(7.7)), uLvB.x).toVar();
        const dd = length(dn).toVar();
        nail.assign(max(nail, there.mul(keepN).mul(one(smoothstep(0.012, 0.016, dd)))));
        holeN.assign(max(holeN, there.mul(one(keepN)).mul(one(smoothstep(0.004, 0.007, dd)))));
        // (the run below the nail: narrow, wavering, fading downward)
        If(abs(dn.y).lessThanEqual(0.12).and(dn.x.lessThanEqual(0.05)).and(dn.x.greaterThanEqual(-0.7)), () => {
          const dy = dn.x.negate().toVar(), wx = dn.y.add(vnoise3(vec3(dy.mul(12.0), hn.mul(9.0), 1.0)).sub(0.5).mul(0.01));
          const run = exp(lsq(wx.div(max(dy, 0.0).mul(0.05).add(0.01))).negate())
            .mul(select(dy.greaterThan(0.0), exp(dy.negate().div(fract(hn.mul(17.0)).mul(0.25).add(0.12))), exp(lsq(dy.div(0.02)).negate())));
          rust.assign(max(rust, there.mul(run).mul(keepN.mul(0.6).add(0.4)).mul(uLvB.x)));
        });
      });
      return Lv(vec2(float(0.5).add(lump.mul(0.2)).sub(lsq(fx.sub(0.5).mul(2.0)).mul(0.04)).sub(gap.mul(0.55)).sub(one(round_).mul(0.2)).add(nail.mul(0.12)).sub(holeN.mul(0.4)),
        float(0.5).add(wearE().x.mul(0.35).add(0.12).mul(G.get('lws').sub(0.35))).sub(G.get('pore').mul(0.15)).add(vnoise3(vec3(g.x.mul(2.0), g.y.mul(50.0), g.z.mul(50.0))).sub(0.5).mul(0.08))),
      sd, G.get('lw'), gap, nail, vec3(holeN, rust, round_));
    }
    if (kind === 'spalt') {
      // (pale wood with black zone lines wandering through it round the fungi's territories, stained and bleached
      // between)
      const G = lbGrain(g, rk, px, 2.3, 0.2).toVar();
      // (the territories: cells warped at two sizes; a zone line where two meet, kept on some boundaries only, so lines
      // end; its width wanders)
      const zq = p.mul(k).toVar();
      zq.addAssign(vec3(vnoise3(zq.mul(0.5)), vnoise3(zq.mul(0.5).add(5.0)), 0.0).mul(1.3));
      zq.addAssign(sin(zq.yxz.mul(2.3).add(1.0)).mul(0.3).add(sin(zq.yxz.mul(7.0)).mul(0.1)));
      const Z = dpCell4(zq).toVar();
      const bd = Z.y.sub(Z.x).mul(0.5).div(k);
      const keepL = step(fract(Z.z.add(Z.w).mul(17.31).add(Z.z.mul(Z.w).mul(5.0))), uLvB.x.mul(0.5).add(0.15));
      const w1 = lsq(sin(zq.x.mul(2.1).add(zq.y.mul(1.7)).add(Z.z.mul(6.2832))).mul(0.5).add(0.5)).mul(0.0028).add(0.0011);
      const zl = lbLine(bd, w1, px).mul(keepL).mul(uLvB.x).toVar();
      const zn = vnoise3(p.mul(k).mul(0.8).add(21.0)).toVar();
      const zone = smoothstep(0.5, 0.75, zn.add(fract(Z.z.mul(7.0)).sub(0.5).mul(0.25)));
      const punk = uLvB.z.mul(smoothstep(0.62, 0.85, one(zn)));
      return Lv(vec2(float(0.5).add(lump.mul(0.12)).sub(punk.mul(0.35)), float(0.5).add(G.get('lw').sub(0.3).mul(0.06)).sub(zl.mul(0.04)).sub(G.get('pore').mul(0.2))),
        Z.z, G.get('lw'), zl, zone, vec3(0.0, zn, G.get('pore')));
    }
    if (kind === 'parquet') {
      // (herringbone: the staircase of L-shaped pairs of blocks, 1 by 5, turned 45 degrees so the zigzag runs up)
      const q0 = g.xy.mul(k).toVar();
      const q = vec2(q0.x.add(q0.y), q0.y.sub(q0.x)).mul(0.70711).toVar();
      const n = 5.0;
      const I: N = floor(vec2(q.x.mul(-n).sub(q.y.mul(n)).div(-2.0 * n), q.y.sub(q.x).div(-2.0 * n))).toVar();
      const along = float(0.0).toVar(), across = float(0.0).toVar(), vert = float(0.0).toVar(), bid = vec2(0.0).toVar();
      for (let t = 0; t < 8; t++) {
        const ij = I.add(vec2(Math.floor(t / 2) - 3, t % 2)).toVar();
        const r = q.sub(ij.x.mul(vec2(1.0))).sub(ij.y.mul(vec2(n, -n))).toVar();
        If(r.x.greaterThanEqual(0.0).and(r.x.lessThan(n)).and(r.y.greaterThanEqual(0.0)).and(r.y.lessThan(1.0)), () => {
          along.assign(r.x); across.assign(r.y); vert.assign(0.0); bid.assign(ij);
        }).ElseIf(r.x.greaterThanEqual(0.0).and(r.x.lessThan(1.0)).and(r.y.greaterThanEqual(1.0)).and(r.y.lessThan(n + 1.0)), () => {
          along.assign(r.y.sub(1.0)); across.assign(r.x); vert.assign(1.0); bid.assign(ij);
        });
      }
      const id = hash31(vec3(bid, vert.add(3.0))).toVar();
      const ed = min(min(along, float(n).sub(along)), min(across, one(across))).div(k).toVar();
      const G = lbGrain(vec3(along.div(k).add(id.mul(9.0)), across.sub(0.5).div(k).add(id.sub(0.5).mul(0.4)), g.z), rk, px, id, 0.15).toVar();
      const gw = uLvB.x.mul(0.004).mul(fract(id.mul(5.3))).add(0.0012).toVar();
      const gap = one(smoothstep(gw, gw.add(0.002).add(px.mul(0.7)), ed)).toVar();
      const bev = smoothstep(0.0, uLvB.z.mul(0.006).add(0.002), ed).toVar();
      return Lv(vec2(float(0.5).add(lump.mul(0.1)).add(id.sub(0.5).mul(0.06)).sub(gap.mul(0.5)).sub(one(bev).mul(0.15)),
        float(0.5).add(G.get('lw').sub(0.3).mul(0.08)).sub(G.get('pore').mul(0.3)).add(G.get('ray').mul(0.06))),
      id, G.get('lw'), gap, vert, vec3(G.get('pore'), G.get('ray'), bev));
    }
    if (kind === 'shingle') {
      // (courses from the eaves up, each shingle thick at its butt and thin where the next course covers it; random
      // widths with keyways between; split along the grain, cupped)
      const al = g.x.mul(k).toVar(), row = floor(al).toVar(), fr = fract(al).toVar();
      const xs = g.y.mul(k).mul(1.25).add(row.mul(0.37)).add(vnoise3(vec3(g.y.mul(k).mul(0.6), row, 1.0)).mul(0.45)).toVar();
      const si = floor(xs), fx = fract(xs).toVar(), id = hash31(vec3(row, si, 5.0)).toVar();
      const ed = min(fx, one(fx)).div(k.mul(1.25));
      const gw = uLvB.y.mul(0.01).mul(fract(id.mul(3.1))).add(0.003).toVar();
      const key = one(smoothstep(gw, gw.add(0.003).add(px), ed)).toVar();
      const ridge0 = vnoise3(vec3(g.x.mul(3.0), g.y.mul(70.0), id.mul(20.0))).mul(0.6).add(vnoise3(vec3(g.x.mul(8.0), g.y.mul(160.0), id.mul(20.0))).mul(0.4));
      const ridge = mix(0.5, ridge0, one(smoothstep(0.3, 0.8, px.mul(70.0)))).toVar();
      const G = lbGrain(vec3(g.x, g.y.add(id.mul(3.0)), g.z), rk, px, id, 0.1).toVar();
      const cup = uLvB.x.mul(lsq(fx.sub(0.5).mul(2.0)).sub(0.4)).mul(fract(id.mul(7.0)).add(0.5));
      const split = step(fract(id.mul(11.0)), 0.25).mul(one(smoothstep(0.003, px.add(0.006), abs(fx.sub(0.3).sub(fract(id.mul(13.0)).mul(0.4))).div(k.mul(1.25)))))
        .mul(smoothstep(0.6, 0.0, fr)).toVar();
      return Lv(vec2(float(0.3).add(one(fr).mul(0.45)).add(id.sub(0.5).mul(0.05)).add(cup.mul(0.08)).add(lump.mul(0.08)).sub(key.mul(0.35)).sub(split.mul(0.15)),
        float(0.5).add(ridge.sub(0.5).mul(0.35)).add(G.get('lw').sub(0.3).mul(0.12)).sub(split.mul(0.2))),
      id, G.get('lw'), key, fr, vec3(ridge, split, row));
    }
    // osb: (flakes in layers, mostly one way, each a rectangle with ragged ends; the highest wins)
    const q = g.xy.mul(k).toVar();
    const H = float(0.1).toVar(), best = float(-1.0).toVar(), fid = float(0.0).toVar(), fal = float(0.0).toVar(), fac = float(0.0).toVar(), ftl = float(0.0).toVar();
    for (let L = 0; L < 2; L++) {
      const fl = L;
      const ql = q.add(vec2(0.37, 0.61).mul(fl)).toVar(), b = floor(ql).toVar();
      for (let j = 0; j < 9; j++) {
        const cc = b.add(vec2((j % 3) - 1, Math.floor(j / 3) - 1)).toVar();
        const h0 = hash31(vec3(cc, fl + 2.0)).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)).toVar(), h3 = fract(h0.mul(93.7)).toVar();
        const o = ql.sub(cc.add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.5))).toVar();
        const a = h3.sub(0.5).mul(0.8).mul(vr.add(0.5)).toVar();
        const dd = vec2(cos(a), sin(a)).toVar();
        const t = dot(o, dd).toVar(), v = dot(o, vec2(dd.y.negate(), dd.x)).toVar();
        If(abs(t).lessThanEqual(1.35).and(abs(v).lessThanEqual(0.6)), () => {
          const Lh = h1.mul(0.4).add(0.8).add(vnoise3(vec3(v.mul(6.0), h0.mul(30.0), 1.0)).sub(0.5).mul(0.25)).toVar();
          const Wh = h2.mul(0.25).add(0.2).mul(vnoise3(vec3(t.mul(3.0), h0.mul(30.0), 4.0)).sub(0.5).mul(0.25).add(1.0)).toVar();
          If(abs(t).lessThanEqual(Lh).and(abs(v).lessThanEqual(Wh)), () => {
            const edge = min(Lh.sub(abs(t)), Wh.sub(abs(v)));
            const ht = float(0.3 + 0.07 * fl).add(h3.mul(0.05)).add(v.mul(0.03).div(Wh).mul(fract(h0.mul(5.0)).sub(0.5))).add(smoothstep(0.0, 0.12, edge).mul(0.03)).toVar();
            If(ht.greaterThan(H), () => { H.assign(ht); best.assign(fl); fid.assign(h0); fal.assign(t); fac.assign(v.div(Wh)); ftl.assign(a); });
          });
        });
      }
    }
    const hasF = step(0.0, best).toVar();
    const fg0 = vnoise3(vec3(fal.mul(1.5), fac.mul(6.0), fid.mul(40.0))).mul(0.6).add(vnoise3(vec3(fal.mul(4.0), fac.mul(20.0), fid.mul(40.0))).mul(0.4));
    const fgrain = mix(0.5, fg0, one(smoothstep(0.3, 0.8, px.mul(k).mul(20.0)))).toVar();
    return Lv(vec2(mix(0.15, H, hasF).add(lump.mul(0.08)), float(0.5).add(fgrain.sub(0.5).mul(0.15).mul(hasF))),
      fid, fgrain, hasF, best, vec3(ftl, fac, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const g = lbG(p).toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const along = vec3(uLvD.xy, 0.0);
    let dir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0);
    if (plank) {
      // (early to late wood; each year a shade apart; long streaks of the accent; pores and the eye dark; ray flecks
      // paler; the figure's bands in the colour too)
      const fib = mix(0.5, vnoise3(vec3(g.x.mul(3.0), g.y.mul(45.0), g.z.mul(45.0))), one(smoothstep(0.3, 0.8, px.mul(45.0)))).toVar();
      if (swirl) {
        // (olive: the dark smoky streaks are heartwood stained by extractives laid down unevenly, a few years at a time
        // (Hoadley 2000, ch. 5, on pigment figure): bands along the rings' contours (the year count c.id), each a few years
        // wide, their width wandering along them, soft-edged (a Gaussian across, not a step), fading in and out along the
        // board, and with a fainter, wider haze round the darkest; each year a shade apart, so no band is one flat colour)
        const yr = floor(cid).toVar();
        col.assign(mix(uLvK0, uLvK1, ca).mul(vr.mul(0.2).mul(hash31(vec3(yr, 1.0, 9.0))).add(0.9)).mul(fib.mul(0.16).add(0.92)));
        // (two sets: many narrow streaks a few years apart, and fewer broad ones)
        const wn = vnoise3(g.mul(vec3(0.9, 5.0, 5.0)).add(11.0)).toVar(), on = vnoise3(g.mul(vec3(0.7, 2.2, 2.2)).add(17.0)).toVar();
        const sd = abs(fract(cid.mul(0.27).add(vnoise3(g.mul(vec3(0.5, 3.0, 3.0)).add(4.0)).mul(0.8))).sub(0.5));
        const sb = abs(fract(cid.mul(0.09).add(on.mul(0.35))).sub(0.5));
        const wv = wn.mul(0.11).add(0.025);
        const smoke = smoothstep(0.3, 0.6, on).mul(exp(lsq(sd.div(wv)).negate()))
          .add(smoothstep(0.45, 0.7, wn).mul(0.55).mul(exp(lsq(sb.div(on.mul(0.08).add(0.05))).negate())));
        col.assign(mix(col, uLvK2.mul(fib.mul(0.5).add(0.75)).mul(hash31(vec3(yr, 2.0, 5.0)).mul(0.3).add(0.85)), min(vr.mul(0.85).mul(smoke), 0.9)));
      } else {
        col.assign(mix(uLvK0, uLvK1, ca).mul(vr.mul(0.2).mul(hash31(vec3(cid, 1.0, 9.0))).add(0.9)).mul(fib.mul(0.16).add(0.92)));
        const slow = vnoise3(vec3(g.x.mul(0.4), g.y.mul(4.0), g.z.mul(4.0)).add(9.0));
        col.assign(mix(col, uLvK2, vr.mul(0.65).mul(smoothstep(0.6, 0.85, slow))));
      }
      col.assign(mix(col, uLvK3, cb.mul(0.7)));
      col.mulAssign(cc.mul(0.3).add(1.0).mul(float(1.0).add(ce.x.mul(0.22)).add(ce.y.mul(0.22))));
      col.assign(mix(col, uLvK3, ce.z.mul(0.6)));
      rough.mulAssign(one(cc.mul(0.25)));
      dir = normalize(along.add(vec3(0.0, 0.0, ce.y.mul(0.4))));
      aniso = float(0.5);
    } else if (kind === 'end') {
      // (darker heartwood inside, paler sapwood outside; late wood and rays; checks and pith dark; end grain soaks up
      // the light, rough)
      const heart = one(smoothstep(0.55, 0.65, ce.x)).toVar();
      col.assign(mix(uLvK0, uLvK0.mul(0.78).mul(vec3(1.05, 0.95, 0.9)), heart));
      col.assign(mix(col, uLvK1.mul(heart.mul(0.2).add(0.9)), ca.mul(0.85)).mul(vr.mul(0.12).mul(hash31(vec3(cid, 3.0, 1.0))).add(0.94)));
      col.mulAssign(cb.mul(0.2).add(1.0));
      col.assign(mix(col, uLvK3, max(cc.mul(0.9), ce.y.mul(0.7))));
      rough.assign(mix(uLvC.x, 1.0, cc.mul(0.3)));
    } else if (kind === 'drift') {
      // (silver-grey, bleached paler on the ridges, warmer and darker down in the grooves, a few stains; holes dark)
      const ridge = dpSat(float(0.5).add(ca.sub(0.3).mul(0.12)).add(cb.sub(0.5).mul(1.1)));
      col.assign(mix(uLvK1, uLvK0.mul(uLvB.z.mul(0.25).add(1.0)), ridge));
      col.mulAssign(cid.mul(0.24).add(0.88));
      col.assign(mix(col, uLvK2, vr.mul(0.5).mul(smoothstep(0.6, 0.85, vnoise3(p.mul(3.0).add(7.0))))));
      col.assign(mix(col, uLvK3, cc));
      col.mulAssign(one(crevice.mul(0.35)));
    } else if (kind === 'barn') {
      // (silver-grey, browner where less weathered; old paint left in the hollows; nails dark, rust run below; gaps
      // black)
      const sd = cid;
      col.assign(mix(uLvK0, uLvK1, dpSat(smoothstep(0.55, 0.85, vnoise3(p.mul(1.5).add(sd.mul(9.0)))).mul(0.7).add(one(ca).mul(0.12)).sub(0.05))).mul(sd.mul(0.24).mul(vr).add(0.88)));
      col.mulAssign(one(ca.mul(0.3)));
      const paint = uLvB.y.mul(smoothstep(0.5, 0.7, vnoise3(p.mul(3.0).add(3.0)).add(crevice.mul(0.3)).add(float(0.5).sub(ca).mul(0.2)))).toVar();
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(30.0)).mul(0.3).add(0.8)), paint));
      col.assign(mix(col, vec3(0.32, 0.14, 0.06), dpSat(ce.y).mul(0.75)));
      col.assign(mix(col, vec3(0.07, 0.06, 0.055).mul(vnoise3(p.mul(80.0)).mul(0.6).add(1.0)), cc));
      col.assign(mix(col, uLvK3, max(cb, ce.x)));
      rough.assign(mix(uLvC.x, 0.45, cc.mul(0.6)).sub(paint.mul(0.1)));
    } else if (kind === 'spalt') {
      // (pale wood; stained pink-brown and bleached zones; black zone lines and flecks)
      col.assign(mix(uLvK0, uLvK1, ca.mul(0.6)));
      col.assign(mix(col, uLvK2, uLvB.y.mul(0.7).mul(cc)));
      col.assign(mix(col, uLvK0.mul(1.08), uLvB.y.mul(0.5).mul(smoothstep(0.55, 0.7, ce.y))));
      col.mulAssign(vr.mul(0.12).mul(vnoise3(p.mul(4.0))).add(0.94));
      col.assign(mix(col, uLvK3, max(cb.mul(0.92), ce.x.mul(0.7))));
      col.assign(mix(col, uLvK3, ce.z.mul(0.5)));
      dir = along; aniso = float(0.35);
    } else if (kind === 'parquet') {
      // (each block its own oak; grime in the gaps; the finish worn dull and pale in the paths)
      const id = cid;
      col.assign(mix(uLvK0, uLvK1, ca).mul(vr.mul(0.34).mul(id).add(0.82)));
      col.assign(mix(col, uLvK2, vr.mul(0.4).mul(step(0.75, fract(id.mul(3.7))))));
      col.assign(mix(col, uLvK3, ce.x.mul(0.6)));
      col.mulAssign(ce.y.mul(0.2).add(1.0));
      col.assign(mix(col.mul(0.6), col, ce.z));
      const worn = uLvB.y.mul(smoothstep(0.45, 0.8, vnoise3(p.mul(0.9)).add(vnoise3(p.mul(3.1)).mul(0.3)))).toVar();
      col.assign(mix(col, col.mul(1.08).add(0.03), worn.mul(0.5)));
      col.assign(mix(col, uLvK3.mul(0.5), cb));
      rough.assign(uLvC.x.add(worn.mul(0.35)));
      // (the block's grain runs along it: one way for the H blocks, the other for the V, turned back by 45 degrees)
      const bd = select(cc.greaterThan(0.5), vec2(-0.70711, 0.70711), vec2(0.70711, 0.70711)).toVar();
      dir = vec3(bd.x.mul(uLvD.x).sub(bd.y.mul(uLvD.y)), bd.x.mul(uLvD.y).add(bd.y.mul(uLvD.x)), 0.0);
      aniso = float(0.4);
    } else if (kind === 'shingle') {
      // (weathered grey, each shingle its own; browner where fresher; moss tufts by the butts; keyways dark)
      const id = cid;
      col.assign(mix(uLvK0, uLvK1, dpSat(fract(id.mul(5.7)).mul(0.6).mul(vr).add(smoothstep(0.5, 0.8, vnoise3(p.mul(4.0).add(id.mul(9.0)))).mul(0.3)))));
      col.mulAssign(ce.x.mul(0.35).add(0.75).mul(fract(id.mul(2.3)).mul(0.2).add(0.9)));
      const moss = uLvB.z.mul(smoothstep(0.55, 0.8, vnoise3(p.mul(9.0)).add(float(0.25).sub(cc).mul(0.5)).add(fract(id.mul(9.1)).mul(0.2)))).mul(one(smoothstep(0.0, 0.5, cc))).toVar();
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(60.0)).mul(0.6).add(0.7)), moss));
      col.mulAssign(one(one(cc).mul(0.3).mul(0.4)));
      col.assign(mix(col, uLvK3, max(cb, ce.y)));
      rough.assign(mix(uLvC.x, 1.0, moss.mul(0.5)));
      dir = along; aniso = float(0.3);
    } else {
      // osb: (each flake its own wood, straw to orange-brown; its grain; voids dark; resin darkening a few)
      const id = cid;
      const resin = step(one(uLvB.x.mul(0.5)), fract(id.mul(3.1))).toVar();
      const fc = mix(uLvK0, uLvK1, fract(id.mul(7.3)).mul(vr).mul(1.4)).toVar();
      fc.assign(mix(fc, uLvK2, resin.mul(0.6)));
      fc.mulAssign(ca.mul(0.4).add(0.8));
      fc.mulAssign(cc.mul(0.08).add(0.9));
      col.assign(mix(uLvK3, fc, cb));
      rough.assign(uLvC.x.sub(resin.mul(0.15)));
      const ft = ce.x;
      dir = vec3(cos(ft).mul(uLvD.x).sub(sin(ft).mul(uLvD.y)), cos(ft).mul(uLvD.y).add(sin(ft).mul(uLvD.x)), 0.0);
      aniso = float(0.25);
    }
    return Solid(col.mul(one(crevice.mul(0.25))), clamp(rough, 0.04, 1.0), 0.0, 0.0, vec3(0.0), dir, aniso);
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  // (handed the shapes the height used, with the pixel's footprint, which the plank's fibre streaks read)
  const lvColourOf = Fn(([c, p, px, crevice]: N[]) => colourOf(c, p, px, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
