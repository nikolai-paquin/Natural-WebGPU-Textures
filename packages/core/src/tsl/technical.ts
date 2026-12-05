// Technical textiles and boards, in TSL: the same functions as TECHNICAL_HEIGHT and TECHNICAL_COLOUR in
// ../glsl/technical.ts, checked against them by the parity harness (packages/core/test/parity/technical.parity.ts).
// V1's define (TC_WEBBING, TC_VELCRO, TC_TURF, TC_KEVLAR, TC_GLASS, TC_TARP, TC_FELT, TC_CIRCUIT) is the `kind`
// argument here: only the chosen kind's code is built. Worked out in the object's own coordinates, in the plane
// q = (x + 0.7 z, y - 0.45 z) turned to the direction, their relief drawn by the shared depth layer.
// The kinds and where their looks come from:
//  - Webbing: a narrow fabric woven warp-faced, so the dense warp ends of continuous nylon filament cover the weft,
//    which shows only as ribs across where it interlaces, in a plain or twill order (Sondhelm, "Technical fabric
//    structures: woven fabrics", in Horrocks & Anand, "Handbook of Technical Textiles", 2000); the filaments draw the
//    highlight along the strap.
//  - Hook and loop: nylon monofilament woven into the backing in loops that are cut on one side to make hooks, and
//    multifilament loops on the other (de Mestral's patent, US 3,009,235, 1961); the hooks glossy, stiff and standing,
//    the loops soft and matted.
//  - Artificial turf: tufted polyethylene blades, each with a central rib, leaning, two greens and a curly thatch
//    lower down, over an infill of black rubber crumb (FIFA, "Quality Programme for Football Turf", handbook of test
//    methods, on yarn and infill).
//  - Kevlar: a plain weave of flat aramid tows, golden, each tow hundreds of filaments that shine along it; broken
//    filaments fuzz the face (Yang, "Kevlar Aramid Fiber", 1993).
//  - Glass fibre in resin: woven roving (a coarse plain weave of flat rovings) or chopped strand mat (strands a few
//    centimetres long lying every way) wetted out in polyester resin, the fibres white where the resin did not reach
//    (dry spots), air voids as bright-rimmed bubbles, the weave printing through the glossy face (Åström, "Manufacturing
//    of Polymer Composites", 1997).
//  - Tarpaulin: a polyester scrim coated in PVC, its grid printing through the coating; folded, it keeps creases whose
//    coating whitens with stress (crazing) and gathers dirt (Ben Amar & Pomeau's creases, tsl/made.ts).
//  - Felt board: needle-punched polyester felt, fibres matted every way, the needles' rows of dimples, recycled fibre
//    flecked in other colours, a few pills; stiffer and flatter than wool felt.
//  - Circuit board: copper traces routed on a glass-epoxy board in runs at right angles with 45-degree corners, under a
//    glossy green solder mask, which lies thinner and paler over the copper and lets its relief through; pads and vias
//    left bare and tinned, the vias drilled; a white silkscreen of part outlines and invented marks (IPC-2221B,
//    "Generic Standard on Printed Board Design", on traces, annular rings and solder mask). Routing: each tile's edge
//    midpoints carry a trace or not, a choice the two tiles sharing that edge agree on, and each tile joins its own.
// How V1's globals map here: glass's lvCoat is not set by the colour; the entry works it out from the shapes
// (tcCoat). V1's loops over 2 * uDpOne layers (uDpOne is always 1) are two layers written out.
// Written for this project from the sources cited; no third-party shader code. No real marks or logos.
import * as T from 'three/tsl';
import { Fn, If, Loop, int, struct } from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { dpLumps } from './depth';
import { Lv, Solid, solidInit, lsq, lvPlane, lvCell2, lvRot, livingFns } from './living';
import { mdLine, mdArc, mdCrease, mdScuff } from './made';
import type { LvUniforms } from './tanned';
import type { TechnicalKind } from '../technical/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const { float, vec2, vec3, vec4, mix, max, min, dot, abs, fract, floor, sin, cos, sqrt, exp, length, pow, mod, smoothstep, step, clamp, select }: N = T;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** What tcWeave gives: w (V1's return) and at (V1's out at). */
export const TcWeave = struct({ w: 'vec4', at: 'vec2' }, 'TcWeave') as N;
// A plain weave of flat tows in q (a tow a cell): the top tow's height (0 gap to 1 crown), x 1 when the warp (along
// y) is on top, the place across the top tow (-1..1) and along it (0..1), its id. w its width as a share of the cell.
/** tcWeave(q, w) → TcWeave { w: (height, warp on top, id, 0), at }. */
export const tcWeave = Fn(([q, w]: N[]) => {
  const i = floor(q).toVar(), f = fract(q).sub(0.5).toVar();
  const par = mod(i.x.add(i.y), 2.0).toVar();
  const ux = f.x.div(w.mul(0.5)).toVar(), uy = f.y.div(w.mul(0.5)).toVar();
  const crX = cos(f.y.mul(3.1416)).toVar(), crY = cos(f.x.mul(3.1416)).toVar();
  // (the power's base kept from going negative where the select throws it away)
  const hw = select(abs(ux).lessThan(1.0), pow(max(float(1.0).sub(ux.mul(ux)), 0.0), 0.3).mul(select(par.greaterThan(0.5), crX, crX.negate()).mul(0.45).add(0.55)), -1.0).toVar();
  const hf = select(abs(uy).lessThan(1.0), pow(max(float(1.0).sub(uy.mul(uy)), 0.0), 0.3).mul(select(par.greaterThan(0.5), crY.negate(), crY).mul(0.45).add(0.55)), -1.0).toVar();
  const top = hw.greaterThanEqual(hf);
  return TcWeave(select(top, vec4(max(hw, 0.0), 1.0, i.x, 0.0), vec4(max(hf, 0.0), 0.0, i.y, 0.0)),
    select(top, vec2(ux, f.y.add(0.5)), vec2(uy, f.x.add(0.5))));
}).setLayout({ name: 'tcWeave', type: 'TcWeave', inputs: [V2('q'), F('w')] }) as N;

// One layer of strands in cells of q: each len cells long and wid wide, its direction a (radians) give or take spread,
// curved by bend; returns its dome (0 off), t along 0..1, v across -1..1, id.
/** tcStrand(q, len, wid, a, spread, bend, seed) → vec4. */
export const tcStrand = Fn(([q, len, wid, a, spread, bend, seed]: N[]) => {
  const b = floor(q).toVar(), f = q.sub(b).toVar();
  const best = vec4(0.0).toVar();
  // (the nine cells written out when the graph is built: see UNROLLED in living.ts)
  for (let j = 0; j < 9; j++) {
    const g = vec2((j % 3) - 1, Math.floor(j / 3) - 1);
    const h0 = hash31(vec3(b.add(g), seed)).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71));
    const o = f.sub(g.add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.6))).toVar();
    const an = a.add(spread.mul(6.2832).mul(fract(h0.mul(93.7)).sub(0.5))).toVar();
    const dd = vec2(cos(an), sin(an)).toVar(), nn = vec2(dd.y.negate(), dd.x);
    const L = len.mul(h1.mul(0.5).add(0.7)).toVar(), x = dot(o, dd).div(L).toVar(), t = x.add(0.5).toVar();
    const v = dot(o, nn).sub(bend.mul(fract(h0.mul(5.3)).sub(0.5)).mul(L).mul(x.mul(x).sub(0.08))).div(wid.mul(float(1.0).sub(t.mul(0.6)))).toVar();
    If(t.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)).and(abs(v).lessThan(1.0)), () => {
      const ht = h2.mul(0.4).add(0.6).mul(sqrt(float(1.0).sub(v.mul(v)))).toVar();
      If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, t, v, h0)); });
    });
  }
  return best;
}).setLayout({ name: 'tcStrand', type: 'vec4', inputs: [V2('q'), F('len'), F('wid'), F('a'), F('spread'), F('bend'), F('seed')] }) as N;

