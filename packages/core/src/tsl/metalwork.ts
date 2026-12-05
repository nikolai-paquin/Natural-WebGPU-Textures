// Made metal, in TSL: the same functions as METALWORK_HEIGHT and METALWORK_COLOUR in ../glsl/metalwork.ts, under the
// same names, checked against them by the parity harness (packages/core/test/parity/metalwork.parity.ts). A plain
// rolled sheet, tread plate, corrugated sheet, perforated sheet, woven wire mesh, chainmail, diamond knurling,
// hand-engraved scrollwork and mokume-gane; over any of them a hot-dip zinc coat's spangle, brushing, tarnish and rust
// in the recesses, and fingerprints. Worked out in the mesh's UVs (metalwork/node.ts), so a sheet's holes go through
// it, front and back alike. The uniforms (packed by metalwork/params.ts) are as V1's:
//   uMwA (pattern units per unit, size of the feature in its cell, fine marks' share of the fine relief, variation)
//   uMwB (brushing, brush lines per unit, spangle, spangles per unit)
//   uMwC (tarnish, rust, smudges, the surface's roughness)
//   uMwD (palette size 1 to 4, damage, grime, worn)
//   colours uMwK0..uMwK3 the metals (uMwK0 is surface.color), uMwT the tarnish, uMwR the rust, uMwG the grime.
//
// Where the shapes come from (each kind's own comment, below, as V1's):
//  - Tread plate (diamond plate): lugs rolled up out of the plate, each a narrow lozenge with a flat top and sloped
//    flanks, alternate ones turned through a right angle so they cross in a herringbone (as EN 1386 and ASTM A786
//    describe the rolled pattern: lugs some 30 mm long and 1 to 2 mm high on a 3 to 6 mm plate).
//  - Corrugated sheet: a sine wave rolled across the sheet, ridges running along it (BS 3083's 76 mm pitch, 18 mm
//    deep), the troughs where water runs and rust begins.
//  - Perforated sheet: round holes punched on a 60 degree staggered pitch (the commonest, ISO 7806's R T pattern), the
//    sheet drawn down a little round each hole by the punch, the open area pi r^2 / (sqrt 3 / 2) of a pitch squared.
//  - Woven wire: a plain weave of round wires, each crimped over one and under the next (ISO 9044), the wire's top a
//    circle's arc riding on a cosine crimp; the gaps between are open.
//  - Chainmail: European four-in-one, rings in rows, each row's rings leaning one way and the next row's the other,
//    every ring through two above and two below (Sim, "European Swords and Armour", on riveted mail; the maille
//    makers' E4-1). Each ring is a torus in its own tilted plane, its height where the point lies on its wire; where
//    rings overlap the highest is seen, which leaves each ring over its neighbour at one crossing and under it at the
//    other, as linked rings lie. The holes between rings are open.
//  - Diamond knurling: two sets of helical grooves rolled into the work at plus and minus 30 degrees to its axis,
//    leaving four-sided pyramids (DIN 82 / BS 3683's RGE pattern); a part rolled short of full depth keeps flat crests.
//  - Hand engraving: scrolls cut with a graver, each a spiral whose V-cut swells in the middle of the stroke and
//    tapers at its ends, the ground between hatched with fine parallel cuts (Meek, "The Art of Engraving", 1973).
//  - Mokume-gane: a stack of sheets of different alloys fused, carved and drilled through part of its depth, then
//    forged flat again, so the layers come to the face in contours of the carving (Midgett, "Mokume Gane: A
//    Comprehensive Study", 2000). Each alloy patinated its own colour; the darker alloys etch a little lower.
//  - Spangle: hot-dip zinc solidifies in grains, each grown as a dendrite with six-fold arms from its nucleus, its
//    face tilted a little its own way (Marder, "The metallurgy of zinc-coated steel", Prog. Mater. Sci. 2000). Grains
//    as Worley cells (SIGGRAPH 1996), warped.
//
// How V1's GLSL maps onto this file:
//  - The kind (V1's MW_<KIND> define) and the finishes (MW_SPANGLE, MW_SMUDGE) are arguments of metalworkFns: only the
//    chosen code is built.
//  - V1's one-entry cache of the pattern (mwKey, mwLast: the colour and the cut reused the height's evaluation at the
//    marched point) is the Mw struct itself: mwShape evaluates the pattern and the full height once, the harness keeps
//    it, and the height, the colour and the cut all read it.
//  - An `out` parameter is a member of a returned struct (mwSpangle returns MwSpg, mwFeather MwFeather).
//  - V1's global dpRub (set by depthBegin) is the colour's `rub` parameter.
//  - Every loop (chainmail's six rings, the engraving's six scrolls, the spangle's nine cells and three arms) stays a
//    loop over a runtime index, its cell worked out in the shader from the pass number, as V1's.
// Written for this project from the sources cited; no third-party shader code.
import {
  Fn, Loop, If, Continue, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot as dot_, length as length_, abs as abs_,
  floor as floor_, ceil, fract, mod as mod_, mix as mix_, smoothstep, step, clamp, min as min_, max as max_, sqrt, sin, cos, tan, exp, pow, atan, sign,
  normalize as normalize_, select as select_, struct,
} from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpLine, dpCell, dpLumps } from './depth';
import { Solid } from './living';
import { smudgeAt } from './smudge';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, min: N = min_;
const dot: N = dot_, length: N = length_, abs: N = abs_, floor: N = floor_, mod: N = mod_, normalize: N = normalize_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** The made metal's uniforms (metalwork/node.ts makes them; the parity cases give their own). */
export interface MwUniforms { uMwA: N; uMwB: N; uMwC: N; uMwD: N; uMwK0: N; uMwK1: N; uMwK2: N; uMwK3: N; uMwT: N; uMwR: N; uMwG: N }
export type MwKind = 'sheet' | 'tread' | 'corrugated' | 'perforated' | 'mesh' | 'chainmail' | 'knurl' | 'engraved' | 'mokume';

