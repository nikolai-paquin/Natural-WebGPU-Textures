// The dry store, in TSL: the same functions as PANTRY_HEIGHT and PANTRY_COLOUR in ../glsl/pantry.ts, checked against
// them by the parity harness (packages/core/test/parity/pantry.parity.ts). V1's define (PN_CRYSTALS … PN_PODS) is the
// `kind` argument here: only the chosen kind's code is built. Worked out in the object's own coordinates, in the plane
// q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// How piles are drawn: things lie in layers, each a grid of cells with one thing a cell, centred on a jittered point,
// turned its own way, its outline an ellipse (or a rounded square, or a teardrop); a later layer lies higher, turned
// and shifted, as things settle into a heap; the proudest thing at a point wins, and the gaps between are deep, so the
// depth layer shadows them. The searches over cells and layers are kept as loops, as V1 has them, not written out:
// each places its things by a hash, and written out, the GPU's compiler folds the per-layer constants differently
// from V1's loop, which moves the features (as the foliage, grove and insect rows found).
// The kinds and where their looks come from:
//  - Sugar crystals: sucrose grows as monoclinic prisms, near-cubic in granulated sugar; each grain's flat faces mirror
//    a light at its own angle, so a heap glints grain by grain; clear, so light scatters through it and its bevels
//    look grey-blue (Hartel et al., "Confectionery Science and Technology", 2018, ch. on sugar crystallisation).
//  - Sea salt: flakes and hopper crystals, square pyramids hollowed in steps, grown at the brine's surface faster at
//    their edges than their middles (Desarnaud et al., "Hopper growth of salt crystals", J. Phys. Chem. Lett. 2018);
//    the steps' risers catching light.
//  - Powders: a heap in soft swells; small clumps where it caked; the scoop's mark, a smooth compressed hollow with a
//    raised rim and drag lines; ground coffee coarse, each particle its own roast; cocoa and matcha fine and velvety.
//  - Coffee beans: roasted seeds of Coffea, ellipsoids with one flat side cut by an S-shaped crease, a thread of pale
//    silverskin caught in it; darker and oilier the longer the roast (Illy & Viani, "Espresso Coffee", 2nd ed. 2005,
//    ch. on roasting).
//  - Rice and sesame: rice grains long ellipsoids, translucent, with a chalky core and the germ's notch at one end;
//    sesame seeds flat teardrops with a raised rim (Juliano, "Rice: Chemistry and Technology", 3rd ed. 2003).
//  - Peppercorns: dried drupes of Piper nigrum whose skin shrank onto the seed in a net of wrinkles (Ravindran,
//    "Black Pepper", 2000, ch. on processing); a few of another colour among them.
//  - Tea leaves: rolled and dried leaves, twisted into wiry strands with spiral grooves; a share of golden tips (the
//    downy buds) among the dark leaves.
//  - Penne: tubes of durum pasta cut on the slant, ridged along their length (rigate), the bore dark at each end.
//  - Cinnamon quills: the inner bark of Cinnamomum, its outer bark scraped off, rolled into quills as it dries (Ravindran,
//    Nirmal Babu & Shylaja, "Cinnamon and Cassia", 2004): a bundle of quills seen end on, each cut end a double
//    scroll, the thin bark rolled in from both edges turn within turn, the gaps between dark; pale tan to cinnamon,
//    dusty and matte.
//  - Vanilla pods: cured fruits of Vanilla planifolia, flattened, wrinkled lengthwise and crinkled across, oily, with
//    a frost of vanillin crystals (givre) where they have sweated (Havkin-Frenkel & Belanger, "Handbook of Vanilla
//    Science and Technology", 2011).
// How V1's globals map here: lvGn and lvGlint (set by the crystals', flakes' and pods' colour) are members of the
// returned PnLook; the entry hands them to the harness as the look's gn and glint, and GROUND's lvFlash is the flash.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, exp, abs, atan, sin, cos, sqrt, dot, normalize, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4 } from './depth';
import { Lv, lsq, lvRot, lvPlane, lvCell2, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { PantryKind } from '../pantry/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
// (1 - smoothstep(a, b, x): a detail faded out as it grows finer than the pixel)
const fade = (a: N, b: N, x: N): N => float(1.0).sub(smoothstep(a, b, x));

/** What pnLay and pnHeap give: s the thing found (V1's return value), lo its local coordinates (V1's out lo). */
export const PnLay = struct({ s: 'vec4', lo: 'vec2' }, 'PnLay') as N;
/** What pnRods gives: r (across, t along, id, layer) and h its height (V1's out hgt). */
export const PnRods = struct({ r: 'vec4', h: 'float' }, 'PnRods') as N;
/** What the colour gives: the Solid's colour and roughness, and V1's lvGn and lvGlint. */
export const PnLook = struct({ color: 'vec3', rough: 'float', gn: 'vec3', glint: 'float' }, 'PnLook') as N;

// (cell k of the nine round a point: its offset, k % 3 - 1 and k / 3 - 1, from the loop's index)
const nine = (i: N): N => {
  const fk = float(i), ky = floor(fk.div(3.0).add(0.01));
  return vec2(fk.sub(ky.mul(3.0)).sub(1.0), ky.sub(1.0));
};
const LOOP = (n: number) => ({ start: int(0), end: int(n), type: 'int', condition: '<' });

// One layer of things in cells of q: each its own size (vr), turned its own way, half length R el and half width
// R / el; box rounds its outline to a square, taper narrows it toward +x. Returns its dome (0 off), id, d (0 middle to
// 1 outline) and size; its local coordinates (-1..1) in lo.
export const pnLay = Fn(([q, seed, R, el, box, taper, vr]: N[]) => {
  const b = floor(q).toVar(), f = q.sub(b).toVar();
  const best = vec4(0.0).toVar(), lo = vec2(0.0).toVar();
  (Loop as N)(LOOP(9), ({ i }: N) => {
    const g = nine(i).toVar();
    const h0 = hash31(vec3(b.add(g), seed)).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)), h3 = fract(h0.mul(93.7));
    const o = f.sub(g.add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.6)));
    const sz = float(1.0).add(vr.mul(h3.sub(0.5)).mul(0.6)).toVar(), s = R.mul(sz).toVar();
    const l0 = lvRot(o, fract(h0.mul(3.7)).mul(6.2832)).div(vec2(s.mul(el), s.div(el))).toVar();
    const l = vec2(l0.x, l0.y.div(mix(1.0, float(1.0).sub(l0.x.mul(0.5).add(0.5).mul(0.55)), taper))).toVar();
    const d = mix(dot(l, l), sqrt(lsq(l.x.mul(l.x)).add(lsq(l.y.mul(l.y)))), box).toVar();
    If(d.lessThan(1.0), () => {
      const ht = float(0.8).add(h1.mul(0.25)).mul(sz).mul(mix(sqrt(float(1.0).sub(d)), float(1.0).sub(d.mul(0.3)), box)).toVar();
      If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, h0, d, sz)); lo.assign(l); });
    });
  });
  return PnLay(best, lo);
}).setLayout({ name: 'pnLay', type: 'PnLay', inputs: [V2('q'), F('seed'), F('R'), F('el'), F('box'), F('taper'), F('vr')] }) as N;

