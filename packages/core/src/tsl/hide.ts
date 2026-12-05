// Thick and wet skins and sea creatures in TSL: an elephant's or a rhino's wrinkled hide, a shark's denticles, an
// octopus's skin, a starfish's back, a sea urchin's test and a sponge. The same functions as HIDE_HEIGHT and
// HIDE_COLOUR in ../glsl/hide.ts, checked against them by the parity harness (packages/core/test/parity/hide.parity.ts).
// V1's define (LV_WRINKLE, LV_DENTICLE, LV_OCTOPUS, LV_STARFISH, LV_URCHIN, LV_SPONGE) is the `kind` argument here:
// only the chosen kind's code is built. Worked out in the object's own coordinates. Nothing is laid on an even lattice
// that shows: cells are jittered and warped, rows wander.
//
// The kinds and where their looks come from:
//  - Wrinkled hide (elephant, rhino): a network of deep channels, as the African elephant's skin cracks in bending
//    where its outer layer is thick and curved (Martins et al., "Locally-curved geometry generates bending cracks in
//    the African elephant skin", Nature Communications 2018); fine cross-wrinkles inside each island; broad folds
//    across the direction of movement; dried mud and dust left in the channels (the elephant keeps it there to cool);
//    sparse bristles. A rhino's hide is thicker: deep folds, coarse rounded tubercles packed between them, the crease
//    net shallow and few.
//  - Shark skin: placoid scales (dermal denticles), each a small enamel crown on a stalk, pointing tailward, its crown
//    ribbed with three to five ridges along the flow and ending in points, set in staggered, overlapping rows (Reif,
//    "Squamation and ecology of sharks", Courier Forschungsinstitut Senckenberg 1985; the riblets as Dean & Bhushan,
//    "Shark-skin surfaces for fluid-drag reduction", Phil. Trans. R. Soc. A 2010). Dark above, pale below
//    (countershading); healed scars paler.
//  - Octopus skin: soft papillae of every size, raised and lowered at will; fine wrinkles; chromatophores, small sacs
//    of red, brown and yellow pigment spread as dots of differing size over a pale ground, with white leucophore
//    spots (Messenger, "Cephalopod chromatophores: neurobiology and natural history", Biol. Rev. 2001); wet.
//  - Starfish (aboral surface, as Asterias): a net of calcite ossicles under the skin, bearing blunt white-tipped
//    spines and tubercles at its nodes, with soft gill papulae in the meshes (Hyman, "The Invertebrates, vol. IV:
//    Echinodermata", 1955).
//  - Sea urchin test (the skeleton, its spines shed): ten bands from mouth to apex, five broad interambulacra with
//    columns of large tubercles (a ball on a boss in a smooth sunken areole) and smaller ones between, five narrow
//    ambulacra with arcs of paired pores for the tube feet (Smith, "Echinoid palaeobiology", 1984). The bands are
//    laid out in a Mercator chart of the ball (x the longitude, y ln tan of half the polar angle), in which plates
//    of a fixed size shrink toward the poles as a test's do.
//  - Sponge (a bath sponge, Spongia): an open, springy skeleton of spongin fibres round pores of every size, the
//    large exhalant oscula scattered over it (Bergquist, "Sponges", 1978): Worley cells as the pores, the fibre
//    walls between.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, atan, acos, log, tan, sin, cos, sqrt, dot, mod, normalize, select } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpCellWarped } from './depth';
import { Lv, Solid, solidInit, lsq, lvPlane, lvRot, lvCell2, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { HideKind } from '../hide/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. */
export function hideFns(kind: HideKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2 } = u;
  const { lvTurn } = livingFns(u.uLvD);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    if (kind === 'wrinkle') {
      const q = lvTurn(lvPlane(p)).mul(k).toVar();
      const wn = vnoise3(vec3(q.mul(0.9), 3.0)).toVar(), wm = vnoise3(vec3(q.mul(0.9), 7.0)).toVar();
      const keep = one(smoothstep(0.2, 0.6, qpx.mul(0.5))).toVar(), keepB = one(smoothstep(0.15, 0.5, qpx.mul(3.0))).toVar();
      const keepC = one(smoothstep(0.1, 0.3, qpx.mul(7.0)));
      const ffv = q.x.mul(0.22).add(vnoise3(p.mul(1.3)).mul(1.1));
      const ff = fract(ffv).toVar(), fold = smoothstep(0.0, 0.3, min(ff, one(ff)).mul(2.0)).toVar();
      const cr = uLvB.x;
      const bristle = float(0.0).toVar(), tub = float(0.0).toVar(), creaseA = float(0.0).toVar(), creaseB = float(0.0).toVar();
      const dome = float(0.0).toVar(), hatch = float(0.0).toVar();
      If(uLvB.w.lessThanEqual(0.0), () => {
        // (an elephant's: wrinkles at three scales. The deep ones two families of long grooves crossing at an angle, so
        // they part the skin into rhombic islands, as on an elephant's trunk and legs, where the skin is folded both ways
        // as it bends (Martins et al. 2018); each groove wanders (its phase warped by a slow noise), its spacing varies,
        // and it deepens and fades along its length (a noise that runs on smoothly from groove to groove, so nothing
        // jumps between them), so islands merge where one fades and no lattice shows. Each island a pillow, its
        // shoulder rounded and its top flat. A finer family runs with the first, shallower; inside the islands a fine
        // cross-hatch of shallow creases, as on the back of a hand; sparse stiff bristles, dark and long enough to be
        // seen. No cell search: cheaper than the crack net)
        const qa = q.add(vec2(vnoise3(vec3(q.mul(0.45), 11.0)), vnoise3(vec3(q.mul(0.45), 13.0))).mul(0.55)).toVar();
        const uA = dot(qa, vec2(0.6, 0.8)).add(wn.mul(0.5)).toVar(), uB = dot(qa, vec2(0.6, -0.8)).mul(1.15).add(wm.mul(0.5)).toVar();
        const uC = qa.x.mul(2.3).add(wn.mul(0.8)).toVar();
        const dA = abs(fract(uA).sub(0.5)).toVar(), dB = abs(fract(uB).sub(0.5)).toVar(), dC = abs(fract(uC).sub(0.5)).toVar();
        const eA = smoothstep(0.25, 0.55, vnoise3(vec3(qa.mul(0.6), uA.mul(0.8).add(1.0)))).toVar();
        const eB = smoothstep(0.25, 0.55, vnoise3(vec3(qa.mul(0.6), uB.mul(0.8).add(40.0)))).toVar();
        const eC = smoothstep(0.45, 0.7, vnoise3(vec3(qa.mul(0.8), uC.mul(0.8).add(80.0)))).toVar();
        const w1 = vr.mul(0.06).mul(wn).add(0.17).toVar();
        const gA = eA.mul(lsq(one(smoothstep(0.0, w1.add(qpx), float(0.5).sub(dA))))), gB = eB.mul(lsq(one(smoothstep(0.0, w1.add(qpx.mul(1.15)), float(0.5).sub(dB)))));
        creaseA.assign(max(gA, gB).mul(keep));
        creaseB.assign(eC.mul(lsq(one(smoothstep(0.0, qpx.mul(2.3).add(0.18), float(0.5).sub(dC))))).mul(keepB).mul(one(creaseA)));
        const dmin = min(min(float(0.5).sub(dA).add(one(eA).mul(0.5)), float(0.5).sub(dB).add(one(eB).mul(0.5))), float(0.5).sub(dC).div(2.3).add(one(eC).mul(0.5))).toVar();
        dome.assign(one(lsq(one(smoothstep(0.0, 0.36, dmin)))));
        const g1 = vnoise3(vec3(q.mul(2.0), 4.0)).mul(2.0), g2 = vnoise3(vec3(q.mul(2.0), 8.0)).mul(2.0);
        const h1 = q.x.mul(3.8).add(q.y.mul(2.6)).add(g1), h2 = q.x.mul(3.8).sub(q.y.mul(2.6)).add(g2);
        // (short creases, each family broken into dashes by a noise of its own, so they cross in small diamonds rather
        // than running on as contour lines)
        const da = smoothstep(0.45, 0.65, vnoise3(vec3(q.mul(2.6), 21.0))), db = smoothstep(0.45, 0.65, vnoise3(vec3(q.mul(2.6), 27.0)));
        hatch.assign(lsq(lsq(one(abs(sin(h1.mul(3.1416)))))).mul(da).add(lsq(lsq(one(abs(sin(h2.mul(3.1416)))))).mul(db))
          .mul(smoothstep(0.04, 0.14, dmin)).mul(keepC));
        const S = lvCell2(q.mul(0.8).add(4.0)).toVar(), Sz = S.get('f').z.toVar();
        const ob = lvRot(S.get('o'), Sz.sub(0.5).mul(1.6)).toVar();
        const bt = dpSat(ob.x.add(0.3).div(0.36)).toVar();
        const bw = one(bt.mul(0.7)).mul(0.022).toVar();
        bristle.assign(step(0.95, fract(Sz.mul(7.7))).mul(one(smoothstep(bw, bw.add(0.02).add(qpx), abs(ob.y.add(lsq(ob.x.div(0.3)).mul(0.06))))))
          .mul(step(0.0, ob.x.add(0.3))).mul(step(ob.x, 0.06)).mul(keepB));
      }).Else(() => {
        // (a rhino's: thick armour parted into big plates by a few deep folds, the plates Worley cells a few times larger
        // than an elephant's islands, with wandering walls; each fold a broad rounded valley, each plate swelling a
        // little over it; inside a plate fine irregular creases, some walls of finer Worley cells opened, shallow; and
        // small low tubercles, soft bumps rising out of the skin with no groove round them, so no dark outline rings
        // each (the Indian rhino's studded plates, Laurie, Lang & Groves, "Rhinoceros unicornis", Mammalian Species
        // 211, 1983))
        // (the plates as Worley cells, F2 - F1 halved standing in for the distance to their wall, and the cell across
        // it guessed from a hash of the two distances: cheaper than the power diagram, and the wander hides the
        // difference)
        const P0 = lvCell2(q.mul(0.45).add(vec2(wn, wm).mul(0.35))).get('f').toVar();
        const P = vec4(P0.y.sub(P0.x).mul(0.5), 0.0, P0.z, fract(P0.z.mul(31.7).add(0.5))).toVar();
        // (where two plates meet one overlaps the other: its edge stays high to a short drop, a lip, while the plate
        // under it dips gradually into the fold)
        const over = step(P.w, P.z);
        creaseA.assign(mix(lsq(one(smoothstep(0.0, qpx.mul(0.45).add(0.22), P.x))), one(smoothstep(0.0, qpx.mul(0.45).add(0.035), P.x)), over).mul(keep));
        dome.assign(one(lsq(one(smoothstep(0.0, 0.2, P.x)))));
        // (Worley's F2 - F1 for the fine creases: a cheaper search than the plates')
        const Fc = lvCell2(q.mul(1.5).add(vec2(wm, wn).mul(0.25))).get('f').toVar();
        creaseB.assign(one(smoothstep(0.0, qpx.mul(3.0).add(0.08), Fc.y.sub(Fc.x))).mul(0.6).mul(step(0.45, fract(Fc.z.mul(7.3)))).mul(keepB).mul(smoothstep(0.05, 0.2, P.x)));
        const T = dpCell4(p.mul(k).mul(2.6).add(1.0)).toVar();
        tub.assign(uLvB.w.mul(lsq(dpSat(one(lsq(T.x.div(fract(T.z.mul(5.3)).mul(0.12).add(0.42))))))).mul(fract(T.z.mul(3.7)).mul(0.45).add(0.55))
          .mul(one(smoothstep(0.2, 0.6, qpx.mul(2.6)))).mul(smoothstep(0.03, 0.15, P.x)));
        hatch.assign(0.0);
      });
      return Lv(vec2(float(0.5).add(uLvB.y.mul(0.55).mul(fold.sub(0.7))).add(dome.mul(0.18)).sub(cr.mul(0.4).mul(creaseA)).add(tub.mul(0.07)),
        float(0.55).sub(cr.mul(0.35).mul(creaseB)).sub(hatch.mul(0.12)).add(tub.mul(0.4))),
      0.0, creaseA, max(creaseB, hatch.mul(0.5)), bristle, vec3(fold, dome, tub));
    }
    if (kind === 'denticle') {
      // (rows across the flow, staggered by half a crown and wandering; each crown leaf-shaped, pointing along +x of
      // the turned plane, overlapping the one behind; searched over its own cell and the one ahead)
      const q = lvTurn(lvPlane(p)).mul(k).add(vec2(vnoise3(p.mul(3.0)), vnoise3(p.mul(3.0).add(4.0))).mul(0.6)).toVar();
      const keep = one(smoothstep(0.15, 0.5, qpx)).toVar();
      const best = float(-1e9).toVar(), s = float(0.0).toVar(), t = float(0.0).toVar(), id = float(0.0).toVar();
      const row = floor(q.y.div(0.8)).toVar();
      // (the three rows and two crowns each written out when the graph is built: see UNROLLED in living.ts)
      for (let j = 0; j < 3; j++) {
        const r = row.add(j - 1).toVar();
        const stag = mod(r, 2.0).mul(0.5).add(hash31(vec3(r, 2.0, 5.0)).sub(0.5).mul(0.2)).toVar();
        const col = floor(q.x.sub(stag)).toVar();
        for (let i = 0; i < 2; i++) {
          const cc = col.sub(i).toVar();
          const h = vec3(hash31(vec3(r, cc, 1.0)), hash31(vec3(r, cc, 2.0)), hash31(vec3(r, cc, 3.0))).toVar();
          const b = vec2(cc.add(stag).add(h.x.sub(0.5).mul(0.15)), r.add(0.5).mul(0.8).add(h.y.sub(0.5).mul(0.12))).toVar();
          const o = lvRot(q.sub(b), h.z.sub(0.5).mul(0.35).mul(vr)).toVar();
          const uu = o.x.div(1.25).add(0.05).toVar(), w = sqrt(max(0.0, uu)).mul(0.46).mul(one(uu.mul(uu).mul(0.6))).toVar();
          // (V1 skipped a crown the point is outside of, or one behind the best found so far)
          If((uu.greaterThan(0.0) as N).and(uu.lessThan(1.0)).and((abs(o.y) as N).lessThanEqual(w)).and(b.x.greaterThan(best)), () => {
            best.assign(b.x); s.assign(uu); t.assign(o.y.div(w)); id.assign(h.z);
          });
        }
      }
      const on = step(-1e8, best).toVar();
      // (the crown's ridges along the flow, three to five by crown, ending in the points of the trailing edge)
      const nr = floor(id.mul(2.99)).add(3.0);
      const rib = lsq(cos(t.mul(3.1416).mul(nr).mul(0.5))).mul(keep).toVar();
      return Lv(vec2(vnoise3(p.mul(1.5)).sub(0.5).mul(0.1).add(0.5),
        mix(0.2, s.mul(0.4).mul(one(t.mul(t))).add(0.45).add(uLvB.x.mul(0.25).mul(rib).mul(s)), on.mul(keep).add(one(keep).mul(0.6)))),
      id, on, s, rib, vec3(0.0));
    }
    if (kind === 'octopus') {
      // (papillae of mixed size: a scatter of large soft cones, each rising out of the skin with no edge round it;
      // the common middling ones, each its own size, a few tall; fine wrinkles running every way, the level lines
      // of a noise's ridges; the skin folding loosely)
      const A = dpCellWarped(p, k).toVar(), L = dpCell4(p.mul(k).mul(0.42).add(7.0)).toVar();
      const tall = step(0.88, fract(A.z.mul(7.3))).toVar();
      const pa = pow(dpSat(one(A.x.div(fract(A.z.mul(3.1)).mul(0.18).add(0.3)))), tall.mul(0.8).add(2.0))
        .mul(fract(A.z.mul(5.7)).mul(0.6).add(0.5).add(tall.mul(0.5))).toVar();
      const pb = float(0.0);
      const pl = step(0.45, fract(L.z.mul(3.3))).mul(lsq(dpSat(one(lsq(L.x.div(fract(L.z.mul(9.1)).mul(0.1).add(0.42))))))).mul(fract(L.z.mul(5.1)).mul(0.4).add(0.6)).toVar();
      const wr = vnoise3(p.mul(k).mul(0.55).add(2.0));
      const wrinkle = lsq(one(abs(wr.mul(2.0).sub(1.0)))).mul(one(smoothstep(0.2, 0.6, qpx.mul(1.5)))).toVar();
      return Lv(vec2(float(0.5).add(vnoise3(p.mul(1.7)).sub(0.5).mul(0.12)).add(uLvB.x.mul(0.4).mul(pa.sub(0.2))).add(uLvB.x.mul(0.7).mul(pl)).sub(uLvB.w.mul(0.12).mul(wrinkle)),
        float(0.5).add(uLvB.x.mul(0.4).mul(pb)).sub(uLvB.w.mul(0.3).mul(wrinkle))),
      A.z, max(pa, pl), pb, wrinkle, vec3(0.0));
    }
    if (kind === 'starfish') {
      // (the ossicles' net: walls along the cells' borders; at its nodes (where three cells meet, F3 close to F1 is not
      // available, so: the nearest point of a second, coarser set) the spines; papulae in the meshes)
      const A = dpCellWarped(p, k).toVar();
      const keep = one(smoothstep(0.2, 0.6, qpx));
      const net = one(smoothstep(0.0, qpx.add(0.16), A.y.sub(A.x))).mul(keep).toVar();
      const S = dpCell4(p.mul(k).mul(1.1).add(7.0)).toVar();
      const r = fract(S.z.mul(5.3)).mul(0.12).mul(vr).add(0.24);
      const spine = step(0.25, fract(S.z.mul(9.1))).mul(pow(dpSat(one(S.x.div(r))), 0.7)).mul(one(smoothstep(0.3, 0.8, qpx.mul(1.1)))).toVar();
      const P = dpCell4(p.mul(k).mul(5.0).add(1.0));
      const pap = sqrt(dpSat(one(P.x.div(0.42)))).mul(one(net)).mul(one(smoothstep(0.2, 0.6, qpx.mul(5.0)))).toVar();
      return Lv(vec2(float(0.5).add(vnoise3(p.mul(1.4)).sub(0.5).mul(0.2)).add(uLvB.y.mul(0.18).mul(net)).add(uLvB.x.mul(0.75).mul(spine)),
        float(0.4).add(uLvB.z.mul(0.3).mul(pap)).add(vnoise3(p.mul(k).mul(8.0)).sub(0.5).mul(0.1))),
      A.z, net, spine, pap, vec3(0.0));
    }
    if (kind === 'urchin') {
      // (longitude and the Mercator latitude; ten bands, the ambulacra a third as wide as the interambulacra)
      const d: N = (normalize as N)(p.add(vec3(0.0, 1e-4, 0.0))).toVar();
      const lon = atan(d.z, d.x).div(6.2832).add(0.5), phi = acos(clamp(d.y, -0.999, 0.999)).toVar();
      const mer = log(tan(clamp(phi, 0.03, 3.11).mul(0.5))).toVar();
      const band = lon.mul(5.0).toVar(), bi = floor(band).toVar(), bf = fract(band).toVar();
      // (bf: 0 to 0.25 ambulacrum, 0.25 to 1 interambulacrum, two columns of plates)
      const amb = step(bf, 0.25).toVar();
      const W = 6.2832 / 5.0;
      const keep = one(smoothstep(0.2, 0.6, px.mul(k).mul(4.0))).toVar();
      const tub = float(0.0).toVar(), are = float(0.0).toVar(), pore = float(0.0).toVar(), sec = float(0.0).toVar(), sut = float(0.0).toVar();
      If(amb.greaterThan(0.5), () => {
        // (arcs of pore pairs near each edge of the ambulacrum, small tubercles down its middle)
        const x = bf.div(0.25).mul(W * 0.25).toVar(), y = mer;
        const rows = y.mul(k).mul(2.2);
        const ry = fract(rows).sub(0.5).toVar();
        const ex = min(x, float(W * 0.25).sub(x)).toVar();
        const ryk = ry.div(k.mul(2.2)).toVar();
        const pp = one(smoothstep(0.012, 0.022, length(vec2(ex.sub(0.035).sub(abs(ry).mul(0.012)), ryk))))
          .add(one(smoothstep(0.012, 0.022, length(vec2(ex.sub(0.065).sub(abs(ry).mul(0.012)), ryk)))));
        pore.assign(min(pp, 1.0).mul(keep));
        const tc = vec2(x.sub(W * 0.125), fract(y.mul(k).mul(1.1)).sub(0.5).div(k.mul(1.1)));
        sec.assign(one(smoothstep(0.012, 0.03, length(tc))).mul(keep));
        sut.assign(one(smoothstep(0.0, px.add(0.006), ex)).mul(keep));
      }).Else(() => {
        // (two columns of plates, a zigzag suture between; each plate a large tubercle in its areole)
        const hw2 = W * 0.375;
        const x = bf.sub(0.25).div(0.75).mul(W * 0.75).toVar(), colf = step(hw2, x).toVar();
        const xl = x.sub(colf.mul(hw2)).sub(hw2 * 0.5).toVar();
        const ys = mer.mul(k).mul(0.95).add(colf.mul(0.5)).toVar();
        const yr = fract(ys).sub(0.5).div(k.mul(0.95)).toVar();
        const rr = length(vec2(xl, yr)).toVar();
        const R = min(hw2, float(1.0).div(k.mul(0.95))).mul(0.5).toVar();
        tub.assign(one(smoothstep(R.mul(0.22), R.mul(0.3), rr)).add(smoothstep(R.mul(0.7), R.mul(0.3), rr).mul(0.6)));
        are.assign(smoothstep(R.mul(0.62), R.mul(0.45), rr).mul(one(smoothstep(R.mul(0.3), R.mul(0.4), rr))));
        const sc = vec2(xl, yr).mul(6.0).div(R).toVar();
        const si = floor(sc);
        const sh = hash31(vec3(si, bi.add(colf.mul(7.0)))).toVar();
        sec.assign(one(smoothstep(0.18, 0.32, length(fract(sc).sub(0.5).sub(vec2(sh, fract(sh.mul(7.1))).sub(0.5).mul(0.3))))).mul(step(0.85, rr.div(R))).mul(keep));
        const zig = abs(x.sub(hw2)).sub(abs(fract(ys).sub(0.5)).mul(0.01));
        sut.assign(max(one(smoothstep(0.0, px.add(0.006), zig)), one(smoothstep(0.0, px.mul(k).add(0.03), float(0.5).sub(abs(fract(ys).sub(0.5)))))).mul(keep));
      });
      const poles = smoothstep(0.25, 0.05, min(phi, float(3.1416).sub(phi))).toVar();
      const ca = tub.mul(one(poles)).toVar();
      return Lv(vec2(float(0.5).add(vnoise3(p.mul(2.0)).sub(0.5).mul(0.08)).add(uLvB.x.mul(0.45).mul(ca)).sub(are.mul(0.2).mul(one(poles))),
        float(0.5).sub(uLvB.y.mul(0.5).mul(pore)).add(sec.mul(0.35)).sub(uLvB.z.mul(0.2).mul(sut)).add(vnoise3(p.mul(k).mul(12.0)).sub(0.5).mul(0.08).mul(keep))),
      bi, ca, pore, sec, vec3(are, sut, amb));
    }
    // (sponge) (pores of two unrelated sizes in warped cells; a few large oscula; spongin fibres between, their
    // surface fuzzy)
    const A = dpCellWarped(p, k).toVar(), B = dpCell4(p.mul(k).mul(2.4).add(9.0)).toVar();
    const ra = fract(A.z.mul(7.7)).mul(0.2).mul(vr).add(0.42).toVar(), rb = fract(B.z.mul(3.3)).mul(0.15).add(0.38).toVar();
    const holeA = smoothstep(ra, ra.mul(0.45), A.x).mul(step(0.1, fract(A.z.mul(4.1))));
    const holeB = smoothstep(rb, rb.mul(0.4), B.x).mul(one(smoothstep(0.2, 0.6, qpx.mul(2.4)))).toVar();
    const O = dpCell4(p.mul(k).mul(0.22).add(3.0)).toVar();
    const osc = step(fract(O.z.mul(5.9)), uLvB.y.mul(0.35)).mul(smoothstep(0.3, 0.12, O.x)).toVar();
    const fib = mix(0.5, vnoise3(p.mul(k).mul(9.0)), one(smoothstep(0.2, 0.6, qpx.mul(9.0)))).toVar();
    const hole = max(max(holeA, holeB.mul(0.8)).mul(uLvB.x), osc).toVar();
    return Lv(vec2(float(0.55).add(dpLumps(p.mul(0.8), px).sub(0.5).mul(0.35)).sub(hole.mul(0.6)), float(0.5).add(uLvB.z.mul(0.35).mul(fib.sub(0.5))).sub(holeB.mul(0.3))),
      A.z, hole, osc, fib, vec3(0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used;
  // px is read only by the octopus's speckle, which fades with the footprint)
  const colourOf = (c: N, p: N, px: N, crevice: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    // (how much the crevice lightens the colour, by kind: lo + hi * crevice)
    let lo = 0.85, hi = 0.25;
    if (kind === 'wrinkle') {
      // (grey, in broad soft patches; the channels darker, the fine creases only a little; dried mud caked in the
      // channels and dusting the folds' hollows, pale and matt; the islands' tops a little rubbed, paler and smoother; a
      // rhino's tubercles no darker round their feet; the bristles near black)
      const tone = float(1.0).add(vr.mul(0.14).mul(vnoise3(p.mul(3.1).add(2.0)).sub(0.5))).add(vnoise3(p.mul(1.1)).sub(0.5).mul(0.12));
      col.assign(uLvK0.mul(tone).mul(ce.y.mul(0.16).add(0.88)));
      col.assign(mix(col, uLvK1, ca.mul(0.7).add(cb.mul(0.25))));
      const mud = uLvB.z.mul(smoothstep(0.35, 0.75, max(ca, cb.mul(0.5)).mul(0.8).add(one(ce.x).mul(0.5)).add(vnoise3(p.mul(2.3).add(4.0)).sub(0.5).mul(0.6)))).toVar();
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(k).mul(3.0)).mul(0.25).add(0.85)), mud));
      col.assign(mix(col, uLvK0.mul(1.1), ce.z.mul(0.25)));
      col.assign(mix(col, uLvK1.mul(0.35), cc.mul(0.9)));
      rough.assign(mix(uLvC.x.sub(ce.y.mul(0.1)), 0.95, mud));
    } else if (kind === 'denticle') {
      // (countershading: the back's colour above, the belly's below, the line between soft and wandering; the crowns a
      // shade paler on their ridges, the gaps between darker; healed scars as pale streaks)
      const belly = smoothstep(0.05, -0.2, p.y.add(vnoise3(p.mul(2.0)).sub(0.5).mul(0.12))).mul(uLvB.z);
      col.assign(mix(uLvK0, uLvK1, belly).mul(vnoise3(p.mul(0.9)).mul(0.12).add(0.92)));
      col.mulAssign(ca.mul(0.2).add(0.8).add(cc.mul(0.12).mul(ca)));
      const q = lvTurn(lvPlane(p)).toVar();
      const sc = vnoise3(vec3(q.x.mul(0.6), q.y.mul(7.0), 3.0)).add(vnoise3(p.mul(3.0)).mul(0.5));
      const scar = uLvB.y.mul(smoothstep(0.86, 0.95, sc)).mul(smoothstep(0.4, 0.6, vnoise3(p.mul(0.7).add(9.0))));
      col.assign(mix(col, uLvK2, scar.mul(0.8)));
      rough.assign(uLvC.x.add(one(ca).mul(0.15)));
    } else if (kind === 'octopus') {
      // (Messenger 2001: the skin's ground is pale (leucophores and iridophores beneath); over it lie thousands of
      // chromatophores, tiny elastic sacs of yellow, red and brown-black pigment, each opened or shut by its own muscles.
      // Shut, a sac is a speck; opened, a disc; where a patch of them opens together the skin darkens there in a mottle.
      // So: a pale ground; a dense speckle of the three pigments at two sizes, each sac's size set by how open its patch
      // is; mottled patches where they open together; the papillae's tips stretched a little paler; wet over all)
      const open = uLvB.y.mul(smoothstep(0.2, 0.85, vnoise3(p.mul(1.3).add(3.0)).mul(0.65).add(vnoise3(p.mul(4.0).add(9.0)).mul(0.35)))).toVar();
      const keep = one(smoothstep(0.2, 0.6, px.mul(k).mul(5.0))).toVar();
      const ch = dpCell4(p.mul(k).mul(2.6).add(2.0)).toVar();
      const s1 = open.mul(0.36).mul(fract(ch.z.mul(7.1)).add(0.4)).add(0.08).toVar();
      const dot1 = smoothstep(s1, s1.mul(0.45), ch.x);
      const ch2 = dpCell4(p.mul(k).mul(5.0).add(5.0)).toVar();
      const s2 = open.mul(0.3).add(0.08).toVar();
      const dot2 = smoothstep(s2, s2.mul(0.4), ch2.x).mul(step(0.3, fract(ch2.z.mul(3.7))));
      // (which pigment: brown-black most, then red; the yellow sacs lie deeper and only warm the ground)
      const pig1 = select(fract(ch.z.mul(13.7)).lessThan(0.6), uLvK0.mul(0.3), uLvK1.mul(0.8));
      const pig2 = select(fract(ch2.z.mul(5.9)).lessThan(0.5), uLvK0.mul(0.4), uLvK1.mul(1.2));
      const mot = smoothstep(0.3, 0.8, open.add(vnoise3(p.mul(7.0)).mul(0.25)));
      col.assign(mix(uLvK2.mul(vnoise3(p.mul(5.0)).mul(0.12).add(0.9)), uLvK0, mot.mul(0.85)));
      const avg = open.mul(0.35).add(0.25).toVar();
      col.assign(mix(col, pig2, keep.mul(dot2).add(one(keep).mul(avg).mul(0.5)).mul(0.85)));
      col.assign(mix(col, pig1, keep.mul(dot1).add(one(keep).mul(avg)).mul(0.9)));
      const sp = dpCellWarped(p, k.mul(0.35)).toVar();
      const spot = uLvB.z.mul(smoothstep(0.32, 0.18, sp.x)).mul(step(0.6, fract(sp.z.mul(3.3))));
      col.assign(mix(col, uLvK2, spot.mul(0.85)));
      col.assign(mix(col, uLvK2.mul(0.85).add(uLvK0.mul(0.15)), smoothstep(0.5, 1.0, ca).mul(0.25)));
      lo = 0.82; hi = 0.28;
      rough.assign(uLvC.x.add(cc.mul(0.1)));
    } else if (kind === 'starfish') {
      // (the body colour; the spines' tips pale; the meshes between the net darker, the papulae a little translucent)
      const tone = float(1.0).add(vr.mul(0.15).mul(fract(cid.mul(9.7)).sub(0.5)));
      col.assign(mix(uLvK2, uLvK0.mul(tone), max(ca, cc.mul(0.5)).mul(0.65).add(0.35)));
      col.assign(mix(col, uLvK1, smoothstep(0.35, 0.85, cb)));
      lo = 0.8; hi = 0.3;
      rough.assign(uLvC.x.sub(cc.mul(0.15)));
    } else if (kind === 'urchin') {
      // (the test's colour, paler on the tubercles' balls and the bosses, the areoles smooth and a little darker; pores
      // dark; each band a shade apart; the ambulacra greener or bluer as in many species)
      col.assign(uLvK0.mul(fract(cid.mul(0.37).add(0.2)).sub(0.5).mul(0.08).add(1.0)).mul(vnoise3(p.mul(4.0)).mul(0.1).add(0.94)));
      col.assign(mix(col, uLvK2.mul(1.1), ce.z.mul(0.4)));
      col.assign(mix(col, uLvK1, dpSat(ca.mul(0.9).add(cc.mul(0.5)))));
      col.mulAssign(one(ce.x.mul(0.15)));
      col.assign(mix(col, uLvK2.mul(0.35), cb.mul(0.85)));
      lo = 0.82;
      rough.assign(uLvC.x.sub(ce.x.mul(0.3)).sub(smoothstep(0.5, 1.0, ca).mul(0.2)));
    } else {
      // (the fibres tan, sun-bleached paler on top, darker down the pores, which hold shadow and a little silt)
      col.assign(uLvK0.mul(cc.mul(0.3).add(0.85)).mul(float(1.0).add(vr.mul(0.12).mul(fract(cid.mul(7.3)).sub(0.5)))));
      col.assign(mix(col, uLvK2, smoothstep(0.55, 0.8, c.get('h').x.add(cc.mul(0.2))).mul(0.3)));
      col.assign(mix(col, uLvK1, ca.mul(0.85)));
      lo = 0.7; hi = 0.4;
    }
    const s = solidInit(uLvK0, uLvC.x).toVar();
    // (V1 left the roughness unclamped here, unlike the other families: kept so)
    return Solid(col.mul(crevice.mul(hi).add(lo)), rough, s.get('metal'), s.get('height'), s.get('grad'), s.get('dir'), s.get('aniso'));
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice]: N[]) => colourOf(c, p, px, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
