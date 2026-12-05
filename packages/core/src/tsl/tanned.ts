// Leathers whose surface is more than grain, in TSL: the same functions as TANNED_HEIGHT and TANNED_COLOUR in
// ../glsl/tanned.ts, checked against them by the parity harness (packages/core/test/parity/tanned.parity.ts). V1's
// define (TN_OSTRICH, TN_TOOLED) is the `kind` argument here: only the chosen kind's code is built.
// Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// Where the looks come from:
//  - Ostrich leather: the quill follicles of the bird's back stay in the tanned skin as raised round bumps ("crowns"),
//    each with the hole where the feather grew, dense in the crown area and sparser toward the flanks, over a fine
//    pebbled grain; the dye pools in the holes and the bumps burnish with use (Covington, "Tanning Chemistry: The
//    Science of Leather", RSC 2009, ch. 1 on skin structure; Haines, "The Fibre Structure of Leather", 1981).
//  - Tooled leather: vegetable-tanned leather, cased (dampened) and cut with a swivel knife along the design's
//    outlines, the background beside each cut pressed down with a beveller so the design stands up, the background
//    matted with a stippling tool, the design's veins cut lighter and a few seeder stamps punched; then antiqued, the
//    dark stain left in the cuts and the hollows and wiped off the high places (Stohlman, "How to Carve Leather",
//    Craftool 1952). The design here is the contours of a warped noise (its outlines), with scrolls (spiral cuts)
//    round some points, so the cuts flow and close on themselves as carved scrollwork does; distance to a contour is
//    the noise over its gradient's length, so the cuts keep their width.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, mix as mix_, smoothstep, step, clamp, max as max_, pow, exp, atan, select } from 'three/tsl';
import { vnoise3 } from './noise';
import { dpLumps } from './depth';
import { Lv, Solid, solidInit, lsq, lvPlane, lvCell2, ckCell, livingFns } from './living';
import type { TannedKind } from '../tanned/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The living harness's uniforms (living/node.ts makes them; the parity cases give their own). */
export interface LvUniforms { uLvA: N; uLvB: N; uLvC: N; uLvD: N; uLvK0: N; uLvK1: N; uLvK2: N; uLvK3: N }