// One layer of strands in cells of q: each its length len and half width wid (cells), turned any way, bent by bend,
// tapering at its ends; its ends cut on the slant by skew. Returns (its dome, t along 0..1, v across -1..1, id).
export const pnStrand = Fn(([q, len, wid, bend, skew, seed]: N[]) => {
  const b = floor(q).toVar(), f = q.sub(b).toVar();
  const best = vec4(0.0).toVar();
  const reach = lsq(len.mul(0.5).add(wid.mul(2.0)).add(0.3)).toVar();
  (Loop as N)(LOOP(9), ({ i }: N) => {
    const g = nine(i).toVar();
    const h0 = hash31(vec3(b.add(g), seed)).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)).toVar();
    const o = f.sub(g.add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.5))).toVar();
    If(dot(o, o).lessThanEqual(reach), () => {
      const a = fract(h0.mul(93.7)).mul(6.2832).toVar();
      const dd = vec2(cos(a), sin(a)).toVar(), nn = vec2(dd.y.negate(), dd.x);
      const L = len.mul(h1.mul(0.35).add(0.75)).toVar(), x = dot(o, dd).div(L).toVar();
      const W = wid.mul(h2.mul(0.4).add(0.8)).toVar();
      const v = dot(o, nn).sub(bend.mul(fract(h0.mul(5.3)).sub(0.5)).mul(L).mul(x.mul(x).sub(0.08))).div(W).toVar();
      const t = x.add(0.5).add(skew.mul(v).mul(W).div(L)).toVar();
      If(t.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)).and(abs(v).lessThan(1.0)), () => {
        const ht = float(0.75).add(h2.mul(0.3)).add(sqrt(float(1.0).sub(v.mul(v))).mul(0.3)).toVar();
        If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, t, v, h0)); });
      });
    });
  });
  return best;
}).setLayout({ name: 'pnStrand', type: 'vec4', inputs: [V2('q'), F('len'), F('wid'), F('bend'), F('skew'), F('seed')] }) as N;

