// Reptile skins and armour, in TSL: the same functions as REPTILE_HEIGHT and REPTILE_COLOUR in ../glsl/reptile.ts,
// checked against them by the parity harness (packages/core/test/parity/reptile.parity.ts). V1's define (RP_LIZARD …
// RP_SHAGREEN) is the `kind` argument here, and LV_DISORDER the `disorder` one: only the chosen kind's code is built.
// Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// The scales are never a lattice: each kind lays them out as a power diagram (crack.ts ckCell: Aurenhammer 1987 over
// Worley's jittered sites, 1996), every site with its own weight; the domain is warped first. Where the looks come
// from (each kind's make in full in ../glsl/reptile.ts):
//  - Lizard: beaded scales with enlarged tubercles, creases, old skin lifting (Maderson, Am. Zool. 1972; Pough et al.,
//    "Herpetology", 4th ed. 2016, ch. 2).
//  - Chameleon: granules of mixed sizes with flat plates, coloured granule by granule (Teyssier et al., "Photonic
//    crystals cause active colour change in chameleons", Nature Communications 2015).
//  - Alligator back: keeled osteoderm scutes in rows, deep folds, mud and algae (Grigg & Kirshner, "Biology and
//    Evolution of Crocodylians", CSIRO 2015, ch. 5).
//  - Turtle carapace: scutes with growth annuli round an areola, deep seams (Zangerl, "The turtle shell", Biology of
//    the Reptilia vol. 1, 1969; Wilson et al., "Growth rings in tortoise scutes", 2003).
//  - Pangolin: overlapping keratin shields in rows, striated, chipped (Challender et al., "Pangolins", Academic Press
//    2020, ch. 2).
//  - Armadillo: bands of small scutes overlapping as a telescope, bristles in the folds (Vickaryous & Hall,
//    "Osteoderm morphology and development in the nine-banded armadillo", J. Morphology 2006).
//  - Shagreen: a stingray's placoid beads, dyed and sanded (Wake, "Hyman's Comparative Vertebrate Anatomy", 1979).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, exp, abs, atan, sin, cos, sqrt, mod } from 'three/tsl';
import { vnoise3, hash21, hash31 } from './noise';
import { dpLumps } from './depth';
import { Lv, Solid, solidInit, lsq, lvPlane, lvWave, lvCell2, lvCell4, livingFns } from './living';
import { ckCell } from './crack';
import type { LvUniforms } from './tanned';
import type { ReptileKind } from '../reptile/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

// (a dome over a cell: 0 on its wall, rising to 1 at distance r in from it)
const rpDome = (x: N, r: N): N => { const t = dpSat(x.div(max(r, 1e-4))).toVar(); return float(1.0).sub(float(1.0).sub(t).mul(float(1.0).sub(t))); };
// (a crease along the noise's contours: thin wandering lines where n crosses a whole number of 1/f)
const rpCrease = (n: N, f: N, w: N): N => dpSat(float(1.0).sub(abs(fract(n.mul(f).add(0.5)).sub(0.5)).div(w)));
// (a round bead over a cell: o the offset to its site, x the distance to its wall; the radial share r / (r + x) runs
// 0 at the site to 1 on the wall, so the bead fills its cell whatever its shape, rounded rather than faceted)
const rpBead = (o: N, x: N): N => {
  const r = length(o).toVar(), d = r.div(max(r.add(x), 1e-4)).toVar();
  return sqrt(dpSat(float(1.0).sub(d.mul(d)))).mul(smoothstep(0.05, 0.35, r.add(x)));
};

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → Solid and lvColourOf
 * (shapes, p, crevice) → Solid. `disorder` is V1's LV_DISORDER (the pangolin's and the armadillo's, uLvD.w). */
