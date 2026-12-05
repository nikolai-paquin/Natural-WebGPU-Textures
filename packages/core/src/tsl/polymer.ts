// Plastics and films in TSL: the same functions as POLYMER_HEIGHT and POLYMER_COLOUR in ../glsl/polymer.ts, checked
// against them by the parity harness (packages/core/test/parity/polymer.parity.ts). V1's define (PL_SILICONE …
// PL_TYRE) is the `kind` argument here: only the chosen kind's code is built. Soft moulded silicone and thin latex,
// cellular foams (open-cell foam, a kitchen sponge, expanded polystyrene, bubble wrap), films (holographic foil,
// crinkled mylar), and ribbed and extruded things (corrugated plastic board, a 3D print's layers, a tyre's tread).
// Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
// V1's globals lvGlowK, lvGn, lvGlint and lvClear are members of the colour's PlLook here; the grating's period
// (V1's mdPitch) is worked out again from the uniforms by the entry's flash.
// The kinds and where their looks come from:
//  - Silicone: a cast elastomer, translucent, its face taking the mould's fine spark-eroded texture; the parting line
//    where the mould's halves met a thin raised line with ragged flash; silicone holds static and picks up lint and
//    dust (Brydson, "Plastics Materials", 7th ed. 1999, ch. 29 on silicones; Rosato, "Injection Molding Handbook", on
//    parting lines and flash).
//  - Latex: dipped natural rubber, thin and glossy where stretched, wrinkled where slack; dusted with talc or starch
//    against tack, which lies as a powdery bloom wiped off where handled (Blackley, "Polymer Latices", 2nd ed. 1997).
//  - Open-cell foam: polyurethane cells whose membranes have burst, leaving a net of struts meeting at Plateau
//    borders; cut, the face shows the struts and, through the open windows, the cells behind (Gibson & Ashby,
//    "Cellular Solids", 2nd ed. 1997, ch. 2).
//  - Sponge: a coarse cellulose or polyurethane sponge, pores of many sizes in a wide spread, the walls between them
//    themselves porous.
//  - Expanded polystyrene: pre-expanded beads fused in a mould, pressed into polyhedra against each other, a fine
//    groove where two beads meet; each bead's skin smooth over its own tiny cells; where it was broken, beads torn
//    open showing the cells inside (Gibson & Ashby 1997; Klempner & Sendijarevic, "Handbook of Polymeric Foams", 2004).
//  - Bubble wrap: two films laminated with air sealed in thermoformed domes in a hexagonal pattern; each dome a clear
//    shell over whatever lies behind, dark round its steep wall where the light is turned away, bright on top; some
//    popped flat and crinkled.
//  - Holographic foil: a metallised film embossed with a diffraction grating (the grating equation, tsl/made.ts), its
//    grooves turned zone by zone so the rainbow moves across the foil as the view or the light moves; soft dents.
//  - Mylar: aluminised polyester film, a mirror broken into flat facets by sharp creases where it was crumpled (Ben
//    Amar & Pomeau 1997), with soft dents between.
//  - Corrugated plastic board: twin-wall extruded polypropylene, two skins joined by ribs; the skin, thin and
//    translucent, shows the ribs as lighter lines and sags a little between them; extrusion streaks along; a crushed
//    fold across (as twin-wall sheet is made: Rauwendaal, "Polymer Extrusion", 5th ed. 2014).
//  - 3D-print layers: fused filament laid down a layer at a time, each a rounded bead, so the face is ridged; a seam
//    where every layer starts and stops, a column of small blobs; thin strings drawn between moves; a layer now and then
//    a little proud or shy (z-wobble, uneven extrusion) (Turner, Strong & Gold, "A review of melt extrusion additive
//    manufacturing processes", Rapid Prototyping J. 2014). The highlight is drawn out along the layers.
//  - Tyre tread: rubber blocks parted by grooves, slanted to clear water, cut across by thin zigzag sipes; worn, the
//    blocks' edges round over and their tops abrade in fine ridges across the way of travel (Schallamach waves:
//    Schallamach, "How does rubber slide?", Wear 1971); small stones lodged in the grooves.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract as fract_, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, exp, abs as abs_, sin, cos, sqrt, dot as dot_, mod, normalize, select, struct } from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { dpLumps, dpCell4, dpCellWarped } from './depth';
import { Lv, lsq, lvPlane, lvCell2, lvRot, ckCell, livingFns } from './living';
import { mdLine, mdArc, mdScuff, mdCrease, mdSpectrum } from './made';
import type { LvUniforms } from './tanned';
import type { PolymerKind } from '../polymer/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, abs: N = abs_, dot: N = dot_, fract: N = fract_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** The colour's look: V1's Solid (colour, roughness, metal, the highlight's direction and drawing-out) and its globals
 * lvGlowK (glow), lvGn (gn, the grating's grooves, object space) and lvClear (clear). */
export const PlLook = struct({ color: 'vec3', rough: 'float', metal: 'float', dir: 'vec3', aniso: 'float', glow: 'vec3', gn: 'vec3', clear: 'vec4' }, 'PlLook') as N;

/** The holographic grating's period in nm from its uniforms (V1's mdPitch, set in the colour). */
export const plPitch = (u: LvUniforms): N => float(800.0).add(u.uLvB.x.mul(1400.0));

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → PlLook and
 * lvColourOf (c, p, px, crevice, n, v) → PlLook. */
export function polymerFns(kind: PolymerKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2 } = u;
  const { lvTurn } = livingFns(uLvD);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p.mul(1.2), px.mul(1.2)).sub(0.5).toVar();
    if (kind === 'silicone') {
      // (the mould's fine texture; the parting line with ragged flash; lint and dust lying on it)
      const tex = mix(0.5, vnoise3(p.mul(k).mul(22.0)), one(smoothstep(0.2, 0.6, qpx.mul(22.0)))).toVar();
      const yl = pl.y.mul(0.6).add(0.3).add(vnoise3(vec3(pl.x.mul(3.0), 0.0, 1.0)).mul(0.01));
      const pd = fract(yl).sub(0.5).div(0.6).toVar();
      const part = uLvB.x.mul(mdLine(pd, 0.003, px)).toVar();
      const flash = uLvB.x.mul(one(smoothstep(0.003, px.add(0.012), abs(pd).sub(vnoise3(vec3(pl.x.mul(30.0), 2.0, 0.0)).mul(0.006)))))
        .mul(smoothstep(0.45, 0.65, vnoise3(vec3(pl.x.mul(4.0), 5.0, 0.0)))).toVar();
      const C = lvCell2(pl.mul(5.0)).toVar(), Cz = C.get('f').z.toVar();
      const d = mdArc(lvRot(C.get('o'), Cz.mul(6.2832)).mul(2.0), fract(Cz.mul(7.0)).sub(0.5).mul(2.0), fract(Cz.mul(3.0)).mul(0.4).add(0.35)).get('d');
      const lint = step(float(1.0).sub(uLvB.y.mul(0.4)), fract(Cz.mul(13.0))).mul(mdLine(d, 0.004, px.mul(10.0))).toVar();
      const D = dpCell4(p.mul(70.0)).toVar();
      const speck = uLvB.y.mul(step(0.8, D.z)).mul(one(smoothstep(0.06, px.mul(70.0).add(0.1), D.x))).mul(one(smoothstep(0.3, 0.8, px.mul(70.0)))).toVar();
      return Lv(vec2(lump.mul(0.25).add(0.5),
        float(0.5).add(uLvB.z.mul(0.25).mul(tex.sub(0.5))).add(part.mul(0.35)).add(flash.mul(0.15)).add(lint.mul(0.3)).add(speck.mul(0.3))),
      0.0, max(part, flash), lint, speck, vec3(tex, 0.0, 0.0));
    }
    if (kind === 'latex') {
      // (slack and wrinkled in patches, taut and smooth between; the talc bloom)
      const slack = smoothstep(0.55, 0.8, vnoise3(p.mul(1.6).add(2.0))).toVar();
      const wa = q.y.mul(vnoise3(vec3(q.mul(0.1), 3.0)).mul(0.4).add(0.8)).add(vnoise3(vec3(q.mul(0.3), 1.0)).mul(1.5));
      const wr = uLvB.y.mul(slack).mul(abs(sin(wa.mul(3.1416))).sub(0.64)).mul(one(smoothstep(0.25, 0.6, qpx))).toVar();
      const bloom0 = uLvB.x.mul(smoothstep(0.35, 0.7, vnoise3(p.mul(2.2).add(7.0)).add(vnoise3(p.mul(8.0)).mul(0.3))));
      const W = lvCell2(pl.mul(1.5).add(3.0)).toVar(), Wz = W.get('f').z.toVar();
      const wipe = step(0.55, fract(Wz.mul(3.0))).mul(one(smoothstep(0.5, 0.9, length(lvRot(W.get('o'), Wz.mul(6.28)).div(vec2(0.35, 0.2)))))).toVar();
      const bloom = bloom0.mul(one(wipe)).toVar();
      const powder = mix(0.5, vnoise3(p.mul(160.0)), one(smoothstep(0.2, 0.6, px.mul(160.0)))).toVar();
      return Lv(vec2(lump.mul(0.3).add(0.5).add(wr.mul(0.25)), float(0.5).add(bloom.mul(0.1).mul(powder.sub(0.5)))),
        0.0, bloom, slack, wipe, vec3(wr, powder, 0.0));
    }
    if (kind === 'foam') {
      // (round windows nearly filling warped cells, thin struts between; through each window the struts of the cells
      // behind, deeper)
      const Fc = dpCellWarped(p, k).toVar();
      const r = float(0.5).add(uLvB.x.mul(0.2)).add(fract(Fc.z.mul(7.0)).sub(0.5).mul(0.06)).toVar();
      const win = one(smoothstep(r.sub(0.06).sub(qpx), r, Fc.x)).mul(one(smoothstep(0.3, 0.8, qpx))).toVar();
      const G = dpCell4(p.mul(k).mul(1.7).add(3.0)).toVar();
      const strut2 = one(smoothstep(0.0, qpx.mul(1.7).add(0.06), G.y.sub(G.x))).mul(one(smoothstep(0.3, 0.8, qpx.mul(1.7)))).toVar();
      const h = float(1.0).sub(win.mul(float(0.85).sub(strut2.mul(0.45)))).sub(win.mul(0.1).mul(smoothstep(0.0, r, r.sub(Fc.x))));
      return Lv(vec2(lump.mul(0.3).add(0.5), h.mul(0.8).add(0.1)), Fc.z, one(win), win, strut2, vec3(0.0));
    }
    if (kind === 'sponge') {
      // (pores at three sizes, a share of each a round hole; the walls between porous. V1 loops up to the depth
      // layer's uDpOne, always 1, to stop the compiler unrolling: two layers, written out)
      const hole = float(0.0).toVar(), rim = float(0.0).toVar();
      const wn = vnoise3(p.mul(k).mul(2.0)).sub(0.5).mul(0.12).toVar();
      for (let L = 0; L < 2; L++) {
        const fl = L, f = k.mul(uLvB.y.add(0.5).mul(2.2 * fl).add(1.0)).toVar();
        const C = dpCell4(p.mul(f).add(fl * 7.1)).toVar();
        const r = fract(C.z.mul(5.3)).mul(0.25).add(0.3).toVar();
        const on = step(float(1.0).sub(uLvB.x.mul(0.55 + 0.15 * fl)), fract(C.z.mul(3.3))).toVar();
        const d = C.x.add(wn).div(r).toVar();
        const fine = one(smoothstep(0.3, 0.8, px.mul(f)));
        const inside = on.mul(one(smoothstep(0.85, px.mul(f).div(r).add(1.0), d))).mul(fine);
        hole.assign(max(hole, inside.mul(1.0 - 0.2 * fl)));
        rim.assign(max(rim, on.mul(exp(lsq(d.sub(1.05).div(0.12)).negate())).mul(fine)));
      }
      const fine = mix(0.5, vnoise3(p.mul(k).mul(9.0)), one(smoothstep(0.25, 0.6, qpx.mul(9.0)))).toVar();
      return Lv(vec2(lump.mul(0.25).add(0.5), float(0.85).sub(hole.mul(0.8)).add(rim.mul(0.05)).add(fine.sub(0.5).mul(0.2).mul(one(hole)))),
        0.0, hole, rim, 0.0, vec3(fine, 0.0, 0.0));
    }
    if (kind === 'styrofoam') {
      // (beads of uneven size (a power diagram, tsl/crack.ts: each bead its own weight) pressed against each other but
      // still rounded: each a pillow whose edges roll down to the joint, its height from the distance to its two nearest
      // walls (a rounded-corner profile), so where three beads meet the corners fall away and leave a small triangular
      // gap; the less fusion asks for, the more the joints fill up; each bead's skin over tiny cells; some torn open)
      const bq = q.add(vec2(vnoise3(vec3(q.mul(0.6), 1.0)), vnoise3(vec3(q.mul(0.6), 2.0))).mul(0.12));
      const B = ckCell(bq, 0.85, 0.3, 4.4).get('f').toVar();
      const r = fract(B.z.mul(5.7)).mul(0.1).add(0.3).toVar();
      const ec = length(max(vec2(r).sub(B.xy), 0.0)).div(r).toVar();
      const pillow = sqrt(dpSat(one(ec.mul(ec)))).toVar();
      const gap = smoothstep(1.0, 1.25, ec).mul(one(smoothstep(0.3, 0.8, qpx.mul(3.0)))).toVar();
      const dome = pillow.mul(smoothstep(0.0, 0.7, B.x));
      const joint = mix(one(pillow), 0.0, one(uLvB.x).mul(0.7));
      const groove = joint.mul(one(smoothstep(0.3, 0.8, qpx.mul(2.0)))).toVar();
      const torn = step(one(uLvB.y), fract(B.z.mul(5.1))).toVar();
      const T = dpCell4(p.mul(k).mul(8.0).add(2.0)).toVar();
      const cells = mix(0.5, smoothstep(0.0, 0.2, T.y.sub(T.x)), one(smoothstep(0.25, 0.7, qpx.mul(8.0)))).toVar();
      return Lv(vec2(float(0.5).add(lump.mul(0.2)).sub(torn.mul(0.25)).add(one(torn).mul(0.25).mul(dome.sub(0.5))).sub(groove.mul(0.22)).sub(gap.mul(0.2)),
        float(0.55).add(torn.mul(0.25).mul(cells.sub(0.5))).add(one(torn).mul(0.04).mul(cells.sub(0.5)))),
      B.z, max(groove, gap), torn, cells, vec3(0.0));
    }
    if (kind === 'bubble') {
      // (domes in a hexagonal lattice, a sealed flange round each; a share popped, flat and crinkled)
      const rr = vec2(1.0, 1.7320508), hh = rr.mul(0.5);
      const a = mod(q, rr).sub(hh).toVar(), b = mod(q.sub(hh), rr).sub(hh).toVar();
      const o = select(dot(a, a).lessThan(dot(b, b)), a, b).toVar();
      // (the cell's centre as whole numbers of half cells: q - o itself differs by a rounding error from pixel to pixel,
      // which a hash turns into noise)
      const id = floor(q.sub(o).div(hh).add(0.5));
      const R = float(0.3).add(uLvB.y.mul(0.12)).toVar();
      const d = length(o).div(R).toVar();
      const hid = hash31(vec3(id, 2.0)).toVar();
      const pop = step(one(uLvB.x), hid).toVar();
      const dome = sqrt(dpSat(one(d.mul(d)))).toVar();
      const crink = abs(vnoise3(vec3(o.mul(6.0), hid.mul(30.0))).sub(0.5)).add(abs(vnoise3(vec3(o.mul(12.0), hid.mul(50.0))).sub(0.5)).mul(0.5))
        .mul(one(smoothstep(0.2, 0.5, qpx.mul(12.0)))).toVar();
      const popped = one(smoothstep(0.9, 1.05, d)).mul(0.12);
      const flange = one(smoothstep(1.0, qpx.div(R).add(1.18), d)).mul(smoothstep(0.95, 1.0, d)).toVar();
      // (the film between the domes creased where the sheet was rolled and pulled: soft ridged wrinkles)
      const wv = vnoise3(vec3(q.mul(vec2(0.6, 2.2)), 4.0)).add(vnoise3(vec3(q.mul(4.0), 7.0)).mul(0.5));
      const wrin = float(0.5).add(sin(wv.mul(6.2832 * 1.5)).mul(0.5)).mul(0.08).mul(one(smoothstep(0.3, 0.8, qpx.mul(4.0))));
      // (where the key light's glint sits on a dome: up and to the left of its middle, in the film's plane)
      const gl = length(o.div(R).sub(vec2(-0.32, 0.36)));
      return Lv(vec2(float(0.1).add(mix(dome, popped.mul(3.0), pop).mul(0.22)).add(lump.mul(0.05)).add(wrin),
        float(0.5).add(flange.mul(0.1)).add(pop.mul(0.25).mul(one(smoothstep(0.9, 1.05, d))).mul(crink.sub(0.4)))),
      hid, pop, d, flange, vec3(dome, crink, gl));
    }
    if (kind === 'holographic' || kind === 'mylar') {
      // (creases from crumpling, soft dents between)
      const C1 = mdCrease(pl.mul(k), qpx, 3.0).toVar();
      const cr = C1.get('h'), ln = C1.get('line');
      let cr2: N = float(0.0), ln2: N = float(0.0);
      if (kind === 'mylar') {
        const C2 = mdCrease(pl.mul(k).mul(2.7).add(5.0), qpx.mul(2.7), 7.0).toVar();
        cr2 = C2.get('h'); ln2 = C2.get('line');
      }
      const dent = dpLumps(p.mul(3.0), px.mul(3.0)).sub(0.5);
      const h = vec2(float(0.5).add(uLvB.z.mul(cr.mul(0.6).add(dent.mul(0.3)))), float(0.5).add(uLvB.z.mul(0.4).mul(cr2)));
      if (kind === 'mylar') return Lv(h, 0.0, ln, ln2, 0.0, vec3(0.0));
      // (the grating's zones: one direction swirling slowly, or tiles each turned its own way)
      const to = fract(q.mul(12.0)).sub(0.5).toVar();
      const tile = hash31(vec3(floor(q.mul(12.0)), 6.0));
      const swirl = vnoise3(vec3(pl.mul(1.5), 2.0)).mul(0.5).add(vnoise3(vec3(pl.mul(5.0), 3.0)).mul(0.2)).mul(6.2832);
      const tiled = step(0.5, uLvB.y).toVar();
      return Lv(h, mix(swirl.div(6.2832), tile, tiled), ln, ln2,
        mdLine(float(0.5).sub(max(abs(to.x), abs(to.y))), 0.03, qpx.mul(12.0)).mul(tiled), vec3(0.0));
    }
    if (kind === 'corrugated') {
      // (flutes along x, k per unit across: the skin sagging between the ribs; extrusion streaks; a crushed fold across)
      const fr = fract(q.y).toVar();
      const sag = uLvB.y.mul(0.5).mul(one(cos(fr.mul(6.2832)))).toVar();
      const wall = mdLine(abs(fr.sub(0.5)).sub(0.5), 0.03, qpx);
      const streak = mix(0.5, vnoise3(vec3(q.y.mul(6.0), pl.x.mul(0.4), 1.0)), one(smoothstep(0.2, 0.6, qpx.mul(6.0)))).toVar();
      const fx = pl.x.mul(0.7).add(0.15).add(vnoise3(vec3(pl.y.mul(2.0), 3.0, 0.0)).mul(0.05));
      const crush = uLvB.z.mul(one(smoothstep(0.0, 0.05, abs(fract(fx).sub(0.5)).div(0.7)))).toVar();
      return Lv(vec2(float(0.5).add(lump.mul(0.1)).sub(crush.mul(0.35)),
        float(0.5).sub(sag.mul(0.35).mul(one(crush.mul(0.6)))).add(streak.sub(0.5).mul(0.06)).add(crush.mul(0.2).mul(vnoise3(vec3(q.mul(vec2(0.6, 3.0)), 2.0)).sub(0.5)))),
      0.0, wall, sag, crush, vec3(streak, fr, 0.0));
    }
    if (kind === 'print') {
      // (a rounded bead every layer, some a little proud or shy; the seam's column of blobs; strings)
      const L = floor(q.y).toVar(), f = fract(q.y).toVar(), hl = hash31(vec3(L, 3.0, 0.0)).toVar();
      const wob = uLvB.w.mul(sin(L.mul(0.9)).mul(0.5).add(hl.sub(0.5))).toVar();
      const bead0 = pow(dpSat(sin(f.mul(3.1416))), uLvB.x.mul(0.6).add(0.35));
      const bead = mix(0.6, bead0, one(smoothstep(0.3, 0.9, qpx))).toVar();
      const s0 = float(0.15).add(hl.sub(0.5).mul(0.012).div(max(k.mul(0.05), 0.1)));
      const sx = pl.x.sub(s0).mul(k);
      const blob = uLvB.y.mul(exp(lsq(sx.div(0.7)).negate())).mul(fract(hl.mul(7.0)).mul(0.6).add(0.6)).mul(sin(f.mul(3.1416))).toVar();
      const C = lvCell2(pl.mul(2.5).add(1.3)).toVar(), Cz = C.get('f').z.toVar();
      const A = mdArc(lvRot(C.get('o'), Cz.sub(0.5).mul(0.6)).mul(1.5), fract(Cz.mul(7.0)).sub(0.3).mul(0.8), 0.7).toVar();
      const str = uLvB.z.mul(step(0.6, fract(Cz.mul(11.0)))).mul(mdLine(A.get('d'), 0.004, px.mul(3.75))).mul(sin(A.get('t').mul(3.1416))).toVar();
      return Lv(vec2(float(0.5).add(lump.mul(0.08)).add(wob.mul(0.06)),
        float(0.3).add(bead.mul(0.45).mul(wob.mul(0.15).add(1.0))).add(blob.mul(0.35)).add(str.mul(0.4))),
      hl, bead, blob, str, vec3(wob, f, 0.0));
    }
    // tyre: (blocks staggered across, slanted grooves; sipes; worn edges and abraded tops; stones in the grooves)
    const colm = floor(q.y);
    const g = vec2(q.x.add(q.y.mul(0.35)).add(mod(colm, 2.0).mul(0.5)), q.y);
    const f = fract(g).sub(0.5).toVar();
    const gw = float(0.05).add(uLvB.x.mul(0.1)).toVar();
    const ed = float(0.5).sub(max(abs(f.x).mul(1.15), abs(f.y))).toVar();
    const wear = uLvB.z;
    const block = smoothstep(gw, gw.add(0.015).add(wear.mul(0.1)).add(qpx), ed).toVar();
    const sz = f.x.mul(3.0).add(abs(fract(f.y.mul(5.0)).sub(0.5)).mul(0.1));
    const sipe = uLvB.y.mul(mdLine(fract(sz.add(0.5)).sub(0.5), 0.025, qpx.mul(3.0))).mul(smoothstep(0.08, 0.12, ed)).mul(step(abs(f.x), 0.4)).toVar();
    const abr = mix(0.5, vnoise3(vec3(pl.x.mul(k).mul(2.0), pl.y.mul(k).mul(25.0), 1.0)), one(smoothstep(0.2, 0.6, qpx.mul(25.0)))).toVar();
    const S = dpCell4(p.mul(k).mul(5.0).add(4.0)).toVar();
    const stone = uLvB.w.mul(one(block)).mul(step(0.7, S.z)).mul(sqrt(dpSat(one(lsq(S.x.div(0.28)))))).mul(one(smoothstep(0.3, 0.8, qpx.mul(5.0)))).toVar();
    return Lv(vec2(float(0.15).add(block.mul(0.7)).add(lump.mul(0.08)).add(stone.mul(0.35)),
      float(0.5).sub(sipe.mul(0.6)).add(wear.mul(0.25).mul(abr.sub(0.5)).mul(block))),
    S.z, block, sipe, stone, vec3(abr, ed, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const h1 = fract(cid.mul(13.7)), h2 = fract(cid.mul(7.3));
    const mott = vnoise3(p.mul(1.3).add(2.0)).mul(0.6).add(vnoise3(p.mul(4.1)).mul(0.4)).toVar();
    const nv = abs(dot(n, v)).toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    let metal: N = float(0.0), dir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0);
    let glow: N = vec3(0.0), gn: N = vec3(0.0, 0.0, 1.0), clear: N = vec4(0.0);
    if (kind === 'silicone') {
      // (the body, deeper where thick; the parting line a shade lighter; lint and dust pale)
      col.assign(uLvK0.mul(mott.sub(0.5).mul(0.1).add(0.95)));
      col.assign(mix(col, uLvK0.mul(1.2).add(0.04), ca.mul(0.6)));
      col.assign(mix(col, uLvK1, cb.mul(0.85)));
      col.assign(mix(col, uLvK2, cc.mul(0.8)));
      rough.assign(uLvC.x.add(ce.x.sub(0.5).mul(0.1)).add(max(cb, cc).mul(0.3)));
      glow = uLvK0.mul(1.6).mul(uLvA.w).mul(one(max(cb, cc)));
      // (translucent: light goes in and is scattered inside before it comes out, so the body is seen into, the room
      // through it blurred to a glow and coloured by the body (the clear option), its colour deeper and more saturated
      // where the path through it is long, face-on, and paler and brighter at its thin rim, where light gets through
      // (Beer-Lambert over the path; Jensen et al., "A Practical Model for Subsurface Light Transport", SIGGRAPH 2001,
      // on how far light travels in a translucent body before it leaves))
      const tint = uLvK0.div(max(max(uLvK0.r, uLvK0.g), max(uLvK0.b, 1e-3))).toVar();
      col.mulAssign(mix(vec3(1.0), tint.mul(0.75), nv.mul(0.5)));
      clear = vec4(tint, min(0.85, uLvC.y.mul(1.4)).mul(one(max(cb, cc))).mul(one(nv).mul(0.3).add(0.7)));
    } else if (kind === 'latex') {
      // (glossy, paler and duller where stretched thin; the bloom white and powdery; wiped places clean)
      col.assign(uLvK0.mul(mott.sub(0.5).mul(0.1).add(0.95)).mul(cb.mul(0.15).add(1.0)));
      const bl = ca.mul(ce.y.mul(0.3).add(0.7)).toVar();
      col.assign(mix(col, uLvK1, bl.mul(0.55)));
      rough.assign(mix(uLvC.x, 0.9, bl));
      glow = uLvK0.mul(1.5).mul(uLvA.w).mul(one(bl));
    } else if (kind === 'foam') {
      // (pale struts; the cells behind darker and yellower with depth)
      col.assign(uLvK0.mul(mott.sub(0.5).mul(0.1).add(0.95)));
      col.assign(mix(col, uLvK1.mul(0.45), cb.mul(one(cc.mul(0.6)))));
    } else if (kind === 'sponge') {
      // (the sponge's colour, deeper and duskier in its pores)
      col.assign(uLvK0.mul(float(0.92).add(mott.sub(0.5).mul(0.15)).add(ce.x.sub(0.5).mul(0.12))));
      col.assign(mix(col, uLvK1, ca.mul(0.8)));
      col.mulAssign(cb.mul(0.1).add(1.0));
    } else if (kind === 'styrofoam') {
      // (white beads each a shade apart; the joints and gaps greyer; the torn beads' cells shadowed)
      col.assign(uLvK0.mul(float(0.93).add(h2.mul(0.08).mul(vr.add(0.5))).add(cc.sub(0.5).mul(0.05))));
      col.assign(mix(col, uLvK1, ca.mul(0.35)));
      col.assign(mix(col, uLvK1.mul(cc.mul(0.3).add(0.8)), cb.mul(0.6)));
      rough.assign(uLvC.x.add(cb.mul(0.15)));
    } else if (kind === 'bubble') {
      // (clear film over what lies behind it (colors[0]: a pale board ruled in a faint grid, so the bending of what is
      // behind can be seen): each dome a thin clear shell of air, a weak lens, so through its top the board shows
      // magnified (the lines bowed outward) and a little brighter; round its steep wall, where the eye meets the film at a
      // grazing angle, the light is refracted and reflected away and the wall reads as a dark ring, the lines broken there,
      // its outer edge catching a bright line; on the board under each dome, the dome's caustic: the light it gathers, a
      // soft bright patch on the side away from the light (Hecht, "Optics", 2002, ch. 5, on a lens's focus); the flat film
      // between a faint sheen, whiter at a slant; popped domes milky and crinkled. Shading the dome as a shell over a
      // backing costs nothing; a transmission pass cost 350 fps. The relief is kept low, as diffuse light on a tall dome
      // would shade it like a solid stud.)
      const d = cb;
      const ins = step(d, 1.0).mul(one(ca)).toVar();
      const ring = ins.mul(smoothstep(0.5, 0.93, d)).toVar();
      const lip = ins.mul(smoothstep(0.9, 0.97, d)).mul(one(smoothstep(0.985, 1.0, d)));
      const lens = ins.mul(smoothstep(0.7, 0.0, d));
      const side = lsq(one(nv)).mul(one(ins));
      // (where the board is seen: under a dome, drawn toward its middle, more so toward the wall)
      const hh = vec2(0.5, 0.8660254);
      const ga = mod(q, hh.mul(2.0)).sub(hh).toVar(), gb = mod(q.sub(hh), hh.mul(2.0)).sub(hh).toVar();
      const o = select(dot(ga, ga).lessThan(dot(gb, gb)), ga, gb).toVar();
      const g = q.sub(o.mul(ins).mul(d.mul(d).mul(0.3).add(0.35)));
      const gl2 = abs(fract(g.mul(1.25).add(0.25)).sub(0.5)).div(1.25).toVar();
      const line = mdLine(min(gl2.x, gl2.y), 0.012, qpx.mul(ring.mul(2.0).add(1.0)));
      const board = uLvK1.mul(mott.mul(0.08).add(0.96)).mul(one(line.mul(0.55)));
      const caus = ins.mul(smoothstep(0.55, 0.0, length(o.div(uLvB.y.mul(0.12).add(0.3)).sub(vec2(0.3, -0.3)))));
      col.assign(board.mul(lens.mul(0.15).add(1.0).add(caus.mul(0.3))).mul(one(ring.mul(ring).mul(0.8))));
      col.assign(mix(col, uLvK0, dpSat(float(0.06).add(side.mul(0.35)).add(cc.mul(0.3)).add(lip.mul(0.7)))));
      col.assign(mix(col, uLvK0.mul(0.92), ca.mul(step(d, 1.0)).mul(ce.y.mul(0.3).add(0.45))));
      // (the shell's highlights: a small bright glint and a soft crescent opposite it, where the shell's far wall
      // reflects the light; drawn, so the relief can stay low and the diffuse light on the backing even, as a clear
      // shell leaves it)
      col.addAssign(ins.mul(smoothstep(0.16, 0.06, ce.z).mul(1.2).add(smoothstep(0.75, 0.9, d).mul(smoothstep(1.0, 1.6, ce.z)).mul(0.25))));
      rough.assign(mix(uLvC.x, 0.35, ca.mul(step(d, 1.0)).mul(ce.y)));
    } else if (kind === 'holographic') {
      // (a metal mirror; the environment's light comes off it diffracted too, so its reflection is coloured by the same
      // grating, taken from the view and an overhead light; the grating's lobe per light in the entry's flash)
      const a = cid.mul(6.2832).toVar();
      const T = normalize(vec3(cos(a), sin(a), 0.0).sub(n.mul(dot(vec3(cos(a), sin(a), 0.0), n))).add(1e-4)).toVar();
      gn = T;
      const pitch = plPitch(u).toVar();
      const up = normalize(vec3(0.0, 1.0, 0.6));
      const pa = pitch.mul(abs(dot(v.add(up), T))).toVar();
      const rain = mdSpectrum(pa).add(mdSpectrum(pa.mul(0.5)).mul(0.5));
      col.assign(mix(uLvK0, uLvK0.mul(0.5).add(rain.mul(0.8)).add(0.05), uLvC.z.mul(0.6)));
      col.assign(mix(col, uLvK0, cc.mul(0.5)));
      metal = float(1.0);
      rough.assign(uLvC.x.add(ca.mul(0.1)));
    } else if (kind === 'mylar') {
      // (a near-perfect mirror, its creases a little dulled where the coating crazed)
      metal = float(1.0);
      rough.assign(uLvC.x.add(max(ca, cb).mul(0.15)));
      col.mulAssign(one(max(ca, cb).mul(0.25)));
    } else if (kind === 'corrugated') {
      // (translucent skin: the ribs lighter where there is twice the plastic; the flutes' insides a shade darker; streaks)
      col.assign(uLvK0.mul(float(0.95).add(ce.x.sub(0.5).mul(0.06)).add(mott.sub(0.5).mul(0.05))));
      col.assign(mix(col, uLvK1, uLvB.x.mul(ca.mul(0.8).add(sin(ce.y.mul(3.1416)).mul(0.25)))));
      col.assign(mix(col, uLvK0.mul(0.75), cc.mul(0.5)));
      rough.assign(uLvC.x.add(cc.mul(0.1)));
    } else if (kind === 'print') {
      // (each layer a shade apart; the seam's blobs glossier; strings thin and pale; the highlight along the layers)
      col.assign(uLvK0.mul(float(0.95).add(cid.sub(0.5).mul(0.1).mul(vr.add(0.3))).add(ce.x.mul(0.06))));
      col.mulAssign(ca.mul(0.12).add(0.88));
      col.assign(mix(col, uLvK0.mul(1.15), cc.mul(0.5)));
      rough.assign(uLvC.x.sub(cb.mul(0.08)));
      dir = vec3(uLvD.x, uLvD.y, 0.0);
      aniso = one(smoothstep(0.4, 1.0, qpx)).mul(0.55);
    } else {
      // (black rubber, the worn tops a dull grey, the grooves' mould skin a little glossier; stones)
      col.assign(uLvK0.mul(mott.sub(0.5).mul(0.2).add(0.9)));
      col.assign(mix(col, uLvK0.mul(1.6).add(0.02), uLvB.z.mul(ca).mul(ce.x.mul(0.5).add(0.5))));
      col.assign(mix(col, uLvK1.mul(h1.mul(0.5).add(0.7)), select(cc.greaterThan(0.05), 1.0, 0.0)));
      rough.assign(mix(uLvC.x.sub(0.15), uLvC.x.add(uLvB.z.mul(0.1)), ca));
    }
    const sf = mdScuff(pl, px, uLvA.z).toVar();
    col.assign(mix(col, col.mul(0.55), sf.x.mul(0.6)));
    rough.addAssign(sf.y.mul(0.15));
    return PlLook(col.mul(one(crevice.mul(0.3))), clamp(rough, 0.03, 1.0), metal, dir, aniso, glow, gn, clear);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'PlLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'PlLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