// Rods lying side by side along x in two layers, the upper sparse and turned a little: across (-1..1), t along, id,
// layer; their profile pow(1 - x^2, ex), tapered toward their ends when taper is 1; seg their length.
export const pnRods = Fn(([q, seg, ex, taper]: N[]) => {
  const best = vec4(0.0, 0.0, 0.0, -1.0).toVar(), hgt = float(0.0).toVar();
  (Loop as N)(LOOP(2), ({ i }: N) => {
    const fl = float(i).toVar();
    const ql = lvRot(q, fl.mul(0.06)).add(vec2(1.3, 0.5).mul(fl)).toVar();
    const rv = ql.y.add(vnoise3(vec3(ql.x.mul(0.15), fl, 1.0)).mul(0.3)).toVar(), row = floor(rv).toVar(), fr = rv.sub(row).sub(0.5).toVar();
    const hr = hash31(vec3(row, 5.0, fl)).toVar();
    const sx = ql.x.div(seg.mul(hr.mul(0.4).add(0.8))).add(hr.mul(7.0)).toVar(), t = fract(sx).toVar(), hs = hash31(vec3(row, floor(sx), fl.add(2.0))).toVar();
    If(fl.lessThanEqual(0.5).or(hs.lessThanEqual(0.45)), () => {
      const w = hr.mul(0.08).add(0.42).mul(mix(1.0, pow(dpSat(sin(t.mul(3.1416))), 0.45), taper)).toVar();
      const x = fr.div(max(w, 1e-3)).toVar();
      const gap = select(taper.greaterThan(0.5), 1.0, smoothstep(0.0, 0.02, t).mul(smoothstep(1.0, 0.98, t))).toVar();
      If(abs(x).lessThan(1.0).and(gap.greaterThan(0.0)), () => {
        const h = float(0.2).add(fl.mul(0.55)).add(pow(float(1.0).sub(x.mul(x)), ex).mul(0.45).mul(hs.mul(0.3).add(0.85))).mul(gap).toVar();
        If(h.greaterThan(hgt), () => { hgt.assign(h); best.assign(vec4(x, t, hs, fl)); });
      });
    });
  });
  return PnRods(best, hgt);
}).setLayout({ name: 'pnRods', type: 'PnRods', inputs: [V2('q'), F('seg'), F('ex'), F('taper')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → PnLook and
 * lvColourOf (c, p, px, crevice, n, v) → PnLook. */
export function pantryFns(kind: PantryKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2 } = u;
  const { lvTurn } = livingFns(u.uLvD);

  // Things heaped in three layers, each lying lift higher, turned and shifted; the proudest wins. Returns (its height
  // over the floor, id, d, layer), its local coordinates in lo.
  const pnHeap = Fn(([q, R, el, box, taper, lift]: N[]) => {
    const best = vec4(0.0, 0.0, 1.0, -1.0).toVar(), lo = vec2(0.0).toVar();
    (Loop as N)(LOOP(3), ({ i }: N) => {
      const fl = float(i).toVar();
      const r = pnLay(lvRot(q, fl.mul(0.9)).add(vec2(0.37, 0.61).mul(fl)), fl.mul(3.1).add(1.7), R, el, box, taper, uLvA.y).toVar();
      const s = r.get('s').toVar();
      const h = select(s.x.greaterThan(0.0), fl.mul(lift).add(s.x), 0.0).toVar();
      If(h.greaterThan(best.x), () => { best.assign(vec4(h, s.y, s.z, fl)); lo.assign(r.get('lo')); });
    });
    return PnLay(best, lo);
  }).setLayout({ name: 'pnHeap', type: 'PnLay', inputs: [V2('q'), F('R'), F('el'), F('box'), F('taper'), F('lift')] }) as N;

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvPlane(p).toVar(), q = lvTurn(pl).mul(k).toVar();
    const mound = dpLumps(p.mul(k).mul(0.12), px.mul(k).mul(0.12)).sub(0.5).toVar();
    // (a heap's thing and its local coordinates)
    const heap = (R: number, el: N, box: number, taper: N, lift: number) => {
      const H = pnHeap(q, R, el, box, taper, lift).toVar();
      return { s: H.get('s').toVar(), l: H.get('lo').toVar() };
    };
    if (kind === 'crystals') {
      // (near-cubic grains, each a flat face tilted its own way and bevelled at its edges)
      const { s, l } = heap(0.4, 1.1, 1.0, 0.0, 0.22);
      const tv = vec2(fract(s.y.mul(17.1)), fract(s.y.mul(29.3))).sub(0.5).toVar();
      const on = step(0.0, s.w).toVar();
      const bev = smoothstep(0.55, 1.0, s.z).toVar();
      const top = s.w.mul(0.22).add(0.8).add(dot(l, tv).mul(0.35)).sub(bev.mul(0.25));
      return Lv(vec2(float(0.1).add(mix(0.0, top, on).mul(0.28)).add(uLvB.x.mul(0.5).mul(mound)), float(0.5).add(on.mul(0.1).mul(vnoise3(p.mul(k).mul(8.0)).sub(0.5)))),
        s.y, on, bev, 0.0, vec3(tv, s.w));
    }
    if (kind === 'flakes') {
      // (hopper crystals, square and stepped down toward the middle, and thin broken flakes)
      const { s, l } = heap(0.46, 1.0, 1.0, 0.0, 0.14);
      const on = step(0.0, s.w).toVar();
      const hop = step(fract(s.y.mul(3.3)), uLvB.x).toVar();
      const cheb = max(abs(l.x), abs(l.y)), ns = float(4.0).add(floor(fract(s.y.mul(7.1)).mul(3.0))).toVar();
      const ts = cheb.mul(ns).toVar(), tw = float(0.12).add(qpx.mul(ns).mul(3.0));
      const riser = smoothstep(float(1.0).sub(tw), 1.0, fract(ts)).toVar();
      const terr = floor(ts).add(riser).div(ns).toVar();
      const tv = vec2(fract(s.y.mul(17.1)), fract(s.y.mul(29.3))).sub(0.5).toVar();
      const hopH = terr.mul(0.65).add(0.3);
      const flakeH = float(0.55).add(dot(l, tv).mul(0.4)).add(vnoise3(vec3(l.mul(3.0), s.y.mul(20.0))).mul(0.05));
      const top = s.w.mul(0.14).add(mix(flakeH, hopH, hop));
      return Lv(vec2(float(0.1).add(on.mul(0.4).mul(top)).add(mound.mul(0.5)), float(0.5).add(on.mul(0.08).mul(vnoise3(p.mul(k).mul(9.0)).sub(0.5)))),
        s.y, on, hop.mul(riser).mul(fade(0.2, 0.5, qpx.mul(ns).mul(3.0))), 0.0, vec3(tv, terr));
    }
    if (kind === 'powder') {
      // (soft swells; clumps; the scoop's hollow, smooth, rimmed and dragged; particles as coarse as grain asks)
      const sw = dpLumps(p.mul(k).mul(0.35), px.mul(k).mul(0.35)).toVar();
      const C = dpCell4(p.mul(k).mul(2.2).add(2.0)).toVar();
      const clump = uLvB.y.mul(smoothstep(0.32, 0.04, C.x.add(fract(C.z.mul(13.1)).sub(0.5).mul(0.18)))).mul(step(0.72, C.z))
        .mul(fract(C.z.mul(7.0)).mul(0.6).add(0.4)).mul(fade(0.2, 0.6, qpx.mul(2.2))).toVar();
      const S = lvCell2(pl.mul(k).mul(0.4).add(0.7)).toVar(), Sz = S.get('f').z.toVar();
      const so = lvRot(S.get('o'), fract(Sz.mul(3.7)).mul(6.2832)).div(vec2(0.5, 0.3)).toVar();
      const sd = length(so).toVar(), sc = step(fract(Sz.mul(5.3)), uLvB.z).toVar();
      const scoop = sc.mul(sqrt(dpSat(float(1.0).sub(sd.mul(sd))))).toVar();
      const rim = sc.mul(exp(lsq(sd.sub(1.08).div(0.14)).negate())).toVar();
      const drag = select(sd.lessThan(1.0).and(sc.greaterThan(0.0)), vnoise3(vec3(so.x.mul(2.0), so.y.mul(26.0), Sz.mul(9.0))).sub(0.5).mul(fade(0.2, 0.6, qpx.mul(10.0))), 0.0).toVar();
      // (the particles' cells only where they are coarse enough to show)
      const G = vec4(0.5, 0.5, fract(Sz.mul(31.0)), 0.0).toVar();
      If(uLvB.x.greaterThan(0.3), () => { G.assign(dpCell4(p.mul(k).mul(26.0).add(5.0))); });
      const gr = mix(0.5, smoothstep(0.55, 0.15, G.x), fade(0.2, 0.6, qpx.mul(26.0))).toVar();
      const smooth0 = float(1.0).sub(scoop.mul(0.85)).toVar();
      const fine = select(uLvB.x.greaterThan(0.3), 0.0, mix(0.5, vnoise3(p.mul(k).mul(60.0)), fade(0.25, 0.6, qpx.mul(60.0))).sub(0.5).mul(0.25));
      return Lv(vec2(float(0.55).add(sw.sub(0.5).mul(1.4)).sub(scoop.mul(0.45)).add(rim.mul(0.12)).add(clump.mul(0.22).mul(smooth0)),
        float(0.5).add(smooth0.mul(uLvB.x.mul(0.5).mul(gr.sub(0.5)).add(fine))).add(drag.mul(0.12))),
      G.z, scoop, clump, rim, vec3(gr, sw, smoothstep(0.2, 0.6, qpx.mul(26.0))));
    }
    if (kind === 'beans') {
      // (ellipsoids, a share lying flat side up with the S-shaped crease)
      const { s, l } = heap(0.44, 1.32, 0.0, 0.0, 0.32);
      const on = step(0.0, s.w).toVar(), fl = step(float(1.0).sub(uLvB.x), fract(s.y.mul(5.7))).toVar();
      const prof = mix(sqrt(float(1.0).sub(s.z)), pow(float(1.0).sub(s.z), 0.3).mul(0.85), fl);
      const cy = l.y.sub(sin(l.x.mul(2.6).add(s.y.mul(6.0))).mul(0.22).mul(float(1.0).sub(l.x.mul(l.x)))).toVar();
      const cw = float(0.07).add(qpx.mul(3.0));
      const crease = fl.mul(fade(0.0, cw, abs(cy))).mul(fade(0.6, 0.92, abs(l.x))).toVar();
      const top = s.w.mul(0.32).add(prof.mul(fract(s.y.mul(3.1)).mul(0.2).add(0.85))).sub(crease.mul(0.35));
      return Lv(vec2(float(0.05).add(on.mul(0.6).mul(top)).add(mound.mul(0.3)), float(0.5).add(on.mul(0.06).mul(vnoise3(p.mul(k).mul(7.0)).sub(0.5)))),
        s.y, on, crease, fl, vec3(cy, l.x, s.z));
    }
    if (kind === 'grains') {
      // (long grains or flat teardrops; rice with the germ's notch at one end, sesame with a raised rim)
      const el = sqrt(float(1.0).add(uLvB.x.mul(2.5)));
      const { s, l } = heap(0.36, el, 0.0, uLvB.y, 0.25);
      const on = step(0.0, s.w).toVar(), r = sqrt(s.z).toVar();
      const prof = mix(pow(float(1.0).sub(s.z), 0.5), pow(float(1.0).sub(s.z), 0.22).mul(0.55), uLvB.y);
      const rim = uLvB.y.mul(smoothstep(0.72, 0.88, r)).mul(fade(0.9, 1.0, r)).toVar();
      const notch = uLvB.z.mul(smoothstep(0.42, 0.15, length(l.sub(vec2(-0.82, 0.38)).mul(vec2(1.0, 1.4))))).toVar();
      const top = s.w.mul(0.25).add(prof).add(rim.mul(0.08)).sub(notch.mul(0.22));
      const grain = cos(l.y.mul(9.4)).mul(float(1.0).sub(uLvB.y)).add(uLvB.y.mul(vnoise3(vec3(l.mul(6.0), s.y.mul(30.0))).sub(0.5)));
      return Lv(vec2(float(0.05).add(on.mul(0.55).mul(top)).add(mound.mul(0.3)), float(0.5).add(on.mul(0.1).mul(grain).mul(fade(0.2, 0.6, qpx.mul(12.0))))),
        s.y, on, rim, notch, vec3(l, s.z));
    }
    if (kind === 'peppercorns') {
      // (round corns, each wrinkled in its own net)
      const { s, l } = heap(0.42, 1.05, 0.0, 0.0, 0.35);
      const on = step(0.0, s.w).toVar();
      const W = lvCell2(l.mul(4.2).add(s.y.mul(37.0))).get('f').toVar();
      const rd = float(1.0).sub(smoothstep(0.0, qpx.mul(11.0).add(0.12), W.y.sub(W.x))).toVar();
      const dome = sqrt(float(1.0).sub(s.z)).toVar();
      const wr = uLvB.x.mul(rd.sub(0.4).add(W.x.sub(0.4).mul(0.3))).mul(smoothstep(0.0, 0.5, dome)).mul(fade(0.2, 0.6, qpx.mul(11.0))).toVar();
      const top = s.w.mul(0.35).add(dome.mul(fract(s.y.mul(3.1)).mul(0.2).add(0.9))).add(wr.mul(0.06));
      return Lv(vec2(float(0.05).add(on.mul(0.6).mul(top)).add(mound.mul(0.3)), float(0.5).add(on.mul(0.4).mul(wr))),
        s.y, on, rd, step(float(1.0).sub(uLvB.y), fract(s.y.mul(7.9))), vec3(dome, W.x, 0.0));
    }
    if (kind === 'tea' || kind === 'pasta') {
      // tea: (twisted strands in three layers; spiral grooves along each)
      // pasta: (tubes cut on the slant, in two layers; ridged along; the bore at each end)
      const tea = kind === 'tea';
      const H = float(0.0).toVar(), along = float(0.0).toVar(), across = float(0.0).toVar(), id = float(0.0).toVar(), lay = float(-1.0).toVar();
      const len = tea ? float(1.9) : float(1.2).add(uLvB.y.mul(1.2)).toVar();
      (Loop as N)(LOOP(tea ? 3 : 2), ({ i }: N) => {
        const fl = float(i).toVar();
        const s = (tea
          ? pnStrand(lvRot(q, fl.mul(1.1)).add(vec2(0.37, 0.61).mul(fl)), 1.9, 0.17, 0.6, 0.0, fl.mul(3.1).add(2.3))
          : pnStrand(lvRot(q, fl.mul(1.3)).add(vec2(0.41, 0.73).mul(fl)), len, 0.27, 0.0, 0.45, fl.mul(2.9).add(4.1))).toVar();
        const lift = tea ? float(0.3).add(fl.mul(0.3)).add(s.x.mul(0.45)) : float(0.25).add(fl.mul(0.5)).add(sqrt(float(1.0).sub(s.z.mul(s.z))).mul(0.4));
        const h = select(s.x.greaterThan(0.0), lift, 0.0).toVar();
        If(h.greaterThan(H), () => { H.assign(h); along.assign(s.y); across.assign(s.z); id.assign(s.w); lay.assign(fl); });
      });
      const on = step(0.0, lay).toVar();
      if (tea) {
        const tw = abs(sin(along.mul(9.0).add(across.mul(uLvB.x).mul(1.5)).add(id.mul(5.0)).mul(3.1416))).mul(fade(0.2, 0.6, qpx.mul(6.0))).toVar();
        return Lv(vec2(float(0.05).add(H.mul(0.6).mul(float(1.0).sub(lsq(lsq(along.mul(2.0).sub(1.0))).mul(0.6)))).add(mound.mul(0.25)),
          float(0.5).add(on.mul(0.3).mul(uLvB.x).mul(tw.sub(0.5)))), id, on, along, across, vec3(tw, lay, 0.0));
      }
      const endd = min(along, float(1.0).sub(along)).mul(len);
      const bore = on.mul(fade(0.55, 0.68, abs(across))).mul(float(1.0).sub(smoothstep(0.0, qpx.add(0.12), endd))).toVar();
      const rib = uLvB.x.mul(abs(sin(across.mul(3.1416).mul(4.0)))).mul(fade(0.2, 0.6, qpx.mul(10.0))).toVar();
      return Lv(vec2(float(0.05).add(H.mul(0.6)).sub(bore.mul(0.45)).add(mound.mul(0.2)), float(0.5).sub(rib.mul(0.35).mul(on).mul(float(1.0).sub(bore)))),
        id, on, bore, across, vec3(rib, along, lay));
    }
    if (kind === 'quills') {
      // (a bundle of cinnamon quills seen end on, as they are sold: each quill a thin sheet of bark rolled up as it dried
      // (Ravindran et al. 2004), so its cut end shows the sheet as a scroll. A Ceylon quill is rolled from both edges at
      // once, so its end is a double scroll: two Archimedean spirals, a half turn apart, winding in from the outer wall
      // toward a hollow middle, each turn the bark's thickness, the gaps between the turns dark. The quills are packed
      // side by side, each centred on a jittered point (Worley 1996) and as wide as its cell allows, each its own size,
      // turn and number of turns. The bark's cut ends stand proud and are rounded a little across; the gaps are deep.)
      const Q = lvCell2(q.mul(0.45).add(1.0)).toVar(), qo = Q.get('o').toVar(), hr = Q.get('f').z.toVar();
      const R = fract(hr.mul(5.3)).mul(0.2).add(0.9).mul(0.58).toVar();
      const r = length(qo).toVar(), th = atan(qo.y, qo.x).toVar();
      const Nn = float(0.8).add(fract(hr.mul(7.9)).mul(0.5).mul(uLvB.x.add(0.5))).toVar();
      const a = R.mul(0.62).div(Nn.add(0.5)).toVar();
      const tw = a.mul(0.26).toVar();
      const dw = float(9.0).toVar(), side = float(0.0).toVar();
      // (each spiral: its turn m at this angle, and the distance in r to it, kept only along the N turns it makes;
      // written out, the two spirals placed by no hash)
      for (let j = 0; j < 2; j++) {
        const ph = fract(th.add(fract(hr.mul(3.7)).mul(6.2832)).add(3.1416 * j).div(6.2832)).toVar();
        const uu = R.sub(r).div(a).sub(ph).toVar();
        const m = clamp(floor(uu.add(0.5)), 0.0, Nn.sub(1.0)).toVar();
        const sp = m.add(ph);
        const d = select(sp.greaterThan(Nn), 9.0, abs(uu.sub(m)).mul(a)).toVar();
        If(d.lessThan(dw), () => { dw.assign(d); side.assign(uu.sub(m)); });
      }
      const wall = smoothstep(tw.add(qpx.mul(0.45)), tw.mul(0.4), dw);
      const cut = max(wall, 0.0).mul(step(r, R.add(tw))).toVar();
      const inQ = float(1.0).sub(smoothstep(R, R.add(tw).add(qpx), r)).toVar();
      const hw = sqrt(dpSat(float(1.0).sub(lsq(dw.div(tw.add(1e-4))))));
      const keepF = fade(0.25, 0.7, qpx.mul(12.0));
      const fib = float(0.5).add(keepF.mul(0.5).mul(vnoise3(vec3(q.mul(9.0), hr.mul(9.0))).sub(0.5))).toVar();
      const chk = uLvB.y.mul(smoothstep(0.65, 0.8, vnoise3(vec3(q.mul(3.0), 5.0)))).mul(cut).mul(fade(0.2, 0.6, qpx.mul(20.0))).mul(step(0.5, fract(hr.mul(13.1)))).toVar();
      const rR = r.div(R).toVar();
      return Lv(vec2(float(0.08).sub(inQ.mul(0.05).mul(float(1.0).sub(rR))).add(cut.mul(0.65).mul(hw.mul(0.15).add(0.85)).mul(fract(hr.mul(11.0)).mul(0.2).add(0.9))).add(mound.mul(0.05)),
        float(0.5).add(fib.sub(0.5).mul(0.5).mul(cut)).sub(chk.mul(0.3))),
      hr, inQ, step(0.0, side).mul(cut), chk, vec3(cut, rR, fib));
    }
    // pods: (flattened pods side by side, pointed at their ends; wrinkled along, crinkled across; frost in places)
    const Rr = pnRods(q, 7.0, 0.3, 1.0).toVar(), r = Rr.get('r').toVar(), hg = Rr.get('h').toVar();
    const wr = sin(r.x.mul(3.5).add(vnoise3(vec3(r.y.mul(6.0), r.z.mul(30.0), 1.0)).mul(0.8)).mul(3.1416)).mul(fade(0.2, 0.6, qpx.mul(2.5))).toVar();
    const cr = sin(r.y.mul(7.0).mul(2.5).add(vnoise3(vec3(r.y.mul(12.0), r.x.mul(2.0), r.z.mul(9.0))).mul(1.5)).mul(6.2832)).mul(fade(0.2, 0.6, qpx.mul(3.0))).toVar();
    const Fc = dpCell4(p.mul(k).mul(25.0).add(3.0)).toVar();
    const frost = uLvB.y.mul(smoothstep(0.55, 0.8, vnoise3(p.mul(k).mul(0.8).add(5.0)).add(vnoise3(p.mul(k).mul(3.0)).mul(0.3))))
      .mul(smoothstep(0.28, 0.12, Fc.x)).mul(step(0.5, Fc.z)).mul(fade(0.2, 0.6, qpx.mul(25.0))).mul(step(0.0, r.w)).toVar();
    return Lv(vec2(float(0.05).add(hg.mul(0.8)).add(uLvB.x.mul(0.05).mul(wr)).add(mound.mul(0.15)), float(0.5).add(uLvB.x.mul(0.25).mul(cr)).add(frost.mul(0.35))),
      r.z, step(0.0, r.w), frost, wr, vec3(r.x, r.y, cr));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N): N => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), id = c.get('id').toVar();
    const h1 = fract(id.mul(13.7)).toVar(), h2 = fract(id.mul(7.3)).toVar();
    const fine = (): N => mix(0.5, vnoise3(p.mul(k).mul(30.0)), fade(0.2, 0.6, qpx.mul(30.0))).sub(0.5);
    const floorC = uLvK0.mul(0.25);
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), gn = vec3(n).toVar(), glint = float(0.0).toVar();
    if (kind === 'crystals' || kind === 'flakes') {
      // (clear white grains, each a shade apart; bevels and risers grey-blue or bright; the gaps between dark; a glint
      // from each grain's face)
      col.assign(uLvK0.mul(h2.mul(0.3).mul(vr.add(0.5)).add(0.82)));
      if (kind === 'crystals') col.assign(mix(col, uLvK1, cb.mul(0.6)));
      else {
        col.assign(mix(col, uLvK0.mul(1.15), cb.mul(0.7)));
        col.assign(mix(col, uLvK1, float(1.0).sub(ce.z).mul(0.3).mul(step(0.5, fract(id.mul(3.3))))));
      }
      col.assign(mix(floorC, col, ca));
      gn.assign(normalize(n.add(vec3(ce.xy.mul(1.3), 0.0))));
      glint.assign(uLvC.z.mul(ca).mul(step(0.25, h1)).mul(float(1.0).sub(cb.mul(0.6))));
    } else if (kind === 'powder') {
      // (the powder's own tone in soft patches; coarse particles each their own roast; clumps and the scoop's floor
      // darker and smoother where pressed)
      const pt = ce.y.sub(0.5);
      col.assign(uLvK0.mul(float(1.0).add(pt.mul(0.15).mul(vr)).add(fine().mul(0.06))));
      const gv = float(1.0).sub(ce.z).mul(uLvB.x);
      col.assign(mix(col, select(h2.lessThan(0.5), uLvK1, uLvK2), gv.mul(smoothstep(0.4, 0.8, ce.x)).mul(fract(id.mul(5.1)).mul(0.6).add(0.4))));
      col.assign(mix(col, uLvK1, ca.mul(0.35).add(cb.mul(0.25))));
      col.mulAssign(float(1.0).sub(crevice.mul(0.3)));
      rough.assign(mix(uLvC.x, uLvC.x.sub(0.25), ca));
    } else if (kind === 'beans') {
      // (each bean its own roast; the crease dark with a thread of pale silverskin; oily)
      col.assign(uLvK0.mul(h2.mul(0.5).mul(vr.add(0.4)).add(0.75)).mul(fine().mul(0.1).add(1.0)));
      const chaff = cc.mul(float(1.0).sub(smoothstep(0.0, qpx.mul(3.0).add(0.035), abs(ce.x)))).mul(fade(0.4, 0.8, abs(ce.y))).toVar();
      col.assign(mix(col, uLvK1, cb.mul(0.8)));
      col.assign(mix(col, uLvK2, chaff.mul(0.85)));
      col.assign(mix(floorC, col, ca));
      const oil = uLvB.y.mul(smoothstep(0.4, 0.7, vnoise3(p.mul(k).mul(2.0).add(id.mul(20.0))).add(0.2)));
      rough.assign(mix(uLvC.x, 0.18, oil).add(chaff.mul(0.3)));
    } else if (kind === 'grains') {
      // (rice: translucent, a chalky core, the notch a shade off; sesame: cream, its rim darker, a few dark seeds)
      const r = sqrt(ce.z);
      col.assign(uLvK0.mul(float(0.9).add(h2.mul(0.2).mul(vr.add(0.4))).add(fine().mul(0.05))));
      col.assign(mix(col, uLvK1, float(1.0).sub(uLvB.y).mul(0.5).mul(smoothstep(0.75, 0.2, r)).add(cb.mul(0.6))));
      col.assign(mix(col, uLvK2, cc.mul(0.7)));
      col.assign(mix(col, uLvK2.mul(0.5), step(float(1.0).sub(vr.mul(0.08)), h1).mul(uLvB.y)));
      col.assign(mix(floorC, col, ca));
    } else if (kind === 'peppercorns') {
      // (near-black corns, the ridges of their wrinkles greyer; a share of another colour)
      const base = mix(uLvK0, uLvK2, cc).mul(h2.mul(0.4).mul(vr.add(0.3)).add(0.8)).toVar();
      col.assign(mix(base, base.mul(0.6).add(uLvK1.mul(0.5)), cb.mul(0.6)).mul(fine().mul(0.15).add(1.0)));
      col.assign(mix(floorC, col, ca));
    } else if (kind === 'tea') {
      // (dark leaves, each a shade apart, the twist's ridges catching light; golden tips)
      const tip = step(float(1.0).sub(uLvB.y), h1).toVar();
      col.assign(mix(uLvK0.mul(h2.mul(0.6).mul(vr.add(0.3)).add(0.7)), uLvK1.mul(h2.mul(0.3).add(0.8)), tip));
      col.assign(mix(col, uLvK2, float(1.0).sub(tip).mul(0.25).mul(step(0.6, fract(id.mul(4.1))))));
      col.mulAssign(ce.x.mul(0.35).add(0.8));
      col.assign(mix(floorC, col, ca));
      rough.assign(mix(uLvC.x, 0.7, tip));
    } else if (kind === 'pasta') {
      // (pale gold, the ribs' crests lighter; the bore dark; flecks)
      col.assign(uLvK0.mul(float(0.9).add(h2.mul(0.15).mul(vr.add(0.4))).add(fine().mul(0.06))).mul(ce.x.mul(0.12).add(1.0)));
      col.assign(mix(col, uLvK1, cb.mul(0.8)));
      col.assign(mix(floorC, col, ca));
    } else if (kind === 'quills') {
      // (the bark's cut ends pale tan to cinnamon, each quill a shade apart and paler toward its middle where the inner
      // bark is, a darker line along each turn's outer face (the skin of the bark); the gaps between turns and between
      // quills dark red-brown; a few checks dark; dusty and matte)
      const tq = hash31(vec3(id, 1.0, 1.0));
      const cutC = mix(uLvK0.mul(1.05), uLvK2, float(0.2).add(tq.mul(0.45).mul(vr.add(0.5))).add(float(1.0).sub(ce.y).mul(0.25)).add(vnoise3(p.mul(k).mul(1.5).add(3.0)).sub(0.5).mul(0.2))).toVar();
      cutC.mulAssign(ce.z.mul(0.3).add(0.85));
      cutC.assign(mix(cutC, uLvK0.mul(0.7), cb.mul(0.45)));
      const gap = uLvK1.mul(mix(0.4, 0.22, ca.mul(smoothstep(0.9, 0.3, ce.y))));
      col.assign(mix(gap, cutC, ce.x));
      col.assign(mix(col, uLvK1, cc.mul(0.7)));
    } else {
      // pods: (dark brown, red-brown in places, the wrinkles' crests catching an oily light; frost white and glinting)
      col.assign(mix(uLvK0, uLvK1, smoothstep(0.4, 0.8, vnoise3(p.mul(k).mul(1.2).add(id.mul(9.0)))).mul(0.5)).mul(h2.mul(0.3).mul(vr).add(0.85)).mul(cc.mul(0.2).add(0.85)));
      col.mulAssign(sqrt(dpSat(float(1.0).sub(ce.x.mul(ce.x)))).mul(0.45).add(0.55));
      col.assign(mix(col, uLvK2, cb));
      col.assign(mix(floorC, col, ca));
      rough.assign(mix(uLvC.x, 0.6, cb));
      const fz = fract(id.mul(31.0).add(floor(p.x.mul(k).mul(25.0)).mul(0.13))).toVar();
      gn.assign(normalize(n.add(fract(fz.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(1.2))));
      glint.assign(uLvC.z.mul(cb));
    }
    return PnLook(col.mul(float(1.0).sub(crevice.mul(0.3))), rough, gn, glint);
  };
  const lvColour = Fn(([p, px, crevice, n]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n))
    .setLayout({ name: 'lvColour', type: 'PnLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n]: N[]) => colourOf(c, p, px, crevice, n))
    .setLayout({ name: 'lvColourOf', type: 'PnLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
