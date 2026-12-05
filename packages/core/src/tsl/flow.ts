// Water and what flows slowly, in TSL: the same functions as FLOW_HEIGHT and FLOW_COLOUR in ../glsl/flow.ts, checked
// against them by the parity harness (packages/core/test/parity/flow.parity.ts). V1's define (FW_SEA, FW_RAPIDS,
// FW_TAR, FW_SAP) is the `kind` argument here: only the chosen kind's code is built. Each is a still moment of the flow
// (V1 never fed these kinds the time, so neither does this). Worked out in the object's own coordinates, in the plane
// q = (x + 0.7 z, y - 0.45 z) turned to the direction (the wind, the flow, or down the trunk).
// V1's globals lvCoat (the tar's and the sap's clear coat, pixel by pixel) and lvGlowK (light the sap carries
// through) are members of the colour's returned struct, FwLook.
//
// Where the looks come from:
//  - Sea surface: a wind sea as a sum of wave trains, their directions spread round the wind's and their heights
//    falling with their frequency as a fully developed sea's spectrum does (Pierson & Moskowitz, "A proposed spectral
//    form for fully developed wind seas based on the similarity theory of S. A. Kitaigorodskii", J. Geophys. Res. 69,
//    1964; summed in the manner of Tessendorf, "Simulating Ocean Water", SIGGRAPH course notes 2001, but as a handful
//    of trains, not an FFT); crests sharpened as a trochoid's are; whitecaps where the crests are highest, their foam
//    trailing down the wind in streaks and windrows (Langmuir, "Surface motion of water induced by wind", Science 87,
//    1938); green where light comes through a crest; the sky in it from the clear coat.
//  - Rapids: water over a rough bed: standing waves in trains across the flow where it is fast and shallow, breaking
//    white on their upstream faces; boulders breaking the surface with a pillow of white water above them and a dark
//    smooth eddy below; glassy tongues between; streaks along the flow (Chanson, "The Hydraulics of Open Channel
//    Flow", 2nd ed., 2004, ch. 3 on hydraulic jumps and standing waves; Leopold, Wolman & Miller, "Fluvial Processes
//    in Geomorphology", 1964).
//  - Tar (as at a natural seep): a viscous skin wrinkled into folds bowed down the slope where the surface cooled
//    faster than the tar beneath, as a viscous layer under a stiffer skin folds (Fink & Fletcher, "Ropy pahoehoe:
//    surface folding of a viscous fluid", J. Volcanol. Geotherm. Res. 4, 1978); gas bubbles risen to domes, some burst
//    to craters; gravel and sand sunk into it; dust settled on the older parts, dulling them; an oil film's colours in
//    the hollows (Born & Wolf, "Principles of Optics", ch. 7).
//  - Tree sap (a conifer's resin): resin bleeds from wounds in the bark and runs down in rivulets of every length and
//    width that wander with the bark's furrows (Huppert, "Flow and instability of a viscous current down a slope",
//    Nature 300, 1982), thin where they run and pooled into a drop where each stopped; a clear amber body, the bark
//    seen through it darkened and warmed by absorption over the path in and out (Beer-Lambert), deep red-amber and
//    glowing where thick; older runs crystallised white, opaque and matt as the volatile terpenes evaporate; bubbles
//    and bits of bark trapped in it (Langenheim, "Plant Resins: Chemistry, Evolution, Ecology and Ethnobotany", Timber
//    Press 2003, ch. 1 and 4); the bark's plates and fissures between the runs.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, pow, exp, abs, sin, cos, sqrt, dot, sign, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps } from './depth';
import { Lv, lsq, lvPlane, lvCell2, lvSmax, livingFns } from './living';
import { ckCell } from './crack';
import type { LvUniforms } from './tanned';
import type { LivingContext } from '../living/node';
import type { FlowKind } from '../flow/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The colour as the harness takes it: the colour, the roughness, the clear coat (V1's lvCoat) and the light carried
 * through (V1's lvGlowK). */
export const FwLook = struct({ color: 'vec3', rough: 'float', coat: 'vec2', glow: 'vec3' }, 'FwLook') as N;

// Foam as a bubble raft: films meeting in a network (Plateau's laws; Weaire & Hutzler, "The Physics of Foams",
// 1999, ch. 2), drawn out along the flow by the shear (read in coordinates stretched along x). Where foam is fresh
// and thick the films are wide and the holes close up into white; as it drains and decays the films thin and the
// holes open, so the edge of a patch is lace, not a line. The network is the ridges of two octaves of value noise
// (1 - |2n - 1|, the "ridged" sum of Musgrave, in Ebert et al., "Texturing and Modeling", 3rd ed. 2003, ch. 16),
// whose ridges branch and join at every size, thresholded lower the fresher the foam. cover 0 to 1 is how fresh and
// thick it is here; px the pixel in the stretched coordinates, beyond which the lace fades to its mean.
export const fwLace = Fn(([q, cover, px]: N[]) => {
  const n1 = vnoise3(vec3(q, 3.0)).toVar();
  const n2 = mix(0.5, vnoise3(vec3(q.mul(2.7), 5.0)), float(1.0).sub(smoothstep(0.3, 0.8, px.mul(2.7)))).toVar();
  const r = float(1.0).sub(abs(n1.mul(2.0).sub(1.0))).mul(0.65).add(float(1.0).sub(abs(n2.mul(2.0).sub(1.0))).mul(0.35));
  const t = float(0.95).sub(cover.mul(0.75)).toVar();
  const lace = smoothstep(t, t.add(0.08).add(px), r);
  return mix(lace, cover, smoothstep(0.3, 0.8, px)).mul(smoothstep(0.03, 0.2, cover));
}).setLayout({ name: 'fwLace', type: 'float', inputs: [V2('q'), F('cover'), F('px')] }) as N;

const fwFilm = Fn(([x]: N[]) => vec3(0.5).add(cos(vec3(x).add(vec3(0.0, 0.33, 0.67)).mul(6.2832)).mul(0.5)))
  .setLayout({ name: 'fwFilm', type: 'vec3', inputs: [F('x')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → FwLook. `ctx`
 * gives the depth layer (the sap's lvContact reads its map); without it, lvContact is 0, as V1's before the map is
 * baked. */
export function flowFns(kind: FlowKind, u: LvUniforms, ctx: LivingContext = {}) {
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
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'sea') {
      // (twelve wave trains round the wind, x down the wind, from the long swell to short chop, the shorter ones spread
      // wider round the wind, as a directional spectrum spreads (Mitsuyasu et al., J. Phys. Oceanogr. 5, 1975); each a
      // sharpened crest; their sum; a fine chop; whitecaps on the highest crests, foam drawn down the wind)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.3), 1.0)), vnoise3(vec3(q.mul(0.3), 2.0))).mul(0.4)).toVar();
      const H = float(0.0).toVar(), amp = float(0.0).toVar();
      // (a loop, not written out: its hashes of constants would be folded when the shader is compiled)
      Loop({ start: int(0), end: int(12), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi = float(i).toVar();
        const a = hash31(vec3(fi, 1.0, 3.0)).sub(0.5).mul(fi.mul(0.12).add(1.2)).toVar();
        const f = fi.mul(0.55).add(1.0).add(hash31(vec3(fi, 2.0, 3.0)).mul(0.4)).toVar();
        const A = pow(f, -1.5).toVar();
        const ph = dot(wq, vec2(cos(a), sin(a))).mul(f).mul(3.0).add(hash31(vec3(fi, 4.0, 3.0)).mul(6.2832));
        // (a trochoid's sharp crest and flat trough, roughly: the sine raised and pinched toward its top)
        const w = sin(ph).mul(0.5).add(0.5);
        H.addAssign(A.mul(pow(w, 1.6).sub(0.4)));
        amp.addAssign(A);
      });
      H.divAssign(amp);
      const chop0 = vnoise3(vec3(q.mul(6.0), 1.0)).add(vnoise3(vec3(q.mul(13.0), 2.0)).mul(0.5));
      const chop = mix(0.75, chop0, float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(13.0)))).toVar();
      // (foam: fresh on the highest crests, then streaks and windrows drawn out down the wind from crests past, older
      // and thinner the farther they run (Langmuir 1938); both as lace (fwLace) in cells stretched down the wind)
      const cap = uLvB.z.mul(smoothstep(0.22, 0.42, H.add(vnoise3(vec3(q.mul(1.5), 5.0)).sub(0.5).mul(0.15)))).toVar();
      const st = uLvB.w.mul(smoothstep(0.5, 0.8, vnoise3(vec3(q.x.mul(0.25), q.y.mul(3.0), 7.0)).add(vnoise3(vec3(q.mul(vec2(0.6, 6.0)), 8.0)).sub(0.5).mul(0.25)))).toVar();
      const cover = max(cap, st.mul(0.55));
      const foam = fwLace(q.mul(vec2(2.5, 7.0)), cover, qpx.mul(7.0)).toVar();
      return Lv(vec2(H.mul(uLvB.x).mul(0.55).add(0.5), uLvB.y.mul(0.22).mul(chop.sub(0.75)).add(0.5).add(foam.mul(0.12))),
        foam, H, cap, st, vec3(0.0));
    }
    if (kind === 'rapids') {
      // (x along the flow: three trains of standing waves across it, each its own wavelength, slant and bend, so their
      // crests cross and break up; boulders, some breaking the surface with a pillow of white water above them and an
      // eddy below, some just under it as glassy humps; white water where the waves break, bubbly with dark holes)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.5), 1.0)).mul(0.3), vnoise3(vec3(q.mul(0.35), 2.0)).mul(0.4))).toVar();
      const wave = float(0.0).toVar();
      // (a loop, not written out: its hashes of constants would be folded when the shader is compiled)
      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi = float(i).toVar();
        const f = fi.mul(0.9).add(1.6).add(hash31(vec3(fi, 1.0, 7.0)).mul(0.4)).toVar();
        const a = hash31(vec3(fi, 2.0, 7.0)).sub(0.5).mul(0.6).toVar();
        const ph = dot(wq, vec2(cos(a), sin(a))).mul(f).add(vnoise3(vec3(wq.mul(0.6), fi.add(3.0))).mul(0.8)).add(hash31(vec3(fi, 3.0, 7.0)));
        wave.addAssign(pow(sin(ph.mul(6.2832)).mul(0.5).add(0.5), 2.0).div(fi.mul(0.5).add(1.0)));
      });
      wave.divAssign(2.17);
      const train = uLvB.z.mul(smoothstep(0.25, 0.6, vnoise3(vec3(q.mul(0.3), 3.0)))).toVar();
      const RC = lvCell2(q.mul(0.9).add(3.0)).toVar(), Rz = RC.get('f').z.toVar(), o = RC.get('o').toVar();
      const rs = fract(Rz.mul(5.0)).mul(0.1).add(0.15).toVar();
      const rr = length(o.mul(vec2(0.9, 1.15))).div(rs).toVar();
      const isR = step(fract(Rz.mul(7.0)), uLvB.y.mul(0.55)).toVar();
      const above = step(0.45, fract(Rz.mul(3.0))).toVar();
      const dome = isR.mul(sqrt(dpSat(float(1.0).sub(rr.mul(rr))))).mul(vnoise3(vec3(o.mul(9.0), Rz)).mul(0.3).add(0.8)).toVar();
      const rock = dome.mul(above).toVar();
      const hump = dome.mul(float(1.0).sub(above)).toVar();
      // (the pillow upstream of a rock; the eddy below it, smooth and dark)
      const notRock = float(1.0).sub(step(1e-3, rock)).toVar();
      const pillow = isR.mul(smoothstep(1.7, 0.9, length(o.add(vec2(rs.mul(0.6), 0.0)).mul(vec2(1.3, 0.8))).div(rs))).mul(notRock).toVar();
      const eddy = isR.mul(smoothstep(1.8, 0.8, length(o.sub(vec2(rs.mul(1.2), 0.0)).mul(vec2(0.7, 1.0))).div(rs))).mul(notRock).toVar();
      const streak = vnoise3(vec3(q.x.mul(0.5), q.y.mul(9.0), 5.0)).toVar();
      const rough = vnoise3(vec3(q.mul(vec2(0.8, 1.6)), 6.0)).mul(0.65).add(vnoise3(vec3(q.mul(2.1), 7.0)).mul(0.35));
      const pre = wave.mul(train).mul(1.3).add(smoothstep(0.55, 0.9, wave).mul(0.35)).add(uLvB.x.mul(0.6).mul(rough))
        .add(pillow.mul(0.55)).add(hump.mul(0.3)).sub(eddy.mul(0.6)).toVar();
      // (white water as lace (fwLace): solid where the water breaks hardest, opening into a bubbly net toward its edges
      // and torn into streaks that trail down the flow from it, drawn out along x as the current stretches them)
      const cover = smoothstep(0.42, 0.9, pre.add(vnoise3(vec3(q.mul(6.0), 9.0)).sub(0.5).mul(0.2))).toVar();
      const trail = smoothstep(0.5, 0.85, vnoise3(vec3(q.x.mul(0.7), q.y.mul(16.0), 8.0)).add(streak.sub(0.5).mul(0.3))).mul(smoothstep(0.15, 0.45, pre));
      cover.assign(max(cover, trail.mul(0.4)).mul(notRock));
      const white = fwLace(q.mul(vec2(6.0, 17.0)), cover, qpx.mul(17.0)).toVar();
      const bub = mix(1.0, smoothstep(0.3, 0.65, vnoise3(vec3(q.mul(14.0), 2.0)).mul(0.6).add(vnoise3(vec3(q.mul(31.0), 3.0)).mul(0.4))), uLvB.w).toVar();
      const hx = max(float(0.45).add(wave.mul(0.16).mul(train)).add(hump.mul(0.06)).add(pillow.mul(0.05)).sub(eddy.mul(0.04)).add(lump.mul(0.05)).add(cover.mul(0.04)),
        rock.mul(0.5).add(0.35));
      const hy = float(0.5).add(notRock.mul(streak.sub(0.5).mul(0.1).mul(float(1.0).sub(white)).add(white.mul(0.3).mul(bub.sub(0.5)))))
        .add(rock.mul(0.25).mul(vnoise3(vec3(q.mul(4.0), 1.0)).sub(0.5)));
      return Lv(vec2(hx, hy), Rz, white, rock, eddy, vec3(smoothstep(0.35, 0.55, pre), streak, bub));
    }
    if (kind === 'tar') {
      // (x down the slope: folds of the skin bowed downstream, in lobes; bubbles, some burst; grit sunk in; dust)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.4), 1.0)), vnoise3(vec3(q.mul(0.4), 2.0))).mul(0.3)).toVar();
      const bow = lsq(sin(wq.y.mul(0.8).add(vnoise3(vec3(wq.mul(0.3), 4.0)).mul(0.5)))).mul(0.35);
      const fx = wq.x.sub(bow).mul(3.5).add(vnoise3(vec3(wq.mul(1.2), 3.0)).mul(0.4)).toVar();
      const fold = uLvB.x.mul(pow(sin(fx.mul(6.2832)).mul(0.5).add(0.5), 2.0)).mul(smoothstep(0.3, 0.6, vnoise3(vec3(wq.mul(0.5), 6.0)).add(0.2))).toVar();
      const BC = lvCell2(q.mul(1.4).add(2.0)).toVar(), Bz = BC.get('f').z.toVar();
      const br = fract(Bz.mul(7.0)).mul(0.2).add(0.18);
      const bd = length(BC.get('o')).div(br).toVar();
      const isB = step(fract(Bz.mul(3.0)), uLvB.y.mul(0.7)).toVar();
      const burst = step(0.6, fract(Bz.mul(11.0))).toVar();
      const dome = isB.mul(float(1.0).sub(burst)).mul(sqrt(dpSat(float(1.0).sub(bd.mul(bd))))).toVar();
      const crater = isB.mul(burst).mul(exp(lsq(bd.sub(0.75).div(0.18)).negate()).mul(0.8).sub(smoothstep(0.7, 0.2, bd).mul(0.6))).toVar();
      const G = ckCell(q.mul(5.0).add(5.0), 0.9, 0.2, 9.0).toVar(), Gf = G.get('f').toVar(), go = G.get('o').toVar();
      const gr = length(go).div(max(length(go).add(Gf.x), 1e-4));
      const isG = step(fract(Gf.z.mul(5.0)), uLvB.z.mul(0.3));
      const grit = isG.mul(sqrt(dpSat(float(1.0).sub(lsq(gr.div(0.8)))))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(5.0)))).toVar();
      const dust = uLvB.w.mul(smoothstep(0.5, 0.72, vnoise3(p.mul(1.4).add(7.0)).add(fold.mul(0.25)).add(vnoise3(p.mul(6.0)).mul(0.15)))).toVar();
      const sand = uLvB.z.mul(step(0.86, hash31(floor(vec3(q.mul(60.0), 1.0))))).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(60.0)))).toVar();
      return Lv(vec2(float(0.45).add(lump.mul(0.12)).add(dome.mul(0.3)).add(crater.mul(0.15)),
        float(0.5).add(fold.mul(0.3)).add(grit.mul(0.35)).add(sand.mul(0.1)).add(dust.mul(0.08).mul(vnoise3(vec3(q.mul(20.0), 2.0)).sub(0.5)))),
      Gf.z, fold, dome.add(max(crater, 0.0)), dust, vec3(grit, sand, crater));
    }
    // (sap. x across the trunk, y down it: bark plates and fissures; resin runs down from wounds, each its own width
    // and length, swelling at the wound and beading at its end; old resin crusted white)
    const bq = q.mul(vec2(1.6, 0.45)).toVar();
    bq.x.addAssign(vnoise3(vec3(bq.mul(0.8), 1.0)).mul(0.3));
    const Pz = ckCell(bq, 0.85, 0.25, 4.0).get('f').toVar();
    const fiss = float(1.0).sub(smoothstep(0.0, qpx.mul(2.0).add(0.12), Pz.x)).toVar();
    const plate = float(0.35).add(fract(Pz.z.mul(7.0)).mul(0.15)).add(vnoise3(vec3(bq.mul(vec2(3.0, 0.8)), 2.0)).sub(0.5).mul(0.1)).sub(fiss.mul(0.25)).toVar();
    // (the runs: in columns across the trunk, each from a wound: a small irregular pool where it bled, a thin body that
    // thickens as it goes down (the resin drains toward the front of the run), and a drop at its foot where it has
    // pooled and stopped, a tear longer above than below. Lengths from a short tear to a long run, most short (the
    // square of a uniform); widths from a thread to a finger. The body wanders across the trunk, drawn into the
    // fissure it starts in and out round the plates, as a viscous film down a rough incline follows its low ground
    // (Huppert, "Flow and instability of a viscous current down a slope", Nature 300, 1982). Each part is a distance
    // to a capsule or a disc, so the ends are round, with no hook or crossbar. A loop, as V1's: the runs are placed by
    // a hash, and writing such loops out has moved features elsewhere.)
    const th = float(0.0).toVar(), end = float(0.0).toVar(), id = float(0.0).toVar();
    Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=' }, ({ i }: N) => {
      const col = floor(q.x.mul(3.0)).add(float(i)).toVar();
      const h = hash31(vec3(col, 5.0, 2.0)).toVar();
      If(h.lessThanEqual(uLvB.x.mul(0.6).add(0.35)), () => {
        const uu = fract(h.mul(3.7)).toVar(), w = fract(h.mul(17.0)).toVar();
        const W0 = w.mul(w).mul(0.11).add(0.02).toVar(), L = uu.mul(uu).mul(3.2).add(0.2).toVar();
        const y0 = float(2.0).sub(fract(h.mul(7.1)).mul(2.8)).toVar(), y1 = y0.sub(L).toVar();
        const rD = W0.mul(fract(h.mul(23.0)).mul(0.9).add(1.6)).toVar(), rW = W0.mul(fract(h.mul(31.0)).mul(0.8).add(0.9)).toVar();
        If(q.y.lessThanEqual(y0.add(rW.mul(2.0))).and(q.y.greaterThanEqual(y1.sub(rD.mul(1.6)))), () => {
          const x0 = col.add(0.5).add(fract(h.mul(13.0)).sub(0.5).mul(0.5)).div(3.0);
          // (the wander, slow down the trunk, and a pull toward the fissure the run is in)
          const xc = x0.add(vnoise3(vec3(col.mul(7.0), q.y.mul(1.4), 3.0)).sub(0.5).mul(0.2)).add(fiss.mul(0.03).mul(sign(fract(h.mul(41.0)).sub(0.5)))).toVar();
          const tt = dpSat(y0.sub(q.y).div(L)).toVar();
          const Wb = W0.mul(tt.mul(0.55).add(0.45));
          const dy = max(q.y.sub(y0), 0.0).add(max(y1.sub(q.y), 0.0));
          const body = dpSat(float(1.0).sub(lsq(length(vec2(q.x.sub(xc), dy)).div(Wb)))).mul(tt.mul(0.3).add(0.16));
          // (the wound's pool: a low smear a little longer than wide, ragged, where the run begins)
          const dw = vec2(q.x.sub(xc).add(fract(h.mul(53.0)).sub(0.5).mul(rW)), q.y.sub(y0).add(rW.mul(0.5)).mul(0.8)).toVar();
          const wound = dpSat(float(1.0).sub(dot(dw, dw).div(rW.mul(rW).mul(vnoise3(vec3(q.mul(11.0), h.mul(9.0))).add(0.3))))).mul(0.35);
          const dd0 = q.y.sub(y1).add(rD.mul(0.35)).toVar();
          const dd = vec2(q.x.sub(xc), dd0.mul(select(dd0.greaterThan(0.0), float(0.55), float(1.0)))).toVar();
          const drop = dpSat(float(1.0).sub(dot(dd, dd).div(rD.mul(rD)))).mul(w.mul(0.25).add(0.75));
          const tk = max(body, max(wound, drop)).toVar();
          If(tk.greaterThan(th), () => { th.assign(tk); end.assign(tt); id.assign(h); });
        });
      });
    });
    // (old runs crystallised: the volatile terpenes gone, the resin turns white, opaque and matt, from the wound down
    // and in patches; a fresh run stays clear, with only a little bloom at its edges. Which runs are old is the run's
    // own, so a run is clear or crusted, not spotted at random)
    const old = step(fract(id.mul(29.0)), uLvB.y.mul(0.9));
    const crust = step(1e-3, th).mul(max(old.mul(smoothstep(0.45, 0.7, vnoise3(vec3(q.mul(6.0), 8.0)).add(float(1.0).sub(end).mul(0.4)))),
      uLvB.y.mul(0.6).mul(smoothstep(0.12, 0.0, th)).mul(step(0.55, vnoise3(vec3(q.mul(11.0), 9.0)))))).toVar();
    // (resin is a liquid that wets the bark: it fills the fissure it runs over to a level surface, its edge thins to
    // nothing at a low contact angle (the cross-section a meniscus, not a half-cylinder), and it meets the bark in a
    // fillet (lvSmax), so a run lies in the bark rather than on it)
    const wr = smoothstep(0.0, 0.2, th);
    const top = plate.add(fiss.mul(0.25)).add(0.02).add(th.mul(0.34)).sub(float(1.0).sub(wr).mul(0.6));
    return Lv(vec2(lvSmax(plate.add(lump.mul(0.06)), top.add(lump.mul(0.04)), 0.05),
      float(0.5).add(float(1.0).sub(step(1e-3, th)).mul(0.35).mul(vnoise3(vec3(bq.mul(3.0), 1.0)).sub(0.5))).add(crust.mul(0.35).mul(vnoise3(vec3(q.mul(6.0), 2.0)).sub(0.4)))),
    id, th, crust, fiss, vec3(end, Pz.z, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const coat = vec2(1.0, 0.0).toVar(), glow = vec3(0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    if (kind === 'sea') {
      // (deep blue, darker in the troughs, green where light comes through a high crest; under fresh foam the water
      // milky green-blue with the bubbles below the surface; the foam's lace white, thinning to grey-blue where it is old)
      col.assign(uLvK0.mul(mot.mul(0.3).add(0.8)));
      col.assign(mix(col, uLvK2, smoothstep(0.1, 0.45, ca).mul(0.6).mul(float(1.0).sub(cb))));
      col.assign(mix(col, uLvK3, smoothstep(0.05, -0.3, ca).mul(0.6)));
      col.assign(mix(col, mix(uLvK2, uLvK1, 0.3), smoothstep(0.1, 0.7, cb).mul(0.4)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.25).add(0.75)).mul(max(cb, cc).mul(0.3).add(0.7)), cid));
      rough.assign(mix(uLvC.x, 0.7, cid));
    } else if (kind === 'rapids') {
      // (green-brown water, paler and greener where it is full of air, darker in the eddies, streaked along the flow;
      // white water with dark holes between its bubbles; wet dark boulders)
      // (the water's tone wandering with depth: tea-dark in the deep runs and eddies, greener and paler over the shallows
      // and where it is full of air, streaked along the flow)
      col.assign(uLvK0.mul(mot.mul(0.6).add(0.6)).mul(ce.y.mul(0.5).add(0.75)));
      col.assign(mix(col, uLvK0.mul(vec3(1.5, 1.8, 1.6)), ce.x.mul(0.5)));
      col.assign(mix(col, uLvK3, cc.mul(0.55)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.25).add(0.75)).mul(ce.z.mul(0.45).add(0.55)).mul(ce.x.mul(0.25).add(0.75)), ca));
      const rk = uLvK2.mul(vnoise3(p.mul(5.0).add(cid.mul(9.0))).mul(0.7).add(0.6));
      const isRock = step(1e-3, cb).toVar();
      col.assign(mix(col, rk, isRock));
      rough.assign(mix(mix(uLvC.x, 0.55, ca), 0.3, isRock));
    } else if (kind === 'tar') {
      // (black, a faint brown where thin; oil colours in the hollows; grit and sand pale and dusty; dust dulling it)
      const cv = abs(dot(n, v));
      col.assign(uLvK0.mul(mot.mul(0.4).add(0.8)));
      const hol = smoothstep(0.55, 0.2, c.get('h').y).mul(float(1.0).sub(cc));
      col.addAssign(uLvK1.mul(0.05).mul(fwFilm(vnoise3(p.mul(3.0)).mul(2.0).add(0.4).add(float(1.0).sub(cv).mul(0.6)))).mul(hol));
      const gv = uLvK2.mul(fract(cid.mul(7.3)).mul(0.7).add(0.6)).mul(mot.mul(0.3).add(0.8));
      col.assign(mix(col, gv, max(ce.x, ce.y.mul(0.8))));
      col.assign(mix(col, uLvK2.mul(0.45), cc.mul(0.75)));
      coat.assign(vec2(float(1.0).sub(max(cc, ce.x).mul(0.9)), cc.mul(0.3)));
      rough.assign(mix(uLvC.x, 0.8, max(cc, max(ce.x, ce.y))));
    } else {
      // (bark grey-brown, the fissures darker; the resin amber, deeper with its thickness, pale where thin; white crust;
      // bubbles and specks trapped in it; light carried through it)
      const bark = uLvK1.mul(fract(ce.y.mul(5.3)).mul(0.45).mul(vr).add(0.75).add(mot.mul(0.2))).toVar();
      bark.assign(mix(bark, uLvK3, cc.mul(0.7)));
      const th = ca;
      // (the resin is a clear amber body over the bark: what is seen is the bark, lit through the resin and back out,
      // its light taken away by the resin's absorption over twice the thickness (Beer-Lambert: the body colour,
      // surface.color, is what one unit of thickness lets through, raised to the path length), and a little light
      // scattered in the resin itself. Thin: the bark's own colour, warmed; thick: deep red-amber; a pooled drop glows
      // with the light it carries through (lvGlowK))
      const T = pow(max(uLvK0, vec3(1e-3)), vec3(th.mul(3.2).add(0.4))).toVar();
      const res = bark.mul(T).mul(1.25).add(uLvK0.mul(T).mul(0.35).mul(smoothstep(0.1, 0.8, th))).toVar();
      // (bubbles and specks looked up only where there is resin to hold them)
      If(th.greaterThan(0.0), () => {
        const bc = lvCell2(lvPlane(p).mul(k).mul(14.0)).toVar(), bz = bc.get('f').z.toVar(), lo = length(bc.get('o')).toVar();
        const bub = step(0.75, fract(bz.mul(7.0))).mul(float(1.0).sub(smoothstep(0.0, 0.08, abs(lo.sub(0.16))))).mul(uLvB.z).mul(0.6).mul(smoothstep(0.15, 0.4, th));
        const speck = uLvB.z.mul(step(0.94, fract(bz.mul(13.0)))).mul(smoothstep(0.3, 0.2, lo));
        res.assign(mix(res, uLvK0.mul(0.9).add(0.1), bub));
        res.assign(mix(res, uLvK3, speck));
      });
      // (round each run the bark darkened where resin has soaked in; dirt and shadow in the crease where a drop or a
      // thick run meets the bark)
      const on = smoothstep(0.0, 0.06, th).toVar();
      bark.mulAssign(float(1.0).sub(smoothstep(0.0, 0.06, th.add(mot.sub(0.2).mul(0.03))).mul(0.3).mul(float(1.0).sub(on))));
      col.assign(mix(bark, res, on));
      // (the crust: white, a little grey and yellowed, powdery)
      col.assign(mix(col, uLvK2.mul(mot.mul(0.25).add(0.8)), cb));
      col.mulAssign(float(1.0).sub(lvContact(p, n, 0.04).mul(0.45)));
      glow.assign(uLvK0.mul(uLvK0).mul(0.6).mul(on).mul(float(1.0).sub(cb)).mul(smoothstep(0.15, 0.9, th)));
      // (gloss and the clear coat on the resin only: the bark and the crust are dry)
      coat.assign(vec2(on.mul(float(1.0).sub(cb)), 0.0));
      rough.assign(mix(0.85, uLvC.x, on));
      rough.assign(mix(rough, 0.9, cb));
    }
    return FwLook(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), coat, glow);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'FwLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n, v]: N[]) => colourOf(c, p, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'FwLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
