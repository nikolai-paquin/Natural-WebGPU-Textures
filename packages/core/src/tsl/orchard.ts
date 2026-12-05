// Fruit skins, in TSL: the same functions as ORCHARD_HEIGHT and ORCHARD_COLOUR in ../glsl/orchard.ts, checked against
// them by the parity harness (packages/core/test/parity/orchard.parity.ts). V1's define (LV_ACHENE … LV_HUSK) is the
// `kind` argument here: only the chosen kind's code is built. Worked out in the object's own coordinates (the studio's
// fruit: a ball of radius about 1, its stalk up +y), or for the banana in the mesh's UVs (p = (u, v, 0), v along the
// peel).
//
// Where the looks come from (each kind's make in full in ../glsl/orchard.ts):
//  - Strawberry: achenes in pits over the receptacle (Hancock, "Strawberries", 1999), laid on two families of
//    parastichies (Vogel, "A better way to construct the sunflower head", Math. Biosci. 1979; Jean, "Phyllotaxis",
//    1994).
//  - Watermelon rind: ragged dark stripes along the meridians, a ground spot, a faint netting.
//  - Pineapple: fruitlets on spirals of 8 and 13 (Jean 1994), each a boss with its bract and the flower's scar.
//  - Fuzz (kiwi, peach): trichomes lying in tufts; the sheen is three's (Estevez & Kulla, "Production Friendly
//    Microfacet Sheen BRDF", 2017); a blush and the suture.
//  - Banana peel: faces meeting at ridges (Simmonds, "Bananas", 1966), fibres along, sugar spots and bruises.
//  - Pomegranate: faceted over the septa (Holland, Hatib & Bar-Ya'akov, "Pomegranate: botany, horticulture,
//    breeding", Hort. Rev. 2009), lenticels, sunburn, the crown of the calyx.
//  - Grape: a wax bloom paler at a slant, rubbed off in patches; corky specks.
//  - Pebbled rind: oil glands between swellings (Schneider, "The structure of citrus fruits", in Reuther, "The Citrus
//    Industry", 1968), or an avocado's warts.
//  - Coconut husk: coir fibres along the meridians, the three eyes at the base.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, abs, sin, cos, sqrt, atan, asin, exp, pow, dot, mod, normalize } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpCellWarped } from './depth';
import { solidInit, lvNew, lvRot, lsq } from './living';
import type { LvUniforms } from './tanned';
import type { OrchardKind } from '../orchard/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. */
export function orchardFns(kind: OrchardKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2 } = u;

  const lvAt = Fn(([p, px]: N[]) => {
    const c = lvNew().toVar();
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const th = atan(p.z, p.x).toVar();
    if (kind === 'achene') {
      // (the achenes on two families of spirals, parastichies, m running one way round and n the other, consecutive
      // Fibonacci numbers as in any phyllotactic packing (Vogel 1979; Jean 1994). X is the angle round, Y the arc down
      // the meridian; A = m (X + Y) / 2 pi and B = n (X - Y) / 2 pi are whole numbers round the fruit, so the lattice
      // closes on itself. Each cell's achene sits a little off its centre; its offset from p is measured on the skin (X
      // shrunk by the radius round), so the dimples stay round toward the poles. Each achene sits in its own dimple;
      // the flesh swells in cushions between them.)
      const m = floor(k.mul(2.33).add(0.5)).toVar(), n = floor(m.mul(1.618).add(0.5)).toVar();
      const Y = asin(clamp(p.y.div(max(length(p), 1e-3)), -1.0, 1.0)).toVar(), cy = max(cos(Y), 0.05).toVar();
      const ab = vec2(m.mul(th.add(Y)), n.mul(th.sub(Y))).div(6.2832).toVar();
      const cid: N = floor(ab).toVar();
      const cw = cid.sub(vec2(m, n).mul(floor(cid.x.div(m)))).toVar();
      const id = hash31(vec3(cw, 5.0)).toVar();
      const cc: N = cid.add(0.5).add(vec2(id, hash31(vec3(cw, 9.0))).sub(0.5).mul(vr.mul(0.3))).toVar();
      const sd = vec2(cc.x.div(m).add(cc.y.div(n)), cc.x.div(m).sub(cc.y.div(n))).mul(3.14159).toVar();
      const d = vec2(th.sub(sd.x).mul(cy), Y.sub(sd.y)).toVar();
      // (the nearest neighbour lies pi sqrt2 / n away: the dimple fills most of the way to it)
      const R = float(3.14159 * 1.4142).div(n).mul(0.42).mul(fract(id.mul(7.7)).mul(0.2).add(0.9)).toVar();
      const keep = float(1.0).sub(smoothstep(0.3, 0.9, px.div(R))).toVar();
      const dd = length(d.mul(vec2(1.0, 0.85))).div(R).toVar();
      const pit = float(1.0).sub(smoothstep(0.0, 1.0, dd)).mul(keep).toVar();
      // (the achene: a small teardrop, its point toward the tip, standing up from the dimple's floor)
      const seed = smoothstep(0.42, 0.26, length(d.add(vec2(0.0, R.mul(0.08))).mul(vec2(1.0, 0.72))).div(R)).mul(keep).toVar();
      const cushion = smoothstep(0.9, 1.12, dd).toVar();
      c.get('a').assign(pit); c.get('b').assign(seed); c.get('c').assign(cushion); c.get('id').assign(id);
      c.get('h').assign(vec2(float(0.6).add(vnoise3(p.mul(2.2)).sub(0.5).mul(0.1)).sub(uLvB.x.mul(0.5).mul(pit)).add(cushion.mul(0.06).mul(keep)),
        float(0.5).add(seed.mul(0.85)).add(vnoise3(p.mul(90.0)).sub(0.5).mul(0.05).mul(keep))));
    } else if (kind === 'rind') {
      // (stripes: the azimuth times their number, wandering down the fruit and ragged at a finer scale)
      const Nn = floor(k);
      const sv = th.div(6.2832).mul(Nn).add(vnoise3(p.mul(1.6)).mul(0.35)).add(vnoise3(p.mul(9.0)).sub(0.5).mul(0.18)).add(vnoise3(p.mul(30.0)).sub(0.5).mul(0.08)).toVar();
      const fs = abs(fract(sv).sub(0.5)).mul(2.0);
      const stripe = smoothstep(float(0.62).sub(uLvB.x.mul(0.25)), float(0.5).sub(uLvB.x.mul(0.25)), fs).toVar();
      const W = dpCellWarped(p, 14.0).toVar();
      const net = float(1.0).sub(smoothstep(0.0, 0.05, W.y.sub(W.x))).toVar();
      c.get('a').assign(stripe); c.get('b').assign(net);
      c.get('h').assign(vec2(float(0.5).add(vnoise3(p.mul(1.3)).sub(0.5).mul(0.1)),
        float(0.5).add(stripe.mul(0.08)).sub(uLvB.z.mul(0.15).mul(net).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(14.0)))))));
    } else if (kind === 'fruitlet') {
      // (two spiral coordinates, 8 and 13 turns round; their cells are the fruitlets, skewed diamonds made hexagonal by
      // rounding; the bract points down at the lower edge, the flower's scar in the middle)
      const y = p.y.mul(k).toVar();
      const ab = vec2(th.div(6.2832).mul(8.0).add(y), th.div(6.2832).mul(13.0).sub(y.mul(1.6))).toVar();
      const cid: N = floor(ab).toVar(), f: N = fract(ab).sub(0.5).toVar();
      const hx = max(abs(f.x), abs(f.y)).mul(0.75).add(abs(f.x.add(f.y)).mul(0.25));
      const boss = sqrt(dpSat(float(1.0).sub(hx.div(0.5)))).toVar();
      const bract = smoothstep(0.42, 0.1, length(vec2(f.x.add(f.y), f.x.sub(f.y).mul(2.2)).sub(vec2(-0.32, 0.0)))).toVar();
      const scar = smoothstep(0.14, 0.06, length(f.add(vec2(0.06, 0.06)))).toVar();
      const id = hash31(vec3(mod(cid, vec2(8.0 * 64.0, 13.0 * 64.0)), 3.0)).toVar();
      c.get('a').assign(boss); c.get('b').assign(bract); c.get('c').assign(scar); c.get('id').assign(id);
      c.get('h').assign(vec2(float(0.25).add(boss.mul(0.6)).add(id.sub(0.5).mul(0.1).mul(vr)),
        float(0.5).add(bract.mul(0.35).mul(uLvB.x)).sub(scar.mul(0.4)).add(vnoise3(p.mul(40.0)).sub(0.5).mul(0.06))));
    } else if (kind === 'fuzz') {
      // (lumps; hairs lying in tufts, each tuft its own way, their streaks fading to the mean once finer than the pixel;
      // the suture: a groove down the meridian at th = 0)
      const T = dpCell4(p.mul(k).add(2.0)).toVar();
      const ang = T.z.mul(6.2832).toVar();
      const dir = vec3(cos(ang), sin(ang).mul(0.7), sin(ang).mul(0.7)).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(6.0))).toVar();
      const hair = vnoise3(p.mul(k).mul(3.0).add(dir.mul(dot(p, dir)).mul(k).mul(-2.5))).mul(0.6).add(vnoise3(p.mul(k).mul(1.2).add(9.0)).mul(0.4)).mul(keep)
        .add(float(1.0).sub(keep).mul(0.5)).toVar();
      const sut = uLvB.z.mul(exp(lsq(th.div(vnoise3(p.mul(3.0)).mul(0.02).add(0.06))).negate())).mul(smoothstep(0.98, 0.6, abs(p.y))).toVar();
      c.get('a').assign(hair); c.get('b').assign(sut);
      c.get('h').assign(vec2(float(0.5).add(dpLumps(p.mul(0.9), px).sub(0.5).mul(0.35).mul(uLvB.x.add(0.4))).sub(sut.mul(0.5)),
        float(0.5).add(uLvB.x.mul(0.9).mul(hair.sub(0.5)))));
    } else if (kind === 'banana') {
      // (in the UVs, v along the peel: fibres as fine ridged noise across; one ridge where two faces meet; spots in
      // cells. A peel is five or so long faces meeting at ridges (the carpels' outline: Simmonds 1966), each face a
      // shallow convex arc across, the ridges standing as sharp creases; on the card three faces run its length, their
      // ridges wandering a little. Fibres (the vascular bundles under the skin) run along it. Sugar spots are senescent
      // patches where a few cells brown together: freckles of every size, gathered in drifts, soft-edged with darker
      // hearts, a little longer along the peel than across; bruises larger, sunk a little.)
      const q = p.xy.toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(4.0))).toVar();
      const fib = vnoise3(vec3(q.x.mul(k).mul(9.0), q.y.mul(k).mul(0.25), 1.0)).mul(0.65).add(vnoise3(vec3(q.x.mul(k).mul(22.0), q.y.mul(k).mul(0.5), 3.0)).mul(0.35)).mul(keep)
        .add(float(1.0).sub(keep).mul(0.5)).toVar();
      const fx = q.x.add(sin(q.y.mul(1.7).add(0.5)).mul(0.04)).div(0.5).add(0.1).toVar();
      const fi = floor(fx).toVar(), ff = fract(fx).sub(0.5).toVar();
      const face = float(1.0).sub(ff.mul(ff).mul(4.0)).toVar();
      const ridge = smoothstep(0.08, 0.0, float(0.5).sub(abs(ff))).mul(uLvB.z).toVar();
      const sq = q.mul(vec2(1.0, 0.75)).toVar();
      const S = dpCellWarped(vec3(sq, 0.0), k.mul(3.0)).toVar();
      const drift = smoothstep(0.35, 0.75, vnoise3(vec3(q.mul(1.3), 4.0)).mul(0.8).add(vnoise3(vec3(q.mul(4.0), 6.0)).mul(0.3))).toVar();
      const dens = uLvB.x.mul(drift.mul(1.1).add(0.25));
      const sz = float(0.12).add(pow(fract(S.z.mul(3.7)), 2.0).mul(0.5)).toVar();
      const sp = step(fract(S.z.mul(5.3)), dens).mul(smoothstep(sz, sz.mul(0.35), S.x.mul(vnoise3(vec3(q.mul(k).mul(9.0), 2.0)).mul(0.4).add(0.85)))).toVar();
      const Fc = dpCell4(vec3(sq.mul(k).mul(9.0), 1.0)).toVar();
      const fleck = step(0.6, Fc.z).mul(smoothstep(0.22, 0.08, Fc.x)).mul(uLvB.x).mul(drift.add(0.3)).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(k).mul(9.0))));
      const bru = uLvB.y.mul(smoothstep(0.6, 0.78, vnoise3(vec3(q.mul(1.6), 5.0)).add(vnoise3(vec3(q.mul(5.0), 7.0)).mul(0.3)).sub(0.15))).toVar();
      c.get('a').assign(max(sp, fleck.mul(0.7))); c.get('b').assign(bru); c.get('c').assign(fib); c.get('e').assign(vec3(ridge, face, fi));
      c.get('h').assign(vec2(float(0.15).add(face.mul(0.8)).add(ridge.mul(0.2)).sub(bru.mul(0.25)).add(vnoise3(vec3(q.mul(0.8), 3.0)).sub(0.5).mul(0.06)),
        float(0.5).add(uLvB.w.mul(0.45).mul(fib.sub(0.5))).sub(sp.mul(0.15))));
    } else if (kind === 'pomegranate') {
      // (a pomegranate is faintly angular, five to seven flattish faces round it meeting at blunt ridges where the
      // septa inside hold the rind (Holland, Hatib & Bar-Ya'akov 2009): flat across a face's middle, rising smoothly
      // to a rounded ridge between two, its ridges wandering down the fruit and fading toward the ends; broad low
      // swellings over the arils; fine pitting; the crown of the calyx, a ring of thick pointed sepals round a hollow,
      // at the blossom end, +y, where this specimen's stalk is)
      const w = 3.14159 / 6.0;
      const ta = th.add(vnoise3(p.mul(1.3)).sub(0.5).mul(0.25)).add(p.y.mul(0.15));
      const fa = mod(ta.add(w), 2.0 * w).sub(w);
      const facet = smoothstep(0.0, 1.0, abs(fa).div(w)).toVar();
      const poles = smoothstep(0.95, 0.55, abs(p.y)).toVar();
      const A = dpCellWarped(p, k.mul(0.6)).toVar();
      const L = dpCell4(p.mul(k).mul(7.0)).toVar();
      const fineK = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(7.0))).toVar();
      const dotL = smoothstep(0.12, 0.05, L.x).mul(step(0.6, L.z)).mul(fineK).toVar();
      const P = dpCell4(p.mul(k).mul(16.0).add(3.0)).toVar();
      const pitF = smoothstep(0.3, 0.08, P.x).mul(step(0.35, P.z)).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(16.0)))).toVar();
      const r = length(p.xz).toVar(), base = smoothstep(0.55, 0.78, p.y).toVar();
      // (the sepals: six thick teeth, their points out and up, round a hollow)
      const sa = mod(th.add(0.5236), 1.0472).sub(0.5236);
      const tooth = float(1.0).sub(abs(sa).div(0.5236)), outer = float(0.22).add(tooth.mul(0.16)).toVar();
      const crown = uLvB.z.mul(base).mul(smoothstep(0.08, 0.14, r)).mul(smoothstep(outer, outer.sub(0.05), r)).toVar();
      const hollow = uLvB.z.mul(base).mul(smoothstep(0.16, 0.06, r)).toVar();
      c.get('a').assign(dotL); c.get('b').assign(crown); c.get('c').assign(facet.mul(poles)); c.get('e').assign(vec3(pitF, A.x, hollow)); c.get('id').assign(A.z);
      c.get('h').assign(vec2(float(0.5).add(uLvB.x.mul(0.5).mul(facet.sub(0.5)).mul(poles)).sub(smoothstep(0.0, 0.8, A.x).mul(0.12)).add(crown.mul(0.6)).sub(hollow.mul(0.5)).add(vnoise3(p.mul(1.5)).sub(0.5).mul(0.08)),
        float(0.55).add(vnoise3(p.mul(k).mul(6.0)).sub(0.5).mul(0.2).mul(fineK)).add(vnoise3(p.mul(k).mul(14.0)).sub(0.5).mul(0.12).mul(fineK)).add(dotL.mul(0.15)).sub(pitF.mul(0.45))));
    } else if (kind === 'bloom') {
      // (a smooth skin, a few shallow dents; corky specks; the bloom's own fine grain)
      const S = dpCell4(p.mul(k)).toVar();
      const speck = smoothstep(0.12, 0.05, S.x).mul(step(0.75, S.z)).mul(uLvB.y).toVar();
      c.get('a').assign(speck); c.get('b').assign(vnoise3(p.mul(5.0).add(3.0)));
      c.get('h').assign(vec2(float(0.5).add(dpLumps(p.mul(0.6), px).sub(0.5).mul(0.18)), float(0.5).add(speck.mul(0.25)).add(vnoise3(p.mul(60.0)).sub(0.5).mul(0.05))));
    } else if (kind === 'pebble') {
      // (swellings in warped cells, each its own size; between them, for a lemon, the oil glands' dimples)
      const A = dpCellWarped(p, k).toVar();
      const r = float(0.55).add(fract(A.z.mul(7.1)).mul(0.35).mul(vr));
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx)).toVar();
      const knob = pow(dpSat(float(1.0).sub(A.x.div(r))), 0.8).mul(keep).toVar();
      const G = dpCell4(p.mul(k).mul(1.7).add(5.0)).toVar();
      const gland = smoothstep(0.3, 0.1, G.x).mul(uLvB.y).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(1.7)))).toVar();
      c.get('a').assign(knob); c.get('b').assign(gland); c.get('id').assign(A.z);
      c.get('h').assign(vec2(float(0.5).add(vnoise3(p.mul(1.5)).sub(0.5).mul(0.12)).add(uLvB.x.mul(0.5).mul(knob.sub(0.4))),
        float(0.5).sub(gland.mul(0.45)).add(vnoise3(p.mul(k).mul(5.0)).sub(0.5).mul(0.12).mul(keep))));
    } else {
      // husk: (strands along the meridians, each wandering and of its own width; loose fibres crossing; the three eyes
      // at -y, written out when the graph is built)
      const sv = th.div(6.2832).mul(k).mul(24.0).add(vnoise3(p.mul(vec3(2.0, 0.6, 2.0))).mul(3.0)).add(vnoise3(p.mul(7.0)).mul(1.2)).toVar();
      const sid = floor(sv).toVar(), fs = fract(sv).toVar();
      const w = float(0.35).add(hash31(vec3(sid, 1.0, 2.0)).mul(0.3));
      const strand = sqrt(dpSat(float(1.0).sub(lsq(fs.sub(0.5).div(w.mul(0.5).add(0.01))))))
        .mul(step(0.15, hash31(vec3(sid, floor(p.y.mul(4.0).add(hash31(vec3(sid, 3.0, 1.0)).mul(4.0))), 7.0)))).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(60.0)));
      const loose = smoothstep(0.75, 0.95, vnoise3(vec3(p.x.mul(25.0).add(p.y.mul(12.0)), p.y.mul(3.0), p.z.mul(25.0)))).mul(keep).toVar();
      const eye = float(0.0).toVar();
      for (let i = 0; i < 3; i++) {
        const a = i * 2.0944;
        eye.assign(max(eye, smoothstep(0.09, 0.05, length(vec2(p.x.sub(0.16 * Math.cos(a)), p.z.sub(0.16 * Math.sin(a)))))));
      }
      eye.mulAssign(smoothstep(-0.7, -0.82, p.y).mul(uLvB.y));
      c.get('a').assign(strand); c.get('b').assign(loose); c.get('c').assign(eye); c.get('id').assign(hash31(vec3(sid, 9.0, 1.0)));
      c.get('h').assign(vec2(float(0.45).add(uLvB.x.mul(0.4).mul(strand)).add(vnoise3(p.mul(2.0)).sub(0.5).mul(0.15)).sub(eye.mul(0.5)),
        float(0.45).add(loose.mul(0.35)).add(vnoise3(vec3(sv.mul(6.0), p.y.mul(30.0), 1.0)).sub(0.5).mul(0.2).mul(keep))));
    }
    return c;
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used. No kind's
  // colour reads the pixel's footprint itself, only through the shapes)
  const colourOf = (c: N, p: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y, nv = dpSat(dot(n, v)).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const s = solidInit(uLvK0, uLvC.x).toVar();
    const th = atan(p.z, p.x).toVar();
    if (kind === 'achene') {
      // (red, paler toward the calyx where it ripened last, a pinkish white just under it; the flesh's cushions a shade
      // brighter, the dimples deeper red; the achenes yellow to greenish, a few reddened; the calyx: narrow pointed
      // green sepals lying out over the shoulder)
      const shoulder = smoothstep(0.25, 0.85, p.y.add(vnoise3(p.mul(3.0)).sub(0.5).mul(0.15))).toVar();
      const col = uLvK0.mul(vnoise3(p.mul(2.0)).mul(0.25).add(0.85)).toVar();
      col.assign(mix(col, mix(uLvK0.mul(1.35).add(vec3(0.12, 0.04, 0.02)), vec3(0.96, 0.82, 0.7), shoulder.mul(0.55)), shoulder.mul(0.75)));
      col.mulAssign(mix(1.0, 0.72, ca).mul(cc.mul(0.08).add(1.0)));
      const ach = mix(uLvK1, uLvK1.mul(vec3(0.8, 0.95, 0.55)), fract(cid.mul(3.3))).toVar();
      ach.assign(mix(ach, uLvK0.mul(1.2), step(0.85, fract(cid.mul(5.1)))));
      col.assign(mix(col, ach.mul(cb.mul(0.3).add(0.85)), smoothstep(0.25, 0.7, cb)));
      const sep = pow(cos(th.mul(9.0).add(vnoise3(p.mul(4.0)).mul(0.6))).mul(0.5).add(0.5), 4.0).toVar();
      const calyx = uLvB.y.mul(smoothstep(float(0.86).sub(sep.mul(0.36)), float(0.9).sub(sep.mul(0.36)), p.y.add(vnoise3(p.mul(20.0)).mul(0.03)))).toVar();
      // (on the studio's berry specimen the calyx is a set of real leaves lying over the shoulder: anything outside the
      // body's own profile there (shapes/index.ts, berry) is leaf)
      const tb0 = clamp(p.y.add(1.15).div(1.9), 0.0, 1.0);
      const tb = clamp(p.y.add(1.15).add(pow(tb0, 8.0).mul(0.06)).div(1.9), 0.0, 1.0).toVar();
      const rb = pow(tb, 0.62).mul(0.78).mul(sqrt(max(0.0, float(1.0).sub(pow(tb, 5.0))))).toVar();
      calyx.assign(max(calyx, uLvB.y.mul(step(0.3, p.y)).mul(smoothstep(rb.add(0.006), rb.add(0.018), length(p.xz)))));
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(12.0)).mul(0.45).add(0.75)), calyx));
      s.get('color').assign(col.mul(crevice.mul(0.25).add(0.82)));
      s.get('rough').assign(mix(uLvC.x.mul(mix(1.0, 1.5, ca)).add(cb.mul(0.25)), 0.6, calyx));
    } else if (kind === 'rind') {
      // (the pale green ground, the dark stripes; the ground spot pale yellow on one side; the netting paler)
      const col = mix(uLvK0, uLvK1, ca).mul(vnoise3(p.mul(4.0)).mul(0.2).add(0.9)).toVar();
      const spot = uLvB.y.mul(smoothstep(0.45, 0.85, p.z.negate().mul(0.7).sub(p.y.mul(0.5)).add(vnoise3(p.mul(2.0)).mul(0.3)))).toVar();
      col.assign(mix(col, uLvK2, spot.mul(float(1.0).sub(ca).mul(0.35).add(0.65))));
      col.assign(mix(col, col.mul(1.25).add(0.03), cb.mul(0.4).mul(uLvB.z)));
      s.get('color').assign(col);
      s.get('rough').assign(uLvC.x.add(spot.mul(0.2)));
    } else if (kind === 'fruitlet') {
      // (each boss golden, greener down in the creases; the bracts brown and dry at their tips; the scars dark)
      const ripe = uLvB.y.mul(smoothstep(0.6, -0.6, p.y)).add(float(1.0).sub(uLvB.y).mul(0.5));
      const col = mix(uLvK1, uLvK0.mul(cid.mul(0.3).mul(vr).add(0.85)), mix(0.4, 1.0, ripe).mul(smoothstep(0.0, 0.6, ca))).toVar();
      col.assign(mix(col, uLvK2, smoothstep(0.3, 0.9, cb).mul(0.8)));
      col.assign(mix(col, uLvK2.mul(0.4), cc));
      s.get('color').assign(col.mul(crevice.mul(0.3).add(0.8)));
      s.get('rough').assign(uLvC.x.add(cb.mul(0.25)));
    } else if (kind === 'fuzz') {
      // (the ground colour; a blush on the sunny side, mottled and flecked at its edge; small dark spots; the hairs a
      // shade paler at their tips)
      const blush = uLvB.y.mul(smoothstep(0.25, 0.8, p.x.mul(0.6).add(p.y.mul(0.3)).add(p.z.mul(0.6)).mul(0.6).add(0.45)
        .add(vnoise3(p.mul(3.0)).sub(0.5).mul(0.4)).add(vnoise3(p.mul(14.0)).sub(0.5).mul(0.25))));
      const col = mix(uLvK0.mul(vnoise3(p.mul(2.0)).mul(0.2).add(0.9)), uLvK1, blush).toVar();
      const S = dpCell4(p.mul(k).mul(0.6).add(7.0)).toVar();
      const spot = uLvB.w.mul(smoothstep(0.12, 0.05, S.x)).mul(step(0.6, S.z));
      col.assign(mix(col, uLvK1.mul(0.5), spot));
      col.mulAssign(uLvB.x.mul(0.6).mul(ca.sub(0.5)).add(1.0));
      col.assign(mix(col, uLvK2, uLvB.x.mul(0.35).add(0.15).mul(smoothstep(0.45, 0.0, nv))));
      s.get('color').assign(col.mul(crevice.mul(0.2).add(0.85)));
      s.get('rough').assign(uLvC.x);
    } else if (kind === 'banana') {
      // (each face a shade apart, as the peel turns; green toward the ends and along the ridges; the fibres streaked a
      // shade darker; the sugar spots brown with darker hearts and a soft amber halo; bruises a greyed brown; the wax
      // sheen a little duller over spots and bruises)
      const ends = smoothstep(0.45, 0.0, p.y.add(vnoise3(vec3(p.xy.mul(3.0), 2.0)).mul(0.1))).add(smoothstep(1.45, 1.9, p.y));
      const col = uLvK0.mul(float(0.93).add(hash31(vec3(ce.z, 4.0, 1.0)).sub(0.5).mul(0.12)).add(ce.y.mul(0.06))).toVar();
      col.assign(mix(col, uLvK0.mul(vec3(0.62, 0.9, 0.32)), dpSat(ends).mul(0.6)));
      col.assign(mix(col, uLvK0.mul(vec3(0.78, 0.92, 0.5)), ce.x.mul(0.45)));
      col.mulAssign(cc.mul(0.2).add(0.9));
      const spot = smoothstep(0.05, 0.9, ca).toVar();
      col.assign(mix(col, mix(uLvK0.mul(vec3(0.85, 0.62, 0.3)), uLvK1.mul(vnoise3(vec3(p.xy.mul(40.0), 1.0)).mul(0.4).add(0.75)), smoothstep(0.3, 1.0, spot)), spot));
      col.assign(mix(col, uLvK2.mul(vnoise3(vec3(p.xy.mul(6.0), 8.0)).mul(0.2).add(0.9)), cb.mul(0.75)));
      s.get('color').assign(col.mul(crevice.mul(0.15).add(0.88)));
      s.get('rough').assign(uLvC.x.add(cb.mul(0.15)).add(spot.mul(0.1)));
      s.get('dir').assign(vec3(0.0, 1.0, 0.0));
      s.get('aniso').assign(0.3);
    } else if (kind === 'pomegranate') {
      // (a yellow-pink ground under a red blush laid on in mottles and streaks down the fruit, the ground showing
      // through in flecks; pale lenticel dots; the pits a shade darker; russet: rough brown patches netted finer, where
      // the skin cracked and corked; scuffs: short pale scratches, rubbed in handling; the crown's sepals darker, dry
      // at their tips)
      const q = vec3(p.x.mul(1.3), p.y.mul(0.6), p.z.mul(1.3)).toVar();
      const mot = vnoise3(q.mul(2.2)).mul(0.55).add(vnoise3(q.mul(6.0).add(3.0)).mul(0.3)).add(vnoise3(p.mul(18.0)).mul(0.15));
      const blush = smoothstep(0.22, 0.5, mot.add(p.y.mul(0.12)).add(0.08)).toVar();
      const col = mix(uLvK1, uLvK0, blush).mul(vnoise3(p.mul(9.0)).mul(0.18).add(0.88)).toVar();
      // (darker maroon blotches through the blush, where the sun reached longest)
      col.assign(mix(col, uLvK0.mul(vec3(0.55, 0.4, 0.45)), blush.mul(smoothstep(0.5, 0.75, vnoise3(q.mul(3.5).add(21.0)).add(vnoise3(p.mul(12.0)).mul(0.2))))));
      col.mulAssign(float(1.0).sub(cc.mul(0.06)));
      col.assign(mix(col, vec3(0.92, 0.8, 0.62), ca.mul(0.5).mul(float(1.0).sub(blush.mul(0.5)))));
      col.mulAssign(float(1.0).sub(ce.x.mul(0.3)));
      const burn = uLvB.y.mul(smoothstep(0.62, 0.8, vnoise3(p.mul(1.8).add(7.0)).add(vnoise3(p.mul(7.0)).mul(0.25)))).toVar();
      const NC = dpCell4(p.mul(40.0)).toVar();
      const net = smoothstep(0.1, 0.0, NC.y.sub(NC.x));
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(30.0)).mul(0.3).add(0.8)).mul(float(1.0).sub(net.mul(0.35))), burn));
      const sq = lvRot(vec2(p.x.add(p.z), p.y).mul(vec2(5.0, 40.0)), 0.3);
      const scuff = smoothstep(0.8, 0.92, vnoise3(vec3(sq, 2.0))).mul(smoothstep(0.62, 0.8, vnoise3(p.mul(3.0).add(11.0)))).toVar();
      col.assign(mix(col, mix(col, uLvK2, 0.5).mul(1.2), scuff.mul(0.5)));
      col.assign(mix(col, mix(uLvK0.mul(0.55), uLvK2, smoothstep(0.3, 0.38, length(p.xz))), cb.mul(0.7)));
      col.assign(mix(col, uLvK2.mul(0.35), ce.z.mul(0.8)));
      s.get('color').assign(col.mul(crevice.mul(0.2).add(0.85)));
      s.get('rough').assign(uLvC.x.add(burn.mul(0.25)).add(scuff.mul(0.15)).add(cb.mul(0.15)));
    } else if (kind === 'bloom') {
      // (the skin's colour, lighter where it is thin at the rim (translucent); the bloom paler at a slant, rubbed off
      // in patches; specks brown)
      const rub = smoothstep(0.66, 0.86, vnoise3(p.mul(3.5).add(2.0)).add(vnoise3(p.mul(9.0)).mul(0.3)));
      const bloom = uLvB.x.mul(float(1.0).sub(rub)).mul(cb.mul(0.45).add(0.55)).toVar();
      const col = uLvK0.mul(vnoise3(p.mul(1.8)).mul(0.25).add(0.85)).toVar();
      col.assign(mix(col, uLvK1, bloom.mul(float(1.0).sub(nv).mul(0.45).add(0.25)).mul(vnoise3(p.mul(40.0)).mul(0.4).add(0.8))));
      col.assign(mix(col, uLvK2, ca.mul(0.8)));
      s.get('color').assign(col);
      s.get('rough').assign(mix(uLvC.x, 0.7, bloom));
    } else if (kind === 'pebble') {
      // (each swelling a shade apart, the knobs' tops paler or greener for an avocado (colors[0]); the dimples darker;
      // patches of the second colour)
      const tone = float(1.0).add(vr.mul(0.15).mul(fract(cid.mul(11.3)).sub(0.5)));
      const col = uLvK0.mul(tone).mul(vnoise3(p.mul(3.0)).mul(0.2).add(0.9)).toVar();
      col.assign(mix(col, uLvK1, uLvB.w.mul(smoothstep(0.45, 0.8, vnoise3(p.mul(1.5).add(4.0)).add(ca.mul(0.3)).sub(0.15)))));
      col.assign(mix(col, uLvK2, cb.mul(0.6)));
      s.get('color').assign(col.mul(crevice.mul(0.25).add(0.82)));
      s.get('rough').assign(uLvC.x.add(float(1.0).sub(ca).mul(0.15).mul(uLvB.x)));
    } else {
      // husk: (the strands' brown, each a shade apart, paler and greyer where frayed; the gaps dark; the eyes darker
      // still)
      const col = uLvK0.mul(float(0.75).add(cid.mul(0.5).mul(vr)).add(vnoise3(p.mul(30.0)).mul(0.25))).toVar();
      col.assign(mix(mix(uLvK1, col, 0.45), col, smoothstep(0.0, 0.5, ca.add(cb.mul(0.6)))));
      col.assign(mix(col, uLvK2, cb.mul(0.5)));
      col.assign(mix(col, uLvK1.mul(0.4), cc));
      s.get('color').assign(col.mul(crevice.mul(0.3).add(0.8)));
      s.get('rough').assign(uLvC.x);
      s.get('dir').assign(normalize(vec3(p.x.negate().mul(p.y), float(1.0).sub(p.y.mul(p.y)), p.z.negate().mul(p.y)).add(1e-4)));
      s.get('aniso').assign(ca.mul(0.4));
    }
    if (kind !== 'banana' && kind !== 'pomegranate') {
      // (the stalk, on the fruit specimen: up the axis, above the dimple; a pomegranate shows its crown there instead)
      const stalk = step(length(p.xz), 0.05).mul(step(0.6, p.y));
      s.get('color').assign(mix(s.get('color'), vec3(0.22, 0.2, 0.1), stalk));
    }
    return s;
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n, v]: N[]) => colourOf(c, p, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
