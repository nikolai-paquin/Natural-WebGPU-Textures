// Fitted interior surfaces, in TSL: the same functions as INTERIOR_HEIGHT and INTERIOR_COLOUR in ../glsl/interior.ts,
// checked against them by the parity harness (packages/core/test/parity/interior.parity.ts). V1's define (IN_CONCRETE,
// IN_EPOXY, IN_TILE, IN_LINO, IN_VINYL, IN_CHALK, IN_WHITE, IN_SAND, IN_PAPER, IN_CORK) is the `kind` argument here:
// only the chosen kind's code is built. Worked out in the object's own coordinates, in the plane q = (x + 0.7 z,
// y - 0.45 z) turned to the direction, their relief drawn by the shared depth layer. Every kind takes the shared scuffs
// (tsl/made.ts): dark rubber strokes and dulled traffic paths.
// The kinds and where their looks come from:
//  - Polished concrete: the slab ground with diamond tooling until the fine aggregate is cut through flush ("salt and
//    pepper" to "fine aggregate" exposure, Concrete Polishing Association of America, "Polished Concrete Guide"), then
//    densified and burnished; the power trowel's blades leave overlapping arcs of darker, glossier paste; the paste
//    mottled; pinholes where air was trapped; hairline shrinkage cracks that wander and stop (ACI 302.1R, "Guide to
//    Concrete Floor and Slab Construction", on plastic shrinkage and crazing).
//  - Epoxy floor: a pigmented base coat with vinyl chips broadcast into it, then a thick clear coat (ASTM/flooring
//    trade "flake system"); the chips lie at different depths under the clear, so they shift against one another as the
//    view moves (refraction through a layer, Snell's law); the coat slightly orange-peeled, scuffed and hazed in paths.
//  - Terrazzo tile: precast tiles cut from a terrazzo block, ground and honed (not polished), set with grout joints;
//    each tile its own piece of the block, a little out of level with its neighbours (lippage), its arrises softened
//    and chipped here and there (National Terrazzo & Mosaic Association, "Terrazzo Specification and Design Guide").
//  - Linoleum: linseed oil, wood flour, cork and pigment granules calendered onto jute, so coloured granules are drawn
//    out into the streaked "jaspé" and marbled pattern along the line of the rollers (Walton's process; Simpson,
//    "Linoleum", Shire 2008), with a satin factory finish.
//  - Vinyl planks: a printed wood décor under a clear wear layer, the grain embossed in register with the print, a
//    micro-bevel at each joint; a plank's print is one of only a handful, so the same plank comes round again, which is
//    the giveaway against real wood.
//  - Chalkboard: a matte painted board whose tooth abrades the chalk; erased writing leaves a grey haze of chalk dust
//    dragged into broad arcs by the eraser, and ghosts of old writing; the most rubbed parts polished smoother.
//  - Whiteboard: a glossy enamelled or melamine face that dry-erase marker never quite leaves: ghosts of old writing in
//    each ink, streaks from wiping, smudges and fingerprints that dull the gloss; the enamel's orange peel shows in the
//    reflection.
//  - Sandpaper: abrasive grains (fused aluminium oxide, angular and sharp-edged) held in a resin bond on paper,
//    electrostatically stood on end (FEPA, "Coated abrasives" standards on grit sizes); facets glint; used paper loaded
//    with pale swarf between the grains; a crease where it was folded, the grit shed along it.
//  - Wallpaper: a printed ogee trellis with a medallion in each, in a half-drop repeat, on paper fibre; embossed where
//    printed; the strips butt-jointed, the pattern a little out of match and the seam lifting (as hung: Oman & Hamilton,
//    "Wallpapers: A History and Illustrated Catalogue", 1982, on repeats and drops).
//  - Cork pinboard: cork granules bonded and pressed flat (agglomerated cork, Gil, "Cork composites: a review",
//    Materials 2009); pin holes clustered where notices were pinned; the board faded by light except where paper
//    covered it, which leaves sharper-edged richer rectangles.
// How V1's globals map here: the colour returns an InLook holding the colour and roughness with V1's lvCoat (coat),
// lvGn (gn, object space) and lvGlint (glint); the entry hands them to the harness. V1's loops over 2 * uDpOne layers
// (uDpOne is always 1) are two layers written out; a layer's sums (1.0 + 1.3 L and the like) are left to the shader,
// as V1 had them, since one folded here in double precision can land a float away and move a cell's edge.
// Written for this project from the sources cited; no third-party shader code.
import * as T from 'three/tsl';
import { Fn, If, struct } from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { dpLumps, dpCell4, dpCellWarped } from './depth';
import { Lv, lsq, lvPlane, lvCell2, lvRot, livingFns } from './living';
import { mdLine, mdCrack, mdScuff } from './made';
import type { LvUniforms } from './tanned';
import type { InteriorKind } from '../interior/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const { float, vec2, vec3, mix, max, min, dot, abs, fract, floor, sin, cos, sqrt, length, pow, mod, atan, sign, normalize, smoothstep, step, clamp, select }: N = T;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** What an interior colour gives: the Solid's colour and roughness (the rest are solidInit's), and V1's globals:
 * coat (lvCoat), gn (lvGn, object space) and glint (lvGlint). */
export const InLook = struct({ color: 'vec3', rough: 'float', coat: 'vec2', gn: 'vec3', glint: 'float' }, 'InLook') as N;

// Handwriting, no letters: in rows one unit high, a pen line wandering up and down as a cursive hand does, broken
// into words; x along, its strength 0 to 1 (f the pixel in q's units).
/** inScript(q, f, w, seed) → 0..1. */
export const inScript = Fn(([q, f, w, seed]: N[]) => {
  const row = floor(q.y).toVar(), y = fract(q.y).sub(0.5).toVar(), hr = hash31(vec3(row, seed, 1.0)).toVar();
  const x = q.x.add(hr.mul(40.0)).toVar();
  const word = smoothstep(0.32, 0.38, vnoise3(vec3(x.mul(0.9), row, seed)));
  const line = step(0.25, hr).mul(smoothstep(0.0, 0.4, vnoise3(vec3(x.mul(0.08), row, seed.add(3.0)))));
  // (the pen's height: a loop every letter, its pace and size wandering; the slope from the main term's derivative)
  const fr = hr.mul(3.0).add(9.0).toVar();
  const ph = x.mul(fr).add(vnoise3(vec3(x.mul(0.7), row, seed)).mul(5.0)).add(vnoise3(vec3(x.mul(2.3), row, seed.add(5.0))).mul(2.0)).toVar();
  const amp = lsq(vnoise3(vec3(x.mul(2.3), row, seed.add(1.0)))).mul(0.2).add(0.06).toVar();
  const y0 = amp.mul(sin(ph)).add(vnoise3(vec3(x.mul(0.4), row, seed.add(2.0))).mul(0.12));
  const s = amp.mul(cos(ph)).mul(fr).mul(1.4).toVar();
  return mdLine(y.sub(y0).div(sqrt(s.mul(s).add(1.0))), w, f).mul(word).mul(line);
}).setLayout({ name: 'inScript', type: 'float', inputs: [V2('q'), F('f'), F('w'), F('seed')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → InLook and
 * lvColourOf (c, p, px, crevice, n, v) → InLook. */
export function interiorFns(kind: InteriorKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p.mul(1.2), px.mul(1.2)).sub(0.5).toVar();
    if (kind === 'concrete') {
      // (fine aggregate cut flush, rounded stones of many sizes at two scales; pinholes; the trowel's arcs; hairline cracks)
      const A = dpCell4(p.mul(k).add(vec3(lump, lump.negate(), 0.0).mul(0.6).mul(k).mul(0.2))).toVar();
      const rad = fract(A.z.mul(5.3)).mul(0.28).add(0.3).toVar();
      const agg = step(float(1.0).sub(uLvB.x), fract(A.z.mul(3.3))).mul(float(1.0).sub(smoothstep(rad.sub(0.04).sub(qpx), rad.add(0.02), A.x))).toVar();
      // (the smaller stones in the gaps: the second-nearest cell's distance, so no second search is needed)
      const e2 = A.y.sub(A.x).toVar();
      const A2z = fract(A.w.mul(7.31).add(floor(A.y.mul(9.0)).mul(0.17))).toVar();
      const agg2 = step(0.35, fract(A2z.mul(3.7))).mul(step(fract(A2z.mul(3.7)), 0.93)).mul(smoothstep(0.06, qpx.add(0.1), e2))
        .mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(2.6)))).mul(step(0.5, A.x.div(max(rad, 1e-3))))
        .mul(smoothstep(0.55, 0.62, vnoise3(p.mul(k).mul(2.6).add(9.0)))).toVar();
      const aid = A.z.toVar();
      If(agg2.greaterThan(agg), () => { agg.assign(agg2); aid.assign(A2z); });
      agg.mulAssign(float(1.0).sub(smoothstep(0.4, 0.9, qpx)));
      const sn = vnoise3(p.mul(k).mul(9.0).add(1.0)).toVar();
      const fade9 = float(1.0).sub(smoothstep(0.25, 0.7, qpx.mul(9.0))).toVar();
      const sand = smoothstep(0.72, 0.8, sn).mul(fade9).toVar();
      // (pinholes: the few small-aggregate cells not holding a stone)
      const pit = smoothstep(0.86, 0.9, sn).mul(smoothstep(0.75, 0.8, vnoise3(p.mul(k).mul(4.0).add(2.0)))).mul(fade9).toVar();
      // (one arc of the trowel's sweep in each cell of a coarse grid, centred in it, so no search is needed)
      const bq = pl.mul(0.9).toVar(), bc = floor(bq), o = fract(bq).sub(0.5).toVar();
      const bz = hash31(vec3(bc, 6.0)).toVar();
      const r = length(o).toVar(), R = fract(bz.mul(7.0)).mul(0.12).add(0.3);
      const an = atan(o.y, o.x).div(6.2832).add(0.5), a0 = fract(bz.mul(5.3));
      const fa = fract(an.sub(a0)).toVar();
      const arc = smoothstep(0.0, 0.08, fa).mul(smoothstep(0.6, 0.45, fa));
      const band = float(1.0).sub(smoothstep(0.04, 0.12, abs(r.sub(R))));
      const stri = mix(0.5, sin(r.mul(260.0).add(bz.mul(30.0))).mul(0.5).add(0.5), float(1.0).sub(smoothstep(0.2, 0.6, px.mul(0.9 * 40.0))));
      const burn = band.mul(arc).mul(stri.mul(0.3).add(0.7)).mul(uLvB.y).toVar();
      const cr = float(0.0).toVar();
      If(uLvB.z.greaterThan(0.0), () => { cr.assign(uLvB.z.mul(mdCrack(pl.mul(1.4), px.mul(1.4), 0.003))); });
      return Lv(vec2(lump.mul(0.3).add(0.5).sub(cr.mul(0.35)),
        float(0.5).sub(pit.mul(0.7)).add(sand.mul(0.05).mul(float(1.0).sub(agg))).add(agg.mul(0.04)).sub(cr.mul(0.3)).sub(burn.mul(0.04))),
      aid, agg, burn, cr, vec3(pit, sand, fract(sn.mul(31.0))));
    }
    if (kind === 'epoxy') {
      // (a thick clear coat: gently undulating, orange-peeled, a few trapped bubbles; the flakes are under it, in the colour)
      const peel = mix(0.5, vnoise3(p.mul(k).mul(1.6)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(1.6)))).toVar();
      const P = dpCell4(p.mul(k).mul(1.5).add(7.0)).toVar();
      const pit = step(0.93, P.z).mul(float(1.0).sub(smoothstep(0.05, qpx.mul(1.5).add(0.09), P.x))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(1.5)))).toVar();
      return Lv(vec2(lump.mul(0.2).add(0.5), uLvB.z.mul(0.25).mul(peel.sub(0.5)).add(0.5).sub(pit.mul(0.5))), 0.0, 0.0, 0.0, 0.0, vec3(pit, peel, 0.0));
    }
    if (kind === 'tile') {
      // (square tiles in a grout grid, each its own cut of the block, a little out of level; chips in a cement matrix)
      const ti = floor(q).toVar(), tf = fract(q).sub(0.5).toVar();
      const th = hash31(vec3(ti, 4.1)).toVar();
      const gw = uLvB.y.mul(0.03).add(0.006);
      const m = max(abs(tf.x), abs(tf.y)).toVar();
      const ed = float(0.5).sub(m);
      const along = select(abs(tf.x).greaterThan(abs(tf.y)), tf.y, tf.x);
      const spall = smoothstep(0.72, 0.9, vnoise3(vec3(along.mul(9.0), th.mul(50.0), select(m.greaterThan(0.0), sign(tf.x.add(tf.y)), 0.0)))).mul(0.035).toVar();
      const edf = ed.sub(gw).sub(spall).toVar();
      const tile = smoothstep(0.0, qpx.add(0.004), edf).toVar();
      const arris = smoothstep(0.0, qpx.add(0.03), edf).toVar();
      const lip = uLvB.z.mul(th.sub(0.5).mul(0.5).add(dot(tf, vec2(fract(th.mul(7.0)), fract(th.mul(13.0))).sub(0.5)).mul(0.6)));
      const pc = p.add(vec3(th.mul(17.0), fract(th.mul(3.0)).mul(29.0), 0.0));
      const cf = k.mul(mix(14.0, 4.0, uLvB.x)).toVar();
      const A = dpCellWarped(pc, cf).toVar();
      const cg = fract(A.z.mul(5.3)).mul(0.25).add(0.06).toVar();
      const chip = step(0.12, fract(A.z.mul(3.1))).mul(smoothstep(cg, cg.add(0.05).add(px.mul(cf)), A.y.sub(A.x))).mul(float(1.0).sub(smoothstep(0.3, 0.7, px.mul(cf)))).toVar();
      const grit = mix(0.5, vnoise3(p.mul(cf).mul(4.0)), float(1.0).sub(smoothstep(0.2, 0.6, px.mul(cf).mul(4.0)))).toVar();
      return Lv(vec2(lip.mul(0.35).add(0.45).mul(arris).add(0.22).add(lump.mul(0.08)),
        tile.mul(chip.mul(0.03).add(grit.sub(0.5).mul(0.06).mul(float(1.0).sub(chip)))).add(0.5).add(float(1.0).sub(tile).mul(0.25).mul(grit.sub(0.5)))),
      A.z, tile, chip, arris, vec3(th, grit, spall.mul(30.0)));
    }
    if (kind === 'lino') {
      // (coloured granules drawn out along the rollers into streaks, warped; fine flecks)
      const s = q.mul(vec2(float(1.0).div(uLvB.y.mul(5.0).add(1.0)), 1.0)).toVar();
      const w = s.add(vec2(vnoise3(vec3(s.mul(0.5), 1.0)), vnoise3(vec3(s.mul(0.5), 2.0))).mul(0.9))
        .add(vec2(vnoise3(vec3(s.mul(2.0), 3.0)), vnoise3(vec3(s.mul(2.0), 5.0))).mul(0.25)).toVar();
      const G = lvCell2(w.mul(vec2(1.0, 2.2))).get('f').toVar();
      const soft = smoothstep(0.0, qpx.mul(2.2).add(0.12), G.y.sub(G.x));
      const fleck = mix(0.5, vnoise3(p.mul(k).mul(18.0)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(18.0)))).toVar();
      return Lv(vec2(lump.mul(0.25).add(0.5), fleck.sub(0.5).mul(0.12).add(0.5).add(vnoise3(p.mul(k).mul(6.0)).sub(0.5).mul(0.05))),
        G.z, soft, fleck, 0.0, vec3(vnoise3(vec3(w.mul(0.3), 8.0)), 0.0, 0.0));
    }
    if (kind === 'vinyl') {
      // (planks a unit / scale wide, five widths long, rows staggered; a printed grain, one of a few prints, embossed in
      // register; a micro-bevel at each joint)
      const row = floor(q.y).toVar(), fy = fract(q.y).toVar(), hr = hash31(vec3(row, 2.0, 0.0));
      const plen = 5.0, sx = q.x.div(plen).add(hr.mul(7.0)).toVar(), cl = floor(sx), fx = fract(sx).toVar();
      const pid = hash31(vec3(row, cl, 5.0)).toVar(), pr = floor(pid.mul(mix(3.0, 12.0, uLvB.w))).toVar();
      const ed = min(min(fx, float(1.0).sub(fx)).mul(plen), min(fy, float(1.0).sub(fy)));
      const bw = uLvB.z.mul(0.05).add(0.01);
      const bev = smoothstep(0.0, bw.add(qpx), ed).toVar();
      const uu = vec2(fx.mul(plen), fy).add(vec2(pr.mul(3.17), fract(pr.mul(0.37)).mul(9.0))).toVar();
      const ring = uu.y.mul(4.0).add(vnoise3(vec3(uu.x.mul(0.22), uu.y.mul(0.8), pr)).mul(1.6)).add(vnoise3(vec3(uu.x.mul(1.1), uu.y.mul(3.0), pr.add(2.0))).mul(0.35)).toVar();
      const f1 = qpx.mul(4.0 * 6.0);
      const late = mix(0.35, pow(sin(ring.mul(6.2832)).mul(0.5).add(0.5), 4.0), float(1.0).sub(smoothstep(0.3, 1.0, f1))).toVar();
      const pore = mix(0.5, vnoise3(vec3(uu.x.mul(3.0), uu.y.mul(70.0), pr)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(70.0)))).toVar();
      const knot = smoothstep(0.9, 0.97, vnoise3(vec3(uu.mul(vec2(1.2, 4.0)), pr.add(9.0)))).mul(step(0.6, fract(pr.mul(0.71))));
      return Lv(vec2(lump.mul(0.12).add(0.5).add(bev.sub(1.0).mul(0.2)),
        uLvB.y.mul(late.sub(0.35).mul(0.3).mul(bev).add(pore.sub(0.5).mul(0.15))).add(0.5)
          .add(vnoise3(p.mul(k).mul(30.0)).sub(0.5).mul(0.1).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(30.0)))))),
      pr, bev, late, knot, vec3(pore, pid, ring));
    }
    if (kind === 'chalk' || kind === 'white') {
      // (the board's face: tooth (chalk) or orange peel (enamel); old writing, wiping, fresh writing)
      const tooth = mix(0.5, vnoise3(p.mul(k).mul(40.0)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(40.0)))).toVar();
      const peel = vnoise3(p.mul(k).mul(1.3).add(4.0)).toVar();
      const ghost = inScript(q, qpx, 0.035, 1.0);
      const sw = vec2(q.x.mul(0.25), q.y.mul(0.9)).toVar();
      const wipe = smoothstep(0.45, 0.75, vnoise3(vec3(sw, 5.0)).add(vnoise3(vec3(sw.mul(3.0), 6.0)).mul(0.25)));
      const streak = mix(0.5, vnoise3(vec3(q.x.mul(0.4), q.y.mul(35.0), 7.0)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(35.0))));
      const fresh = inScript(q.mul(0.8).add(vec2(0.0, 0.3)), qpx.mul(0.8), 0.03, 9.0).mul(step(float(1.0).sub(uLvB.z), hash31(vec3(floor(q.y.mul(0.8).add(0.3)), 9.0, 2.0)))).toVar();
      const h = kind === 'chalk'
        ? vec2(lump.mul(0.1).add(0.5), tooth.sub(0.5).mul(0.2).add(0.5).add(fresh.mul(0.12).mul(tooth)))
        : vec2(lump.mul(0.06).add(0.5), peel.sub(0.5).mul(0.3).add(0.5).add(tooth.sub(0.5).mul(0.04)));
      return Lv(h, hash31(vec3(floor(q.y), 1.0, 3.0)), ghost.mul(uLvB.y), wipe.mul(uLvB.x), fresh, vec3(tooth, streak, peel));
    }
    if (kind === 'sand') {
      // (angular grains, each a pyramid of three facets turned its own way, in two layers, in a resin bond; loading
      // between them in patches; a crease where the grit is shed)
      const H = float(0.0).toVar(), id = float(0.0).toVar(), gd = vec2(0.0).toVar();
      for (let L = 0; L < 2; L++) {
        const C = lvCell2(q.mul(float(L).mul(0.35).add(1.0)).add(L * 5.3)).toVar(), Cz = C.get('f').z.toVar();
        const a0 = fract(Cz.mul(3.7)).mul(6.2832).toVar(), sz = vr.mul(0.2).mul(fract(Cz.mul(7.1))).add(0.48);
        const l = C.get('o').div(sz).toVar();
        const best = float(0.0).toVar(), bd = vec2(1.0, 0.0).toVar();
        for (let j = 0; j < 3; j++) {
          const a = a0.add(2.094 * j).add(fract(Cz.mul(11.0 + j * 7.0)).sub(0.5).mul(0.5)).toVar();
          const d = vec2(cos(a), sin(a)).toVar();
          const t = dot(l, d).toVar();
          If(t.greaterThan(best), () => { best.assign(t); bd.assign(d); });
        }
        const h = float(1.0).sub(best).mul(fract(Cz.mul(5.9)).mul(0.3).add(0.8)).sub(0.1 * L).toVar();
        If(h.greaterThan(H), () => { H.assign(h); id.assign(Cz); gd.assign(bd); });
      }
      const t = dot(pl, vec2(0.83, 0.55)).mul(0.6).add(vnoise3(vec3(pl.mul(2.0), 1.0)).mul(0.2).mul(0.1));
      const crease = uLvB.y.mul(float(1.0).sub(smoothstep(0.015, px.add(0.035), abs(fract(t).sub(0.5)).div(0.6)))).toVar();
      H.mulAssign(float(1.0).sub(crease));
      const load = uLvB.x.mul(smoothstep(0.55, 0.8, vnoise3(p.mul(1.7).add(3.0)).add(vnoise3(p.mul(6.0)).mul(0.3)))).toVar();
      const bond = load.mul(0.25).add(0.18).toVar();
      const on = step(bond, H);
      return Lv(vec2(lump.mul(0.1).add(0.5).sub(crease.mul(0.2)), max(H, bond).mul(0.75).add(0.15).sub(crease.mul(0.1))), id, on, load, crease, vec3(gd, H));
    }
    if (kind === 'paper') {
      // (an ogee trellis and a medallion in each, in a half-drop; strips with seams, the pattern out of match across them)
      const strip = floor(pl.x.mul(0.5).add(0.3)).toVar(), sf = fract(pl.x.mul(0.5).add(0.3)).toVar();
      const g = q.add(vec2(0.0, uLvB.z.mul(0.06).mul(hash31(vec3(strip, 3.0, 1.0)).sub(0.5)))).toVar();
      const cx = floor(g.x);
      g.y.addAssign(mod(cx, 2.0).mul(0.5));
      const cw = cos(g.x.mul(6.2832)).mul(0.22).toVar(), sl = sqrt(lsq(sin(g.x.mul(6.2832)).mul(1.38)).add(1.0)).toVar();
      const da = fract(g.y.add(cw)).sub(0.5).div(sl), db = fract(g.y.sub(cw)).sub(0.5).div(sl);
      const trellis = max(mdLine(da, 0.025, qpx), mdLine(db, 0.025, qpx)).toVar();
      const m0 = vec2(fract(g.x.add(0.5)).sub(0.5), fract(g.y).sub(0.5)).toVar(), m1 = vec2(fract(g.x).sub(0.5), fract(g.y.add(0.5)).sub(0.5)).toVar();
      const m = select(dot(m0, m0).lessThan(dot(m1, m1)), m0, m1).toVar();
      // (the medallion's ink printed a little out of register with the rest)
      const mr = m.sub(vec2(0.014, 0.009).mul(uLvB.w)).toVar();
      const r = length(m.mul(vec2(1.0, 0.8))).toVar(), rr = length(mr.mul(vec2(1.0, 0.8))), an = atan(mr.y, mr.x).toVar();
      const rose = float(1.0).sub(smoothstep(0.0, qpx.add(0.01), rr.sub(0.11).sub(cos(an.mul(6.0)).mul(0.04)))).toVar();
      const ring = mdLine(r.sub(0.05), 0.012, qpx).add(mdLine(r.sub(0.17).sub(cos(an.mul(12.0)).mul(0.015)), 0.01, qpx)).toVar();
      const fib = mix(0.5, vnoise3(vec3(p.x.mul(k).mul(60.0), p.y.mul(k).mul(15.0), p.z.mul(k).mul(30.0))), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(60.0)))).toVar();
      const emb = mix(0.5, sin(q.x.mul(90.0)).add(sin(q.y.mul(90.0))).mul(0.25).add(0.5), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(15.0)))).toVar();
      const se = min(sf, float(1.0).sub(sf)).mul(2.0).toVar();
      const seam = uLvB.z.mul(float(1.0).sub(smoothstep(0.0, px.add(0.002), se))).toVar();
      const lift = uLvB.z.mul(float(1.0).sub(smoothstep(0.0, 0.03, se))).mul(smoothstep(0.4, 0.7, vnoise3(vec3(pl.y.mul(1.5), strip, 2.0))));
      const ink = max(trellis, max(rose, ring));
      return Lv(vec2(lump.mul(0.1).add(0.5).add(lift.mul(0.4)),
        uLvB.y.mul(ink.mul(0.3).add(emb.sub(0.5).mul(0.12))).add(0.5).add(fib.sub(0.5).mul(0.12)).sub(seam.mul(0.5))),
      strip, trellis, rose, ring, vec3(fib, seam, emb));
    }
    // cork
    // (pressed granules of many sizes, flat-topped, small voids between; pin holes in clusters; sheltered rectangles)
    const H = float(0.0).toVar(), id = float(0.0).toVar();
    for (let L = 0; L < 2; L++) {
      const C = lvCell2(q.mul(float(L).mul(1.3).add(1.0)).add(L * 2.9)).get('f').toVar();
      const e = C.y.sub(C.x);
      const h = smoothstep(0.0, qpx.mul(float(L).mul(1.3).add(1.0)).add(0.12), e).mul(fract(C.z.mul(7.3)).mul(0.25).add(0.75)).add(0.05 * L).toVar();
      If(h.greaterThan(H), () => { H.assign(h); id.assign(C.z); });
    }
    const voids = uLvB.z.mul(float(1.0).sub(smoothstep(0.0, 0.25, H))).toVar();
    const P = dpCell4(p.mul(14.0)).toVar();
    const zone = smoothstep(0.5, 0.75, vnoise3(p.mul(1.4).add(6.0))).toVar();
    const pin = zone.mul(step(float(1.0).sub(uLvB.x.mul(0.6)), P.z)).mul(float(1.0).sub(smoothstep(0.07, px.mul(14.0).add(0.1), P.x))).mul(float(1.0).sub(smoothstep(0.4, 0.9, px.mul(14.0)))).toVar();
    const rc = floor(pl.mul(0.8).add(1.7)), ro = fract(pl.mul(0.8).add(1.7)).sub(0.5).toVar();
    const Rz = hash31(vec3(rc, 8.0)).toVar();
    const hs = vec2(fract(Rz.mul(3.1)).mul(0.15).add(0.22), fract(Rz.mul(5.7)).mul(0.15).add(0.25));
    ro.subAssign(vec2(fract(Rz.mul(11.0)), fract(Rz.mul(17.0))).sub(0.5).mul(0.2));
    const dq = abs(ro).sub(hs).toVar();
    const sheet = step(float(1.0).sub(uLvB.y), fract(Rz.mul(9.1))).mul(float(1.0).sub(smoothstep(-0.01, px.add(0.01), max(dq.x, dq.y))));
    return Lv(vec2(lump.mul(0.12).add(0.5), H.mul(0.4).add(0.25).sub(voids.mul(0.25)).sub(pin.mul(0.6))), id, H, pin, sheet, vec3(voids, zone, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const pl = lvTurn(lvPlane(p)).toVar();
    const h1 = fract(cid.mul(13.7)).toVar(), h2 = fract(cid.mul(7.3)).toVar();
    const mottOf = () => vnoise3(p.mul(1.3).add(2.0)).mul(0.6).add(vnoise3(p.mul(4.1)).mul(0.4));
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), coat = vec2(1.0, 0.0).toVar();
    let gn: N = vec3(0.0, 0.0, 1.0), glint: N = float(0.0);
    if (kind === 'concrete') {
      // (mottled paste; each fine aggregate its own stone; sand specks; burnished arcs darker and glossier; cracks and
      // pinholes dark)
      const mott = mottOf().toVar();
      col.assign(uLvK0.mul(mott.sub(0.5).mul(0.22).mul(vr.add(0.5)).add(0.92)));
      const ag = mix(uLvK1, uLvK2, h1.mul(h1)).mul(h2.mul(0.5).add(0.75));
      col.assign(mix(col, ag, ca));
      col.assign(mix(col, select(fract(ce.z.mul(5.1)).lessThan(0.6), uLvK3, uLvK2), ce.y.mul(0.7).mul(float(1.0).sub(ca))));
      col.mulAssign(float(1.0).sub(cb.mul(0.14)));
      col.assign(mix(col, uLvK0.mul(0.32), min(1.0, cc.mul(0.9).add(ce.x.mul(0.8)))));
      rough.assign(uLvC.x.sub(cb.mul(0.1)).add(ce.x.mul(0.45)).add(cc.mul(0.35)).add(mott.sub(0.5).mul(0.1)).sub(ca.mul(0.04)));
    } else if (kind === 'epoxy') {
      // (the flakes under the clear coat, two layers at two depths, seen through it refracted: each layer looked up where
      // the refracted view meets it, so they slide against each other as the view moves)
      const vt = v.sub(n.mul(dot(v, n))).toVar();
      const vz = max(dot(v, n), 0.25).toVar();
      col.assign(uLvK0.mul(mottOf().sub(0.5).mul(0.12).add(0.92)));
      for (let L = 0; L < 2; L++) {
        const pp = p.sub(vt.div(vz.mul(1.5)).mul(uLvB.y).mul(float(1.0).sub(float(L).mul(0.6)).mul(0.03)));
        const fk = k.mul(float(L).mul(0.4).add(1.0)).toVar();
        const C = lvCell2(lvTurn(lvPlane(pp)).mul(fk).add(L * 5.1)).toVar(), Cz = C.get('f').z.toVar();
        If(fract(Cz.mul(3.7)).lessThanEqual(uLvB.x), () => {
          const l = lvRot(C.get('o'), fract(Cz.mul(5.1)).mul(6.2832)).div(fract(Cz.mul(7.7)).mul(0.25).add(0.3)).toVar();
          const d = max(abs(l.x).mul(1.15), abs(l.y)).add(abs(l.x.add(l.y.mul(fract(Cz.mul(9.0)).sub(0.5)))).mul(0.18)).add(vnoise3(vec3(l.mul(2.5), Cz.mul(30.0))).sub(0.5).mul(0.22));
          const fm = float(1.0).sub(smoothstep(0.8, px.mul(fk).mul(3.0).add(0.84), d));
          const pick = fract(Cz.mul(13.1)).toVar();
          const fc = select(pick.lessThan(0.4), uLvK1, select(pick.lessThan(0.75), uLvK2, uLvK3));
          col.assign(mix(col, fc.mul(fract(Cz.mul(17.0)).mul(0.3).add(0.85)), fm));
        });
      }
      col.assign(mix(col, col.mul(0.6), ce.x));
      coat.assign(vec2(1.0, ce.x.mul(0.25)));
    } else if (kind === 'tile') {
      // (each tile's matrix a shade apart; chips by their stone; the grout darker and grey; spalled arrises paler; honed)
      const th = ce.x;
      const mtx = uLvK0.mul(fract(th.mul(31.0)).sub(0.5).mul(0.14).mul(vr.add(0.5)).add(0.92).add(ce.y.sub(0.5).mul(0.08)));
      const ch = select(h1.lessThan(0.35), uLvK1, select(h1.lessThan(0.65), uLvK2, select(h1.lessThan(0.85), uLvK3, mix(uLvK0, vec3(1.0), 0.6)))).mul(h2.mul(0.36).add(0.82));
      col.assign(mix(mtx, ch, cb));
      const grout = mix(uLvK0, vec3(0.45, 0.44, 0.42), 0.6).mul(ce.y.mul(0.2).add(0.62));
      col.assign(mix(grout, col, ca));
      col.assign(mix(col.mul(1.08), col, cc));
      rough.assign(mix(0.92, uLvC.x.sub(cb.mul(0.06)).add(ce.y.sub(0.5).mul(0.06)).add(float(1.0).sub(cc).mul(0.1)), ca));
    } else if (kind === 'lino') {
      // (each granule streak one of three colours, contrast as marbling asks; flecks; satin)
      const g = mix(uLvK0, select(h1.lessThan(0.5), uLvK0, select(h1.lessThan(0.8), uLvK1, uLvK2)), uLvB.x);
      col.assign(mix(uLvK0, g, ca.mul(smoothstep(0.2, 0.5, fract(cid.mul(5.3)).add(ce.x.mul(0.2))))).mul(ce.x.sub(0.5).mul(0.12).add(0.94)));
      col.assign(mix(col, uLvK3, smoothstep(0.7, 0.85, cb).mul(0.6)));
      rough.assign(uLvC.x.add(mottOf().sub(0.5).mul(0.06)));
    } else if (kind === 'vinyl') {
      // (the printed grain: late wood darker, a knot, fine pores; the bevel darker; a satin wear layer)
      const pv = fract(cid.mul(0.618)).sub(0.5);
      col.assign(uLvK0.mul(pv.mul(0.16).mul(vr.add(0.4)).add(1.0).add(sin(ce.z.mul(0.7)).mul(0.06))));
      col.assign(mix(col, uLvK1, uLvB.x.mul(cb.mul(0.75).add(smoothstep(0.6, 0.8, ce.x).mul(0.25)))));
      col.assign(mix(col, uLvK2, cc.mul(0.7)));
      col.assign(mix(col.mul(0.55), col, ca));
      rough.assign(uLvC.x.add(cb.sub(0.35).mul(0.1).mul(uLvB.y)));
    } else if (kind === 'chalk') {
      // (the board, its ghosts and wiped haze in chalk grey, fresh chalk broken by the tooth; rubbed places smoother)
      col.assign(uLvK0.mul(mottOf().sub(0.5).mul(0.1).add(0.95)));
      const haze = mix(uLvK0, uLvK1, 0.22);
      col.assign(mix(col, haze, cb.mul(ce.y.mul(0.45).add(0.55))));
      col.assign(mix(col, mix(uLvK0, uLvK1, 0.35), ca));
      const chalk = cc.mul(smoothstep(0.35, 0.6, ce.x.add(0.1))).toVar();
      col.assign(mix(col, uLvK1.mul(ce.x.mul(0.2).add(0.85)), chalk));
      rough.assign(uLvC.x.sub(cb.mul(0.15).mul(ce.y)).add(chalk.mul(0.15)));
    } else if (kind === 'white') {
      // (white enamel; ghosts in the three inks, faint; wipe streaks a grey film; fresh ink; smudges and prints dull it)
      col.assign(uLvK0.mul(mottOf().sub(0.5).mul(0.04).add(0.97)));
      const ink = select(h1.lessThan(0.45), uLvK1, select(h1.lessThan(0.75), uLvK2, uLvK3)).toVar();
      col.assign(mix(col, mix(uLvK0, ink, 0.4), ca));
      col.assign(mix(col, col.mul(vec3(0.9, 0.91, 0.93)), cb.mul(ce.y.mul(0.6).add(0.4))));
      col.assign(mix(col, ink, cc));
      const Fc = lvCell2(pl.mul(2.0).add(4.0)).toVar(), Fz = Fc.get('f').z.toVar();
      const fl = lvRot(Fc.get('o'), Fz.mul(6.2832)).div(vec2(0.09, 0.12)).toVar();
      const fr = length(fl).toVar();
      const print = step(0.6, fract(Fz.mul(7.3))).mul(float(1.0).sub(smoothstep(0.8, 1.0, fr)))
        .mul(mix(0.5, sin(fr.mul(40.0).add(fl.x.mul(6.0))).mul(0.5).add(0.5), float(1.0).sub(smoothstep(0.2, 0.6, px.mul(2.0 * 40.0 * 0.12))))).toVar();
      rough.assign(uLvC.x.add(print.mul(0.25)).add(cb.mul(0.12).mul(ce.y)).add(cc.mul(0.1)));
      coat.assign(vec2(1.0, print.mul(0.35).add(cb.mul(0.15)).add(cc.mul(0.2))));
    } else if (kind === 'sand') {
      // (grit each a shade apart, facets glinting; the bond darker and glossier; loading pale; the crease's paper)
      col.assign(uLvK0.mul(h2.mul(vr.add(0.4)).mul(0.5).add(0.75)));
      const bond = mix(uLvK1, uLvK2, cb.mul(0.85));
      col.assign(mix(bond, col, ca));
      col.assign(mix(col, uLvK2.mul(1.05), cc.mul(0.8).mul(float(1.0).sub(ca))));
      rough.assign(mix(mix(0.45, 0.9, cb), uLvC.x, ca));
      gn = normalize(n.add(vec3(ce.xy, 0.0).mul(1.4)));
      glint = uLvC.z.mul(ca).mul(step(0.3, h1)).mul(float(1.0).sub(cb));
    } else if (kind === 'paper') {
      // (the ground, the trellis and the medallion each in its own ink, the medallion's ink a little out of register; the
      // fibre; the seam's shadow)
      const mott = mottOf().toVar();
      col.assign(uLvK0.mul(ce.x.sub(0.5).mul(0.08).add(0.96)));
      col.assign(mix(col, uLvK1, uLvB.x.mul(ca).mul(float(0.9).sub(mott.mul(0.15)))));
      col.assign(mix(col, uLvK2, uLvB.x.mul(max(cb, cc)).mul(float(0.85).sub(mott.mul(0.2)))));
      col.assign(mix(col, uLvK3, cc.mul(0.5)));
      col.mulAssign(float(1.0).sub(ce.y.mul(0.5)));
      rough.assign(uLvC.x.sub(uLvB.y.mul(0.1).mul(max(ca, cb))));
    } else {
      // (each granule a shade of tan; voids dark; pin holes dark; the face faded paler but where paper sheltered it)
      col.assign(mix(uLvK1, uLvK0, h2.mul(0.6).add(0.4)).mul(h1.mul(0.3).mul(vr.add(0.4)).add(0.85)));
      col.assign(mix(col, uLvK2, step(0.85, h1).mul(0.4)));
      col.assign(mix(col, uLvK2.mul(0.5), ce.x));
      col.assign(mix(col.mul(1.15).add(0.04), col.mul(0.85), cc));
      col.assign(mix(col, vec3(0.03), cb));
    }
    // (the scuffs, shared: dark rubber strokes and dulled paths)
    const sf = mdScuff(pl, px, uLvA.z).toVar();
    col.assign(mix(col, vec3(0.035), sf.x.mul(0.65)));
    rough.addAssign(sf.y.mul(0.2).add(sf.x.mul(0.15)));
    coat.y.addAssign(sf.y.mul(0.18).add(sf.x.mul(0.12)));
    return InLook(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.03, 1.0), coat, gn, glint);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'InLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'InLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