// (large and fine relief 0..1; cover 1 metal, 0 open; the unit's hash; the direction along the wire, groove or lug
// and how far the highlight is stretched along it; mokume's layer; how deep in the pattern, 0 top to 1 bottom; and,
// not in V1's struct, h: the full height metalworkHeight gives, so one evaluation serves the height and the colour)
export const Mw = struct({ mac: 'float', mic: 'float', cover: 'float', id: 'float', dir: 'vec2', aniso: 'float', band: 'float', low: 'float', h: 'vec2' }, 'Mw') as N;
/** mwSpangle's result: the relief and the dendrites' mask, and the grain (V1's out g). */
export const MwSpg = struct({ r: 'vec2', g: 'vec4' }, 'MwSpg') as N;
/** mwFeather's result: the feather's mask, the grain and the way the crystal runs (V1's out g and d). */
export const MwFeather = struct({ f: 'float', g: 'vec4', d: 'vec2' }, 'MwFeather') as N;

export const mwH = Fn(([c, s]: N[]) => hash31(vec3(c, s))).setLayout({ name: 'mwH', type: 'float', inputs: [V2('c'), F('s')] }) as N;
export const mwKeep = Fn(([qpx, k]: N[]) => float(1.0).sub(smoothstep(0.25, 0.7, qpx.mul(k))))
  .setLayout({ name: 'mwKeep', type: 'float', inputs: [F('qpx'), F('k')] }) as N;