const tnField = Fn(([q]: N[]) => {
  const w = q.add(vec2(vnoise3(vec3(q.mul(0.45), 1.0)), vnoise3(vec3(q.mul(0.45), 2.0))).mul(0.5)).toVar();
  return vnoise3(vec3(w.mul(0.8), 3.0)).mul(0.65).add(vnoise3(vec3(w.mul(1.7), 5.0)).mul(0.35));
}).setLayout({ name: 'tnField', type: 'float', inputs: [{ name: 'q', type: 'vec2' }] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. */
export function tannedFns(kind: TannedKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);
  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'ostrich') {
      // (follicles at uneven sites, kept where the crown's density allows; each a dome with its hole; a ring of
      // pulled skin round it; pebbled grain between)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.3), 1.0)), vnoise3(vec3(q.mul(0.3), 4.0))).mul(0.3));
      const Q = ckCell(wq, 0.95, 0.2, 2.0).toVar(), Qz = Q.get('f').z.toVar(), o = Q.get('o').toVar();
      const dens = mix(0.35, 1.0, smoothstep(0.3, 0.7, vnoise3(vec3(q.mul(0.07), 1.0)).add(uLvB.y.sub(0.5).mul(0.2))));
      const there = step(fract(Qz.mul(7.0)), uLvB.x.mul(dens)).toVar();
      const R = fract(Qz.mul(3.0)).mul(0.1).add(0.3).mul(vr.mul(0.2).add(0.9)).toVar();
      const r = length(o.mul(vec2(1.0, fract(Qz.mul(5.0)).mul(0.2).add(0.9)))).toVar();
      const bump = there.mul(pow(dpSat(float(1.0).sub(lsq(r.div(R)))), 0.8)).toVar();
      const hole = there.mul(smoothstep(R.mul(0.28), R.mul(0.14), r)).toVar();
      const pull = there.mul(exp(lsq(r.sub(R.mul(1.15)).div(R.mul(0.06).add(0.02))).negate())).toVar();
      const G = ckCell(q.mul(3.5).add(7.0), 0.9, 0.25, 5.0).get('f').toVar();
      const gk = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(4.0)));
      const grain = float(1.0).sub(smoothstep(0.0, 0.08, G.x)).mul(gk).mul(uLvB.z).toVar();
      return Lv(vec2(lump.mul(0.15).add(0.5).add(bump.mul(0.35)).sub(hole.mul(0.5)),
        float(0.5).sub(grain.mul(0.25).mul(float(1.0).sub(bump))).sub(pull.mul(0.15))),
      Qz, bump, hole, grain, vec3(pull, there, r.div(max(R, 1e-3))));
    }
    // (the design's outlines as the field's contour; the background beside them bevelled down and matted; veins cut
    // lighter inside the design; scrolls; seeder stamps)
    const Fq = tnField(q).toVar(), e = 0.04;
    const gF = vec2(tnField(q.add(vec2(e, 0.0))).sub(Fq), tnField(q.add(vec2(0.0, e))).sub(Fq)).div(e);
    const gl = max(length(gF), 0.05).toVar(), L = 0.5;
    const dist = Fq.sub(L).div(gl).toVar();
    const cw = qpx.mul(0.5).add(0.035).toVar();
    const cut = exp(lsq(dist.div(cw)).negate()).toVar();
    const design = smoothstep(-0.02, 0.02, dist).toVar();
    const bev = smoothstep(-0.28, -0.02, dist).mul(float(1.0).sub(design)).toVar();
    // (veins: lighter cuts along two inner contours, broken)
    const dv1 = Fq.sub(L + 0.09).div(gl), dv2 = Fq.sub(L + 0.18).div(gl);
    const vk = smoothstep(0.4, 0.6, vnoise3(vec3(q.mul(1.2), 4.0)));
    const vein = max(exp(lsq(dv1.div(cw.mul(0.6))).negate()), exp(lsq(dv2.div(cw.mul(0.6))).negate())).mul(vk).mul(design).toVar();
    // (scrolls: a spiral cut round some points, inside the design)
    const S = lvCell2(q.mul(0.7).add(3.0)).toVar(), Sz = S.get('f').z.toVar(), o2 = S.get('o').toVar();
    const sr = length(o2).toVar(), sa = atan(o2.y, o2.x);
    const spR = fract(Sz.mul(7.0)).mul(0.15).add(0.4).toVar();
    const turn = select(fract(Sz.mul(3.0)).greaterThan(0.5), 1.0, -1.0);
    const spiral = step(fract(Sz.mul(5.0)), uLvB.w).mul(smoothstep(spR, spR.sub(0.05), sr))
      .mul(exp(lsq(fract(sr.mul(7.0).sub(sa.div(6.2832).mul(turn))).sub(0.5).div(0.12)).negate()));
    const scroll = spiral.mul(design).toVar();
    // (matting: a stipple of small pits over the background)
    const M = lvCell2(q.mul(14.0).add(1.0)).get('o');
    const mk = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(14.0)));
    const mat = float(1.0).sub(design).mul(float(1.0).sub(smoothstep(0.15, 0.32, length(M)))).mul(mk).mul(uLvB.x).toVar();
    // (seeder stamps: small rings in the design)
    const Sd = lvCell2(q.mul(3.0).add(8.0)).toVar();
    const seed = design.mul(step(fract(Sd.get('f').z.mul(9.0)), uLvB.z.mul(0.5)))
      .mul(exp(lsq(length(Sd.get('o')).sub(0.12).div(0.04)).negate())).mul(step(0.08, dist)).toVar();
    // (the bevel pressed deepest against the cut, rising to the background's level away from it)
    const hdes = mix(float(0.36).sub(smoothstep(-0.28, -0.02, dist).mul(0.14)), 0.75, design);
    const vs = vein.mul(0.6).add(scroll.mul(0.8));
    return Lv(vec2(lump.mul(0.1).add(0.5).add(hdes.sub(0.5).mul(0.5)).sub(cut.mul(0.3)),
      float(0.5).sub(vs.mul(0.35)).sub(mat.mul(0.3)).sub(seed.mul(0.3)).add(vnoise3(p.mul(40.0)).sub(0.5).mul(0.06))),
    Sz, design, cut.add(vs), mat, vec3(bev, seed, dist));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(c.get('id').mul(7.3));
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    if (kind === 'ostrich') {
      // (dyed hide, mottled; the bumps a shade darker where the dye took, their tops burnished; holes dark; grain
      // lines darker)
      col.assign(uLvK0.mul(mot.mul(0.3).add(0.82)));
      col.assign(mix(col, uLvK1, smoothstep(0.1, 0.8, ca).mul(0.35).mul(h.mul(0.3).mul(vr).add(0.7))));
      col.assign(mix(col, uLvK2, uLvB.w.mul(0.5).mul(smoothstep(0.6, 1.0, ca))));
      col.assign(mix(col, uLvK3, cb.mul(0.85)));
      col.assign(mix(col, uLvK1.mul(0.8), cc.mul(0.5)));
      rough.assign(mix(uLvC.x, uLvC.x.mul(0.55), uLvB.w.mul(smoothstep(0.4, 1.0, ca))));
    } else {
      // (tan leather; the antique stain dark in the cuts, the bevels and the matted background, wiped off the design's
      // high places, which are burnished)
      const stain = uLvB.y.mul(dpSat(cb.mul(0.85).add(float(1.0).sub(ca).mul(0.6)).add(ce.x.mul(0.4)).add(cc.mul(0.6)).add(ce.y.mul(0.5))));
      col.assign(uLvK0.mul(mot.mul(0.25).add(0.85)));
      col.assign(mix(col, uLvK2, ca.mul(0.35).mul(smoothstep(0.1, 0.6, ce.z)).mul(mot.mul(0.4).add(0.6))));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.3).add(0.8)), stain));
      col.assign(mix(col, uLvK3, dpSat(cb).mul(0.6).mul(uLvB.y)));
      rough.assign(mix(uLvC.x.mul(0.75), 0.85, float(1.0).sub(ca)));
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