// The distance from p to the segment a-b.
/** tcSeg(p, a, b) → float. */
export const tcSeg = Fn(([p, a, b]: N[]) => {
  const pa = p.sub(a).toVar(), ba = b.sub(a).toVar();
  return length(pa.sub(ba.mul(clamp(dot(pa, ba).div(dot(ba, ba)), 0.0, 1.0))));
}).setLayout({ name: 'tcSeg', type: 'float', inputs: [V2('p'), V2('a'), V2('b')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → Solid, lvColourOf
 * (c, p, px, crevice) → Solid, and tcCoat(c) → vec2 (V1's lvCoat: the clear coat's share and roughness added). */
export function technicalFns(kind: TechnicalKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p.mul(1.2), px.mul(1.2)).sub(0.5).toVar();
    if (kind === 'webbing') {
      // (warp ends along x, k per unit across; the weft's ribs across where it interlaces, plain or twill; filaments)
      const j = floor(q.y).toVar(), v = fract(q.y).mul(2.0).sub(1.0).toVar(), hj = hash31(vec3(j, 1.0, 0.0));
      const pick = q.x.mul(0.7), i = floor(pick).toVar(), uu = fract(pick).toVar();
      const order = mix(mod(i.add(j), 2.0), step(0.5, mod(i.add(j), 3.0)), uLvB.y);
      const dip = float(1.0).sub(order).mul(uLvB.x).mul(float(1.0).sub(smoothstep(0.0, 0.35, abs(uu.sub(0.5)).sub(0.15))))
        .mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(0.7)))).toVar();
      const prof = sqrt(dpSat(float(1.0).sub(v.mul(v).mul(0.85)))).toVar();
      const fil = mix(0.5, vnoise3(vec3(q.x.mul(0.6), q.y.mul(14.0), 2.0)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(14.0)))).toVar();
      const C = lvCell2(pl.mul(9.0)).toVar(), Cz = C.get('f').z.toVar();
      const d = mdArc(lvRot(C.get('o'), Cz.mul(6.2832)).mul(1.6), fract(Cz.mul(7.0)).sub(0.5).mul(1.5), 0.5).get('d');
      const fz = uLvB.z.mul(step(0.7, fract(Cz.mul(13.0)))).mul(mdLine(d, 0.01, px.mul(14.4))).toVar();
      return Lv(vec2(lump.mul(0.15).add(0.5), prof.mul(0.55).mul(float(1.0).sub(dip.mul(0.6))).add(0.2).add(fil.sub(0.5).mul(0.1)).add(fz.mul(0.2))),
        hj, dip, fil, fz, vec3(prof, v, 0.0));
    }
    if (kind === 'velcro') {
      // (the backing's fine weave; hooks of monofilament standing in two layers, or soft multifilament loops)
      const weave = mix(0.5, sin(q.x.mul(3.0 * 6.2832)).mul(sin(q.y.mul(3.0 * 6.2832))).mul(0.25).add(0.5), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(3.0)))).toVar();
      const H = float(0.0).toVar(), id = float(0.0).toVar(), tt = float(0.0).toVar();
      // (both layer loops kept loops over a runtime index, as V1 has them: written out, the hooks drew nothing on the
      // studio's GPU, the device lost, as the felt's did)
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar();
        const C = lvCell2(q.mul(fl.mul(0.5).add(1.0)).add(fl.mul(3.3))).toVar(), Cz = C.get('f').z.toVar();
        const l = lvRot(C.get('o'), fract(Cz.mul(3.7)).mul(6.2832 * 0.15).add(fl.mul(1.2))).mul(2.2);
        const A = mdArc(l, fract(Cz.mul(5.0)).mul(1.5).add(2.2), 0.32).toVar(), d = A.get('d').toVar(), t = A.get('t').toVar();
        const w = 0.15;
        const hk = float(1.0).sub(smoothstep(w, qpx.mul(2.2).add(w), d)).mul(sqrt(dpSat(float(1.0).sub(lsq(d.div(w + 1e-3)))))).mul(t.mul(0.5).add(0.75)).toVar();
        If(hk.greaterThan(H), () => { H.assign(hk); id.assign(Cz); tt.assign(t); });
      });
      const loops = float(0.0).toVar();
      If(uLvB.x.greaterThan(0.0), () => {
        Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
          const fl = float(i).toVar();
          const s = tcStrand(q.mul(1.7).add(fl.mul(2.1)), 1.2, 0.05, 0.0, 1.0, 2.5, fl.add(4.0));
          loops.assign(max(loops, s.x.mul(fl.mul(0.3).add(0.7))));
        });
      });
      const lp = uLvB.x;
      const lf = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(1.7 * 20.0)));
      H.assign(mix(H, mix(0.45, loops, lf), lp));
      return Lv(vec2(lump.mul(0.1).add(0.5), weave.mul(0.15).add(0.15).add(H.mul(0.7))), id, H, tt, 0.0, vec3(weave, lp, 0.0));
    }
    if (kind === 'turf') {
      // (blades in three layers leaning the same way give or take; the thatch curled below; crumb between)
      const H = float(0.0).toVar(), along = float(0.0).toVar(), id = float(0.0).toVar(), lay = float(-1.0).toVar(), rib = float(0.0).toVar();
      // (kept a loop over a runtime index, as V1 has it, the layer's seed 2.3 + 3.1 L worked out in the shader: written
      // out here, the seed became a constant the WGSL compiler folded a float away from V1's, and the hash took that
      // difference and moved the whole second layer)
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar();
        const s = tcStrand(q.mul(fl.mul(0.25).add(1.0)).add(vec2(0.37, 0.61).mul(fl)), 3.0, 0.11, 0.0, uLvB.y.mul(0.5).add(0.15), 0.4, fl.mul(3.1).add(2.3)).toVar();
        const h = select(s.x.greaterThan(0.0), s.x.mul(0.35).mul(s.y.mul(0.4).add(0.6)).add(fl.mul(0.22).add(0.35)), 0.0).toVar();
        If(h.greaterThan(H), () => { H.assign(h); along.assign(s.y); id.assign(s.w); lay.assign(fl); rib.assign(float(1.0).sub(smoothstep(0.0, 0.25, abs(s.z)))); });
      });
      // (the thatch: curled ridges of warped noise, cheaper than a third layer of strands)
      const tq = p.mul(k).mul(3.0).toVar();
      const th = uLvB.z.mul(float(1.0).sub(smoothstep(0.0, qpx.mul(3.0).add(0.08), abs(vnoise3(tq.add(vnoise3(tq.mul(0.5)).mul(0.8))).sub(0.5))))).toVar();
      const crumb = mix(0.5, smoothstep(0.35, 0.65, vnoise3(p.mul(k).mul(8.0).add(1.0))), float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(8.0)))).toVar();
      const base = uLvB.x.mul(0.2).mul(crumb).add(0.05).add(th.mul(0.25)).toVar();
      If(H.lessThan(base), () => { lay.assign(-1.0); });
      const ca = step(0.0, lay).toVar();
      return Lv(vec2(lump.mul(0.12).add(0.5), max(H, base).add(rib.mul(0.04).mul(ca))), id, ca, th, crumb, vec3(along, rib, lay));
    }
    if (kind === 'fibreglass') {
      const mat = uLvB.x;
      const W = vec4(0.0).toVar(), at = vec2(0.0).toVar();
      If(mat.lessThan(1.0), () => { const T = tcWeave(q, 0.92).toVar(); W.assign(T.get('w')); at.assign(T.get('at')); });
      // (chopped strands, in three layers, every way)
      const S = float(0.0).toVar(), sid = float(0.0).toVar();
      for (let L = 0; L < 2; L++) {
        const qq = lvRot(q.mul(0.8), 1.7 * L).add(vec2(1.3 * L, 0.7 * L)).toVar();
        const b = floor(qq).toVar(), f = qq.sub(b).toVar();
        for (let j = 0; j < 4; j++) {
          const g = vec2((j % 2) - 0.5, Math.floor(j / 2) - 0.5);
          const h0 = hash31(vec3(b.add(g), 5.0 + L)).toVar();
          const an = h0.mul(6.2832).toVar();
          const dd = vec2(cos(an), sin(an)).toVar();
          const oo = f.sub(g.add(0.5).add(vec2(fract(h0.mul(17.0)), fract(h0.mul(31.0))).sub(0.5).mul(0.5))).toVar();
          const x = dot(oo, dd), y = dot(oo, vec2(dd.y.negate(), dd.x)).toVar();
          const yw = fract(h0.mul(53.0)).mul(0.02).add(0.035).toVar();
          const st = float(1.0).sub(smoothstep(0.7, 0.75, abs(x))).mul(float(1.0).sub(smoothstep(yw, yw.add(0.01).add(qpx), abs(y))))
            .mul(mix(0.75, abs(sin(y.mul(180.0))).mul(0.4).add(0.6), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(30.0))))).toVar();
          If(st.greaterThan(S), () => { S.assign(st); sid.assign(h0); });
        }
      }
      const fib = mix(W.x.mul(0.9), S, mat).toVar();
      const fil = mix(0.5, vnoise3(vec3(at.y.mul(3.0), at.x.mul(8.0), W.z)), float(1.0).sub(mat).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(8.0))))).toVar();
      const bq = pl.mul(k).mul(3.0).add(7.0).toVar(), bcl = floor(bq);
      const bh = hash31(vec3(bcl, 7.0)).toVar();
      const Bx = length(fract(bq).sub(0.5).sub(vec2(fract(bh.mul(13.0)), fract(bh.mul(29.0))).sub(0.5).mul(0.25))).toVar();
      const br = fract(bh.mul(7.0)).mul(0.12).add(0.12).toVar();
      const bub = uLvB.y.mul(step(0.8, bh)).mul(float(1.0).sub(smoothstep(br.sub(0.02), br.add(qpx.mul(3.0)), Bx))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(3.0)))).toVar();
      const dry = uLvB.z.mul(smoothstep(0.6, 0.8, vnoise3(p.mul(2.0).add(4.0)).add(vnoise3(p.mul(7.0)).mul(0.3)))).toVar();
      return Lv(vec2(lump.mul(0.12).add(0.5), dry.mul(0.3).add(0.12).mul(fib.sub(0.5)).add(0.5).add(dry.mul(0.1).mul(fil.sub(0.5))).sub(bub.mul(0.2))),
        mix(W.z, sid, mat), fib, bub, dry, vec3(fil, Bx.div(br), W.y));
    }
    if (kind === 'kevlar') {
      // (flat golden tows in a plain weave; filaments along each; fuzz)
      const T = tcWeave(q, uLvB.x.mul(0.15).add(0.82)).toVar(), W = T.get('w').toVar(), at = T.get('at').toVar();
      const fil = mix(0.5, vnoise3(vec3(at.y.mul(4.0), at.x.mul(12.0), W.z.mul(7.0).add(W.y))), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(12.0)))).toVar();
      const C = lvCell2(pl.mul(k).mul(2.0)).toVar(), Cz = C.get('f').z.toVar();
      const d = mdArc(lvRot(C.get('o'), Cz.mul(6.2832)).mul(1.5), fract(Cz.mul(7.0)).sub(0.5).mul(2.0), 0.5).get('d');
      const fz = uLvB.y.mul(step(0.6, fract(Cz.mul(13.0)))).mul(mdLine(d, 0.012, qpx.mul(3.0))).toVar();
      return Lv(vec2(lump.mul(0.1).add(0.5), W.x.mul(0.7).mul(uLvB.z.mul(0.3).mul(W.x.sub(0.5)).add(1.0)).add(0.1).add(fil.sub(0.5).mul(0.12).mul(W.x)).add(fz.mul(0.2))),
        W.z.add(W.y.mul(17.0)), W.x, fil, fz, vec3(W.y, at));
    }
    if (kind === 'tarpaulin') {
      // (the scrim's grid printing through; creases with their whitened lines; the coating's orange peel)
      const sf = fract(q).sub(0.5).toVar();
      const scrim = uLvB.x.mul(max(mdLine(sf.x, 0.06, qpx), mdLine(sf.y, 0.06, qpx))).toVar();
      const c1 = mdCrease(pl.mul(0.9), px.mul(0.9), 2.0).toVar();
      const cr = c1.get('h').toVar(), ln = c1.get('line');
      const cr2 = mdCrease(pl.mul(4.0).add(3.0), px.mul(4.0), 5.0).get('h');
      const peel = mix(0.5, vnoise3(p.mul(60.0)), float(1.0).sub(smoothstep(0.2, 0.6, px.mul(60.0)))).toVar();
      return Lv(vec2(lump.mul(0.15).add(0.5).add(uLvB.y.mul(cr.mul(0.7).add(cr2.mul(0.25)))), scrim.mul(0.25).add(0.5).add(peel.sub(0.5).mul(0.08))),
        0.0, scrim, uLvB.y.mul(ln), 0.0, vec3(cr, peel, 0.0));
    }
    if (kind === 'feltboard') {
      // (fibres every way in three layers; flecks of other colours; the needles' dimples in rows; pills)
      const H = float(0.0).toVar(), id = float(0.0).toVar();
      // (a loop over a runtime index, as V1 has it, rather than two layers written out: written out, the felt drew
      // nothing on the studio's GPU, the device lost; and the layer's seed stays worked out in the shader, as turf's)
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar();
        const s = tcStrand(q.mul(fl.mul(0.3).add(1.0)).add(fl.mul(1.7)), 2.2, 0.06, 0.0, 1.0, 1.2, fl.add(3.0)).toVar();
        const h = s.x.mul(fl.mul(0.2).add(0.6)).toVar();
        If(h.greaterThan(H), () => { H.assign(h); id.assign(s.w); });
      });
      H.assign(mix(0.4, H, float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(6.0)))));
      const nq = pl.mul(k).mul(0.12).mul(vec2(1.0, 1.25)).toVar();
      const no = fract(nq.add(vec2(hash31(vec3(floor(nq), 1.0)), hash31(vec3(floor(nq), 2.0))).mul(0.15))).sub(0.5).toVar();
      const dim = uLvB.x.mul(exp(dot(no, no).negate().div(0.02))).toVar();
      const pq = pl.mul(k).mul(0.25).add(3.0).toVar(), pc = floor(pq);
      const ph = hash31(vec3(pc, 3.0)).toVar();
      const pill = uLvB.z.mul(step(0.9, ph)).mul(sqrt(dpSat(float(1.0).sub(lsq(length(fract(pq).sub(0.5).sub(vec2(fract(ph.mul(7.0)), fract(ph.mul(13.0))).sub(0.5).mul(0.2))).div(0.22)))))).toVar();
      return Lv(vec2(lump.mul(0.15).add(0.5).sub(dim.mul(0.25)), H.mul(0.4).add(0.3).sub(dim.mul(0.3)).add(pill.mul(0.4))), id, H, dim, pill, vec3(0.0));
    }
    // circuit
    // (traces routed tile by tile, each edge midpoint agreed with the neighbour; vias at a trace's end; parts' pads in
    // rows with silkscreen outlines; invented marks)
    const ti = floor(q).toVar(), f = fract(q).toVar();
    const on = [
      step(float(1.0).sub(uLvB.x), hash31(vec3(ti, 1.0))).toVar(),
      step(float(1.0).sub(uLvB.x), hash31(vec3(ti.add(vec2(1.0, 0.0)), 1.0))).toVar(),
      step(float(1.0).sub(uLvB.x), hash31(vec3(ti, 2.0))).toVar(),
      step(float(1.0).sub(uLvB.x), hash31(vec3(ti.add(vec2(0.0, 1.0)), 2.0))).toVar(),
    ];
    const M = [vec2(0.0, 0.5), vec2(1.0, 0.5), vec2(0.5, 0.0), vec2(0.5, 1.0)];
    const n = on[0].add(on[1]).add(on[2]).add(on[3]).toVar();
    const d = float(9.0).toVar();
    const C = vec2(0.5);
    const one = n.greaterThan(0.5).and(n.lessThan(1.5)).toVar();
    If(n.greaterThan(2.5).or(one), () => {
      for (let i = 0; i < 4; i++) If(on[i].greaterThan(0.5), () => { d.assign(min(d, tcSeg(f, M[i], C))); });
    }).ElseIf(n.greaterThan(1.5), () => {
      // (the first and second midpoints with a trace: a run from one to the other, its corners cut at 45 degrees)
      const A = vec2(0.0).toVar(), Bp = vec2(0.0).toVar(), got = float(0.0).toVar();
      for (let i = 0; i < 4; i++) {
        If(on[i].greaterThan(0.5), () => {
          If(got.lessThan(0.5), () => { A.assign(M[i]); got.assign(1.0); }).Else(() => { Bp.assign(M[i]); });
        });
      }
      const SA = A.add(C.sub(A).mul(0.4)).toVar(), SB = Bp.add(C.sub(Bp).mul(0.4)).toVar();
      d.assign(min(min(tcSeg(f, A, SA), tcSeg(f, SA, SB)), tcSeg(f, SB, Bp)));
    });
    const tw = 0.07;
    const trace = float(1.0).sub(smoothstep(tw, qpx.add(tw + 0.02), d)).toVar();
    const shoulder = float(1.0).sub(smoothstep(tw - 0.03, tw + 0.08, d)).toVar();
    const r = length(f.sub(C)).toVar();
    const via = select(one, float(1.0).sub(smoothstep(0.16, qpx.add(0.17), r)), 0.0).toVar();
    const hole = select(one, float(1.0).sub(smoothstep(0.07, qpx.add(0.08), r)), 0.0).toVar();
    // (a part every few tiles: a block of 4 by 3 tiles, two rows of pads, its outline and pin-1 dot in silkscreen)
    const pb = floor(ti.div(vec2(4.0, 3.0))).toVar(), pf = q.sub(pb.mul(vec2(4.0, 3.0))).div(vec2(4.0, 3.0)).toVar();
    const part = step(float(1.0).sub(uLvB.y), hash31(vec3(pb, 7.0))).toVar();
    const pp = pf.sub(0.5).toVar();
    const body = part.mul(float(1.0).sub(step(0.0, max(abs(pp.x).sub(0.38), abs(pp.y).sub(0.28))))).toVar();
    const padRow = step(abs(abs(pp.y).sub(0.2)), 0.06).mul(step(abs(pp.x), 0.33));
    const padX = abs(fract(pf.x.mul(4.0 * 2.0)).sub(0.5));
    const pad = part.mul(padRow).mul(float(1.0).sub(smoothstep(0.18, qpx.mul(2.0).add(0.2), padX))).toVar();
    const silkOut = part.mul(mdLine(max(abs(pp.x).sub(0.38), abs(pp.y).sub(0.3)), 0.004, qpx.mul(0.3)));
    const pin1 = part.mul(float(1.0).sub(smoothstep(0.015, qpx.mul(0.3).add(0.02), length(pp.sub(vec2(-0.33, 0.1))))));
    // (invented marks: blocks of 3 by 5 dots beside each part, no letters)
    const gq = pf.sub(vec2(0.42, 0.88)).mul(vec2(4.0 * 12.0, 3.0 * 7.0)).toVar();
    const gc = floor(gq).toVar(), gf = fract(gq);
    const glyph = part.mul(step(0.0, gc.x)).mul(step(gc.x, 11.0)).mul(step(0.0, gc.y)).mul(step(gc.y, 0.0));
    const dot3 = floor(gf.mul(vec2(4.0, 6.0))).toVar();
    const bit = step(0.45, hash31(vec3(gc.x.mul(9.0).add(dot3.x), dot3.y, pb.x.add(pb.y.mul(7.0))))).mul(step(dot3.x, 2.0)).mul(step(dot3.y, 4.0)).mul(step(1.0, mod(gc.x.add(1.0), 4.0)));
    const silk = uLvB.z.mul(max(max(silkOut, pin1), glyph.mul(bit).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(30.0)))))).toVar();
    const tr = trace.mul(float(1.0).sub(body)), sh = shoulder.mul(float(1.0).sub(body)).toVar();
    const metal = max(via.sub(hole), pad).toVar();
    return Lv(vec2(lump.mul(0.06).add(0.5), sh.mul(0.25).add(0.35).add(metal.mul(0.35)).add(silk.mul(0.12)).sub(hole.mul(0.55))),
      hole, tr, metal, silk, vec3(sh, body, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N): N => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const pl = lvTurn(lvPlane(p)).toVar();
    const h1 = fract(cid.mul(13.7)), h2 = fract(cid.mul(7.3)).toVar();
    const mottOf = () => vnoise3(p.mul(1.3).add(2.0)).mul(0.6).add(vnoise3(p.mul(4.1)).mul(0.4));
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const along = vec3(uLvD.x, uLvD.y, 0.0);
    let dir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0), metal: N = float(0.0);
    if (kind === 'webbing') {
      // (each end a shade apart; the weft's ribs darker; filaments streaked; fuzz pale; the highlight along the strap)
      col.assign(uLvK0.mul(h2.mul(vr.add(0.3)).mul(0.2).add(0.9)).mul(cb.mul(0.3).add(0.85)).mul(ce.x.mul(0.3).add(0.7)));
      col.assign(mix(col, uLvK1, ca.mul(0.6)));
      col.assign(mix(col, uLvK0.mul(1.6).add(0.05), cc.mul(0.5)));
      dir = along;
      aniso = float(0.7).mul(float(1.0).sub(ca)).mul(float(1.0).sub(smoothstep(0.4, 1.0, qpx)));
    } else if (kind === 'velcro') {
      // (the backing dark between; hooks glossy and paler at their tops; or loops soft and matted)
      const back = uLvK0.mul(ce.x.mul(0.2).add(0.55));
      const hook = uLvK0.mul(h2.mul(0.3).add(1.4).add(cb.mul(0.6))).add(0.03);
      const up = smoothstep(0.05, 0.3, ca).toVar();
      col.assign(mix(back, hook, up));
      rough.assign(mix(mix(0.7, 0.25, up), 0.75, ce.y));
    } else if (kind === 'turf') {
      // (two greens by blade, paler toward the tips; the rib lighter; the thatch straw-green; crumb black, sand between)
      const g = mix(uLvK0, uLvK1, step(0.6, h1)).mul(h2.mul(vr.add(0.4)).mul(0.3).add(0.8)).mul(ce.x.mul(0.35).add(0.75)).mul(ce.y.mul(0.15).add(1.0));
      const low = mix(mix(uLvK3, uLvK3.mul(3.0), float(1.0).sub(cc).mul(0.3)), uLvK2, smoothstep(0.1, 0.4, cb));
      col.assign(mix(low, g, ca));
      rough.assign(mix(0.8, uLvC.x, ca));
      dir = along;
      aniso = ca.mul(0.5).mul(float(1.0).sub(smoothstep(0.4, 1.0, qpx)));
    } else if (kind === 'kevlar') {
      // (gold tows, each a shade apart; filaments streaked; the gaps dark; fuzz paler; the highlight along each tow)
      col.assign(uLvK0.mul(h2.mul(vr.add(0.3)).mul(0.25).add(0.85)).mul(cb.mul(0.35).add(0.8)));
      col.assign(mix(uLvK1, col, smoothstep(0.0, 0.25, ca)));
      col.assign(mix(col, uLvK0.mul(1.3).add(0.05), cc.mul(0.6)));
      dir = select(ce.x.greaterThan(0.5), vec3(uLvD.y.negate(), uLvD.x, 0.0), along);
      aniso = smoothstep(0.1, 0.4, ca).mul(0.75).mul(float(1.0).sub(smoothstep(0.4, 1.0, qpx)));
    } else if (kind === 'fibreglass') {
      // (the resin's colour, the fibres white through it, whiter and rougher where dry; bubbles bright-rimmed)
      const fibre = mix(uLvK0, uLvK1, ce.x.mul(0.2).add(0.25).add(h2.mul(0.1)));
      const sa = smoothstep(0.1, 0.6, ca).toVar();
      col.assign(mix(uLvK0.mul(mottOf().sub(0.5).mul(0.15).add(0.9)), fibre, sa.mul(0.7)));
      col.assign(mix(col, uLvK1, cc.mul(sa)));
      const rim = cb.mul(smoothstep(0.6, 0.95, ce.y));
      col.assign(mix(col, uLvK1.mul(1.1), rim.mul(0.7)));
      rough.assign(uLvC.x.add(cc.mul(0.5)));
    } else if (kind === 'tarpaulin') {
      // (the coating's colour, the scrim a shade lighter; whitened, dirty creases)
      col.assign(uLvK0.mul(mottOf().sub(0.5).mul(0.1).add(0.95).add(ce.y.sub(0.5).mul(0.05))));
      col.assign(mix(col, uLvK0.mul(1.12), ca.mul(0.6)));
      col.assign(mix(col, uLvK1, cb.mul(0.75)));
      col.assign(mix(col, uLvK2, smoothstep(0.5, 0.8, vnoise3(p.mul(3.0))).mul(0.3).mul(crevice)));
      rough.assign(uLvC.x.add(cb.mul(0.15)));
    } else if (kind === 'feltboard') {
      // (the felt's colour; fibres a shade apart; flecks of recycled colours; dimples darker)
      const fl = step(float(1.0).sub(uLvB.y), h1);
      col.assign(uLvK0.mul(h2.mul(vr.add(0.3)).mul(0.3).add(0.85)).mul(ca.mul(0.35).add(0.75)));
      col.assign(mix(col, select(fract(cid.mul(3.1)).lessThan(0.5), uLvK1, uLvK2), fl.mul(smoothstep(0.2, 0.5, ca))));
      col.mulAssign(float(1.0).sub(cb.mul(0.25)));
    } else {
      // (green mask, paler and yellower over the copper; tinned pads and via rings bare; the drill dark; silkscreen
      // white; the parts' footprint a shade darker)
      const mask = uLvK0.mul(mottOf().sub(0.5).mul(0.08).add(0.95));
      const over = mix(uLvK0, uLvK0.mul(vec3(1.35, 1.35, 0.85)).add(0.03), 0.8);
      col.assign(mix(mask, over, max(ca, ce.x.mul(0.5))));
      col.assign(mix(col, uLvK1, cb));
      col.assign(mix(col, uLvK2, cc.mul(float(1.0).sub(cb))));
      col.assign(mix(col, vec3(0.02), cid));
      metal = cb;
      rough.assign(mix(uLvC.x, 0.28, cb).add(cc.mul(0.3)));
    }
    const sf = mdScuff(pl, px, uLvA.z).toVar();
    col.assign(mix(col, col.mul(0.6), sf.x.mul(0.6)));
    rough.addAssign(sf.y.mul(0.15));
    const s = solidInit(uLvK0, uLvC.x).toVar();
    return Solid(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.03, 1.0), metal, s.get('height'), s.get('grad'), dir, aniso);
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice]: N[]) => colourOf(c, p, px, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice')] }) as N;
  // (glass's clear coat: dulled and roughened over the dry spots, V1's lvCoat; every other kind leaves it whole)
  const tcCoat = (c: N): N => { const dry = c.get('c'); return vec2(float(1.0).sub(dry.mul(0.8)), dry.mul(0.3)); };

  return { lvAt, lvHeight, lvColour, lvColourOf, tcCoat };
}
