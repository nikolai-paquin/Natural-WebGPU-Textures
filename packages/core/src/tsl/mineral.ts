// Minerals as they are found and collected, in TSL: the same functions as MINERAL_HEIGHT and MINERAL_COLOUR in
// ../glsl/mineral.ts, checked against them by the parity harness (packages/core/test/parity/mineral.parity.ts). V1's
// define (MN_PYRITE, MN_BISMUTH, MN_FLUORITE, MN_GEODE, MN_METEORITE, MN_COAL, MN_FLOWSTONE) is the `kind` argument
// here: only the chosen kind's code is built. Worked out in the object's own coordinates, in the plane
// q = (x + 0.7 z, y - 0.45 z) turned to the direction, except the fluorite, read in three dimensions for the sphere.
// The geode's and the meteorite's cut lies on the slab's face (z over 0.13); its sides and back are the rind or the
// fusion crust. V1's globals lvGn and lvGlint (the glint), lvGlowK (light carried through) and lvClear (a body seen
// into) are members of the colour's returned struct, MnLook; the glint's lobe is LITHIC's lvFlash (./lithic.ts).
//
// Where the looks come from:
//  - Pyrite: cubes, often interpenetrating, of many sizes on a shale matrix, each face finely striated parallel to one
//    edge, the striations of neighbouring faces at right angles (the striation is the trace of the pyritohedron's
//    faces on the cube's: Dana's "Manual of Mineralogy", Klein & Hurlbut, 21st ed., Wiley 1993, on pyrite); brassy
//    metal, a blue-purple tarnish film on some faces, brown limonite where it has weathered.
//  - Bismuth (as grown from the melt): hopper crystals, the edges of each square face growing faster than its middle,
//    so each is a stair of square terraces stepping down into a hollow; an oxide skin whose thickness changes terrace
//    by terrace, so its interference colour does (gold, magenta, blue, green: Born & Wolf, ch. 7). The hopper habit
//    after Sunagawa, "Crystals: Growth, Morphology and Perfection", Cambridge 2005, on skeletal growth.
//  - Fluorite: colour zones grown in planes, purple, green and clear, seen through the polished stone at more than one
//    depth; the octahedral cleavage (four directions) opening inside as flat cracks that flash white and rainbow when
//    they face the eye; a few cleavage traces reaching the surface; chips (Klein & Hurlbut 1993, on fluorite).
//  - Geode (cut and polished): a rough knobbly rind (on the sides), a shell of grey chalcedony banded as fortification
//    agate following the cavity's outline, then a wall of quartz points, white at their feet and amethyst toward their
//    tips, round a dark hollow; the points' faces glint (Moxon, "Agate: Microstructure and Possible Origin", Terra
//    Publications 1996, on the sequence chalcedony then macrocrystalline quartz filling a cavity).
//  - Iron meteorite (an octahedrite, cut and etched): the Widmanstätten pattern, plates of kamacite in three
//    directions (the octahedron's faces cut by the plane), each edged in bright taenite, the fields between them
//    filled with fine dark plessite; each plate its own etched tone, as its crystal's orientation takes the acid; a
//    few troilite nodules rimmed with schreibersite; brown rust spots; on the rest, the black fusion crust dimpled
//    with regmaglypts (Buchwald, "Handbook of Iron Meteorites", University of California Press 1975).
//  - Coal (bituminous): bands of bright glassy vitrain and dull grainy durain along the bedding; the cleat, two sets
//    of fractures across it at right angles, so it breaks into blocks that stand at different levels; conchoidal
//    ripples on the bright bands; calcite films in some cleats; a few pyrite flecks (Stach et al., "Stach's Textbook
//    of Coal Petrology", 3rd ed., Borntraeger 1982, on lithotypes and cleat).
//  - Flowstone: calcite laid by water running down a cave wall in thin layers, its surface stepped by small festooned
//    rims (microgours) convex downstream, shallow pools behind some, the layers cream to orange and brown with the
//    iron and organic matter carried in; wet and glistening, calcite crystals glinting (Hill & Forti, "Cave Minerals
//    of the World", 2nd ed., National Speleological Society 1997, on flowstone and rimstone).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, sin, cos, sqrt, atan, dot, normalize, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4 } from './depth';
import { Lv, lvPlane, lvRot, lvCell2, livingFns } from './living';
import { ckNet } from './crack';
import { lkGrit, lkFilm, lkSheet, lkInside, lithicFns } from './lithic';
import type { LvUniforms } from './tanned';
import type { MineralKind } from '../mineral/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** The colour as the harness takes it: the colour, roughness and metal; the light carried through (V1's lvGlowK); the
 * glinting facet's normal and the glint (lvGn, lvGlint); the body seen into (lvClear). */
