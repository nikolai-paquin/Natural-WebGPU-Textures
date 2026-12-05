// Bare skins in TSL: a frog's wet skin, a toad's warts, a bat's wing membrane and a whale's skin with its barnacles
// and scars. The same functions as SKIN_HEIGHT and SKIN_COLOUR in ../glsl/skin.ts, checked against them by the parity
// harness (packages/core/test/parity/skin.parity.ts). V1's define (SK_FROG, SK_TOAD, SK_BATWING, SK_WHALE) is the
// `kind` argument here: only the chosen kind's code is built.
// Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
// V1's globals become members: the frog's clear coat (lvCoat) is worked out from the wetness its shapes keep (e.y),
// and the whale's lvTmp (a barnacle's distance and presence) is the shapes' own member t.
//
// Where the looks come from:
//  - Frog (as Rana temporaria): smooth glandular skin kept wet by mucus, finely granular, with paired dorsolateral
//    folds running down the back; dark spots, some with pale rims; the mucus lying unevenly, so the gloss varies
//    (Duellman & Trueb, "Biology of Amphibians", 1986, ch. 13 on the integument).
//  - Toad (as Bufo bufo): dry keratinised skin covered in warts of every size, each a cluster of granular glands
//    capped with small dark keratinous spicules; large paired parotoid glands behind the head, pitted with the ducts'
//    pores; mottled dark round the warts (Duellman & Trueb 1986; Toledo & Jared, "Cutaneous granular glands and
//    amphibian venoms", Comp. Biochem. Physiol. 1995).
//  - Bat wing: a thin two-layered membrane stretched between the long finger bones, crossed by bundles of elastin
//    and muscle fibres that keep it taut and wrinkle it when furled, with blood vessels branching through it and a
//    few healed punctures (Swartz et al., "Wing structure and the aerodynamic basis of flight in bats", AIAA 2007;
//    Cheney et al., "Membrane muscle function in the compliant wings of bats", Bioinsp. Biomim. 2014). Light comes
//    through it.
//  - Whale skin (as a grey or humpback whale's): smooth, rubbery, finely creased; acorn barnacles (Coronula,
//    Cryptolepas) set in clusters, each a crater with ribbed plates; orange whale lice (cyamids) round them; white
//    scars: parallel rake marks left by orca teeth and pale rings where barnacles fell away; pale mottling (Jones,
//    Swartz & Leatherwood, "The Gray Whale", Academic Press 1984; Rice & Wolman 1971 on barnacle scars).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, exp, abs, atan, sin, cos, sqrt, dot, mod, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpGrit } from './depth';
import { lsq, lvPlane, lvCell2, lvCell4, lvLobe, lvSmax, livingFns } from './living';
import { ckCell } from './crack';
import type { LvUniforms } from './tanned';
import type { LivingContext } from '../living/node';
import type { SkinKind } from '../skin/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The skin's shapes: the living Lv (h, id, a, b, c, e) and t, V1's lvTmp (the whale's barnacle distance and
 * presence, kept for its colour). */
export const SkLv = struct({ h: 'vec2', id: 'float', a: 'float', b: 'float', c: 'float', e: 'vec3', t: 'vec2' }, 'SkLv') as N;
/** The colour as the harness takes it: the colour, the roughness and the clear coat (V1's lvCoat). */
export const SkLook = struct({ color: 'vec3', rough: 'float', coat: 'vec2' }, 'SkLook') as N;

const skCrease = Fn(([n, f, w]: N[]) => dpSat(float(1.0).sub(abs(fract(n.mul(f).add(0.5)).sub(0.5)).div(w))))
  .setLayout({ name: 'skCrease', type: 'float', inputs: [F('n'), F('f'), F('w')] }) as N;

/** One kind's lvAt (its shapes, SkLv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → SkLook. `ctx`
 * gives the depth layer (lvContact reads its map); without it, lvContact is 0, as V1's before the map is baked. */
