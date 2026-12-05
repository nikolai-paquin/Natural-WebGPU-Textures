// Baked and ripened things, in TSL: the same functions as BAKERY_HEIGHT and BAKERY_COLOUR in ../glsl/bakery.ts,
// checked against them by the parity harness (packages/core/test/parity/bakery.parity.ts). V1's define (BK_CRUST …
// BK_PARMESAN) is the `kind` argument here: only the chosen kind's code is built. Worked out in the object's own
// coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// The kinds and where their looks come from:
//  - Bread crust: a hearth loaf's skin, swelling in broad lumps; the baker's scores opened by oven spring into
//    grooves with a raised lip (the ear) on one side and paler torn crumb (the bloom) inside, since the cut opened
//    after the rest had set and browned less; small blisters where gas gathered under the skin, browned at their
//    tops; a fine crackle as the crust cools and shrinks faster than the crumb under it ("singing"); flour in
//    patches (Cauvain, "Technology of Breadmaking", 2015; Hamelman, "Bread", 2004, on scoring and the ear).
//  - Croissant: dough rolled up from a laminated sheet, so its top is a few broad segments wound across it, each
//    made of many thin sheets of dough parted by butter, which show as fine peeling layers along each segment's
//    edge; flakes shattered and lifting; blisters; egg wash glossy and deepest brown on the crests, the creases pale
//    gold and matte (Cauvain 2015, on laminated doughs; McGee 2004, ch. 10).
//  - Sourdough crumb: the cut face of an open crumb: holes of every size, the large ones few, drawn out the way the
//    loaf rose; their walls thin and glossy where the starch gelatinised; the cut plane matte with torn fibres
//    (Scanlon & Zghal, "Bread properties and crumb structure", Food Res. Int. 2001, on the gas cells' sizes).
//  - Biscuit: rolled dough docked with a grid of holes so steam escapes and it bakes flat; low blisters between the
//    holes, browner at their tops and round each hole's rim; sugar crystals on top (Manley, "Technology of Biscuits,
//    Crackers and Cookies", 2000, on docking).
//  - Waffle: batter baked in a gridded iron: deep square pockets between ridges; the ridges, pressed hardest against
//    the hot iron, darkest; a pocket floor puffed a little; syrup pooled in some pockets; icing sugar dusted over.
//  - Cheese rind, clothbound: a hard natural rind with the weave of the cheesecloth pressed into it, lumpy, cracked
//    in places, with a bloom of grey-white mould and blue-green colonies (Fox et al., "Fundamentals of Cheese
//    Science", 2nd ed. 2017, ch. on ripening and surface flora).
//  - Blue cheese: a broken face of crumbly ivory paste with irregular openings, the blue-green Penicillium roqueforti
//    growing along the air channels and openings and spreading from them as veins (Fox et al. 2017, on blue-veined
//    cheeses).
//  - Parmesan: a grana's broken face: flakes and facets, tilted each its own way, as it splits along its grain when
//    the wedge is opened; white crunchy crystals of tyrosine in it that catch the light, and pinholes (Fox et al.
//    2017, on Parmigiano-Reggiano and its tyrosine crystals).
// Nothing lies on a lattice that shows but the biscuit's docking and the waffle's grid, which do: cells are jittered
// and warped, sizes and tones come from hashes, and detail finer than the footprint fades to its mean.
// How V1's globals map here: the biscuit's and parmesan's lvGn and lvGlint are the gn and k of the BkLook the colour
// returns (the entry hands them to the harness, and GROUND's lvFlash as the kind's flash). V1's crumb looped over
// 2 * uDpOne sizes, uDpOne always 1: written out here as its two passes.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, abs as abs_, sin, cos, exp, pow, sqrt, dot, normalize, mod, select as select_, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpCellWarped, dpGrit } from './depth';
import { Lv, Solid, lsq, lvPlane, lvCell2, lvRot, livingFns } from './living';
import { ckNet } from './crack';
import { foodFns } from './food';
import type { LvUniforms } from './tanned';
import type { BakeryKind } from '../bakery/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_, abs: N = abs_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** What a bakery colour gives: the colour and roughness, and the glint (V1's lvGn, lvGlint: biscuit, parmesan). */
export const BkLook = struct({ color: 'vec3', rough: 'float', gn: 'vec3', k: 'float' }, 'BkLook') as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → BkLook and
 * lvColourOf (c, p, px, crevice, n) → BkLook. */