export const MnLook = struct({ color: 'vec3', rough: 'float', metal: 'float', glow: 'vec3', gn: 'vec3', glint: 'vec3', clear: 'vec4' }, 'MnLook') as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → MnLook, and the
 * glint's lobe, lvFlash. */
export function mineralFns(kind: MineralKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);
  const { lkGlint, lvFlash } = lithicFns(u);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'pyrite' || kind === 'bismuth') {
      // (crystals in two layers of cells, the second smaller; each square turned by its id and tilted a little, so no
      // two faces catch the light alike; the higher wins where they overlap, as interpenetrating crystals do. A loop,
      // as V1's: the crystals are placed by a hash)
      const H = lump.add(0.5).mul(0.2).add(0.1).toVar();
      const best = float(0.0).toVar(), d0 = float(2.0).toVar(), id = float(0.0).toVar(), lay = float(0.0).toVar(), cc = float(0.0).toVar();
      const rr = vec2(0.0).toVar();
      const cw = vec2(vnoise3(vec3(q.mul(0.6), 2.0)), vnoise3(vec3(q.mul(0.6), 5.0))).mul(0.25).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar(), sL = fl.mul(1.3).add(1.0);
        const wq = q.mul(sL).add(fl.mul(17.3)).add(cw.mul(fl.add(1.0)));
        const C = lvCell2(wq).toVar(), o = C.get('o').toVar();
        const hc = C.get('f').z.toVar();
        If(fract(hc.mul(5.7)).lessThanEqual(uLvB.x.mul(0.7).add(0.3)), () => {
          const hs = fract(hc.mul(3.1)).mul(0.24).mul(vr.add(0.4)).add(0.26).toVar();
          const r = lvRot(o.negate(), hc.mul(6.2832)).toVar();
          const tilt = vec2(fract(hc.mul(13.1)), fract(hc.mul(29.7))).sub(0.5).mul(0.5);
          const d = float(0.0).toVar(), top = float(0.0).toVar(), sv = float(0.0).toVar();
          if (kind === 'pyrite') {
            // (a cube lying on a face shows a square; one standing on a corner shows a hexagon of three faces round
            // the corner, each sloping away; the striations run parallel to one edge of each face)
            If(fract(hc.mul(4.3)).lessThan(0.45), () => {
              const an = atan(r.y, r.x), sec = floor(an.add(3.1416).div(2.0944)).toVar();
              const ua = sec.mul(2.0944).sub(3.1416).add(1.0472).toVar();
              const uu = vec2(cos(ua), sin(ua)).toVar();
              d.assign(max(abs(r.x).mul(0.866).add(abs(r.y).mul(0.5)), abs(r.y)).div(hs));
              top.assign(float(1.25).sub(fl.mul(0.35)).mul(hs).sub(dot(r, uu).mul(0.8)));
              sv.assign(dot(r, vec2(uu.y.negate(), uu.x)).add(sec.mul(0.37)));
              hc.addAssign(sec.mul(0.01));
            }).Else(() => {
              d.assign(max(abs(r.x), abs(r.y)).div(hs));
              top.assign(float(1.1).sub(fl.mul(0.35)).mul(hs).add(dot(r, tilt)));
              sv.assign(select(fract(hc.mul(7.3)).greaterThan(0.5), r.x, r.y));
            });
          } else {
            d.assign(max(abs(r.x), abs(r.y)).div(hs));
            top.assign(float(1.1).sub(fl.mul(0.35)).mul(hs).add(dot(r, tilt)));
            // (the hopper: terraces stepping down into the middle, run on into a spiral; a raised lip at each
            // terrace's edge)
            const Nn = uLvB.w.mul(5.0).mul(fract(hc.mul(7.7)).mul(0.4).add(0.6)).add(2.0).toVar();
            const s = d.mul(Nn).add(vnoise3(vec3(r.mul(3.0), hc)).mul(0.15)).toVar();
            const fs = fract(s).toVar();
            top.subAssign(hs.mul(0.9).mul(one(floor(s).div(Nn))).sub(hs.mul(0.05).mul(smoothstep(0.7, 0.95, fs)).mul(one(smoothstep(0.95, 1.0, fs)))));
            sv.assign(floor(s));
          }
          If(d.lessThan(1.0), () => {
            // (the walls a little sloped, so the baked relief holds them without stair-steps)
            top.assign(mix(H.mul(0.6), top.mul(one(smoothstep(0.85, 0.95, d).mul(0.2))), smoothstep(1.0, 0.95, d)));
            If(top.greaterThan(best), () => { best.assign(top); d0.assign(d); id.assign(hc); lay.assign(fl); rr.assign(r); cc.assign(sv); });
          });
        });
      });
      const on = step(1e-4, best).toVar();
      if (kind === 'pyrite') {
        cc.assign(mix(0.5, cos(cc.mul(fract(id.mul(9.1)).mul(60.0).add(150.0)).add(vnoise3(vec3(rr.mul(9.0), id)).mul(3.0))).mul(0.5).add(0.5),
          one(smoothstep(0.2, 0.6, qpx.mul(lay.mul(1.3).add(1.0)).mul(35.0)))));
      }
      const fine = float(0.5).toVar();
      If(on.lessThan(0.5), () => { fine.addAssign(lkGrit(vec3(q.mul(5.0), 1.0), qpx.mul(5.0)).sub(0.5).mul(0.12)); });
      if (kind === 'pyrite') fine.addAssign(on.mul(uLvB.y).mul(0.025).mul(cc.sub(0.5)));
      else fine.addAssign(on.mul(0.04).mul(cc));
      return Lv(vec2(max(H, best.mul(1.1).add(0.15)).add(lump.mul(0.05)), fine), id, on, d0, cc, vec3(lay, best, rr.x));
    }
    if (kind === 'fluorite') {
      // (polished: the large relief nearly flat; cleavage traces where a crack plane reaches the surface; chips)
      const pp = p.mul(k).toVar();
      const tr = float(0.0).toVar();
      for (let i = 0; i < 2; i++) {
        const Nn = normalize(vec3(i === 0 ? 1.0 : -1.0, 1.0, 1.0));
        const w = dot(pp, Nn).mul(0.8).add(i * 0.37);
        const mask = smoothstep(0.62, 0.72, vnoise3(pp.mul(0.5).add(i * 9.0)));
        tr.assign(max(tr, mask.mul(lkSheet(w, 0.015, qpx.mul(0.8)))));
      }
      const Ch = dpCell4(p.mul(7.0)).toVar();
      const chip = uLvB.w.mul(step(fract(Ch.z.mul(11.0)), 0.12)).mul(one(smoothstep(0.15, 0.3, Ch.x))).toVar();
      return Lv(vec2(lump.mul(0.04).add(0.5), float(0.5).sub(tr.mul(0.25).mul(uLvB.y)).sub(chip.mul(0.5).mul(smoothstep(0.3, 0.0, Ch.x))).add(vnoise3(p.mul(40.0)).sub(0.5).mul(0.02))),
        0.0, tr, chip, 0.0, vec3(0.0));
    }
    if (kind === 'geode') {
      // (the cavity's outline a warped ellipse on the cut face; out of it the chalcedony shell in bands, its outer
      // part the host rock; the quartz wall; the hollow. On the sides and back, the knobbly rind)
      const cut = smoothstep(0.12, 0.15, p.z).toVar();
      const d = pl.div(vec2(0.6, 0.78)).toVar();
      const an = atan(d.y, d.x).toVar();
      const s = length(d).mul(float(1.0).add(vnoise3(vec3(cos(an).mul(1.5), sin(an).mul(1.5), 3.0)).sub(0.5).mul(0.14)).add(vnoise3(vec3(d.mul(4.0), 1.0)).sub(0.5).mul(0.05))).toVar();
      const qz0 = 0.8, ag0 = uLvB.x.mul(0.35).add(qz0 + 0.12).toVar(), ho = uLvB.z.mul(0.25).add(0.2).toVar();
      s.assign(mix(9.0, s, cut));
      // (the rind's knobs; the agate's bands parallel to the outline, thin and uneven)
      const rind = one(cut).toVar(), knob = float(0.5).toVar(), grit = float(0.5).toVar();
      If(rind.greaterThan(0.0), () => {
        const o = lvCell2(lvPlane(p).mul(16.0).add(p.z.mul(9.0))).get('o').toVar();
        knob.assign(sqrt(dpSat(one(dot(o, o).mul(2.2)))).mul(vnoise3(p.mul(4.0)).mul(0.4).add(0.6)));
        grit.assign(lkGrit(p.mul(30.0), px.mul(30.0)));
      });
      const bt = s.mul(vr.mul(20.0).add(40.0)).add(vnoise3(vec3(d.mul(3.0), 2.0)).mul(2.0)).toVar();
      const band = cos(bt.mul(6.2832)).mul(0.5).mul(vnoise3(vec3(floor(bt), 1.0, 4.0)).mul(0.4).add(0.6)).add(0.5).toVar();
      // (the quartz points: cells, each a six-faced pyramid; the wall falls into the hollow)
      const kq = one(uLvB.y).mul(7.0).add(5.0);
      const Qz = float(0.0).toVar(), fa = float(0.0).toVar(), pyr = float(0.0).toVar();
      If(s.lessThanEqual(0.8), () => {
        const Q = lvCell2(pl.mul(kq).add(vec2(vnoise3(vec3(pl.mul(3.0), 1.0)), vnoise3(vec3(pl.mul(3.0), 2.0))).mul(0.4))).toVar();
        const o = Q.get('o').toVar();
        Qz.assign(Q.get('f').z);
        const rq = fract(Qz.mul(5.1)).mul(0.25).add(0.45);
        fa.assign(floor(atan(o.y.negate(), o.x.negate()).add(Qz.mul(6.2832)).div(1.0472).add(0.5)).mul(1.0472).sub(Qz.mul(6.2832)));
        pyr.assign(dpSat(one(dot(o.negate(), vec2(cos(fa), sin(fa))).div(rq))));
      });
      const wall = smoothstep(ho.sub(0.1), qz0, s).toVar();
      const inQ = step(s, qz0).toVar(), inA = step(qz0, s).mul(step(s, ag0)).toVar(), inR = step(ag0, s);
      return Lv(vec2(mix(0.08, 0.5, wall).add(inQ.mul(0.45).mul(pyr).mul(wall.mul(0.4).add(0.6))).add(lump.mul(0.1).mul(rind)),
        float(0.5).add(inQ.mul(0.2).mul(pyr)).add(rind.mul(uLvB.w).mul(0.35).mul(knob.sub(0.5))).add(inA.mul(0.02).mul(band)).add(grit.sub(0.5).mul(0.08).mul(rind))),
      Qz, s, pyr.mul(inQ), band, vec3(fa, inR, inA));
    }
    if (kind === 'meteorite') {
      // (the etched face: three sets of kamacite plates, the set that rules each patch chosen by a smooth field,
      // plessite where two compete; plates cut short along their length by taenite; troilite nodules. The rest:
      // fusion crust)
      const cut = smoothstep(0.12, 0.15, p.z).toVar();
      const w = q.add(vec2(vnoise3(vec3(q.mul(0.3), 1.0)), vnoise3(vec3(q.mul(0.3), 4.0))).mul(0.25)).toVar();
      // (each set's plates are cut into long segments, a share of them present; where several are, the one of highest
      // rank (its own hash) lies over the others, so the sets cross and interrupt each other; where none, plessite.
      // A loop, as V1's: the plates are placed by a hash)
      const best = float(-1.0).toVar(), lf = float(0.5).toVar(), cap = float(0.0).toVar(), i1 = float(0.0).toVar(), li = float(0.0).toVar();
      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi = float(i).toVar();
        const an = fi.mul(1.0472).add(0.3).add(float(i.mul(i)).mul(0.04)).toVar();
        const dv = vec2(cos(an), sin(an)).toVar();
        const t = dot(w, dv).mul(float(4.5).sub(uLvB.x.mul(2.5))).add(vnoise3(vec3(w.mul(0.8), fi)).mul(0.15)).toVar();
        const lt = floor(t).toVar();
        const sa = dot(w, vec2(dv.y.negate(), dv.x)).mul(hash31(vec3(lt, fi, 1.0)).mul(0.1).add(0.08)).add(hash31(vec3(lt, fi, 2.0)).mul(5.0)).toVar();
        const sg = floor(sa).toVar();
        const rank = hash31(vec3(lt, sg, fi.add(3.0))).toVar();
        If(rank.greaterThan(uLvB.y.mul(0.5).add(0.25)).and(rank.greaterThan(best)), () => {
          best.assign(rank); lf.assign(fract(t)); cap.assign(abs(fract(sa).sub(0.5)).mul(2.0)); i1.assign(fi); li.assign(lt.add(sg.mul(31.0)));
        });
      });
      const has = step(0.0, best).toVar();
      const tae = one(smoothstep(0.02, qpx.mul(4.0).add(0.1), min(lf, one(lf)))).mul(has).toVar();
      tae.assign(max(tae, one(smoothstep(0.0, qpx.mul(2.0).add(0.015), one(cap))).mul(has)));
      const pless = step(best, 0.0).toVar();
      const tro = float(0.0).toVar(), rim = float(0.0).toVar(), dish = float(0.5).toVar(), grit = float(0.5).toVar();
      If(cut.greaterThan(0.0), () => {
        const T = lvCell2(pl.mul(1.3).add(4.0)).toVar(), o = T.get('o').toVar(), Tz = T.get('f').z.toVar();
        const tl = length(o.mul(vec2(1.0, 1.5))).add(vnoise3(vec3(o.mul(12.0), Tz)).mul(0.03)).toVar(), tk = step(fract(Tz.mul(7.0)), 0.22).toVar();
        tro.assign(tk.mul(one(smoothstep(0.16, 0.2, tl))));
        rim.assign(tk.mul(one(smoothstep(0.0, 0.025, abs(tl.sub(0.2))))));
      });
      If(cut.lessThan(1.0), () => {
        // (the crust: regmaglypts, shallow thumbprint dishes)
        const Rg = dpCell4(p.mul(5.0).add(vnoise3(p.mul(3.0)).mul(0.3)));
        dish.assign(smoothstep(0.0, 0.8, Rg.x));
        grit.assign(lkGrit(p.mul(25.0), px.mul(25.0)));
      });
      return Lv(vec2(mix(float(0.5).add(lump.mul(0.2)).add(uLvB.z.mul(0.3).mul(dish.sub(0.5))), 0.5, cut),
        float(0.5).add(cut.mul(tae.mul(0.08).sub(pless.mul(0.04).mul(vnoise3(vec3(q.mul(20.0), 1.0)))).sub(tro.mul(0.08)))).add(one(cut).mul(0.1).mul(grit.sub(0.5)))),
      hash31(vec3(li, i1, 9.0)).mul(one(pless)), cut, tae, pless, vec3(tro, rim, i1));
    }
    if (kind === 'coal') {
      // (bands along the bedding, of uneven thickness; the cleat: face cleats across the bedding, butt cleats between
      // them at staggered places, both wandering, so blocks of uneven size; each block at its own level and tilt;
      // conchoidal ripples on bright bands)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.4), 1.0)), vnoise3(vec3(q.mul(0.4), 2.0))).mul(0.35)).toVar();
      const t = wq.y.mul(4.0).add(vnoise3(vec3(wq.y.mul(0.8), wq.x.mul(0.2), 3.0)).mul(1.2));
      const bi = floor(t).toVar();
      const bright = step(hash31(vec3(bi, 1.0, 1.0)), uLvB.x.mul(0.5).add(0.25)).toVar();
      // (the cleat as a crack net laid in generations (./crack.ts), stretched across the bedding so its blocks are
      // longer one way, as the face cleat runs on and the butt cleat stops against it)
      const cq = vec2(wq.x.mul(0.7), wq.y.mul(1.2)).mul(uLvB.y.mul(0.4).add(0.3)).toVar();
      const Nt = ckNet(cq, 2.0, 0.35).toVar();
      const bh = fract(Nt.z.mul(7.13).add(step(0.5, Nt.w).mul(floor(cq.x.mul(2.2).add(cq.y.mul(1.3)))).mul(0.37))).toVar();
      const crack = max(one(smoothstep(0.0, qpx.add(0.015), Nt.x)), one(smoothstep(0.0, qpx.add(0.01), Nt.y)).mul(Nt.w)).toVar();
      const cc = fract(cq.mul(0.8).add(bh.mul(5.0))).sub(0.5).toVar();
      const rip = cos(length(cc).mul(30.0).add(bh.mul(6.0))).mul(0.5).add(0.5).toVar();
      const pyr = uLvB.w.mul(smoothstep(0.93, 0.95, vnoise3(vec3(q.mul(9.0), 2.0)))).toVar();
      // (the block's level: a step and a tilt, and a broad conchoidal hollow round its own point)
      const lev = bh.sub(0.5).mul(0.4).add(dot(cq.sub(floor(cq)), vec2(fract(bh.mul(13.0)), fract(bh.mul(29.0))).sub(0.5)).mul(0.3))
        .sub(smoothstep(0.5, 0.0, length(cc)).mul(step(0.5, fract(bh.mul(3.0)))).mul(0.12));
      const grain = mix(0.5, vnoise3(vec3(q.mul(9.0), 2.0)), one(smoothstep(0.25, 0.6, qpx.mul(9.0))));
      return Lv(vec2(float(0.5).add(lump.mul(0.12)).add(uLvB.z.mul(lev)).sub(crack.mul(0.12)),
        float(0.5).sub(crack.mul(0.35)).add(bright.mul(0.05).mul(rip.sub(0.5))).sub(bright.mul(0.03)).add(one(bright).mul(0.12).mul(grain.sub(0.5))).add(pyr.mul(0.2))),
      bh, bright, crack, pyr, vec3(bi, fract(bh.mul(17.0)), rip));
    }
    // (flowstone. draperies: broad lobes running down the wall; across them small rims, wandering and lobed, each a lip
    // over a shallow step, pools behind some; the layers' fine banding following the rims)
    const drape = vnoise3(vec3(q.x.mul(0.5), q.y.mul(0.12), 1.0)).mul(0.7).add(vnoise3(vec3(q.x.mul(1.3), q.y.mul(0.3), 2.0)).mul(0.3)).toVar();
    const t = q.y.negate().mul(uLvB.x.mul(0.8).add(0.8)).add(vnoise3(vec3(q.mul(0.6), 3.0)).mul(0.6)).add(vnoise3(vec3(q.mul(1.7), 4.0)).mul(0.25)).add(drape.mul(0.5)).toVar();
    const ri = floor(t).toVar(), rf = fract(t).mul(one(smoothstep(0.9, 1.0, fract(t)))).toVar();
    const rn = vnoise3(vec3(q.mul(0.9), ri)).toVar();
    const rimh = smoothstep(0.62, 0.86, rf).mul(smoothstep(0.3, 0.6, rn)).toVar();
    const pool = uLvB.z.mul(step(hash31(vec3(ri, floor(q.x.mul(0.5).add(vnoise3(vec3(q.mul(0.3), 5.0)))), 2.0)), 0.5)).mul(smoothstep(0.05, 0.2, rf))
      .mul(one(smoothstep(0.6, 0.7, rf))).mul(step(0.4, rimh.add(smoothstep(0.3, 0.6, rn)))).toVar();
    const layer = cos(t.mul(2.0).add(vnoise3(vec3(q.mul(1.5), 6.0)).mul(0.8)).mul(6.2832)).mul(0.5).add(0.5);
    return Lv(vec2(float(0.25).add(drape.mul(0.5)).add(lump.mul(0.12)).add(mix(rf.mul(0.1).add(rimh.mul(0.15)), 0.08, pool)),
      mix(float(0.45).add(rf.mul(0.12)).add(rimh.mul(0.2)).add(vnoise3(vec3(q.mul(14.0), 2.0)).sub(0.5).mul(0.04)), 0.5, pool)),
    ri, rimh, pool, layer, vec3(rf, t, drape));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), metal = float(0.0).toVar();
    const glow = vec3(0.0).toVar(), gn = vec3(0.0, 0.0, 1.0).toVar(), glint = vec3(0.0).toVar(), clear = vec4(0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3)).toVar();
    const cv = abs(dot(n, v)).toVar();
    if (kind === 'pyrite') {
      // (brass on the faces, each a shade apart; the tarnish film on some; limonite brown in the hollows and on the
      // matrix near the crystals; the shale matrix dark)
      const br = uLvK0.mul(h.mul(0.25).mul(vr).add(0.85).add(mot.mul(0.1))).toVar();
      const tarn = uLvB.z.mul(smoothstep(0.55, 0.8, fract(cid.mul(3.9)).mul(0.6).add(vnoise3(p.mul(3.0)).mul(0.6))));
      br.assign(mix(br, br.mul(lkFilm(float(0.45).add(vnoise3(p.mul(5.0)).mul(0.5)).add(one(cv).mul(0.3)))).mul(1.3), tarn.mul(0.6)));
      const mat = uLvK1.mul(mot.mul(0.6).add(0.7));
      const lim = uLvB.w.mul(smoothstep(0.5, 0.85, vnoise3(p.mul(2.5).add(4.0)).add(crevice.mul(0.3)))).toVar();
      col.assign(mix(mat, br, ca));
      metal.assign(ca.mul(one(lim.mul(0.8))));
      col.assign(mix(col, uLvK2.mul(mot.mul(0.5).add(0.7)), lim.mul(float(0.6).sub(ca.mul(0.3)))));
      rough.assign(mix(0.75, uLvC.x.add(one(cc).mul(0.1).mul(uLvB.y)), ca));
      rough.assign(mix(rough, 0.8, lim));
    } else if (kind === 'bismuth') {
      // (the oxide skin's colour by terrace, its thickness growing outward and with the crystal; dull silver where it
      // is thin or rubbed; the base a grey crust)
      const film = float(0.2).add(cc.mul(0.07)).add(fract(cid.mul(3.3)).mul(0.45)).add(vnoise3(p.mul(4.0)).mul(0.2)).add(one(cv).mul(0.1));
      const ox = mix(uLvK0, mix(vec3(0.85, 0.75, 0.5), lkFilm(film), 0.75).mul(1.1), uLvB.y).toVar();
      const dull = uLvB.z.mul(smoothstep(0.55, 0.8, vnoise3(p.mul(3.0).add(7.0)).add(fract(cid.mul(11.0)).mul(0.3)).sub(0.15))).toVar();
      ox.assign(mix(ox, uLvK1.mul(mot.mul(0.2).add(0.85)), dull));
      col.assign(mix(uLvK2.mul(mot.mul(0.6).add(0.6)).mul(vnoise3(p.mul(40.0)).mul(0.3).add(0.85)), ox, ca));
      metal.assign(ca);
      rough.assign(mix(0.75, mix(uLvC.x, 0.3, dull).add(mot.mul(0.1)), ca));
    } else if (kind === 'fluorite') {
      // (the zones at the surface and deeper in, seen through each other; the cleavage cracks inside, flashing white
      // and rainbow where they face the eye; the traces and chips white)
      const tot = vec3(0.0).toVar(), flash = float(0.0).toVar();
      for (let j = 0; j < 2; j++) {
        const pi = lkInside(p, n, v, j === 0 ? 0.1 : 0.32, 0.7).toVar();
        const t = dot(pi, normalize(vec3(0.3, 1.0, 0.2))).mul(k).mul(vr.mul(0.8).add(1.6)).add(vnoise3(pi.mul(1.3)).mul(0.6)).add(vnoise3(pi.mul(5.0)).mul(0.15)).toVar();
        const z = hash31(vec3(floor(t), 2.0, 1.0)).toVar();
        const zc = select(z.lessThan(0.5), uLvK0, select(z.lessThan(0.78), uLvK1, uLvK2)).mul(fract(z.mul(13.0)).mul(0.5).add(0.7)).toVar();
        const edge = smoothstep(0.0, 0.25, min(fract(t), one(fract(t))));
        tot.addAssign(mix(mix(zc, uLvK0.mul(0.6), one(edge).mul(0.5).mul(uLvB.x)), zc.mul(mot.mul(0.3).add(0.8)), 0.5));
        if (j === 1) {
          for (let i = 0; i < 2; i++) {
            const Nn = normalize(vec3(i === 0 ? 1.0 : -1.0, 1.0, i === 0 ? -1.0 : 1.0));
            const w = dot(pi.mul(k), Nn).mul(0.8).add(0.2 * i);
            const sheet = lkSheet(w, 0.03, px.mul(k)).mul(smoothstep(0.55, 0.7, vnoise3(pi.mul(k).mul(0.6).add(i * 5.0))));
            flash.assign(max(flash, sheet.mul(pow(abs(dot(Nn, v)), 2.0))));
          }
        }
      }
      col.assign(mix(tot.mul(0.4), uLvK2.mul(0.7), uLvB.z.mul(0.35).mul(mot.mul(0.4).add(0.6))));
      col.assign(mix(col, lkFilm(float(0.3).add(vnoise3(p.mul(6.0)).mul(2.0))).mul(0.4).add(0.5), uLvB.y.mul(flash).mul(0.45)));
      col.assign(mix(col, vec3(0.85), max(ca.mul(0.5).mul(uLvB.y), cb.mul(0.8))));
      rough.assign(mix(uLvC.x, 0.5, cb));
      glow.assign(col.mul(uLvC.y.mul(0.3).add(0.3)));
      // (seen into: the light through it takes the zones' colours it crosses; the cleavage flashes, traces and chips
      // stop it)
      const zt = tot.mul(0.5).toVar();
      clear.assign(vec4(zt.div(max(max(zt.r, zt.g), max(zt.b, 1e-3))), one(flash.mul(0.5).mul(uLvB.y)).mul(0.75).mul(one(max(ca, cb)))));
    } else if (kind === 'geode') {
      // (the rind grey-brown and dusty; the agate's bands grey-blue and milky; the quartz white at its feet, amethyst
      // toward its tips; the hollow dark; the points' faces glint)
      const rind = uLvK3.mul(mot.mul(0.5).add(0.7)).mul(vnoise3(p.mul(11.0)).mul(0.4).add(0.8));
      const ag = mix(uLvK2.mul(0.75), uLvK2.mul(1.15).add(0.05), cc).mul(mot.mul(0.12).add(0.92)).toVar();
      ag.assign(mix(ag, uLvK2.mul(0.5), step(0.8, hash31(vec3(floor(ca.mul(50.0)), 1.0, 1.0))).mul(0.6)));
      const host = mix(uLvK3.mul(0.9), uLvK3.mul(0.55), smoothstep(0.3, 0.7, vnoise3(p.mul(3.0)))).mul(vnoise3(p.mul(25.0)).mul(0.3).add(0.8)).toVar();
      host.assign(mix(host, uLvK2.mul(0.9), smoothstep(0.15, 0.0, ca.sub(0.95).sub(uLvB.x.mul(0.35))).mul(0.5)));
      const tip = smoothstep(-0.2, 0.6, cb).mul(smoothstep(0.8, 0.3, ca).mul(0.45).add(0.55)).mul(step(ca, 0.8));
      const qz = mix(uLvK1.mul(mot.mul(0.1).add(0.9)), uLvK0.mul(h.mul(0.45).mul(vr).add(0.7)), min(tip.mul(uLvB.y.mul(0.6).add(0.7)), 1.0));
      const onFace = step(ca, 8.0).toVar();
      col.assign(select(onFace.lessThan(0.5), rind, select(ce.y.greaterThan(0.5), host, select(ce.z.greaterThan(0.5), ag, qz))));
      col.mulAssign(mix(1.0, 0.3, smoothstep(uLvB.z.mul(0.25).add(0.2), 0.05, ca)));
      rough.assign(select(onFace.lessThan(0.5), float(0.85), select(ce.y.greaterThan(0.5).or(ce.z.greaterThan(0.5)), uLvC.x, float(0.12))));
      const qOn = onFace.mul(one(ce.y)).mul(one(ce.z)).toVar();
      gn.assign(normalize(n.add(vec3(cos(ce.x), sin(ce.x), 0.0).mul(0.6).mul(smoothstep(0.0, 0.1, cb)))));
      glint.assign(vec3(qOn.mul(step(0.5, fract(cid.mul(5.7)))).mul(uLvC.z).mul(smoothstep(0.05, 0.3, cb))));
      glow.assign(col.mul(0.15).mul(qOn).mul(uLvC.y));
    } else if (kind === 'meteorite') {
      // (the plates each a grey of their own; taenite bright; plessite dark and fine; troilite bronze; schreibersite
      // bright; rust brown in spots; the crust black-brown)
      const kam = uLvK0.mul(h.mul(0.75).mul(vr.add(0.4)).add(0.45)).mul(mot.mul(0.1).add(0.95));
      const face = mix(kam, uLvK0.mul(1.3), cb).toVar();
      face.assign(mix(face, uLvK0.mul(vnoise3(p.mul(80.0)).mul(0.25).add(0.3)), cc.mul(0.9)));
      face.assign(mix(face, uLvK1.mul(mot.mul(0.3).add(0.85)), ce.x));
      face.assign(mix(face, uLvK0.mul(1.35), ce.y));
      const rust = uLvB.w.mul(smoothstep(0.62, 0.8, vnoise3(p.mul(4.0).add(2.0)).add(vnoise3(p.mul(18.0)).mul(0.25))));
      const crust = uLvK2.mul(mot.mul(0.6).add(0.7));
      col.assign(mix(crust, face, ca));
      const rr = rust.mul(float(0.4).add(one(ca).mul(0.6).mul(0.5)).add(ca.mul(0.6))).toVar();
      col.assign(mix(col, uLvK3.mul(mot.mul(0.6).add(0.6)), rr));
      metal.assign(ca.mul(one(ce.x.mul(0.5))).mul(one(rr)));
      rough.assign(mix(0.5, uLvC.x.add(cc.mul(0.15)).add(h.mul(0.1)), ca));
      rough.assign(mix(rough, 0.85, rr));
    } else if (kind === 'coal') {
      // (vitrain black and glassy, durain grey-black and dull; calcite films white in some cleats; a peacock tarnish
      // on a few blocks; pyrite brass)
      const dur = uLvK1.mul(mot.mul(0.4).add(0.8)).mul(vnoise3(p.mul(40.0)).mul(0.2).add(0.9));
      const vit = uLvK0.mul(mot.mul(0.2).add(0.9));
      col.assign(mix(dur, vit, ca));
      const pea = select(ce.y.greaterThan(0.9), smoothstep(0.45, 0.75, vnoise3(p.mul(3.0))), float(0.0));
      col.assign(mix(col, col.add(lkFilm(float(0.3).add(vnoise3(p.mul(5.0))).add(one(cv).mul(0.5))).mul(0.035)), pea.mul(ca)));
      const cal = step(0.9, hash31(floor(p.mul(k).mul(0.8)))).mul(cb);
      col.assign(mix(col, uLvK2.mul(mot.mul(0.3).add(0.8)), cal.mul(0.8)));
      col.assign(mix(col, uLvK3, cc));
      metal.assign(cc);
      rough.assign(mix(0.72, uLvC.x, ca));
      rough.assign(mix(rough, 0.35, cc));
    } else {
      // (cream layers banded orange and brown; the rims paler and drier; the pools dark and clear; wet over all)
      const lay = mix(uLvK0, uLvK1, uLvB.y.mul(0.9).mul(cc).mul(smoothstep(0.2, 0.7, vnoise3(vec3(ce.y.mul(0.5), p.x.mul(2.0), 2.0))))).toVar();
      lay.assign(mix(lay, uLvK1.mul(0.8), smoothstep(0.6, 0.2, ce.z).mul(0.5).mul(uLvB.y)));
      lay.assign(mix(lay, uLvK2, uLvB.y.mul(0.6).mul(smoothstep(0.6, 0.85, vnoise3(p.mul(1.2).add(4.0))))));
      col.assign(lay.mul(mot.mul(0.25).add(0.85)));
      col.assign(mix(col, uLvK0.mul(1.1), ca.mul(0.4)));
      col.assign(mix(col, col.mul(0.55).add(uLvK3.mul(0.2)), cb.mul(0.7)));
      rough.assign(mix(uLvC.x, 0.06, max(uLvB.w.mul(smoothstep(0.3, 0.7, vnoise3(p.mul(2.0).add(9.0))).mul(0.6).add(0.4)), cb)));
      const G = lkGlint(p, n, 70.0, 0.25, 1.2, px).toVar();
      gn.assign(G.get('gn'));
      glint.assign(vec3(G.get('k')));
      glow.assign(col.mul(0.1).mul(uLvC.y));
    }
    return MnLook(col.mul(one(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), metal, glow, gn, glint, clear);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'MnLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'MnLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf, lvFlash };
}