export function skinFns(kind: SkinKind, u: LvUniforms, ctx: LivingContext = {}) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);
  let contactFn: N = null;
  // (made on first use, inside a function's body, when the depth layer is there to be read)
  const lvContact = (p: N, n: N, R: number): N => {
    if (!ctx.depth) return float(0.0);
    contactFn ??= livingFns(u.uLvD, ctx.depth).lvContact;
    return contactFn(p, n, R);
  };

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    const wq = q.add(vec2(vnoise3(vec3(q.mul(0.4), 1.0)), vnoise3(vec3(q.mul(0.4), 4.0))).mul(0.35)).toVar();
    if (kind === 'frog') {
      // (fine granules; two dorsolateral folds along the back, raised, broken here and there; spots, some pale-rimmed)
      const G = ckCell(wq.mul(7.0), 0.95, 0.25, 2.0).toVar(), o = G.get('o').toVar();
      const gk = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(9.0)));
      const lo = length(o).toVar();
      const gd = lo.div(max(lo.add(G.get('f').x), 1e-4)).toVar();
      const gran = mix(0.6, sqrt(dpSat(float(1.0).sub(gd.mul(gd)))), gk).toVar();
      const xr = pl.x.mul(1.3).add(vnoise3(vec3(pl.mul(1.5), 3.0)).mul(0.18));
      const ridge = exp(lsq(abs(fract(xr).sub(0.5)).sub(0.32).div(0.05)).negate()).mul(uLvB.y)
        .mul(smoothstep(0.25, 0.45, vnoise3(vec3(pl.mul(2.0), 6.0)))).toVar();
      const S = lvCell2(wq.mul(0.8).add(3.0)).toVar(), Sz = S.get('f').z.toVar(), o2 = S.get('o').toVar();
      const R = fract(Sz.mul(7.0)).mul(0.18).add(0.2).toVar();
      const sd = length(o2.mul(vec2(1.0, fract(Sz.mul(3.0)).mul(0.4).add(0.8)))).add(vnoise3(vec3(q.mul(3.0), Sz.mul(9.0))).sub(0.5).mul(0.06)).toVar();
      const there = step(fract(Sz.mul(13.0)), uLvB.x).toVar();
      const spot = there.mul(smoothstep(R, R.sub(0.04), sd)).toVar();
      const halo = there.mul(step(0.5, fract(Sz.mul(5.0)))).mul(smoothstep(R.add(0.09), R.add(0.03), sd)).mul(float(1.0).sub(spot));
      const wet = uLvB.w.mul(smoothstep(0.3, 0.7, vnoise3(p.mul(1.6).add(2.0)).add(vnoise3(p.mul(7.0)).mul(0.2))));
      return SkLv(vec2(lump.mul(0.2).add(0.5).add(ridge.mul(0.35)), uLvB.z.mul(0.22).mul(gran.sub(0.6)).add(0.5)),
        Sz, gran, spot, halo, vec3(ridge, wet, 0.0), vec2(0.0));
    }
    if (kind === 'toad') {
      // (warts in uneven cells, some cells left as plain granular skin; tiny dark spicules on each wart's top; parotoid
      // glands as large pitted bulges)
      // (warts on jittered sites, many small and a few large, each with a lobed outline and its own height, some barely
      // risen; a second, finer set in the gaps and crowding the large ones, so they cluster and overlap. Each is the same
      // skin swollen: a low skirt round its foot, joined to the dome by a fillet (lvSmax), the skin creased radially
      // where it is drawn up into it)
      const W = lvCell2(wq).toVar(), Wf = W.get('f').toVar(), Wz = Wf.z.toVar(), o = W.get('o').toVar();
      const R = fract(Wz.mul(19.0)).mul(0.22).add(0.15).toVar();
      const ang = atan(o.y, o.x).toVar();
      const lob = lvLobe(ang, Wz).mul(0.15).add(1.0);
      const r = length(o.mul(vec2(1.0, fract(Wz.mul(2.7)).mul(0.3).add(0.85)))), d = r.div(R.mul(lob)).toVar();
      const there = step(fract(Wz.mul(7.0)), uLvB.x.mul(0.5).add(0.45)).toVar();
      const hw = smoothstep(0.15, 0.4, R).mul(0.55).add(0.45).mul(fract(Wz.mul(3.3)).mul(0.55).add(0.55)).toVar();
      // (the skin a wart draws up round it fades out before its cell's edge, so neighbouring cells meet without a seam;
      // the wart itself only at the very edge, so a large one crowded by its neighbour is pressed flat there, not cut)
      const ef = smoothstep(0.0, 0.35, Wf.y.sub(Wf.x)).toVar(), cf = smoothstep(0.0, 0.05, Wf.y.sub(Wf.x)).toVar();
      const core = pow(dpSat(float(1.0).sub(d.mul(d))), 0.9).mul(hw), skirt = hw.mul(0.28).mul(lsq(dpSat(float(1.0).sub(d.sub(0.6).div(1.0)))));
      const wart = there.mul(lvSmax(core.mul(cf), skirt.mul(ef), hw.mul(0.35).mul(ef))).mul(smoothstep(2.2, 0.9, d)).toVar();
      const W2 = lvCell4(wq.mul(2.3).add(5.0)).toVar(), W2f = W2.get('f').toVar(), o3 = W2.get('o').toVar();
      const d2 = length(o3).div(fract(W2f.z.mul(11.0)).mul(0.14).add(0.16).mul(lvLobe(atan(o3.y, o3.x), W2f.z).mul(0.12).add(1.0))).toVar();
      const h2 = step(fract(W2f.z.mul(5.0)), uLvB.x.mul(0.2).add(0.05)).mul(fract(W2f.z.mul(3.0)).mul(0.2).add(0.18)).mul(smoothstep(0.0, 0.3, W2f.y.sub(W2f.x)));
      const small = h2.mul(lvSmax(pow(dpSat(float(1.0).sub(d2.mul(d2))), 0.9), lsq(dpSat(float(1.0).sub(d2.sub(0.6).div(0.8)))).mul(0.25), 0.35)).mul(smoothstep(2.0, 0.9, d2));
      wart.assign(max(wart, small));
      // (on some, the skin creased toward the foot where it is drawn up, the creases broken and uneven)
      const wrink = there.mul(ef).mul(step(fract(Wz.mul(29.0)), 0.55)).mul(smoothstep(0.8, 1.0, d)).mul(smoothstep(1.6, 1.15, d))
        .mul(smoothstep(-0.2, 0.6, lvLobe(ang.mul(1.7), Wz.mul(3.0))))
        .mul(cos(ang.mul(13.0).add(Wz.mul(40.0)).add(lvLobe(ang.mul(2.0), Wz).mul(2.0))).mul(0.5).add(0.5));
      // (spicules and pores looked up only where there can be any: the lookups are dear and most of the skin has neither)
      const spic = float(0.0).toVar(), pore = float(0.0).toVar();
      If((there.mul(cf).greaterThan(0.0) as N).and(d.lessThan(0.6)), () => {
        spic.assign(step(0.75, vnoise3(vec3(q.mul(7.0), Wz.mul(11.0)))).mul(smoothstep(0.6, 0.2, d)).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(7.0)))));
      });
      const gn = vnoise3(vec3(pl.x.mul(1.2), pl.y.mul(0.6), 8.0)).add(vnoise3(vec3(pl.mul(4.0), 2.0)).mul(0.15)).toVar();
      const gland = uLvB.y.mul(smoothstep(0.62, 0.74, gn)).toVar();
      If(gland.greaterThan(0.0), () => {
        const Pc = lvCell2(q.mul(2.5).add(7.0)).toVar();
        pore.assign(gland.mul(smoothstep(0.16, 0.08, length(Pc.get('o')))).mul(step(0.4, fract(Pc.get('f').z.mul(3.0)))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(2.5)))));
      });
      const grit = dpGrit(vec3(q.mul(3.0), 1.0), qpx.mul(3.0));
      return SkLv(vec2(lump.mul(0.18).add(0.5).add(wart.sub(0.25).mul(0.4)).add(smoothstep(0.62, 0.8, gn).mul(0.3).mul(uLvB.y)),
        float(0.5).add(grit.sub(0.5).mul(0.35).mul(float(1.0).sub(wart.mul(0.45)))).add(spic.mul(0.2)).sub(pore.mul(0.4))
          .sub(wrink.mul(0.1).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(9.0)))))),
      Wz, wart, spic, gland, vec3(d, pore, there.mul(ef)), vec2(0.0));
    }
    if (kind === 'batwing') {
      // (finger bones as long rods; elastin bundles crossing the membrane between them, wavering; vessels branching;
      // healed punctures)
      const xb = pl.x.mul(k).mul(0.8).add(pl.y.mul(k).mul(0.15 * 0.35)).add(vnoise3(vec3(pl.mul(0.8), 1.0)).mul(0.08)).toVar();
      const lane = floor(xb).toVar(), fb = fract(xb).sub(0.5).sub(hash31(vec3(lane, 1.0, 2.0)).sub(0.5).mul(0.15)).toVar();
      const bw = hash31(vec3(lane, 3.0, 2.0)).mul(0.5).add(0.7).mul(0.06);
      const bt = abs(fb).div(bw).toVar();
      const joint = exp(lsq(fract(pl.y.mul(k).mul(0.18).add(hash31(vec3(lane, 5.0, 1.0)))).sub(0.5)).div(0.004).negate()).toVar();
      const bone = uLvB.x.mul(sqrt(dpSat(float(1.0).sub(bt.mul(bt).div(joint.mul(0.8).add(1.0)))))).toVar();
      const fk = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(5.0)));
      const fa = pl.y.mul(k).mul(2.5).add(vnoise3(vec3(pl.mul(k).mul(0.6), 4.0)).mul(0.8)).add(fb.mul(0.3));
      const fibre = sin(fa.mul(6.2832)).mul(0.5).add(0.5).mul(smoothstep(0.35, 0.6, vnoise3(vec3(pl.mul(k).mul(vec2(0.4, 1.5)), 7.0)).add(0.2))).mul(fk).toVar();
      const wr = vnoise3(vec3(pl.mul(k).mul(vec2(2.0, 0.6)), 5.0)).toVar();
      const vq0 = vec3(pl.mul(k).mul(1.4), 2.0).toVar();
      const vq = vq0.add(vec3(vnoise3(vq0.mul(0.6)), vnoise3(vq0.mul(0.6).add(3.0)), 0.0).mul(0.5)).toVar();
      const vn = vnoise3(vq);
      const vessel = uLvB.z.mul(float(1.0).sub(smoothstep(0.0, qpx.mul(0.02).add(0.025), abs(vn.sub(0.5))))).mul(smoothstep(0.3, 0.55, vnoise3(vq.mul(0.5).add(9.0)))).toVar();
      const H = lvCell2(q.mul(0.9).add(4.0)).toVar(), Hz = H.get('f').z.toVar();
      const hd = length(H.get('o'));
      const scar = step(fract(Hz.mul(9.0)), uLvB.w.mul(0.6)).mul(exp(lsq(hd.sub(0.08).div(0.035)).negate())).mul(float(1.0).sub(bone)).toVar();
      return SkLv(vec2(lump.mul(0.12).add(0.5).add(bone.mul(0.45)).add(wr.sub(0.5).mul(0.08)),
        float(0.5).add(uLvB.y.mul(0.6).mul(fibre.sub(0.5)).mul(float(1.0).sub(bone))).add(vessel.mul(0.12)).add(scar.mul(0.2))),
      Hz, bone, fibre, vessel, vec3(scar, wr, joint), vec2(0.0));
    }
    // (whale) (fine creases in two families; barnacles in clusters, each a ribbed crater; lice round them; rake scars
    // in parallel sets; rings where barnacles fell away; pale mottling)
    const cr1 = skCrease(vnoise3(vec3(pl.mul(k).mul(vec2(0.6, 2.2)), 1.0)), 5.0, 0.06), cr2 = skCrease(vnoise3(vec3(pl.mul(k).mul(vec2(2.4, 0.5)), 2.0)), 4.0, 0.05);
    const crease = max(cr1, cr2.mul(0.5)).mul(0.6).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(8.0)))).toVar();
    // (the barnacles, Coronula, sit sunk in the skin, which grows up round them in a collar: each shell a ribbed crown
    // standing out of that collar, joined to it by a fillet (lvSmax); sizes from young to old, outlines a little
    // lobed, some barely out of the skin; all of it faded before the cell's edge so neighbours meet without a seam)
    const B = lvCell2(wq.mul(2.2).add(1.0)).toVar(), Bf = B.get('f').toVar(), Bz = Bf.z.toVar(), o2 = B.get('o').toVar();
    const ang = atan(o2.y, o2.x).toVar();
    const R = fract(Bz.mul(7.0)).mul(0.24).add(0.2).mul(lvLobe(ang, Bz).mul(0.08).add(1.0));
    const bd = length(o2).div(R).toVar();
    const clus = smoothstep(0.5, 0.62, vnoise3(vec3(q.mul(0.35), 3.0)).add(uLvB.x.mul(0.5)).sub(0.2)).toVar();
    const ef = smoothstep(0.0, 0.2, Bf.y.sub(Bf.x)).toVar();
    const there = clus.mul(step(fract(Bz.mul(13.0)), 0.85)).mul(ef).toVar();
    const rise = fract(Bz.mul(3.1)).mul(0.45).add(0.55).toVar();
    const isB = there.mul(smoothstep(1.0, 0.85, bd)).toVar();
    const cone = rise.mul(min(dpSat(float(1.0).sub(bd)).mul(1.6), 0.85));
    const collar = rise.mul(0.12).add(0.18).mul(lsq(dpSat(float(1.0).sub(bd.sub(0.75).div(0.75)))));
    const ribs = cos(ang.mul(12.0).add(Bz.mul(20.0)).add(vnoise3(vec3(o2.mul(8.0), Bz)).mul(3.0))).mul(0.5).add(0.5).toVar();
    const crater = smoothstep(0.32, 0.2, bd.add(ribs.sub(0.5).mul(0.08)));
    const barn = there.mul(lvSmax(cone.mul(ribs.mul(0.2).mul(smoothstep(1.0, 0.8, bd)).add(0.8)), collar, 0.12).sub(rise.mul(0.7).mul(crater))).mul(smoothstep(1.9, 1.2, bd)).toVar();
    // (the lice looked up only where there can be any, round a cluster and off the shells)
    const lice = smoothstep(0.35, 0.55, clus).mul(float(1.0).sub(isB)).mul(uLvB.z).toVar();
    If(lice.greaterThan(0.0), () => {
      const Lc = lvCell2(q.mul(9.0).add(5.0)).toVar();
      lice.mulAssign(step(fract(Lc.get('f').z.mul(7.0)), 0.4).mul(smoothstep(0.24, 0.14, length(Lc.get('o').mul(vec2(1.0, 1.7))))));
    });
    // (rakes: in some coarse cells, three or four parallel lines at the cell's own angle, over a stretch)
    const Rk = lvCell2(q.mul(0.9).add(9.0)).toVar(), Rz = Rk.get('f').z.toVar(), o4 = Rk.get('o').toVar();
    const ra = Rz.mul(6.2832).toVar();
    const rd = vec2(cos(ra), sin(ra)).toVar();
    const along = dot(o4, rd).toVar(), across = dot(o4, vec2(rd.y.negate(), rd.x)).toVar();
    const nl = floor(fract(Rz.mul(5.0)).mul(2.0)).add(3.0).toVar();
    const sp = fract(Rz.mul(3.0)).mul(0.02).add(0.05).toVar();
    const lines = step(fract(Rz.mul(11.0)), uLvB.y).mul(step(abs(across), sp.mul(0.5).mul(nl)))
      .mul(float(1.0).sub(smoothstep(0.15, 0.32, abs(along).add(vnoise3(vec3(across.mul(30.0), Rz.mul(9.0), 1.0)).sub(0.5).mul(0.08)))));
    const rake = lines.mul(float(1.0).sub(smoothstep(0.003, qpx.mul(0.6).add(0.008), abs(fract(across.div(sp).add(mod(nl, 2.0).mul(0.5))).sub(0.5)).mul(sp)))).toVar();
    const ring = float(1.0).sub(clus).mul(ef).mul(step(fract(Bz.mul(23.0)), uLvB.y.mul(0.2))).mul(exp(lsq(bd.sub(0.6).div(0.08)).negate()))
      .mul(smoothstep(0.35, 0.6, vnoise3(vec3(ang.mul(1.5), Bz.mul(9.0), 1.0)))).toVar();
    return SkLv(vec2(lump.mul(0.15).add(0.5).add(barn.mul(0.55)).sub(rake.mul(0.08)),
      float(0.5).sub(crease.mul(0.18).mul(float(1.0).sub(isB))).add(isB.mul(0.15).mul(ribs.sub(0.5))).sub(rake.mul(0.1)).add(ring.mul(0.08)).add(lice.mul(0.1))),
    Bz, barn, isB, lice, vec3(rake, ring, crease), vec2(bd, there));
  }).setLayout({ name: 'lvAt', type: 'SkLv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), coat = vec2(1.0, 0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3)).toVar();
    if (kind === 'frog') {
      // (olive-brown, mottled; the folds paler; dark spots, pale rims round some; the granules' tops a touch lighter)
      col.assign(uLvK0.mul(mot.mul(0.35).add(0.8)));
      col.assign(mix(col, uLvK2, ce.x.mul(0.2)));
      col.assign(mix(col, uLvK2, cc.mul(0.7)));
      col.assign(mix(col, uLvK1.mul(h.mul(0.3).mul(vr).add(0.8)), cb));
      col.mulAssign(ca.mul(0.12).add(0.92));
      rough.assign(mix(uLvC.x, 0.25, ce.y));
      // (the mucus lying unevenly: V1's lvCoat, set with the shapes from their wetness)
      coat.assign(vec2(ce.y.mul(0.75).add(0.25), float(1.0).sub(ce.y).mul(0.25)));
    } else if (kind === 'toad') {
      // (dull olive-brown, the same skin and its mottling running over the warts; dark blotches round the feet of some,
      // broken and fading out into the skin; the crowns warmer, the lower flanks and the creases at the foot darker;
      // spicules dark; the glands paler, their pores dark)
      const d = ce.x, on = ce.z;
      const blot = step(0.6, fract(cid.mul(17.0))).mul(on).mul(smoothstep(0.2, 0.9, d)).mul(smoothstep(1.9, 1.0, d)).toVar();
      If(blot.greaterThan(0.0), () => { blot.mulAssign(smoothstep(0.25, 0.65, vnoise3(p.mul(k).mul(2.5).add(cid.mul(9.0))))); });
      col.assign(uLvK0.mul(mot.mul(0.4).add(0.78)).mul(h.mul(0.2).mul(vr).add(0.9)));
      col.assign(mix(col, uLvK1, blot.mul(0.5)));
      col.assign(mix(col, uLvK2, smoothstep(0.2, 0.7, ca).mul(0.35).mul(float(1.0).sub(blot.mul(0.6)))));
      col.mulAssign(float(1.0).sub(on.mul(0.22).mul(smoothstep(0.45, 0.95, d)).mul(smoothstep(1.35, 0.95, d))));
      col.mulAssign(float(1.0).sub(lvContact(p, n, 0.07).mul(0.55)));
      col.assign(mix(col, mix(uLvK0, uLvK2, 0.5).mul(1.1), cc.mul(0.5)));
      col.assign(mix(col, uLvK3, max(cb.mul(0.8), ce.y)));
      rough.assign(mix(uLvC.x, 0.95, cb));
    } else if (kind === 'batwing') {
      // (dark brown-grey membrane, a little paler on the fibres; bones paler; vessels dark red-brown; scars pale)
      col.assign(uLvK0.mul(mot.mul(0.25).add(0.85)).mul(cb.mul(0.2).add(0.9)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.3).add(0.8)), smoothstep(0.0, 0.5, ca)));
      col.assign(mix(col, uLvK2, cc.mul(0.75)));
      col.assign(mix(col, uLvK1.mul(1.1), ce.x.mul(0.6)));
    } else {
      // (slate grey, pale mottling; white scars; barnacles cream-grey, their craters dark; lice orange)
      const mo = uLvB.w.mul(smoothstep(0.55, 0.75, vnoise3(p.mul(1.2).add(5.0)).add(vnoise3(p.mul(6.0)).mul(0.25)))).toVar();
      col.assign(uLvK0.mul(mot.mul(0.25).add(0.85)));
      col.assign(mix(col, mix(uLvK0, uLvK1, 0.55), mo));
      col.assign(mix(col, uLvK1, max(ce.x.mul(0.85), ce.y.mul(0.7))));
      // (the shell cream-grey, its lower flanks and its foot darker, the crater dark; the skin's mottling carried onto
      // it faintly; a pale stained ring on the collar where the base plate spreads under the skin; dirt in the crease
      // round the foot)
      const bt = c.get('t').toVar();
      const bc = mix(uLvK2, uLvK0, vnoise3(p.mul(40.0)).mul(0.35).add(mo.mul(0.2))).mul(h.mul(0.35).add(0.7)).mul(mot.mul(0.3).add(0.8)).toVar();
      bc.mulAssign(float(1.0).sub(smoothstep(0.55, 0.95, bt.x).mul(0.3)));
      col.assign(mix(col, mix(uLvK0, uLvK1, 0.3).mul(mot.mul(0.3).add(0.85)),
        bt.y.mul(0.4).mul(smoothstep(0.88, 1.0, bt.x)).mul(smoothstep(1.35, 1.08, bt.x)).mul(smoothstep(0.3, 0.6, vnoise3(p.mul(k).mul(4.0).add(cid.mul(7.0)))))));
      col.assign(mix(col, mix(bc, uLvK0.mul(0.15), smoothstep(0.1, -0.2, ca)), cb));
      col.mulAssign(float(1.0).sub(lvContact(p, n, 0.07).mul(0.6)));
      col.assign(mix(col, uLvK3.mul(mot.mul(0.4).add(0.8)), cc));
      rough.assign(mix(uLvC.x, 0.9, max(cb, cc)));
    }
    return SkLook(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), coat);
  };
  const lvColour = Fn(([p, px, crevice, n]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n))
    .setLayout({ name: 'lvColour', type: 'SkLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n]: N[]) => colourOf(c, p, crevice, n))
    .setLayout({ name: 'lvColourOf', type: 'SkLook', inputs: [{ name: 'c', type: 'SkLv' }, V3('p'), F('crevice'), V3('n')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