export function reptileFns(kind: ReptileKind, u: LvUniforms, disorder = false) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  // (the kind's disorder only where its params ask for it: elsewhere a constant 0, so the code it drives is not built)
  const DIS: N = disorder ? uLvD.w : float(0.0);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    const keep = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(1.5))).toVar();
    const wq = q.add(vec2(vnoise3(vec3(q.mul(0.3), 1.0)), vnoise3(vec3(q.mul(0.3), 4.0))).mul(0.35)).toVar();
    if (kind === 'lizard') {
      // (beaded granules of uneven size; enlarged tubercles scattered, some in clusters; creases across; flakes of old
      // skin lifting)
      const Gc = ckCell(wq, 0.95, 0.3, 3.0).toVar(), G = Gc.get('f').toVar(), o = Gc.get('o').toVar();
      const gr = mix(0.6, rpBead(o, G.x), keep).toVar();
      const Tc = lvCell2(wq.mul(0.22).add(5.0)).toVar(), T = Tc.get('f').toVar(), o2 = Tc.get('o').toVar();
      const clus = smoothstep(0.35, 0.7, vnoise3(vec3(q.mul(0.08), 2.0)));
      const isT = step(fract(T.z.mul(13.0)), uLvB.x.mul(clus.mul(0.8).add(0.4))).toVar();
      const td = length(o2.mul(vec2(1.0, 0.8))).div(fract(T.z.mul(7.0)).mul(0.14).add(0.2));
      const tub0 = isT.mul(dpSat(float(1.0).sub(td))).toVar();
      const tub = tub0.mul(tub0).mul(float(3.0).sub(tub0.mul(2.0))).toVar();
      const fn = vnoise3(vec3(q.x.mul(0.06), q.y.mul(0.22), 7.0)).add(vnoise3(vec3(q.mul(0.4), 2.0)).mul(0.2));
      const fold = rpCrease(fn, 3.0, qpx.mul(0.05).add(0.05)).mul(uLvB.y).mul(smoothstep(0.3, 0.6, vnoise3(vec3(q.mul(0.1), 9.0)))).toVar();
      // (old skin: small flakes where a fine noise peaks, only where a coarse one lets them, more of them the more shed)
      const sn = vnoise3(p.mul(6.0).add(3.0)).add(vnoise3(p.mul(22.0)).mul(0.2)).add(vnoise3(p.mul(1.3).add(8.0)).sub(0.5).mul(0.5)).sub(uLvB.z.mul(0.3)).toVar();
      const on = step(0.01, uLvB.z);
      const shed = smoothstep(0.66, 0.69, sn).mul(on).toVar();
      const sedge = exp(lsq(sn.sub(0.675).div(0.01)).negate()).mul(on).toVar();
      // (the pattern read at each granule's site, so a granule is one colour)
      const site = wq.add(o).div(k).toVar();
      const band = smoothstep(0.42, 0.58, sin(site.y.mul(7.0).add(vnoise3(vec3(site.mul(1.5), 3.0)).mul(3.0))).mul(0.5).add(0.5)
        .mul(vnoise3(vec3(site.mul(1.1), 5.0)).mul(0.7).add(0.5)).add(fract(G.z.mul(3.7)).sub(0.5).mul(0.15)));
      return Lv(vec2(lump.mul(0.12).add(0.5).add(tub.sub(0.15).mul(0.42)).sub(fold.mul(0.25)).add(shed.mul(0.06)),
        gr.sub(0.6).mul(0.38).mul(float(1.0).sub(tub.mul(0.7))).mul(float(1.0).sub(shed.mul(0.6))).add(0.5).add(sedge.mul(0.12))),
      G.z, gr, tub, shed.add(sedge.mul(0.6)), vec3(band.mul(uLvB.w), fold, isT));
    }
    if (kind === 'chameleon') {
      // (round granules of mixed sizes, close, each domed to its own height; larger flat plates scattered among them,
      // each ringed by a rosette of granules; a row of larger conical tubercles along the flank; skin creased. The plates
      // take the cheaper four-cell search and the tubercles a one-dimensional row, to keep the cost down)
      const Gc = ckCell(wq, 1.0, 0.32, 5.0).toVar(), G = Gc.get('f').toVar(), o = Gc.get('o').toVar();
      const gr = mix(0.6, rpBead(o, G.x).mul(fract(G.z.mul(5.3)).mul(0.5).add(0.75)), keep).toVar();
      const site = wq.add(o).div(k).toVar();
      const Pc = lvCell4(wq.mul(0.3).add(9.0)).toVar(), P = Pc.get('f').toVar(), o2 = Pc.get('o').toVar();
      const isP = step(fract(P.z.mul(11.0)), uLvB.x.mul(0.5)).toVar();
      const pr = fract(P.z.mul(5.0)).mul(0.1).add(0.2).toVar();
      const pd = length(o2).div(pr).toVar(), plate = isP.mul(sqrt(dpSat(float(1.0).sub(pd.mul(pd))))).toVar();
      // (the rosette: granules whose site lies in a ring round a plate, read at the site so it follows the granules)
      const ps = length(o2.add(o.mul(0.3))).div(pr).toVar();
      const ros = isP.mul(step(1.0, ps)).mul(step(ps, 1.6));
      // (the tubercles: one row along the body every 36 granules, wandering, a cone every three granules or so)
      const ty = mod(q.y.add(vnoise3(vec3(q.x.mul(0.04), 1.0, 7.0)).mul(3.0)).add(18.0), 36.0).sub(18.0).toVar();
      const tx = q.x.div(3.2).toVar(), tc = floor(tx), th = hash21(vec2(tc, 4.7)).toVar();
      const tr = length(vec2(fract(tx).sub(0.5).sub(th.sub(0.5).mul(0.2)).mul(3.2), ty)).div(th.mul(0.6).add(1.5));
      const tub = uLvB.x.mul(dpSat(float(1.0).sub(tr))).toVar();
      const fold = rpCrease(vnoise3(vec3(q.x.mul(0.05), q.y.mul(0.18), 4.0)), 3.0, qpx.mul(0.05).add(0.04)).mul(uLvB.w).toVar();
      // (colour regions read at each granule's site, broad and soft, each granule's own share of the change set by its
      // number, so where one region gives way to the next it breaks into a mosaic over several granules rather than
      // along a line: a lateral band of pale granules, turquoise patches)
      const f1 = vnoise3(vec3(site.mul(1.4), 2.0)).toVar(), f2 = vnoise3(vec3(site.mul(0.9).add(3.0), 8.0)).toVar();
      const dz = fract(G.z.mul(13.0)).sub(0.5).mul(0.3).toVar();
      const wave = sin(site.y.mul(7.0).add(f2.mul(2.5))).mul(0.5).add(0.5).toVar();
      const stripe = smoothstep(0.6, 0.9, wave.mul(0.45).add(f1.mul(0.55)).add(dz));
      const teal = smoothstep(0.58, 0.88, f2.mul(0.65).add(float(1.0).sub(wave).mul(0.35)).add(dz.mul(1.2))).mul(uLvB.y);
      const speck = step(fract(G.z.mul(31.0)), uLvB.z.mul(0.18));
      return Lv(vec2(lump.mul(0.12).add(0.5).add(plate.mul(0.2)).add(tub.mul(tub).mul(0.35)).sub(fold.mul(0.25)),
        mix(gr, 0.75, plate).sub(0.6).mul(0.42).mul(float(1.0).sub(tub)).add(0.5)),
      G.z, gr, max(plate, tub), speck.add(ros.mul(0.5)), vec3(stripe.mul(uLvB.y), teal, fold));
    }
    if (kind === 'gator') {
      // (osteoderm scutes in rough transverse rows, wider than long, keeled along the body; deep folds between; their
      // faces pitted; mud and algae)
      const sq = vec2(wq.x.mul(0.85), wq.y.mul(1.3));
      const Sc = ckCell(sq, 0.55, 0.24, 9.0).toVar(), S = Sc.get('f').toVar(), o = Sc.get('o').toVar();
      const plate = rpDome(S.x, 0.2).toVar();
      const fold = float(1.0).sub(smoothstep(0.0, qpx.add(0.05), S.x));
      const kw = fract(S.z.mul(5.0)).mul(0.06).add(0.08), kh = uLvB.x.mul(fract(S.z.mul(9.0)).mul(0.55).add(0.45));
      const keel = exp(lsq(o.x.add(fract(S.z.mul(3.0)).sub(0.5).mul(0.06)).div(kw)).negate()).mul(plate).mul(kh)
        .mul(float(1.0).sub(smoothstep(0.15, 0.55, abs(o.y)).mul(0.6))).toVar();
      const pits = mix(0.5, vnoise3(vec3(q.mul(4.0), S.z.mul(9.0))).mul(0.6).add(vnoise3(vec3(q.mul(9.0), 3.0)).mul(0.4)), float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(9.0)))).toVar();
      const mud = uLvB.y.mul(smoothstep(0.45, 0.75, vnoise3(p.mul(1.4).add(2.0)).add(float(1.0).sub(plate).mul(0.6)).sub(0.3))).toVar();
      return Lv(vec2(lump.mul(0.1).add(0.5).add(plate.sub(0.55).mul(0.38)).add(keel.mul(0.45)).add(mud.mul(0.06).mul(float(1.0).sub(plate))),
        pits.sub(0.5).mul(0.3).mul(plate).mul(float(1.0).sub(keel.mul(0.5))).add(0.5)),
      S.z, plate, keel, mud, vec3(pits, fold, 0.0));
    }
    if (kind === 'carapace') {
      // (scutes: uneven polygons; annuli parallel to their walls round a smooth areola, closer toward the seam; seams
      // deep; the scute domed, each annulus a low terrace)
      const sq = q.add(vec2(vnoise3(vec3(q.mul(0.6), 1.0)), vnoise3(vec3(q.mul(0.6), 3.0))).mul(0.12)).toVar();
      const Sc = ckCell(sq, 0.85, 0.3, 4.0).toVar(), S = Sc.get('f').toVar(), o = Sc.get('o').toVar();
      const r = length(o).toVar();
      const t = S.x.div(S.x.add(r.mul(0.8)).add(1e-4)).toVar();
      const seam = float(1.0).sub(smoothstep(0.0, qpx.mul(1.5).add(0.03), S.x));
      const Nn = uLvB.x.mul(5.0).add(3.0).add(fract(S.z.mul(7.0)).mul(2.0)).toVar();
      const ra = pow(float(1.0).sub(t), 0.8).mul(Nn).add(vnoise3(vec3(sq.mul(1.6), S.z.mul(10.0))).mul(0.5)).toVar();
      const keepR = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(Nn).mul(1.2))).toVar();
      const areola = smoothstep(0.62, 0.75, t.add(vnoise3(vec3(sq.mul(3.0), 2.0)).sub(0.5).mul(0.06))).toVar();
      const ring = smoothstep(0.7, 0.92, abs(fract(ra).sub(0.5)).mul(2.0)).mul(keepR).mul(float(1.0).sub(areola)).toVar();
      const terr = fract(ra).mul(keepR).mul(float(1.0).sub(areola));
      const dome = sqrt(dpSat(t.mul(1.4)));
      const rub = uLvB.w.mul(smoothstep(0.35, 0.85, t.add(vnoise3(p.mul(2.0)).sub(0.5).mul(0.3)))).toVar();
      const ca = seam.mul(uLvB.y).toVar();
      return Lv(vec2(lump.mul(0.08).add(0.5).add(dome.sub(0.6).mul(0.35)).sub(ca.mul(0.5)),
        terr.sub(0.5).mul(0.12).sub(ring.mul(0.2)).mul(float(1.0).sub(rub.mul(0.8))).add(0.5).add(vnoise3(p.mul(30.0)).sub(0.5).mul(0.06).mul(keep))),
      S.z, ca, ring, areola, vec3(t, atan(o.y, o.x), rub));
    }
    if (kind === 'pangolin') {
      // (rows of shields, each overlapping the one behind it: of the scales round here the one nearest the head that
      // covers the point is on top; each rises to its free edge, is striated along its length and has its tip worn)
      // (disorder, uLvD.w: the rows follow the body's swell, so the slow warp, made stronger, bends them by a scale or so
      // and, where it stretches or squeezes, grades the scales larger and smaller across the animal (smaller toward the
      // limbs and the belly on a real pangolin: Challender et al. 2020, ch. 2); and turns the rows as it goes)
      const sq = q.add(vec2(vnoise3(vec3(q.mul(0.15), 1.0)), vnoise3(vec3(q.mul(0.15), 6.0))).mul(DIS.mul(1.6).add(0.45)))
        .add(vec2(vnoise3(vec3(q.mul(0.6), 2.0)).mul(0.12), 0.0)).toVar();
      const row0 = floor(sq.y.div(0.62)).toVar();
      const best = float(-9.0).toVar(), bu = float(0.0).toVar(), bv = float(0.0).toVar(), bid = float(0.0).toVar(), bf = float(2.0).toVar();
      // (the twelve candidates written out: three rows of three, and a fourth; each row's slide worked out once)
      for (let ry = 0; ry < 4; ry++) {
        const row = row0.add(ry - 1).toVar();
        // (each row slid along by its own amount, so the rows do not stagger evenly)
        const sl = hash31(vec3(row, 4.0, 9.0)).toVar();
        const c0 = floor(sq.x.sub(sl)).toVar();
        for (let cx = 0; cx < 3; cx++) {
          const col = c0.add(cx - 1);
          const h = hash31(vec3(col, row, 2.0)).toVar(), h2 = fract(h.mul(37.1)), h3 = fract(h.mul(71.3));
          const cen = vec2(col.add(0.5).add(sl).add(h.sub(0.5).mul(0.36).mul(vr)), row.mul(0.62).add(h2.sub(0.5).mul(0.26).mul(vr))).toVar();
          const W = h2.mul(0.45).mul(vr).add(0.8).mul(0.64), H = h3.mul(0.45).mul(vr).add(0.8).mul(0.84);
          const d = sq.sub(cen).toVar();
          const uu = d.x.div(W).toVar(), v = d.y.div(H).toVar();
          // (the free edge, toward -v, narrowing to a blunt point; chipped in some)
          const f = length(vec2(uu.mul(max(v.negate(), 0.0).mul(0.55).add(1.0)), v)).toVar();
          If(f.lessThan(1.0).and(cen.y.greaterThanEqual(best)), () => {
            // (the chip's noise only for a scale that covers the point and would lie on top)
            f.addAssign(uLvB.y.mul(step(fract(h.mul(13.7)), 0.4)).mul(smoothstep(-0.4, -0.9, v)).mul(vnoise3(vec3(uu.mul(6.0), v.mul(3.0), h.mul(20.0))).mul(0.25).add(0.15)));
            If(f.lessThan(1.0), () => { best.assign(cen.y); bu.assign(uu); bv.assign(v); bid.assign(h); bf.assign(f); });
          });
        }
      }
      const on = step(bf, 1.0).toVar();
      const rise = dpSat(float(0.7).sub(bv).div(1.6)).mul(0.4).mul(uLvB.z.mul(0.4).add(0.6)).add(0.35).sub(bu.mul(bu).mul(0.12));
      const rim = smoothstep(0.82, 1.0, bf).mul(step(bv, 0.2)).toVar();
      const stri = mix(0.5, sin(bu.mul(22.0).add(vnoise3(vec3(bu.mul(2.0), bv.mul(1.5), bid.mul(30.0))).mul(2.0))).mul(0.5).add(0.5), float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(6.0)))).toVar();
      return Lv(vec2(mix(0.1, lump.mul(0.1).add(0.5).add(rise.sub(0.5).mul(0.5)).sub(rim.mul(0.25)), on),
        uLvB.x.mul(0.2).mul(stri.sub(0.5)).mul(on).add(0.5)),
      bid, on, bv, rim, vec3(bu, stri, bf));
    }
    if (kind === 'armadillo') {
      // (transverse bands, each overlapping the next; in each a row of small scutes longer than wide, of uneven width;
      // the folds between with sparse bristles)
      const yb = wq.y.mul(0.42).add(vnoise3(vec3(q.x.mul(0.2), 1.0, 2.0)).mul(0.3)).toVar();
      // (disorder, uLvD.w: the bands are of uneven width and bow round the body, the scutes in each of uneven width (as
      // Vickaryous & Hall 2006 show them); the band count is remapped by waves at unrelated rates, slopes summing under
      // one, so bands never cross)
      if (disorder) yb.addAssign(DIS.mul(lvWave(yb.mul(0.11).add(0.3)).mul(0.5).add(lvWave(yb.mul(0.29).add(0.6)).mul(0.12)).add(lvWave(q.x.mul(0.05).add(yb.mul(0.02))).mul(0.25))));
      const band = floor(yb).toVar(), fb = fract(yb).toVar();
      const hb = hash31(vec3(band, 3.0, 1.0)).toVar();
      const xs = wq.x.mul(hb.mul(0.5).add(1.7)).add(band.mul(0.37)).add(vnoise3(vec3(wq.x.mul(0.4), band, 4.0)).mul(0.25)).toVar();
      if (disorder) xs.addAssign(DIS.mul(0.3).mul(lvWave(wq.x.mul(0.2).add(band.mul(0.37)))));
      const col = floor(xs), fx = fract(xs).toVar(), hc = hash31(vec3(col, band, 5.0)).toVar();
      // (two scutes a band high in some bands, one in others)
      const two = step(0.8, fract(hb.mul(7.0)));
      const fy = mix(fb, fract(fb.mul(2.0).add(hc.sub(0.5).mul(0.2))), two).toVar();
      const ex = min(fx, float(1.0).sub(fx)).div(0.5).toVar();
      const sc = smoothstep(0.0, 0.35, ex.sub(lsq(smoothstep(0.45, 1.0, fy)).mul(0.75))).mul(smoothstep(0.0, 0.12, fy)).mul(smoothstep(1.0, 0.96, fy)).toVar();
      const fold = float(1.0).sub(smoothstep(0.0, qpx.mul(0.4).add(0.07), min(fb, float(1.0).sub(fb)).mul(2.38))).toVar();
      const hx = wq.x.mul(2.2).add(band.mul(1.7)).toVar(), hh = hash31(vec3(floor(hx), band, 7.0)).toVar();
      const along = fb.div(hh.mul(0.2).add(0.3)).toVar();
      const off = fract(hx).sub(0.5).sub(hh.sub(0.5).mul(0.3)).sub(along.mul(0.4).mul(fract(hh.mul(9.0)).sub(0.5)));
      const hairs = step(fract(hh.mul(5.3)), uLvB.x).mul(float(1.0).sub(smoothstep(0.03, qpx.mul(0.5).add(0.06), abs(off))))
        .mul(step(0.0, along)).mul(float(1.0).sub(smoothstep(0.8, 1.0, along))).toVar();
      const pit = mix(0.5, vnoise3(vec3(q.mul(5.0), hc.mul(9.0))), float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(5.0)))).toVar();
      return Lv(vec2(lump.mul(0.1).add(0.5).add(fb.mul(0.7).add(0.3).mul(0.3).mul(sc)).sub(fold.mul(0.4).mul(uLvB.y)).sub(0.15),
        pit.sub(0.5).mul(0.2).mul(sc).add(0.5).add(hairs.mul(0.25))),
      hc, sc, fold, hairs, vec3(fb, pit, ex));
    }
    // (shagreen: close-packed round beads of mixed sizes, a few large crown beads; tops sanded flat)
    const Gc = ckCell(wq, 1.0, 0.32, 6.0).toVar(), G = Gc.get('f').toVar(), o = Gc.get('o').toVar();
    const r = length(o).toVar(), sz = r.add(G.x).toVar();
    const d = r.div(max(sz, 1e-4)).toVar();
    const bead = sqrt(dpSat(float(1.0).sub(d.mul(d)))).mul(smoothstep(0.08, 0.45, sz)).toVar();
    const Cc = lvCell2(wq.mul(0.09).add(3.0)).toVar(), C = Cc.get('f').toVar(), o2 = Cc.get('o').toVar();
    const bigR = fract(C.z.mul(7.0)).mul(0.09).add(0.17);
    const bd = length(o2).div(bigR).toVar();
    const big = step(fract(C.z.mul(17.0)), uLvB.y.mul(0.7)).mul(step(bd, 1.0)).toVar();
    bead.assign(mix(bead, sqrt(dpSat(float(1.0).sub(bd.mul(bd)))).mul(1.15), big));
    const top = float(1.0).sub(uLvB.x.mul(0.55)).toVar();
    const sanded = smoothstep(top.sub(0.04), top, bead).mul(step(0.01, uLvB.x));
    const hb = min(bead, top).toVar();
    return Lv(vec2(lump.mul(0.1).add(0.5).add(big.mul(0.25).mul(hb.sub(0.5))),
      mix(0.45, 0.15, big).mul(hb.sub(0.55)).mul(mix(keep, 1.0, big)).add(0.5)),
    mix(G.z, C.z, big), hb, sanded, big, vec3(d, sz, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), id = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(id.mul(7.3)).toVar();
    if (kind === 'lizard') {
      // (sandy granules, dark bands carried scale by scale; tubercles paler at their tips; dirt between; old skin pale
      // and dull where it lifts)
      col.assign(mix(uLvK0, uLvK1, ce.x).mul(h.mul(0.35).mul(vr).add(0.8)).mul(mot.mul(0.2).add(0.88)));
      col.assign(mix(col, uLvK2, cb.mul(cb).mul(0.55)));
      col.assign(mix(uLvK3, col, smoothstep(0.0, 0.5, ca.add(cb)).mul(0.65).add(0.35)));
      col.assign(mix(col, uLvK3, ce.y.mul(0.4)));
      col.assign(mix(col, mix(uLvK2, col, 0.4).mul(1.05), dpSat(cc)));
      rough.assign(mix(uLvC.x, 0.9, dpSat(cc).add(float(1.0).sub(ca).mul(0.3))));
    } else if (kind === 'chameleon') {
      // (green granules, each its own shade; the pale band and the turquoise one granule by granule; dark speckles;
      // dark skin between granules; the plates paler)
      // (the green itself drifting from yellow-green to blue-green over the flank, as the iridophores' spacing does)
      const sp = step(0.9, cc).toVar(), ros = cc.sub(sp).mul(2.0);
      col.assign(uLvK0.mul(h.mul(0.4).mul(vr).add(0.78)).mul(mix(vec3(1.12, 1.04, 0.72), vec3(0.86, 1.0, 1.12), mot)));
      col.assign(mix(col, uLvK1.mul(h.mul(0.3).add(0.85)), ce.y.mul(0.75)));
      col.assign(mix(col, uLvK2.mul(h.mul(0.3).add(0.85)), ce.x.mul(0.75)));
      col.assign(mix(col, col.mul(0.25), sp));
      col.assign(mix(col, col.mul(0.78), ros));
      col.assign(mix(col, mix(col, uLvK2, 0.35).mul(1.1), cb));
      // (each granule a little darker toward its foot, the skin between showing only as a fine dark seam)
      col.mulAssign(max(ca, cb).mul(0.2).add(0.8));
      col.assign(mix(uLvK3, col, smoothstep(0.0, 0.22, max(ca, cb))));
      col.assign(mix(col, uLvK3, ce.z.mul(0.5)));
    } else if (kind === 'gator') {
      // (near-black olive scutes, each a shade apart, the keels worn grey; mud brown in the folds; algae green in
      // patches; pits darker)
      col.assign(uLvK0.mul(h.mul(0.45).mul(vr).add(0.75)).mul(ce.x.mul(0.3).add(0.85)));
      col.assign(mix(col, mix(uLvK0, vec3(0.42, 0.4, 0.36), 0.6), uLvB.w.mul(smoothstep(0.05, 0.3, cb)).mul(mot.mul(0.4).add(0.6))));
      const alg = uLvB.z.mul(smoothstep(0.55, 0.75, vnoise3(p.mul(1.1).add(7.0)).add(vnoise3(p.mul(6.0)).mul(0.2)))).toVar();
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(30.0)).mul(0.5).add(0.7)), alg.mul(float(1.0).sub(ca).mul(0.5).add(0.5))));
      col.assign(mix(col, uLvK3, ce.y.mul(0.85)));
      col.assign(mix(col, uLvK1.mul(vnoise3(p.mul(25.0)).mul(0.5).add(0.75)), cc));
      rough.assign(mix(uLvC.x, 0.95, max(cc, alg.mul(0.5))));
    } else if (kind === 'carapace') {
      // (horn-yellow scutes with a dark blotch from the areola out, ragged; or yellow rays on dark; annuli dark lines;
      // seams near black; worn middles paler and smoother)
      const t = ce.x;
      const blot = smoothstep(0.35, 0.55, t.add(vnoise3(p.mul(3.0).add(id.mul(9.0))).sub(0.5).mul(0.25)).add(h.sub(0.5).mul(0.15)));
      const rays = uLvB.z.mul(smoothstep(0.55, 0.75, cos(ce.y.mul(floor(h.mul(3.0)).add(5.0)).add(h.mul(6.0))).mul(0.5).add(0.5))).mul(smoothstep(0.25, 0.45, t));
      const base = mix(uLvK0, uLvK1, dpSat(blot.sub(rays))).mul(h.mul(0.3).mul(vr).add(0.82)).mul(mot.mul(0.2).add(0.88)).toVar();
      base.assign(mix(base, base.mul(0.45), cb.mul(0.7)));
      base.assign(mix(base, mix(base, uLvK2, 0.5), ce.z.mul(0.4)));
      col.assign(mix(base, uLvK3, ca));
      rough.assign(mix(uLvC.x, 0.35, ce.z).add(cb.mul(0.2)));
    } else if (kind === 'pangolin') {
      // (olive-brown keratin, each scale its own shade, paler and a little translucent toward the free edge; the
      // striations darker; the hidden base darker still; dirt where one scale meets the next)
      const edge = smoothstep(0.0, -0.9, cb).toVar();
      col.assign(uLvK0.mul(h.mul(0.4).mul(vr).add(0.78)).mul(mot.mul(0.25).add(0.85)));
      // (disorder: scale by scale some lighter, some darker and redder, as worn and new keratin differ)
      if (disorder) col.mulAssign(vec3(0.1, 0.0, -0.1).mul(fract(h.mul(29.3)).sub(0.5)).add(fract(h.mul(13.1)).sub(0.5).mul(0.6)).mul(DIS).add(1.0));
      col.assign(mix(col, uLvK1, edge.mul(0.45).mul(h.mul(0.4).add(0.6))));
      col.mulAssign(ce.y.mul(0.25).add(0.8));
      col.assign(mix(col, uLvK2, uLvB.w.mul(smoothstep(0.2, 0.9, cb)).mul(0.7)));
      col.assign(mix(col, uLvK3, cc.mul(0.6)));
      col.assign(mix(uLvK3, col, ca));
      rough.assign(mix(uLvC.x, uLvC.x.mul(0.7), edge));
    } else if (kind === 'armadillo') {
      // (scutes leathery tan-grey, darker at their edges; the folds pink-grey skin, dirt in them; bristles pale)
      col.assign(uLvK0.mul(h.mul(0.35).mul(vr).add(0.8)).mul(ce.y.mul(0.3).add(0.85)));
      if (disorder) col.mulAssign(fract(h.mul(13.1)).sub(0.5).mul(DIS).mul(0.35).add(1.0));
      col.assign(mix(col, col.mul(0.7), float(1.0).sub(smoothstep(0.0, 0.5, ce.z))));
      col.assign(mix(uLvK1.mul(mot.mul(0.3).add(0.8)), col, ca));
      col.assign(mix(col, uLvK3, cb.mul(0.6).mul(uLvB.z).add(cb.mul(0.3))));
      col.assign(mix(col, uLvK2, cc));
      rough.assign(mix(0.8, uLvC.x, ca));
    } else {
      // (dye in the gaps and on the beads' sides; the sanded tops white, polished; crown beads paler)
      const dye = uLvK0.mul(mot.mul(0.25).add(0.85)).mul(h.mul(0.2).mul(vr).add(0.9)).toVar();
      col.assign(mix(uLvK3, dye, smoothstep(0.05, 0.35, ca)));
      col.assign(mix(col, mix(dye, uLvK1, 0.35), smoothstep(0.4, 0.9, ca).mul(uLvB.z).mul(0.6)));
      col.assign(mix(col, uLvK1.mul(h.mul(0.1).add(0.9)), cb));
      col.assign(mix(col, uLvK2, cc.mul(0.4).mul(float(1.0).sub(cb))));
      rough.assign(mix(uLvC.x, 0.25, cb));
    }
    const s = solidInit(uLvK0, uLvC.x).toVar();
    return Solid(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), s.get('metal'), s.get('height'), s.get('grad'), s.get('dir'), s.get('aniso'));
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice]: N[]) => colourOf(c, p, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