/** One kind's functions for one material. `spangle` and `smudge` stand for V1's MW_SPANGLE and MW_SMUDGE. */
export function metalworkFns(kind: MwKind, u: MwUniforms, { spangle = false, smudge = false } = {}) {
  const { uMwA, uMwB, uMwC, uMwD, uMwK0, uMwK1, uMwK2, uMwK3, uMwT, uMwR, uMwG } = u;
  const sheet = kind === 'sheet';

  // Mw mwAt(q, qpx): the pattern at q (uv times its units per unit) and its relief.
  const mwAt = Fn(([q0, qpx]: N[]) => {
    const q = vec2(q0).toVar();
    const mac = float(0.5).toVar(), mic = float(0.5).toVar(), cover = float(1.0).toVar(), id = float(0.5).toVar();
    const dir = vec2(1.0, 0.0).toVar(), aniso = float(0.0).toVar(), band = float(0.0).toVar(), low = float(0.0).toVar();
    const size = uMwA.y, vr = uMwA.w, fw = qpx.mul(0.7).toVar();
    if (kind === 'tread') {
      // (each cell a lug; alternate cells turned a right angle; along the lug and across it. With damage each lug its
      // own length, width, turn and a slight bow, as worn rolls leave them)
      const c = floor(q).toVar(), f = q.sub(c).sub(0.5).toVar();
      const sg = select(mod(c.x.add(c.y), 2.0).lessThan(0.5), 1.0, -1.0).toVar(), h = mwH(c, 1.3).toVar(), dv = uMwD.y.mul(vr).toVar();
      const tw = float(0.7854).add(dv.mul(0.1).mul(fract(h.mul(5.3)).sub(0.5))).toVar();
      const r = vec2(cos(tw).mul(f.x).add(sg.mul(sin(tw)).mul(f.y)), cos(tw).mul(f.y).sub(sg.mul(sin(tw)).mul(f.x))).toVar();
      const L = float(0.4).mul(dv.mul(0.16).mul(fract(h.mul(9.1)).sub(0.5)).add(1.0)).toVar();
      const W = size.mul(0.1).add(0.06).mul(dv.mul(0.3).mul(fract(h.mul(3.7)).sub(0.5)).add(1.0)).toVar();
      r.y.addAssign(dv.mul(0.25).mul(fract(h.mul(7.7)).sub(0.5)).mul(r.x.mul(r.x).div(L.mul(L)).sub(0.3)).mul(W));
      const e = pow(abs(r.x).div(L), 1.7).add(r.y.div(W).mul(r.y.div(W))).toVar();
      const keep = mwKeep(qpx, float(0.5).div(W)).toVar();
      // (a rounded crown, steepest at its foot, as the rolls leave it)
      const lug = clamp(float(1.0).sub(e), 0.0, 1.0).toVar();
      lug.assign(lug.mul(float(2.0).sub(lug)).mul(vr.mul(0.14).mul(h.sub(0.5)).add(0.93)));
      // (worn: the crowns flattened where boots and wheels go, in a broad patch)
      If(uMwD.w.greaterThan(0.0), () => {
        lug.assign(min(lug, float(1.0).sub(uMwD.w.mul(0.3).mul(smoothstep(0.35, 0.7, vnoise3(vec3(q.mul(0.09), 6.0)))))));
      });
      mic.assign(mix(W.div(0.11).mul(0.1).add(0.32), lug.mul(0.66).add(0.32), keep));
      id.assign(h); low.assign(float(1.0).sub(lug)); aniso.assign(0.35); band.assign(lug);
    } else if (kind === 'corrugated') {
      // (the wave across x, its ridges along y, a little uneven where the rolls wandered)
      const x = q.x.add(vr.mul(0.05).mul(vnoise3(vec3(q.y.mul(0.3), 1.0, 2.0)).sub(0.5))).toVar();
      const w = cos(x.mul(6.2832)).toVar();
      mac.assign(w.mul(0.5).add(0.5));
      mic.assign(float(0.5).add(mwKeep(qpx, 40.0).mul(0.2).mul(vnoise3(vec3(x.mul(40.0), q.y.mul(0.5), 3.0)).sub(0.5))));
      low.assign(float(0.5).sub(w.mul(0.5))); dir.assign(vec2(0.0, 1.0)); aniso.assign(0.3); id.assign(mwH(vec2(floor(x), 0.0), 2.2));
    } else if (kind === 'perforated') {
      // (the nearest hole on the staggered pitch: the nearer of two rectangular lattices)
      const s = vec2(1.0, 1.7320508);
      const a = mod(q, s).sub(s.mul(0.5)).toVar(), b = mod(q.sub(s.mul(0.5)), s).sub(s.mul(0.5)).toVar();
      const f = select(dot(a, a).lessThan(dot(b, b)), a, b).toVar();
      // (with damage each hole a little its own size and out of round, as a worn punch leaves them)
      const hh = mwH(q.sub(f), 2.1).toVar(), dv = uMwD.y.mul(vr).toVar();
      const R = size.mul(0.3).add(0.12).mul(dv.mul(0.1).mul(hh.sub(0.5)).add(1.0)).toVar();
      const d = length(f.mul(vec2(dv.mul(0.08).mul(fract(hh.mul(7.0)).sub(0.5)).add(1.0), 1.0))).sub(R).toVar();
      const keep = mwKeep(qpx, float(0.5).div(R)).toVar();
      cover.assign(mix(float(1.0).sub(R.mul(R).mul(3.6276)), smoothstep(fw.negate(), fw, d), keep));
      // (drawn down round the hole by the punch; the burr a fine lip at its edge)
      const dish = exp(max(d, 0.0).negate().mul(12.0)).toVar();
      mic.assign(select(d.lessThan(0.0), 0.0, mix(0.55, float(0.55).sub(dish.mul(0.28)).add(exp(d.negate().mul(90.0)).mul(0.12)), keep)));
      id.assign(hh); low.assign(dish); band.assign(d);
      // (the sheet not quite flat: a slow waviness left by the punching and the leveller)
      mac.assign(float(0.5).add(dv.mul(0.9).mul(vnoise3(vec3(q.mul(0.035), 5.0)).sub(0.5))));
    } else if (kind === 'mesh') {
      // (warp wire i along y at x = i + 0.5, crimped by a cosine over and under the weft; the weft likewise across)
      const r = size.mul(0.17).add(0.08).toVar(), A = r, dmg = uMwD.y;
      const c = floor(q).toVar(), f = q.sub(c).sub(0.5).toVar();
      const si = select(mod(c.x, 2.0).lessThan(0.5), 1.0, -1.0).toVar(), sj = select(mod(c.y, 2.0).lessThan(0.5), 1.0, -1.0).toVar();
      // (with damage the wires wander a little off straight, each its own way along its length, and here and there
      // one is broken, its two ends sprung up out of the weave)
      const brk = float(0.0).toVar(), brkF = float(0.0).toVar();
      If(dmg.greaterThan(0.0), () => {
        f.x.subAssign(dmg.mul(0.12).mul(vr).mul(vnoise3(vec3(c.x.mul(3.1), q.y.mul(0.3), 2.0)).sub(0.5)));
        f.y.subAssign(dmg.mul(0.12).mul(vr).mul(vnoise3(vec3(q.x.mul(0.3), c.y.mul(3.1), 7.0)).sub(0.5)));
        const b1 = mwH(vec2(c.x, 0.0), 8.3).toVar(), b2 = mwH(vec2(0.0, c.y), 9.7).toVar();
        If(b1.lessThan(dmg.mul(0.05)), () => { brk.assign(float(1.0).sub(step(0.35, abs(q.y.sub(floor(q.y.div(23.0)).mul(23.0).add(fract(b1.mul(41.0)).mul(23.0))))))); });
        If(b2.lessThan(dmg.mul(0.05)), () => { brkF.assign(float(1.0).sub(step(0.35, abs(q.x.sub(floor(q.x.div(23.0)).mul(23.0).add(fract(b2.mul(37.0)).mul(23.0))))))); });
      });
      const tw = A.mul(si).mul(cos(q.y.sub(0.5).mul(3.14159))).add(sqrt(max(r.mul(r).sub(f.x.mul(f.x)), 0.0))).toVar();
      const tf = A.negate().mul(sj).mul(cos(q.x.sub(0.5).mul(3.14159))).add(sqrt(max(r.mul(r).sub(f.y.mul(f.y)), 0.0))).toVar();
      If(brk.greaterThan(0.0), () => { tw.assign(-9.0); });
      If(brkF.greaterThan(0.0), () => { tf.assign(-9.0); });
      const inW = smoothstep(r.add(fw), r.sub(fw), abs(f.x)).mul(float(1.0).sub(brk));
      const inF = smoothstep(r.add(fw), r.sub(fw), abs(f.y)).mul(float(1.0).sub(brkF));
      const wTop = abs(f.x).lessThan(r).and(brk.lessThan(0.5)).and(abs(f.y).greaterThanEqual(r).or(brkF.greaterThan(0.5)).or(tw.greaterThan(tf)))
        .and(abs(f.y).greaterThanEqual(r).and(brk.greaterThan(0.5)).not()).toVar();
      const top = select(wTop, tw, tf), keep = mwKeep(qpx, float(0.5).div(r)).toVar();
      const open = float(1.0).sub(r.mul(2.0)).mul(float(1.0).sub(r.mul(2.0)));
      cover.assign(mix(float(1.0).sub(open), max(inW, inF), keep));
      const onW = abs(f.x).lessThan(r).and(brk.lessThan(0.5)).toVar(), onF = abs(f.y).lessThan(r).and(brkF.lessThan(0.5)).toVar();
      const h = select(onW.or(onF), float(0.5).add(top.mul(0.5).div(A.add(r))), 0.0).toVar();
      mic.assign(mix(0.5, h, keep));
      dir.assign(select(wTop, vec2(0.0, 1.0), vec2(1.0, 0.0))); aniso.assign(0.45);
      id.assign(mwH(select(wTop, vec2(c.x, 0.0), vec2(0.0, c.y)), 3.7)); low.assign(float(1.0).sub(h));
      // (where the wires cross: water and dirt held there, where rust starts)
      band.assign(select(onW.and(onF), 1.0, 0.0));
    } else if (kind === 'chainmail') {
      // (rows half a pitch apart, odd rows shifted half a pitch, each row's rings leaning about y the other way; the
      // rings a point may lie on: three rows, the two centres either side in each)
      // With damage: the mail hangs, its rows sagging and wandering as a hung sheet of mail falls under its own weight
      // (a slow warp of the whole lattice, so linked rings stay linked); each ring at its own tilt both ways; riveted,
      // each ring's ends lapped and flattened round a rivet, so the wire swells there with the rivet's head on it; and
      // here and there a ring missing, one sprung open at its rivet, one bent out of round.
      const Rm = 0.5, ta = 0.4, rw = size.mul(0.08).add(0.07).toVar(), dmg = uMwD.y, E = rw.mul(1.5).add(Rm + 0.02).toVar();
      const best = float(-9.0).toVar(), cov = float(0.0).toVar(), n = float(0.0).toVar();
      const zmax = float(Rm * Math.tan(ta)).add(rw.mul(1.5).div(cos(float(ta)))).toVar();
      If(dmg.greaterThan(0.0), () => {
        q.addAssign(dmg.mul(vec2(vnoise3(vec3(q.mul(0.12), 3.0)).sub(0.5).mul(0.25),
          vnoise3(vec3(q.mul(0.08), 8.0)).sub(0.5).mul(0.3).add(sin(q.x.mul(0.4).add(vnoise3(vec3(q.mul(0.05), 1.0)).mul(2.0))).mul(0.1)))));
      });
      const bu = vec2(1.0, 0.0).toVar();
      // (V1's loops over three rows and two rings, as one loop of six in the same order)
      Loop({ start: int(0), end: int(6), type: 'int', condition: '<' }, ({ i }: N) => {
        const kf = floor(float(i).mul(0.5)).toVar(), lf = float(i).sub(kf.mul(2.0)).toVar();
        const j = ceil(q.y.sub(E).mul(2.0)).add(kf).toVar(), sx = mod(j, 2.0).mul(0.5).toVar(), sg = select(sx.greaterThan(0.25), -1.0, 1.0);
        const c = vec2(floor(q.x.sub(sx)).add(lf).add(sx), j.mul(0.5)).toVar();
        const h = mwH(c, 5.1).toVar(), h2 = fract(h.mul(23.7)).toVar();
        const a = float(ta).mul(sg).mul(vr.mul(0.3).add(dmg.mul(0.5)).mul(h.sub(0.5)).add(1.0)).toVar();
        If(h2.lessThan(dmg.mul(0.03)), () => { Continue(); });
        const d = q.sub(c).toVar(), uu = vec2(d.x.div(cos(a)), d.y).toVar();
        If(h2.lessThan(dmg.mul(0.09)), () => { uu.y.mulAssign(fract(h.mul(5.1)).mul(0.2).add(1.25)); });
        const e = length(uu).sub(Rm).toVar(), w = float(rw).toVar();
        If(dmg.greaterThan(0.0).and(abs(e).lessThan(rw.mul(1.6))), () => {
          // (the rivet: about the ring's top, each its own way; the opened ring's gap there)
          const an = atan(uu.y, uu.x), ad = abs(mod(an.sub(1.3).sub(fract(h.mul(3.3)).sub(0.5).mul(0.8)).add(3.14159), 6.2832).sub(3.14159)).toVar();
          If(h2.lessThan(dmg.mul(0.06)).and(ad.lessThan(0.3)), () => { Continue(); });
          w.assign(rw.mul(dmg.mul(0.45).mul(smoothstep(0.35, 0.1, ad)).add(1.0)));
        });
        cov.assign(max(cov, smoothstep(w.add(fw), w.sub(fw), abs(e))));
        If(abs(e).lessThan(w), () => {
          n.addAssign(1.0);
          const z = d.x.mul(tan(a)).add(d.y.mul(dmg).mul(0.25).mul(fract(h.mul(9.7)).sub(0.5))).add(sqrt(w.mul(w).sub(e.mul(e))).div(cos(a))).add(vr.mul(0.05).mul(h.sub(0.5))).toVar();
          If(z.greaterThan(best), () => { best.assign(z); bu.assign(uu); id.assign(h); });
        });
      });
      band.assign(step(1.5, n));
      const keep = mwKeep(qpx, float(0.5).div(rw)).toVar();
      cover.assign(mix(0.82, cov, keep));
      const h = select(best.greaterThan(-8.0), float(0.5).add(best.mul(0.5).div(zmax)), 0.0).toVar();
      mic.assign(mix(0.5, h, keep));
      dir.assign(normalize(vec2(bu.y.negate(), bu.x).add(1e-5))); aniso.assign(0.3); low.assign(float(1.0).sub(h));
    } else if (kind === 'knurl') {
      // (grooves at 30 degrees either side of the axis, y: the teeth between them pyramids, crests flat if not full)
      const t = 0.57735, u1 = q.x.add(q.y.mul(t)).toVar(), u2 = q.x.sub(q.y.mul(t)).toVar();
      const a1 = float(1.0).sub(abs(fract(u1).sub(0.5)).mul(2.0)).toVar(), a2 = float(1.0).sub(abs(fract(u2).sub(0.5)).mul(2.0)).toVar();
      const crest = size.mul(0.45).add(0.55).toVar(), keep = mwKeep(qpx, 2.0).toVar();
      // (worn: in the grip, a band round the part where the hand holds it, the crests rubbed down flat; and the
      // teeth a little uneven in height, as the knurling wheel chattered: ripples running along the axis)
      If(uMwD.w.greaterThan(0.0), () => { crest.subAssign(uMwD.w.mul(0.4).mul(smoothstep(0.3, 0.75, vnoise3(vec3(q.x.mul(0.04), q.y.mul(0.1), 6.0))))); });
      const h = min(min(a1, a2), crest).div(crest).toVar();
      If(uMwD.y.greaterThan(0.0), () => { h.mulAssign(float(1.0).sub(uMwD.y.mul(0.12).mul(sin(q.x.mul(0.9).add(vnoise3(vec3(q.mul(0.04), 2.0)).mul(3.0))).mul(0.5).add(0.5)))); });
      band.assign(smoothstep(0.97, 1.0, h).mul(step(min(a1, a2), crest.add(0.02))).mul(step(crest, 0.95)));
      mic.assign(mix(0.5, h, keep));
      dir.assign(normalize(select(a1.lessThan(a2), vec2(t, -1.0), vec2(t, 1.0)))); aniso.assign(keep.mul(0.35));
      id.assign(mwH(floor(vec2(u1, u2)), 3.3)); low.assign(float(1.0).sub(h));
    } else if (kind === 'engraved') {
      // (scrolls in rows, odd rows shifted half; each a spiral cut, the nearer ones' cuts joined; hatching between)
      const cut = float(0.0).toVar(), ground = float(1.0).toVar(), w = size.mul(0.05).add(0.018).toVar();
      const bd = vec2(1.0, 0.0).toVar();
      Loop({ start: int(0), end: int(6), type: 'int', condition: '<' }, ({ i }: N) => {
        const kf = floor(float(i).mul(0.5)).toVar();
        const r = floor(q.y).add(kf).sub(1.0).toVar(), sx = mod(r, 2.0).mul(0.5).toVar();
        const ci = floor(q.x.sub(sx)).add(float(i).sub(kf.mul(2.0))).sub(0.5).toVar();
        const cid = vec2(ci, r).toVar();
        const c = vec2(ci.add(sx).add(0.5), r.add(0.5)).add(vr.mul(0.3).mul(vec2(mwH(cid, 1.9), mwH(cid, 2.7)).sub(0.5))).toVar();
        // (each scroll its own size and squash, as a hand lays them out)
        const d = q.sub(c).mul(vr.mul(0.3).mul(mwH(cid, 4.1).sub(0.5)).add(1.0)).mul(vec2(1.0, vr.mul(0.35).mul(mwH(cid, 4.9).sub(0.5)).add(1.0))).toVar();
        const rr = length(d).toVar();
        If(rr.greaterThan(0.64), () => { Continue(); });
        ground.assign(min(ground, smoothstep(0.44, 0.64, rr)));
        const turn = select(mwH(cid, 6.1).lessThan(0.5), 1.0, -1.0).toVar(), T = float(4.5).add(vr.mul(mwH(cid, 8.3).sub(0.5))).toVar();
        const s = rr.mul(T).sub(turn.mul(atan(d.y, d.x)).div(6.2832)).add(mwH(cid, 7.3)).toVar();
        const dl = abs(fract(s.add(0.5)).sub(0.5)).div(T).toVar();
        // (the stroke swells along its run and tapers in at the centre and out at the rim)
        const sw = w.mul(smoothstep(0.03, 0.2, rr)).mul(float(1.0).sub(smoothstep(0.42, 0.62, rr))).mul(fract(s.mul(0.5).add(0.3)).mul(0.5).add(0.75)).toVar();
        // (a hand's cut: each scroll cut a little wider or finer, the width and depth wavering along the stroke as the
        // graver's pressure does, the stroke ended where the hand lifted)
        const hand = uMwD.y;
        If(hand.greaterThan(0.0), () => {
          sw.mulAssign(mix(1.0, mwH(cid, 9.9).mul(0.7).add(0.65).mul(vnoise3(vec3(s.mul(1.7), mwH(cid, 3.1).mul(9.0), 4.0)).mul(0.6).add(0.7))
            .mul(smoothstep(0.0, 0.6, fract(s.mul(0.5).add(mwH(cid, 5.5))))), hand));
        });
        const v = float(1.0).sub(smoothstep(0.0, sw.add(qpx), dl)).mul(sw).div(sw.add(qpx)).toVar();
        v.mulAssign(mix(1.0, vnoise3(vec3(s.mul(0.9), 2.0, 7.0)).mul(0.6).add(0.6), hand));
        // (leaves: sixteen short cuts fanning off the outer turn, curving with the scroll)
        const lf = dpLine(turn.mul(atan(d.y, d.x)).mul(2.5465).add(rr.mul(6.0)), 0.06, qpx.mul(4.0))
          .mul(smoothstep(0.34, 0.42, rr)).mul(float(1.0).sub(smoothstep(0.48, 0.58, rr)));
        v.assign(max(v, lf.mul(0.7)));
        If(v.greaterThan(cut), () => { cut.assign(v); bd.assign(vec2(d.y.negate(), d.x)); });
      });
      // (the ground hatched: fine cuts at 45 degrees, eighteen a pitch, shallower)
      const hatch = ground.mul(dpLine(dot(q, vec2(9.0, 9.0)), 0.2, qpx.mul(13.0))).toVar();
      mic.assign(float(0.5).sub(max(cut, hatch.mul(0.55)).mul(0.5)));
      low.assign(max(cut, hatch)); dir.assign(normalize(bd.add(1e-5))); aniso.assign(cut.mul(0.25));
    } else if (kind === 'mokume') {
      // (the carved stack: dimples drilled through the layers, the carving's wander and its finer chisel cuts)
      const cl = dpCell(vec3(q, 0.5)).toVar();
      const dome = float(1.0).sub(smoothstep(0.0, 0.8, cl.x));
      const L = dome.mul(0.3).add(fbm3f(vec3(q.mul(vec2(0.35, 0.6)), 3.0), qpx.mul(0.6)).mul(0.8)).add(vnoise3(vec3(q.mul(2.6), 7.0)).mul(0.1));
      band.assign(L.mul(size.mul(50.0).add(20.0)));
      id.assign(cl.z);
      // (the darker alloys etch lower than the bright ones: the odd layers sink)
      const keep = mwKeep(qpx, size.mul(30.0).add(12.0));
      mic.assign(float(0.5).sub(keep.mul(0.35).mul(step(0.5, mod(floor(band), 2.0)).sub(0.5))));
    }
    return Mw(mac, mic, cover, id, dir, aniso, band, low, vec2(mac, mic));
  }).setLayout({ name: 'mwAt', type: 'Mw', inputs: [V2('q'), F('qpx')] }) as N;

  // The pattern at uv point p (vec3, z unused) and, in h, metalworkHeight's whole height: the lumps and the brushing
  // over the pattern's own relief. Evaluated once at the marched point; the height, the colour and the cut read it.
  const mwShape = Fn(([p, px]: N[]) => {
    const m = mwAt(p.xy.mul(uMwA.x), px.mul(uMwA.x)).toVar();
    const mac = m.get('mac').add(dpLumps(vec3(p.xy, 0.0), px).sub(0.5).mul(0.3)).toVar(), mic = m.get('mic').toVar();
    // (the finishes, at their own depth whatever the pattern's: uMwA.z is their share of the fine relief)
    const k = uMwB.y, keep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(k)));
    If(uMwB.x.greaterThan(0.0), () => {
      mic.addAssign(uMwB.x.mul(uMwA.z).mul(keep).mul(vnoise3(vec3(p.x.mul(k).mul(0.02), p.y.mul(k), 1.0)).sub(0.5).mul(0.5)
        .sub(smoothstep(0.75, 0.92, vnoise3(vec3(p.x.mul(k).mul(0.01), p.y.mul(k).mul(0.2), 4.0))).mul(0.6))));
    });
    // (the spangle is shading only, on a sheet as on a pattern: hot-dip zinc's grains differ in how their crystals lie,
    // not in height, so no relief or edge is drawn between them, and its cell search stays out of the relief)
    return Mw(m.get('mac'), m.get('mic'), m.get('cover'), m.get('id'), m.get('dir'), m.get('aniso'), m.get('band'), m.get('low'), vec2(mac, mic));
  }).setLayout({ name: 'mwShape', type: 'Mw', inputs: [V3('p'), F('px')] }) as N;

  /** vec2 metalworkHeight(p, px): the large and fine relief at uv point p (vec3), for the depth layer. */
  const metalworkHeight = Fn(([p, px]: N[]) => mwShape(p, px).get('h'))
    .setLayout({ name: 'metalworkHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // A zinc grain: the way to its nucleus, how far inside its boundary, its id. Grains warped so they are not polygons.
  const mwGrain = Fn(([p]: N[]) => {
    const q = p.mul(uMwB.w).toVar();
    // (two octaves of warp: the grains' outlines wander and are ragged where neighbours grew into each other)
    q.addAssign(vec2(vnoise3(vec3(q.mul(0.45), 1.0)), vnoise3(vec3(q.mul(0.45), 5.0))).mul(0.6)
      .add(vec2(vnoise3(vec3(q.mul(3.1), 2.0)), vnoise3(vec3(q.mul(3.1), 6.0))).mul(0.12)));
    // (on a plain sheet, where the grains are all there is to see, their outlines interlock further, as neighbouring
    // dendrites grew into each other)
    if (sheet) q.addAssign(vec2(vnoise3(vec3(q.mul(8.0), 3.0)), vnoise3(vec3(q.mul(8.0), 7.0))).mul(0.07));
    const b = floor(q).toVar(), f = q.sub(b).toVar(), o1 = vec2(0.0).toVar();
    const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar();
    Loop({ start: int(0), end: int(9), type: 'int', condition: '<' }, ({ i }: N) => {
      const kf = float(i), gy = floor(kf.div(3.0)).toVar();
      const g = vec2(kf.sub(gy.mul(3.0)).sub(1.0), gy.sub(1.0)).toVar(), c = b.add(g).toVar();
      const o = g.add(0.5).add(vec2(mwH(c, 11.1), mwH(c, 12.7)).sub(0.5).mul(0.8)).sub(f).toVar();
      const d = dot(o, o).toVar();
      If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); o1.assign(o); id.assign(mwH(c, 13.3)); }).ElseIf(d.lessThan(d2), () => { d2.assign(d); });
    });
    return vec4(o1, sqrt(d2).sub(sqrt(d1)), id);
  }).setLayout({ name: 'mwGrain', type: 'vec4', inputs: [V2('p')] }) as N;

  // Its relief (a shallow cone or dish per grain, the boundary grooved, the dendrites' arms standing a little) and the
  // dendrites' mask.
  const mwSpangle = Fn(([p, px]: N[]) => {
    const g = mwGrain(p).toVar();
    const o = g.xy.negate().toVar();
    const a = g.w.mul(6.2832).toVar(), fern = float(0.0).toVar(), keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(uMwB.w).mul(25.0))).toVar();
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
      const b = a.add(float(i).mul(1.0472)).toVar();
      const ax = vec2(cos(b), sin(b)).toVar();
      const al = dot(o, ax).toVar(), ac = abs(dot(o, vec2(ax.y.negate(), ax.x))).toVar();
      // (the arm, and its side branches at sixty degrees, shorter toward the arm's tip)
      const arm = float(1.0).sub(smoothstep(0.0, abs(al).mul(0.03).add(0.025), ac));
      const side = smoothstep(0.55, 0.95, cos(abs(al).mul(9.0).add(ac.mul(5.2)).mul(6.2832)).mul(0.5).add(0.5))
        .mul(float(1.0).sub(smoothstep(0.05, float(0.4).sub(abs(al).mul(0.25)), ac)));
      fern.assign(max(fern, max(arm, side.mul(0.6))));
    });
    fern.assign(mix(0.3, fern, keep));
    const edge = float(1.0).sub(smoothstep(0.0, 0.03, g.z));
    return MwSpg(vec2(length(o).mul(0.15).mul(g.w.sub(0.5)).sub(edge.mul(0.12)).add(fern.mul(0.4)), fern), g);
  }).setLayout({ name: 'mwSpangle', type: 'MwSpg', inputs: [V2('p'), F('px')] }) as N;

  // A grain as frost: six arms from the nucleus, the grain's own way round, each feathered with side branches at sixty
  // degrees, thinner and shorter toward its tip. Returns the feather's mask and, in d, the way the crystal runs here:
  // the grain's own, turned a little toward the arm or branch it lies on, so the feathers show faintly in the sheen
  // (Marder 2000: the spangle's contrast is the grains' and dendrites' orientation, not relief).
  const mwFeather = Fn(([p, px]: N[]) => {
    const g = mwGrain(p).toVar();
    const o = g.xy.negate().toVar();
    const a = g.w.mul(6.2832).toVar(), keep = float(1.0).sub(smoothstep(0.15, 0.4, px.mul(uMwB.w).mul(16.0))).toVar();
    const best = float(9.0).toVar(), al = float(0.0).toVar(), ac = float(0.0).toVar();
    const ax = vec2(1.0, 0.0).toVar();
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
      const b = a.add(float(i).mul(1.0472)).toVar();
      const x = vec2(cos(b), sin(b)).toVar();
      const c = dot(o, vec2(x.y.negate(), x.x)).toVar();
      If(abs(c).lessThan(best), () => { best.assign(abs(c)); ax.assign(x); al.assign(dot(o, x)); ac.assign(c); });
    });
    ax.mulAssign(sign(al.add(1e-5)));
    const L = abs(al).toVar();
    const arm = float(1.0).sub(smoothstep(0.0, L.mul(0.02).add(0.012), abs(ac))).toVar();
    // (the branches: lines at sixty degrees to the arm, leaning outward, on the arm's side the point is)
    const sc = sign(ac).toVar();
    // (V1's mat2(0.5, 0.866 s, -0.866 s, 0.5) * ax, column-major: (0.5 ax.x - 0.866 s ax.y, 0.866 s ax.x + 0.5 ax.y))
    const bd = vec2(ax.x.mul(0.5).sub(sc.mul(0.866).mul(ax.y)), sc.mul(0.866).mul(ax.x).add(ax.y.mul(0.5))).toVar();
    const v = dot(o, vec2(bd.y.negate(), bd.x)).mul(16.0).add(vnoise3(vec3(p.mul(uMwB.w).mul(3.0), 4.0)).mul(1.5)).toVar();
    const br = float(1.0).sub(smoothstep(0.08, 0.3, abs(fract(v).sub(0.5)).mul(2.0)))
      .mul(float(1.0).sub(smoothstep(float(1.2).sub(L).mul(0.25), float(1.2).sub(L).mul(0.45), abs(ac)))).toVar();
    const f = mix(0.35, max(arm, br.mul(0.8)), keep).toVar();
    const d = mix(vec2(cos(a), sin(a)), select(arm.greaterThan(br), ax, bd), f.mul(0.35));
    return MwFeather(f, g, d);
  }).setLayout({ name: 'mwFeather', type: 'MwFeather', inputs: [V2('p'), F('px')] }) as N;

  const mwPal = Fn(([i]: N[]) => {
    const k = mod(i, uMwD.x).toVar();
    return select(k.lessThan(0.5), uMwK0, select(k.lessThan(1.5), uMwK1, select(k.lessThan(2.5), uMwK2, uMwK3)));
  }).setLayout({ name: 'mwPal', type: 'vec3', inputs: [F('i')] }) as N;

  // Solid metalwork(p, px, crevice): the colour, roughness, metalness and anisotropy at uv p, from the pattern m
  // there (mwAt's or mwShape's); rub is V1's dpRub, how rubbed the pixel is (the depth layer's).
  const metalworkOf = Fn(([m, p, px, crevice, rub]: N[]) => {
    const col = vec3(uMwK0).toVar();
    const rough = float(uMwC.w).toVar();
    const band = m.get('band'), mid = m.get('id'), low = m.get('low');
    if (kind === 'mokume') {
      // (each layer its alloy's patinated colour, the boundary softened once the layers are finer than the pixel)
      const aw = clamp(px.mul(uMwA.x).mul(uMwA.y.mul(50.0).add(20.0)), 0.04, 1.0), b = floor(band).toVar();
      col.assign(mix(mwPal(b), mwPal(b.add(1.0)), smoothstep(float(1.0).sub(aw), 1.0, fract(band))));
      rough.mulAssign(float(1.15).sub(dot(col, vec3(0.3, 0.5, 0.2)).mul(0.5)));
    } else col.assign(mwPal(floor(mid.mul(7.0))));
    col.mulAssign(uMwA.w.mul(0.18).mul(fract(mid.mul(13.7)).sub(0.5)).add(1.0));
    const color = vec3(col).toVar(), sr = float(rough).toVar(), metal = float(1.0).toVar();
    const dir = vec3(m.get('dir'), 0.0).toVar(), aniso = float(m.get('aniso')).toVar();
    const k = uMwB.y, keep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(k))).toVar();
    If(uMwB.x.greaterThan(0.0), () => {
      // (brushed or mill-finished along x, as metal() in solid.ts: grooves, streaks, the spread turned to roughness)
      const sp = vec3(p.x.mul(k).mul(0.02), p.y.mul(k), 2.0).toVar();
      const fine = vnoise3(sp), streak = vnoise3(sp.mul(vec3(0.04, 0.06, 1.0)).add(7.0)).toVar();
      color.mulAssign(uMwB.x.mul(fine.sub(0.5).mul(0.25).mul(keep).add(streak.sub(0.5).mul(0.2))).add(1.0));
      sr.mulAssign(uMwB.x.mul(0.5).mul(streak.sub(0.5)).add(1.0));
      sr.assign(sqrt(sr.mul(sr).add(uMwB.x.mul(0.04).mul(float(1.0).sub(keep)))));
      If(uMwB.x.greaterThan(aniso), () => { dir.assign(vec3(1.0, 0.0, 0.0)); aniso.assign(uMwB.x); });
    });
    if (spangle && sheet) {
      // (each grain its own brightness and gloss; the sheen drawn out along the way its crystal runs, its own for
      // each grain, so each catches the light its own way; the feathers a little brighter and glossier. The grains
      // differ little (a fresh coat is an even bright silver whose grains show only as the light moves), and toward
      // its boundary each grain's own way fades to the sheet's mean over a ragged band, so neighbours meet in a soft,
      // feathery seam rather than a hard edge (Marder 2000: the dendrites of neighbouring grains interpenetrate))
      const fe = mwFeather(p, px).toVar();
      const g = fe.get('g').toVar(), d = fe.get('d'), fern = fe.get('f').toVar(), z = uMwB.z;
      const own = smoothstep(0.0, 0.25, g.z.add(vnoise3(vec3(p.mul(uMwB.w).mul(9.0), 3.0)).sub(0.5).mul(0.15))).mul(0.55).add(0.45).mul(fern.mul(0.4).add(0.6)).toVar();
      color.mulAssign(z.mul(own.mul(0.08).mul(fract(g.w.mul(7.31)).sub(0.5)).add(fern.sub(0.35).mul(0.12))).add(1.0));
      sr.assign(mix(sr, sr.mul(own.mul(fract(g.w.mul(3.17)).mul(0.2).sub(0.1)).add(1.0)).mul(float(1.0).sub(fern.mul(0.25))), z));
      dir.assign(mix(dir, vec3(normalize(mix(vec2(1.0, 0.0), d, own).add(1e-4)), 0.0), z));
      aniso.assign(mix(aniso, fract(g.w.mul(5.9)).mul(0.12).add(0.06).mul(own), z));
    } else if (spangle) {
      // (each grain its own brightness, gloss and grain direction; the dendrites a little darker and duller)
      const sp = mwSpangle(p, px).toVar();
      const g = sp.get('g').toVar(), fern = sp.get('r').y.toVar(), z = uMwB.z;
      const a = g.w.mul(6.2832).toVar();
      color.mulAssign(z.mul(fract(g.w.mul(7.31)).sub(0.5).mul(0.08).sub(fern.mul(0.25))).add(1.0));
      sr.assign(mix(sr, sr.mul(fract(g.w.mul(3.17)).mul(0.3).add(0.85)).add(fern.mul(0.12)), z));
      dir.assign(mix(dir, vec3(cos(a), sin(a), 0.0), z)); aniso.assign(mix(aniso, 0.15, z));
    }
    const bare = vec3(color).toVar();
    const rec = clamp(max(crevice, low.mul(0.85)), 0.0, 1.0).toVar();
    const n = fbm3f(vec3(p.mul(2.3), 9.0), px.mul(2.3)).toVar(), grit = vnoise3(vec3(p.mul(70.0), 2.0)).toVar();
    If(uMwC.x.greaterThan(0.0), () => {
      // (tarnish: a dark oxide or sulphide grown in the recesses and in patches, rubbed off what is handled)
      const t = uMwC.x.mul(clamp(rec.mul(1.1).add(n.sub(0.45).mul(0.6)).add(grit.mul(0.15)), 0.0, 1.0)).mul(float(1.0).sub(rub)).toVar();
      t.assign(smoothstep(0.05, 0.75, t));
      color.assign(mix(color, uMwT.mul(n.mul(0.6).add(0.7)), t));
      sr.assign(mix(sr, max(sr, 0.45), t));
      metal.assign(mix(1.0, 0.75, t));
    });
    If(uMwC.y.greaterThan(0.0), () => {
      // (rust: in the recesses and troughs, where water lies, and in patches; matte, no longer metal; streaked downward)
      const run = vnoise3(vec3(p.x.mul(30.0), p.y.mul(1.2), 5.0));
      const r = uMwC.y.mul(clamp(rec.mul(0.6).add(n.sub(0.45).mul(0.9)).add(run.sub(0.5).mul(0.35)).add(grit.mul(0.2)), 0.0, 1.0));
      const c = smoothstep(0.25, 0.5, r).toVar();
      const tone = uMwR.mul(mix(0.5, vnoise3(vec3(p.mul(11.0), 4.0)), float(1.0).sub(smoothstep(0.25, 0.6, px.mul(11.0)))).mul(0.7).add(0.55)).mul(grit.mul(0.4).add(0.8));
      color.assign(mix(color, tone, c));
      sr.assign(mix(sr, 0.88, c)); metal.assign(mix(metal, 0.0, c)); aniso.mulAssign(float(1.0).sub(c));
    });
    If(uMwD.z.greaterThan(0.0), () => {
      // (grime: dark oil and dirt packed where a cloth does not reach: the recesses, and by kind the overlaps of rings,
      // the crossings of wires, a ring round each punched hole; patchy, rubbed off the high points)
      const gz = kind === 'chainmail' || kind === 'mesh' ? max(rec, band.mul(0.8))
        : kind === 'perforated' ? max(rec.mul(0.5), exp(max(band, 0.0).negate().mul(7.0))) : rec;
      // (each hole or ring its own share; elsewhere the units are cells whose edges would show, so smooth patches only)
      const own = kind === 'perforated' || kind === 'chainmail' ? fract(mid.mul(17.3)).mul(0.8).add(0.6) : float(1.0);
      const g = smoothstep(0.2, 0.7, uMwD.z.mul(gz).mul(n.mul(n).mul(2.0).add(0.1)).mul(own).add(grit.sub(0.5).mul(0.1))).mul(float(1.0).sub(rub)).toVar();
      color.assign(mix(color, uMwG.mul(grit.mul(0.5).add(0.75)), g));
      sr.assign(mix(sr, 0.7, g)); metal.assign(mix(metal, 0.3, g)); aniso.mulAssign(float(1.0).sub(g));
    });
    If(uMwD.w.greaterThan(0.0), () => {
      // (worn: the faces that rub, a ring's outer face, a lug's crown, a knurl's flattened crests, an engraving's flats,
      // back to bright polished metal through whatever lay on them, in streaks along the rubbing)
      const top = kind === 'knurl' ? band : smoothstep(0.72, 0.95, float(1.0).sub(low));
      const wr = uMwD.w.mul(top).mul(smoothstep(0.25, 0.65, n.mul(0.6).add(vnoise3(vec3(p.mul(vec2(90.0, 9.0)), 3.0)).mul(0.4)))).toVar();
      color.assign(mix(color, bare.mul(1.18), wr)); sr.assign(mix(sr, uMwC.w.mul(0.45), wr)); metal.assign(mix(metal, 1.0, wr));
    });
    if (smudge) {
      const sm = uMwC.z.mul(smudgeAt(vec3(p, 0.0), px, 1.0)).mul(float(1.0).sub(rub.mul(0.6))).toVar();
      sr.assign(mix(sr, max(sr, 0.3), sm));
      color.mulAssign(float(1.0).sub(sm.mul(0.08)));
      aniso.mulAssign(float(1.0).sub(sm.mul(0.7)));
    }
    return Solid(color, sr, metal, 0.0, vec3(0.0), dir, aniso);
  }).setLayout({ name: 'metalworkOf', type: 'Solid', inputs: [{ name: 'm', type: 'Mw' }, V2('p'), F('px'), F('crevice'), F('rub')] }) as N;

  /** V1's metalwork(p, px, crevice), the pattern evaluated here (for the parity cases; the harness uses metalworkOf). */
  const metalwork = (p: N, px: N, crevice: N, rub: N = 0.0): N => metalworkOf(mwAt(p.mul(uMwA.x), float(px).mul(uMwA.x)), p, px, crevice, rub);

  return { mwAt, mwShape, metalworkHeight, metalworkOf, metalwork, mwGrain, mwSpangle, mwFeather, mwPal };
}