export function bakeryFns(kind: BakeryKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);
  const { fdBake, fdDust } = foodFns(u);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvPlane(p).toVar(), q = lvTurn(pl).mul(k).toVar();
    if (kind === 'crust') {
      // (broad lumps; the scores in rows across the slab, each running out at its ends, its width wandering: a groove
      // with a torn floor, the ear a lip along one side; blisters; the crackle, short and broken, in the fine relief)
      const lump = dpLumps(p.mul(k).mul(0.7), px.mul(k).mul(0.7)).toVar();
      const sv = q.y.mul(1.1).add(vnoise3(vec3(q.mul(0.35), 1.0)).mul(0.35)).toVar(), row = floor(sv).toVar(), fs = sv.sub(row).sub(0.5).toVar();
      const hr = hash31(vec3(row, 3.0, 7.0));
      const sx = q.x.mul(0.35).add(hr.mul(5.0)).toVar(), ft = fract(sx).toVar();
      const run = step(0.3, hash31(vec3(row, floor(sx), 9.0))).mul(smoothstep(0.0, 0.2, ft)).mul(smoothstep(1.0, 0.8, ft)).toVar();
      const w = uLvB.x.mul(0.1).add(0.04).mul(vnoise3(vec3(q.x.mul(0.8), row, 2.0)).mul(0.6).add(0.7)).mul(run).add(1e-3).toVar();
      const d = fs.div(w).toVar();
      const torn = dpGrit(p.mul(k).mul(14.0), qpx.mul(14.0)).toVar();
      const groove = run.mul(dpSat(one(abs(d)))).mul(torn.mul(0.5).add(0.75)).mul(smoothstep(0.0, 0.5, w.div(max(qpx.mul(1.1), 1e-4)))).toVar();
      const ear = run.mul(uLvB.x).mul(exp(lsq(fs.sub(w).sub(0.035).div(0.045)).negate())).mul(one(smoothstep(0.0, 0.5, qpx.mul(1.1)))).toVar();
      const B = dpCell4(p.mul(k).mul(5.0).add(3.0)).toVar();
      const blis = uLvB.y.mul(smoothstep(0.42, 0.05, B.x)).mul(step(0.4, B.z)).mul(fract(B.z.mul(7.7)).mul(0.4).add(0.6)).mul(one(smoothstep(0.2, 0.6, qpx.mul(5.0)))).toVar();
      const C = dpCellWarped(p.add(2.0), k.mul(7.0)).toVar();
      const crk = uLvB.z.mul(one(smoothstep(0.0, qpx.mul(7.0).add(0.06), C.y.sub(C.x)))).mul(step(0.45, fract(C.z.add(C.w).mul(7.3))))
        .mul(one(smoothstep(0.1, 0.35, qpx.mul(7.0)))).mul(one(smoothstep(0.0, 0.3, groove))).toVar();
      return Lv(vec2(float(0.55).add(lump.sub(0.5).mul(1.1)).sub(groove.mul(0.7).mul(uLvB.x.add(0.4))).add(ear.mul(0.22)).add(blis.mul(0.25)),
        float(0.5).add(mix(0.5, vnoise3(p.mul(k).mul(30.0)), one(smoothstep(0.25, 0.6, qpx.mul(30.0)))).sub(0.5).mul(0.3).mul(one(groove.mul(0.5))))
          .add(groove.mul(0.3).mul(torn.sub(0.5))).sub(crk.mul(0.3))),
      0.0, smoothstep(0.0, 0.25, groove), ear, blis, vec3(crk, lump, d));
    }
    if (kind === 'laminated') {
      // (a croissant's top: a few broad segments, the turns of the rolled-up triangle of dough, wound across it and bowed
      // into crescents; each a fat rounded swell rising from the crease where it meets the next and leaning toward its
      // trailing edge, its width wandering. On that trailing flank, and less on the leading one, the dough's laminated
      // sheets come to the surface: many thin layers parted by the butter's steam, each a small step peeling a little
      // from the one under it, so the flank shows a run of fine lines parallel to the edge, some lifting further and
      // shattered into flakes; flakes lifting off the crest too; small blisters under the egg wash. The swells and
      // creases are broad enough for the baked relief to hold without stair-steps; the sheets and flakes, finer than its
      // texels, lie in the fine relief, drawn at full resolution where the march lands (Cauvain 2015 on lamination))
      const y = q.y.mul(0.5).sub(q.x.mul(0.055).mul(q.x)).add(vnoise3(vec3(q.mul(0.3), 3.0)).mul(0.3)).add(vnoise3(vec3(q.mul(2.0), 8.0)).mul(0.04)).toVar();
      const row = floor(y).toVar(), t = y.sub(row).toVar();
      const hr = hash31(vec3(row, 3.0, 1.0)).toVar();
      const sw = pow(sin(pow(t, hr.mul(0.2).add(0.75)).mul(3.1416)), 0.85).toVar();
      const dome = sw.mul(hr.mul(0.3).add(0.85)).mul(vnoise3(vec3(q.mul(0.7), 5.0)).mul(0.2).add(0.9)).toVar();
      // (the sheets: on the trailing flank (t past the crest) and, fewer, on the leading one, counted from the crease)
      const trail = smoothstep(0.62, 0.82, t), lead = one(smoothstep(0.06, 0.2, t));
      const ns = uLvB.x.mul(5.0).add(5.0).add(hr.mul(2.0)).toVar();
      const sv = select(t.greaterThan(0.5), one(t), t).mul(ns).mul(2.4).add(vnoise3(vec3(q.x.mul(0.9), row, 4.0)).mul(0.7)).add(vnoise3(vec3(q.mul(3.0), 1.0)).mul(0.25)).toVar();
      const keep = one(smoothstep(0.15, 0.45, qpx.mul(ns)));
      const saw = fract(sv).toVar(), sid = floor(sv);
      const peel = hash31(vec3(sid, row, 7.0));
      const sheet = trail.add(lead.mul(0.6)).mul(keep).mul(uLvB.x).toVar();
      const step1 = sheet.mul(float(0.5).sub(cos(pow(saw, 0.7).mul(6.2832)).mul(0.5))).mul(peel.mul(0.8).add(0.6)).toVar();
      const edge = sheet.mul(smoothstep(0.55, 0.0, abs(saw.sub(0.1)).mul(2.0))).toVar();
      // (flakes: shattered pieces of the outer sheets, on the flanks and the crest, each lifted at its edge)
      const Fc = lvCell2(q.mul(vec2(1.8, 3.2)).add(2.0)).toVar(), Fz = Fc.get('f').z.toVar();
      const fa = lvRot(Fc.get('o'), Fz.mul(6.2832)).mul(vec2(1.0, 1.6)).toVar();
      const fr = max(abs(fa.x), abs(fa.y)).mul(0.8).add(length(fa).mul(0.25)).add(vnoise3(vec3(q.mul(6.0), 2.0)).mul(0.12)).toVar();
      const fl = uLvB.y.mul(step(0.6, fract(Fz.mul(5.3)))).mul(smoothstep(0.36, 0.22, fr)).mul(smoothstep(0.15, 0.5, dome)).mul(one(smoothstep(0.2, 0.6, qpx.mul(3.0)))).toVar();
      const flEdge = fl.mul(one(smoothstep(0.0, qpx.mul(3.0).add(0.08), float(0.36).sub(fr)))).toVar();
      const blis = smoothstep(0.62, 0.9, vnoise3(p.mul(k).mul(3.5).add(3.0))).mul(smoothstep(0.5, 0.9, sw)).mul(one(smoothstep(0.2, 0.6, qpx.mul(3.5)))).toVar();
      return Lv(vec2(float(0.06).add(dome.mul(0.8)).add(vnoise3(vec3(q.mul(0.6), 2.0)).sub(0.5).mul(0.05)),
        float(0.45).add(step1.mul(0.35)).add(fl.mul(0.25)).add(flEdge.mul(0.2)).add(dpGrit(p.mul(k).mul(20.0), qpx.mul(20.0)).sub(0.5).mul(0.1)).add(blis.mul(0.15))),
      hr, dome, edge, fl, vec3(flEdge, t, blis));
    }
    if (kind === 'crumb') {
      // (holes of three sizes, the large few; stretched along the rise; each a cavity, the deepest wins)
      const cq = q.mul(vec2(one(uLvB.z.mul(0.35)), 1.0)).toVar();
      const wn = vnoise3(vec3(cq.mul(0.9), 1.0)).toVar();
      const wq = cq.add(vec2(wn, one(wn)).mul(0.35)).toVar();
      const cav = float(0.0).toVar(), rim = float(0.0).toVar();
      for (let i = 0; i < 2; i++) {
        const f = 1.0 + 2.2 * i;
        const H = dpCell4(vec3(i === 0 ? wq.mul(f) : wq.mul(f).add(vec2(1.7, 2.9).mul(0.3 * i)), 3.0 + 5.0 * i)).toVar();
        const share = uLvB.x.mul(0.35 + 0.45 * i);
        const r = fract(H.z.mul(7.3)).mul(0.28).add(0.25).mul(uLvB.x.mul(0.6).add(0.6)).toVar();
        const on = step(one(share), fract(H.z.mul(3.1))).mul(one(smoothstep(0.25, 0.7, qpx.mul(f).div(r)))).toVar();
        const dd = H.x.div(r).toVar();
        const cv = on.mul(sqrt(dpSat(one(dd.mul(dd))))).mul(1.0 - 0.25 * i);
        rim.assign(max(rim, on.mul(smoothstep(1.15, 0.95, dd)).mul(smoothstep(0.55, 0.95, dd))));
        cav.assign(max(cav, cv));
      }
      const fib = mix(0.5, vnoise3(vec3(q.x.mul(40.0), q.y.mul(16.0), 2.0)), one(smoothstep(0.2, 0.6, qpx.mul(40.0)))).toVar();
      return Lv(vec2(float(0.72).sub(cav.mul(0.75)).add(vnoise3(vec3(q.mul(0.5), 7.0)).sub(0.5).mul(0.05)),
        float(0.5).add(fib.sub(0.5).mul(0.45).mul(one(cav))).add(mix(0.5, vnoise3(p.mul(k).mul(25.0)), one(smoothstep(0.25, 0.6, qpx.mul(25.0)))).sub(0.5).mul(0.2))),
      0.0, cav, rim, 0.0, vec3(fib, 0.0, 0.0));
    }
    if (kind === 'biscuit') {
      // (the docking holes on a grid, one a cell; low blisters between; sugar crystals on top)
      const dq = pl.mul(k), f = fract(dq).sub(0.5);
      const rD = uLvB.x.mul(0.07).add(0.05).toVar(), rr = length(f).toVar();
      const on = uLvB.x.greaterThan(0.0);
      const hole = select(on, sqrt(dpSat(one(lsq(rr.div(rD))))).mul(one(smoothstep(0.3, 0.7, qpx.div(rD)))), 0.0).toVar();
      const ring = select(on, smoothstep(rD.add(0.12), rD, rr).mul(one(hole)), 0.0).toVar();
      const lump = dpLumps(p.mul(k).mul(0.9), px.mul(k).mul(0.9)).toVar();
      const B = dpCell4(p.mul(k).mul(1.6).add(1.0)).toVar();
      const puff = uLvB.y.mul(smoothstep(0.62, 0.05, B.x)).mul(fract(B.z.mul(5.3)).mul(0.5).add(0.5)).mul(smoothstep(0.0, 0.2, rr.sub(rD))).toVar();
      const S = dpCell4(p.mul(k).mul(16.0).add(7.0)).toVar();
      const sug = uLvB.z.mul(smoothstep(0.3, 0.15, S.x)).mul(step(0.6, S.z)).mul(one(smoothstep(0.2, 0.6, qpx.mul(16.0)))).toVar();
      return Lv(vec2(float(0.6).add(lump.sub(0.5).mul(0.35)).add(puff.mul(0.3)).sub(hole.mul(0.6)),
        float(0.5).add(mix(0.5, vnoise3(p.mul(k).mul(14.0)), one(smoothstep(0.25, 0.6, qpx.mul(14.0)))).sub(0.5).mul(0.4)).add(sug.mul(0.45))),
      S.z, puff, ring, hole, vec3(sug, lump, 0.0));
    }
    if (kind === 'waffle') {
      // (square pockets between ridges, one a cell; ridge tops a little rounded; pocket floors puffed; syrup in some)
      const dq = pl.mul(k).toVar(), cell = floor(dq).toVar(), f = dq.sub(cell).sub(0.5).toVar();
      const m = max(abs(f.x), abs(f.y)).toVar(), e = float(0.5).sub(m).toVar();
      const rw = uLvB.y.mul(0.1).add(0.05).toVar(), wall = qpx.add(0.05);
      const ridge = one(smoothstep(rw, rw.add(wall), e)).toVar();
      const cap = smoothstep(0.0, rw, e).mul(0.5).add(0.5);
      const floorH = one(lsq(m.mul(2.0))).mul(0.08).add(vnoise3(vec3(dq.mul(2.0), 3.0)).sub(0.5).mul(0.06)).toVar();
      const top = float(0.95).sub(one(cap).mul(0.05)).add(vnoise3(vec3(dq.mul(3.0), 1.0)).sub(0.5).mul(0.03));
      const H = mix(float(0.5).sub(uLvB.x.mul(0.48)).add(floorH), top, ridge).toVar();
      const hc = hash31(vec3(cell, 4.0)).toVar();
      const lv = float(0.5).sub(uLvB.x.mul(0.48)).add(0.25).add(fract(hc.mul(7.0)).mul(0.2)).toVar();
      const syrup = step(hc, uLvB.z).mul(step(H, lv)).toVar();
      return Lv(vec2(max(H, syrup.mul(lv)), float(0.5).add(one(syrup).mul(0.35).mul(dpGrit(p.mul(k).mul(18.0), qpx.mul(18.0)).sub(0.5)))),
        hc, ridge, syrup, 0.0, vec3(e, floorH, 0.0));
    }
    if (kind === 'rind') {
      // (lumps; the cloth's plain weave pressed in, faded where it held loosely; the mould's bloom a soft dusty film
      // over much of it, thicker in drifts, standing a little proud; colonies in round spots)
      const lump = dpLumps(p.mul(k).mul(0.5), px.mul(k).mul(0.5)).toVar();
      const T = 16.0;
      const wg = vnoise3(vec3(q.mul(4.0), 3.0)).sub(0.5).toVar();
      const wq = q.mul(T).add(vec2(vnoise3(vec3(q.mul(0.5), 1.0)), vnoise3(vec3(q.mul(0.5), 2.0))).mul(0.5)).add(vec2(wg, wg.negate()).mul(0.2)).toVar();
      const ci: N = floor(wq), t: N = fract(wq).sub(0.5).toVar();
      const over = mod(ci.x.add(ci.y), 2.0);
      const wv = select(over.greaterThan(0.5),
        one(t.x.mul(4.0).mul(t.x)).mul(cos(t.y.mul(6.2832)).mul(0.25).add(0.75)),
        one(t.y.mul(4.0).mul(t.y)).mul(cos(t.x.mul(6.2832)).mul(0.25).add(0.75))).toVar();
      const cloth = uLvB.x.mul(smoothstep(0.45, 0.8, vnoise3(p.mul(k).mul(0.9).add(3.0)).add(wg.mul(0.15)))).mul(one(smoothstep(0.2, 0.5, qpx.mul(T)))).toVar();
      const mould = uLvB.y.mul(smoothstep(0.3, 0.75, vnoise3(p.mul(k).mul(1.1).add(9.0)).add(vnoise3(p.mul(k).mul(4.0)).sub(0.5).mul(0.35)).add(wg.mul(0.3)))).toVar();
      const M = dpCell4(p.mul(k).mul(5.0).add(5.0)).toVar();
      const col = uLvB.w.mul(smoothstep(0.3, 0.12, M.x)).mul(step(0.72, M.z)).mul(one(smoothstep(0.2, 0.6, qpx.mul(5.0)))).toVar();
      // (soft wrinkles where the rind shrank as it dried: long low ridges, wandering, across the turn; a few short
      // cracks in patches, from a crack net (tsl/crack.ts) whose later generation stays shut)
      const wr = one(lsq(vnoise3(vec3(q.x.mul(0.9), q.y.mul(3.2), 7.0).add(lump.mul(0.6))).mul(2.0).sub(1.0))).toVar();
      const patchy = smoothstep(0.5, 0.7, vnoise3(vec3(q.mul(0.7), 6.0))).toVar(), crk = float(0.0).toVar();
      If(patchy.mul(uLvB.z).greaterThan(0.0), () => {
        const Nn = ckNet(q.mul(1.2).add(4.0), 2.0, 0.0).toVar();
        const cw = uLvB.z.mul(0.015).mul(lump).add(0.005).toVar();
        crk.assign(uLvB.z.mul(patchy).mul(smoothstep(cw.add(0.015).add(qpx.mul(1.2)), cw.mul(0.3), Nn.x.div(1.2))).mul(one(smoothstep(0.15, 0.5, qpx.mul(2.0)))));
      });
      const fuzz = mix(0.5, vnoise3(p.mul(k).mul(60.0)), one(smoothstep(0.2, 0.6, qpx.mul(60.0)))).toVar();
      return Lv(vec2(float(0.5).add(lump.sub(0.5).mul(0.6)).add(wr.sub(0.5).mul(0.25)).sub(crk.mul(0.3)).add(mould.mul(0.06)).add(col.mul(0.1)),
        float(0.5).add(cloth.mul(0.35).mul(float(0.5).sub(wv)).mul(one(mould))).add(fuzz.sub(0.5).mul(0.3).mul(max(mould, col))).add(fuzz.sub(0.5).mul(0.2))),
      0.0, mould, col, crk, vec3(cloth.mul(wv.sub(0.5)), lump, fuzz));
    }
    if (kind === 'blue') {
      // (crumbs of paste, each its own level and tilt; openings along the cell borders of a coarser net, some wide;
      // the mould in them and spreading out as veins)
      const Fc = lvCell2(q.mul(1.6).add(vec2(vnoise3(vec3(q, 1.0)), vnoise3(vec3(q, 4.0))).mul(0.35))).toVar();
      const Ff = Fc.get('f').toVar(), o = Fc.get('o').toVar();
      const a = fract(Ff.z.mul(3.7)).mul(6.2832).toVar();
      const crumb = uLvB.z.mul(Ff.z.sub(0.5).mul(0.3).add(dot(o, vec2(cos(a), sin(a))).mul(0.35))).toVar();
      const step0 = uLvB.z.mul(one(smoothstep(0.0, qpx.mul(1.6).add(0.05), Ff.y.sub(Ff.x)))).toVar();
      // (openings: irregular holes in some cells, their outlines warped; a few narrow fissures between)
      const C = dpCellWarped(p.add(7.0), k.mul(1.1)).toVar();
      const keepC = step(one(uLvB.y.mul(0.75)), fract(C.z.mul(6.1))).toVar();
      const rC = fract(C.z.mul(9.7)).mul(0.24).add(0.32).mul(vnoise3(p.mul(k).mul(4.0).add(2.0)).mul(0.6).add(0.7)).toVar();
      const hole = keepC.mul(one(smoothstep(rC.mul(0.75), rC.add(0.02).add(qpx.mul(1.1)), C.x)));
      const gap = C.y.sub(C.x).toVar();
      const fis = uLvB.y.mul(step(0.7, fract(C.z.add(C.w).mul(4.3)))).mul(one(smoothstep(0.0, qpx.mul(1.1).add(0.025), gap))).toVar();
      const cav = dpSat(max(hole, fis)).toVar();
      // (veins: the mould spreading out from the openings into the paste, and threads of it marbling through)
      const vn = one(abs(vnoise3(p.mul(k).mul(2.2).add(vec3(vnoise3(p.mul(k).mul(0.7)), vnoise3(p.mul(k).mul(0.7).add(3.0)), 0.0).mul(0.6))).mul(2.0).sub(1.0)));
      const halo = keepC.mul(one(smoothstep(rC, rC.mul(1.7), C.x.add(vnoise3(p.mul(k).mul(9.0)).sub(0.5).mul(0.08)))));
      const vein = uLvB.x.mul(max(max(halo, fis.mul(0.8)), smoothstep(0.84, 0.96, vn).mul(0.85))).toVar();
      return Lv(vec2(float(0.62).add(crumb.mul(0.25)).sub(cav.mul(0.6)).sub(step0.mul(0.05)).add(vnoise3(vec3(q.mul(0.5), 9.0)).sub(0.5).mul(0.12)),
        float(0.5).add(dpGrit(p.mul(k).mul(16.0), qpx.mul(16.0)).sub(0.5).mul(0.4)).add(vein.mul(0.15).mul(vnoise3(p.mul(k).mul(40.0)).sub(0.5)))),
      Ff.z, cav, vein, step0, vec3(crumb, gap, 0.0));
    }
    // (parmesan: a grana breaks granular, not flat: the face torn into rounded crumbly lumps of every size with sharp
    // creases between, as three octaves of billowed noise (|2n - 1|, each octave turned and stretched a little along
    // the grain) give, no cell outline to repeat; some lumps broken out to leave a hollow; a faint flaking along the
    // grain; over it fine crumbs and grit; the tyrosine crystals small white specks standing a little proud; pinholes)
    const gq = q.mul(vec2(0.8, 1.15)).add(vec2(vnoise3(vec3(q.mul(0.7), 1.0)), vnoise3(vec3(q.mul(0.7), 5.0))).mul(0.35)).toVar();
    const b1 = abs(vnoise3(vec3(gq.mul(1.2), 1.0)).mul(2.0).sub(1.0)).toVar(), b2 = abs(vnoise3(vec3(lvRot(gq, 0.7).mul(2.6), 4.0)).mul(2.0).sub(1.0)).toVar();
    const b3 = mix(0.5, abs(vnoise3(vec3(lvRot(gq, 1.9).mul(5.8), 7.0)).mul(2.0).sub(1.0)), one(smoothstep(0.2, 0.6, qpx.mul(5.8)))).toVar();
    const lump = b1.mul(0.5).add(b2.mul(0.32)).add(b3.mul(0.18)).toVar();
    const hollow = smoothstep(0.62, 0.78, vnoise3(vec3(gq.mul(0.9), 9.0))).mul(smoothstep(0.45, 0.2, b1)).toVar();
    const flake = uLvB.x.mul(0.06).mul(sin(gq.y.mul(1.7).add(vnoise3(vec3(gq.mul(1.2), 4.0)).mul(0.6)).mul(6.2832)));
    const crumb = b3;
    const T = dpCell4(p.mul(k).mul(9.0).add(2.0)).toVar();
    const fade = one(smoothstep(0.2, 0.6, qpx.mul(9.0))).toVar();
    const cr = uLvB.y.mul(smoothstep(0.26, 0.14, T.x)).mul(step(0.6, T.z)).mul(step(T.z, 0.97)).mul(fade).toVar();
    const pin = smoothstep(0.18, 0.1, T.x).mul(step(0.97, T.z)).mul(fade).toVar();
    const facet = uLvB.x.mul(lump.sub(0.45).sub(hollow.mul(0.35))).add(flake);
    return Lv(vec2(float(0.5).add(facet.mul(0.8)).add(vnoise3(vec3(q.mul(0.4), 3.0)).sub(0.5).mul(0.08)),
      float(0.5).add(crumb.sub(0.5).mul(0.3)).add(mix(0.5, vnoise3(p.mul(k).mul(25.0)), one(smoothstep(0.25, 0.6, qpx.mul(25.0)))).sub(0.5).mul(0.3)).add(cr.mul(0.3)).sub(pin.mul(0.5))),
    T.z, cr, hollow, pin, vec3(lump, b2, crumb));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour, roughness and the glint given the shapes c at p: lvColour evaluates them, lvColourOf is handed those
  // the height used, with the pixel's footprint)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N): N => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), ch = c.get('h').toVar();
    const tone = vnoise3(p.mul(k).mul(1.3).add(7.0)).sub(0.5).toVar();
    const fine = mix(0.5, vnoise3(p.mul(k).mul(40.0)), one(smoothstep(0.2, 0.6, qpx.mul(40.0)))).sub(0.5).toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), dust = float(0.0).toVar();
    const gn = vec3(0.0, 0.0, 1.0).toVar(), glint = float(0.0).toVar();
    if (kind === 'crust') {
      // (browned most on the lumps' tops, the ear and the blisters; the bloom inside the cut paler; crackle lines
      // a shade lighter, the inner crust showing; floured in patches)
      const b = uLvA.z.mul(float(1.0).add(ce.y.sub(0.5).mul(0.7)).add(cb.mul(0.5)).add(cc.mul(0.45)).add(tone.mul(0.15).mul(vr)).add(fine.mul(0.12))).toVar();
      b.assign(mix(b, uLvA.z.mul(smoothstep(0.5, 1.0, abs(ce.z)).mul(0.3).add(0.25)), ca));
      col.assign(fdBake(b.sub(ce.x.mul(0.25))).mul(one(crevice.mul(0.25))));
      rough.assign(mix(uLvC.x, 0.85, ca));
      dust.assign(fdDust(p, ch.x, crevice, px));
    } else if (kind === 'laminated') {
      // (egg wash glossy and deepest brown on the crests, fading to pale gold down into the creases where the heat reached
      // less and the wash ran thin, and matte there; each sheet's edge on the flanks a fine darker line with the dough
      // paler between; the flakes' rims browner and their undersides pale)
      const b = uLvA.z.mul(float(0.3).add(smoothstep(0.1, 0.95, ca).mul(0.85)).add(tone.mul(0.15).mul(vr)).add(fine.mul(0.08))).add(cb.mul(0.12)).sub(cc.mul(0.12)).add(ce.x.mul(0.12)).add(ce.z.mul(0.08));
      col.assign(fdBake(b).mul(one(crevice.mul(0.3))).mul(one(cb.mul(0.1))));
      rough.assign(mix(0.8, uLvC.x.mul(0.8), uLvB.z.mul(smoothstep(0.45, 0.9, ca)).mul(one(cc.mul(0.6)))));
      dust.assign(fdDust(p, ch.x, crevice, px));
    } else if (kind === 'crumb') {
      // (creamy crumb; the holes' walls a shade darker and glossy where the starch gelatinised; the odd speck of bran)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.12).mul(vr)).add(ce.x.sub(0.5).mul(0.12))));
      col.assign(mix(col, uLvK1, smoothstep(0.1, 0.8, ca).mul(0.6)));
      const bran = smoothstep(0.9, 0.97, ce.x.add(fine.mul(0.4)));
      col.assign(mix(col, uLvK2, bran.mul(0.6).mul(one(ca))));
      rough.assign(mix(uLvC.x, mix(0.75, 0.22, uLvB.y), max(smoothstep(0.05, 0.4, ca), cb.mul(0.6))));
    } else if (kind === 'biscuit') {
      // (golden, browner on the blisters and round each hole's rim; the holes' insides paler; sugar white, glinting)
      const b = uLvA.z.mul(float(0.6).add(ca.mul(0.9)).add(cb.mul(0.4)).add(ce.y.sub(0.5).mul(0.4)).add(tone.mul(0.25).mul(vr)).add(fine.mul(0.15))).mul(one(cc.mul(0.55)));
      const sg = smoothstep(0.1, 0.5, ce.x).toVar();
      col.assign(mix(fdBake(b).mul(one(crevice.mul(0.2))), vec3(0.95, 0.93, 0.88), sg.mul(0.85)));
      rough.assign(mix(uLvC.x, 0.3, sg));
      const fz = fract(c.get('id').mul(9.7)).toVar();
      gn.assign(normalize(n.add(fract(fz.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(1.2))));
      glint.assign(uLvC.z.mul(sg).mul(step(0.4, fz)));
      dust.assign(fdDust(p, ch.x, crevice, px));
    } else if (kind === 'waffle') {
      // (the ridges darkest where they met the iron; the pockets golden, paler toward their middles; syrup amber,
      // clear and glossy, darker where deep; icing sugar)
      const b = uLvA.z.mul(float(0.95).add(ca.mul(0.3)).add(smoothstep(0.35, 0.15, ce.x).mul(0.2)).add(tone.mul(0.2).mul(vr)).add(fine.mul(0.12)));
      const syr = vec3(0.42, 0.16, 0.03).mul(smoothstep(0.2, 0.0, ce.x).mul(0.6).add(0.7));
      col.assign(mix(fdBake(b).mul(one(crevice.mul(0.2))), syr, cb));
      rough.assign(mix(uLvC.x, 0.06, cb));
      dust.assign(fdDust(p, ch.x, crevice, px).mul(one(cb)));
    } else if (kind === 'rind') {
      // (the rind tan, mottled ochre and brown; the weave's threads a shade darker; cracks dark; the bloom grey-white,
      // the colonies blue-green with paler rims)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.25).mul(vr)).add(ce.y.sub(0.5).mul(0.18)).add(fine.mul(0.1))));
      col.mulAssign(one(ce.x.mul(0.1)));
      col.assign(mix(col, col.mul(0.35), cc));
      col.assign(mix(col, uLvK1.mul(ce.z.mul(0.3).add(0.85)), smoothstep(0.0, 0.8, ca).mul(ce.z.mul(0.25).add(0.75))));
      col.assign(mix(col, mix(uLvK2, uLvK1, smoothstep(0.6, 1.0, ce.z).mul(0.4)), cb));
      col.mulAssign(one(crevice.mul(0.25)));
      rough.assign(mix(uLvC.x, 0.95, max(ca, cb)));
    } else if (kind === 'blue') {
      // (ivory paste, each crumb a shade apart; the mould blue-green, speckled, darkest deep in the openings)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.1).mul(vr)).add(fract(c.get('id').mul(7.3)).sub(0.5).mul(0.06)).add(fine.mul(0.08))));
      const sp = mix(0.5, vnoise3(p.mul(k).mul(30.0)), one(smoothstep(0.2, 0.6, qpx.mul(30.0)))).toVar();
      const mould = mix(uLvK1, uLvK2, smoothstep(0.35, 0.75, sp));
      col.assign(mix(col, mould, dpSat(cb.mul(sp.mul(0.7).add(0.8)))));
      col.assign(mix(col, uLvK2.mul(0.6), ca));
      col.mulAssign(one(crevice.mul(0.2)));
      rough.assign(mix(uLvC.x, 0.85, cb));
    } else {
      // (parmesan: pale straw, warmer and a shade deeper down in the hollows between lumps, the tops of the lumps and
      // crumbs a little paler and drier; each lump a shade apart; crystals white, glinting)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.08).mul(vr)).add(ce.y.sub(0.5).mul(0.06)).add(fine.mul(0.05))));
      col.assign(mix(col, col.mul(vec3(1.0, 0.9, 0.72)), smoothstep(0.3, 0.05, ce.x).mul(0.6).add(cb.mul(0.4))));
      col.assign(mix(col, uLvK2, smoothstep(0.5, 1.0, ce.z).mul(0.12)));
      col.assign(mix(col, uLvK1, ca));
      col.mulAssign(one(cc.mul(0.5)));
      col.mulAssign(one(crevice.mul(0.3)));
      rough.assign(mix(uLvC.x, 0.45, ca));
      const fz = fract(c.get('id').mul(11.3)).toVar();
      gn.assign(normalize(n.add(fract(fz.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(1.1))));
      glint.assign(uLvC.z.mul(smoothstep(0.2, 0.6, ca)).mul(step(0.35, fz)));
    }
    // (a dusting of flour or icing sugar over it all: matte)
    return BkLook(mix(col, uLvK3.mul(fine.mul(0.16).add(0.92)), dust), mix(rough, 0.95, dust), gn, glint);
  };
  const lvColour = Fn(([p, px, crevice, n]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n))
    .setLayout({ name: 'lvColour', type: 'BkLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n]: N[]) => colourOf(c, p, px, crevice, n))
    .setLayout({ name: 'lvColourOf', type: 'BkLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}

/** The bakery look as the harness takes it: a Solid, and for the glinting kinds the facet and its strength. */
export const bakeryLook = (x: N, glints: boolean) => {
  const r = x.toVar('bkLook');
  const solid = Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
  return glints ? { solid, gn: r.get('gn'), glint: vec3(r.get('k')) } : { solid };
};
