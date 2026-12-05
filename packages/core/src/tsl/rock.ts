// Rocks as they are found, in TSL: the same functions as ROCK_HEIGHT and ROCK_COLOUR in ../glsl/rock.ts, checked
// against them by the parity harness (packages/core/test/parity/rock.parity.ts). A knapped flint nodule, banded gneiss,
// garnet mica schist, a conglomerate, a welded tuff, an ammonite in its limestone, and a polished section of petrified
// wood. Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction,
// except the flint, read in three dimensions for the sphere. The ammonite's and the wood's section lie on the slab's
// face (z over 0.13); their sides and back are the matrix or the bark. V1's define (RK_FLINT … RK_PETRIFIED) is the
// `kind` argument here: only the chosen kind's code is built.
//
// Where the looks come from:
//  - Flint: a nodule from chalk, its white porous cortex left in patches; the rest struck off in flake scars, each a
//    shallow concave dish with ripples round the point of percussion, the scars meeting in sharp ridges (conchoidal
//    fracture of a brittle glassy solid: Cotterell & Kamminga, "Mechanics of Pre-industrial Technology", Cambridge
//    1990, ch. 6 on fracture of stone); the flint dark and waxy, clouded paler, a grey band under the cortex, specks of
//    fossil sponge.
//  - Gneiss: bands of pale quartz and feldspar and dark biotite and hornblende, folded; eyes (augen) of pink feldspar
//    with the bands bent round them; the grains drawn out along the foliation; the dark bands weathered back
//    (Passchier & Trouw, "Micro-tectonics", 2nd ed., Springer 2005, on gneissic banding and augen).
//  - Schist: a foliation of mica, silvery and sheeny along the crenulation's fold axes, crinkled into small chevron
//    folds, flaking in thin sheets; garnet porphyroblasts standing proud with the mica wrapped round them; lenses of
//    quartz; rust stains (Passchier & Trouw 2005, on crenulation cleavage and porphyroblasts).
//  - Conglomerate: rounded clasts of many sizes and kinds (white quartzite, red and black chert, speckled granite,
//    tan sandstone) in a sandy matrix weathered back so they stand out; some weathered out, leaving sockets; some
//    split by cracks (Pettijohn, "Sedimentary Rocks", 3rd ed., Harper & Row 1975, on conglomerates and sorting).
//  - Tuff (welded ignimbrite): a fine pink-buff ash, full of small vesicles; fiamme, pumice flattened into dark glassy
//    flame-ended lenses along the welding; dark angular lithic fragments, pale pumice; crystals of feldspar that glint;
//    honeycomb weathering pits (tafoni) (Fisher & Schmincke, "Pyroclastic Rocks", Springer 1984).
//  - Ammonite: a planispiral shell, its whorls growing by a constant ratio per turn (a logarithmic spiral: Thompson,
//    "On Growth and Form", Cambridge 1917, ch. 11), ribbed across, some ribs forking; where the shell has gone, the
//    internal mould shows the frilled suture lines where each septum met the wall; some chambers pyritised; in a grey
//    limestone with a gap round the fossil (Lehmann, "The Ammonites: Their Life and Their World", Cambridge 1981).
//  - Petrified wood (a polished section): the growth rings kept in chalcedony, warped round an eccentric pith; iron
//    oxides staining them red, yellow and grey in broad zones; radial shrinkage checks filled with white quartz, a
//    hollow heart lined with crystals; the bark's rind round the edge (Dernbach, "Petrified Forests", D'Oro 1996).
// How V1's globals map here: the colour returns an RkLook holding the Solid's metalness, fibre direction and anisotropy
// (schist's sheen, the ammonite's pyrite) beside the colour and roughness, and lvGlowK (glow), lvGn (gn) and lvGlint
// (glint); the entry hands them to the harness. V1's lvKey/lvLast cache is not needed: the harness hands the colour the
// shapes the height read (lvColourOf).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, abs, atan, sin, cos, sqrt, dot, log, sign, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpGrit } from './depth';
import { lvNew, lvRot, lvPlane, lvCell2, lvSmax, lsq, livingFns } from './living';
import { lkGrit, lkFilm, lkLine, lithicFns } from './lithic';
import type { LvUniforms } from './tanned';
import type { LivingContext } from '../living/node';
import type { RockKind } from '../rock/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);
const f32 = Math.fround;

/** What a rock's colour gives: the colour, roughness, metalness, fibre direction and anisotropy, and V1's lvGlowK,
 * lvGn and lvGlint. */
export const RkLook = struct({ color: 'vec3', rough: 'float', metal: 'float', dir: 'vec3', aniso: 'float', glow: 'vec3', gn: 'vec3', glint: 'vec3' }, 'RkLook') as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → RkLook and
 * lvColourOf (c, p, px, crevice, n, v) → RkLook. `ctx` gives the depth layer (the conglomerate's lvContact reads its
 * map); without it lvContact is 0, as V1's before the map is baked. */
export function rockFns(kind: RockKind, u: LvUniforms, ctx: LivingContext = {}) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const lithic = lithicFns(u), { lkGlint } = lithic;
  let contactFn: N = null;
  // (made on first use, inside a function's body, when the depth layer is there to be read)
  const lvContact = (p: N, n: N, R: number): N => {
    if (!ctx.depth) return float(0.0);
    contactFn ??= livingFns(uLvD, ctx.depth).lvContact;
    return contactFn(p, n, R);
  };

  const lvAt = Fn(([p, px]: N[]) => {
    const c = lvNew().toVar();
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'flint') {
      // (flake scars as warped cells over the surface: each a dish, its ridge where two meet, ripples round its point;
      // the cortex in patches, standing proud and knobbly)
      const pp = p.mul(k).toVar(), ph = pp.mul(0.5).toVar();
      const S = dpCell4(pp.add(vec3(vnoise3(ph), vnoise3(ph.add(4.0)), vnoise3(ph.add(8.0))).mul(0.35))).toVar();
      const ridge = S.y.sub(S.x).toVar();
      const dish = smoothstep(0.0, 0.7, ridge);
      const rip = cos(S.x.mul(fract(S.z.mul(3.0)).mul(10.0).add(26.0)).add(vnoise3(pp.mul(3.0)).mul(2.5))).mul(0.5).add(0.5).toVar();
      const cm = vnoise3(p.mul(2.2).add(2.0)).mul(0.7).add(vnoise3(p.mul(6.0)).mul(0.3)).toVar();
      const ct = float(0.72).sub(uLvB.x.mul(0.35)).toVar();
      const cortex = smoothstep(ct, ct.add(0.03), cm).toVar();
      const band = smoothstep(ct.sub(0.06), ct, cm).mul(one(cortex)).toVar();
      const Sp = dpCell4(p.mul(30.0)).toVar();
      const speck = uLvB.w.mul(step(fract(Sp.z.mul(9.0)), 0.12)).mul(one(smoothstep(0.12, 0.25, Sp.x)));
      c.get('a').assign(cortex); c.get('b').assign(band); c.get('c').assign(speck); c.get('id').assign(S.z);
      c.get('e').assign(vec3(ridge, rip, cm));
      c.get('h').assign(vec2(float(0.55).add(lump.mul(0.08)).sub(one(cortex).mul(uLvB.y).mul(0.6).mul(dish)).add(cortex.mul(0.15)).sub(band.mul(0.1)),
        float(0.5).add(one(cortex).mul(uLvB.z).mul(0.25).mul(rip.sub(0.5)).mul(smoothstep(0.05, 0.3, ridge)))
          .add(cortex.mul(0.3).mul(dpGrit(p.mul(24.0), px.mul(24.0)).sub(0.5)))
          .add(cortex.mul(0.15).mul(dpLumps(p.mul(5.0), px.mul(5.0)).sub(0.5)))));
    } else if (kind === 'gneiss' || kind === 'schist') {
      // (the foliation folded by a warp; for gneiss, eyes of feldspar with the bands bent round them; for schist, the
      // crenulation's small chevron folds, sheets that flake, garnets)
      const fo = kind === 'gneiss' ? uLvB.y : uLvC.w;
      const wn = vnoise3(vec3(q.mul(0.35), 3.0)).toVar();
      const w = q.add(vec2(0.0, sin(q.x.mul(0.7).add(wn.mul(3.0)))).mul(fo.mul(0.9))).add(vec2(wn, vnoise3(vec3(q.mul(0.35), 6.0))).mul(0.4)).toVar();
      if (kind === 'gneiss') {
        const Ac = lvCell2(vec2(w.x.mul(0.45), w.y.mul(1.1)).add(3.0)).toVar(), Az = Ac.get('f').z.toVar(), o = Ac.get('o').toVar();
        const ad = length(o.mul(vec2(1.0, 1.9))).add(sin(atan(o.y, o.x).mul(5.0).add(Az.mul(20.0))).mul(0.03)).toVar();
        const isA = step(fract(Az.mul(3.7)), uLvB.z.mul(0.5)).toVar();
        const eye = isA.mul(one(smoothstep(0.2, 0.26, ad))).toVar();
        w.y.addAssign(isA.mul(0.35).mul(sign(o.y.negate())).mul(one(smoothstep(0.15, 0.6, ad))));
        const t = w.y.mul(2.2).add(vnoise3(vec3(w.x.mul(0.15), w.y.mul(0.6), 2.0)).mul(0.7)).toVar();
        const bi = floor(t).toVar(), bf = fract(t).toVar();
        const dark = step(fract(sin(bi.mul(12.9898)).mul(43758.5453)), uLvB.x.mul(0.4).add(0.25))
          .mul(smoothstep(0.0, 0.1, min(bf, one(bf)).add(sin(w.x.mul(9.0).add(bi.mul(3.0))).mul(0.04)))).toVar();
        // (grains: a noise cut into tone classes, so grains of uneven size and shape with sharp borders, drawn out along
        // the foliation; cheaper than a cell search)
        const gv = vnoise3(vec3(w.x.mul(5.0), w.y.mul(10.0), p.z.mul(8.0)).mul(uLvB.w.mul(0.8).add(0.6))).mul(7.0).toVar();
        const gf = fract(gv).toVar();
        const Gx = min(gf, one(gf)).toVar(), Gz = fract(floor(gv).mul(0.377).add(bi.mul(0.131))).toVar();
        c.get('a').assign(dark); c.get('b').assign(eye); c.get('c').assign(Gz); c.get('id').assign(bi);
        c.get('e').assign(vec3(bf, Gx, Az));
        c.get('h').assign(vec2(float(0.5).add(lump.mul(0.2)).sub(dark.mul(0.12).mul(smoothstep(0.0, 0.2, min(bf, one(bf))))),
          float(0.5).add(eye.mul(0.25).mul(sqrt(dpSat(one(ad.mul(ad).mul(14.0)))))).add(smoothstep(0.0, 0.15, Gx).sub(0.5).mul(0.06))
            .add(fract(Gz.mul(13.0)).sub(0.5).mul(0.08)).sub(dark.mul(0.05))));
      } else {
        const cr = abs(fract(w.x.mul(1.1).add(vnoise3(vec3(q.mul(0.8), 2.0)).mul(0.15))).sub(0.5)).mul(2.0).toVar();
        const cren = uLvB.x.mul(cr.mul(cr).mul(float(3.0).sub(cr.mul(2.0))).sub(0.5)).mul(vnoise3(vec3(q.mul(0.4), 8.0)).mul(0.6).add(0.6)).toVar();
        const sheet = vnoise3(vec3(w.x.mul(1.2), w.y.mul(3.5), 7.0)).toVar();
        const Gc = lvCell2(q.mul(0.55).add(11.0)).toVar(), Gz = Gc.get('f').z.toVar(), o = Gc.get('o').toVar();
        const gr = fract(Gz.mul(5.0)).mul(0.08).add(0.17).mul(step(fract(Gz.mul(3.1)), uLvB.y.mul(0.6).add(0.25))).toVar();
        const go = lvRot(o, Gz.mul(6.2832)).toVar();
        const hx = max(abs(go.x).mul(0.866).add(abs(go.y).mul(0.5)), abs(go.y));
        const gs = floor(atan(go.y, go.x).add(3.1416).div(2.0944));
        const ga = gs.mul(2.0944).sub(2.0944).toVar();
        const gt = dpSat(min(one(dot(go, vec2(cos(ga), sin(ga))).div(max(gr.mul(0.9), 1e-3)).mul(0.6)), one(hx.div(max(gr, 1e-3))).mul(3.0))).toVar();
        const garnet = step(1e-3, gt).toVar();
        const wrap = one(garnet).mul(smoothstep(gr.mul(2.2), gr, length(o))).mul(step(1e-3, gr)).toVar();
        const Qc = lvCell2(vec2(w.x.mul(0.5), w.y.mul(2.5)).add(2.0)).toVar(), qo = Qc.get('o');
        const lens = step(fract(Qc.get('f').z.mul(9.0)), 0.2).mul(one(smoothstep(0.15, 0.22, length(qo.mul(vec2(1.0, 2.5)))))).toVar();
        c.get('a').assign(garnet); c.get('b').assign(lens); c.get('c').assign(sheet); c.get('id').assign(Gz);
        c.get('e').assign(vec3(cr, gt, wrap));
        c.get('h').assign(vec2(float(0.45).add(lump.mul(0.15)).add(cren.mul(0.45)).add(wrap.mul(0.25)).add(garnet.mul(0.35).mul(gt.mul(0.6).add(0.4))),
          float(0.5).add(vnoise3(vec3(w.x.mul(0.6), w.y.mul(14.0), 2.0)).sub(0.5).mul(0.06)).add(lens.mul(0.08))
            .add(vnoise3(vec3(w.mul(12.0), 1.0)).sub(0.5).mul(0.04))));
      }
    } else if (kind === 'conglomerate') {
      // (clasts at two sizes, the large first; each an ellipsoid turned by its id and sunk in the matrix to its own
      // depth, so what shows is a cap meeting the matrix at a slant, some barely showing, some standing well out; round
      // each the matrix either banked up a little against it (cemented and sheltered) or worn back in a moat where the
      // contact weathered; the cap joined to the matrix by a fillet (lvSmax). Some gone, leaving sockets; some cracked;
      // the matrix between, gritty and lower)
      const H = float(-1.0).toVar(), id = float(0.0).toVar(), dd = float(9.0).toVar(), sock = float(0.0).toVar(), ap = float(0.0).toVar();
      const cw = vec2(vnoise3(vec3(q.mul(0.8), 0.0)), vnoise3(vec3(q.mul(0.8), 3.0))).mul(0.3).toVar();
      const edn = vnoise3(vec3(q.mul(6.0), 1.0)).sub(0.5).mul(0.04).toVar();
      const ew = vec2(0.0).toVar();
      // (the two sizes written out when the graph is built; their constants worked out here in single precision, as
      // V1's compiler folds them)
      const sLof = (L: number) => f32(1.0 + f32(f32(1.4) * L));
      const clast = (L: number) => {
        const sL = sLof(L);
        const Bc = lvCell2(q.mul(sL).add(f32(f32(13.7) * L)).add(cw.mul(1.0 + L))).toVar(), B = Bc.get('f').toVar(), o = Bc.get('o');
        const keep = step(fract(B.z.mul(3.1)), uLvB.x.mul(0.5).add(0.35).mul(L === 0 ? float(1.1).sub(uLvB.y.mul(0.8)) : 1.0)).toVar();
        const R = fract(B.z.mul(7.3)).mul(0.2).mul(one(uLvB.y.mul(0.6))).add(0.3).mul(keep).toVar();
        const e = lvRot(o, B.z.mul(6.2832)).mul(vec2(1.0, fract(B.z.mul(5.9)).mul(0.8).add(1.2))).toVar();
        const d = length(e).add(edn).div(max(R, 1e-3)).toVar();
        If(d.lessThan(1.4), () => {
          const sk = fract(B.z.mul(11.3)).mul(0.5).add(0.25).toVar(), r0 = sqrt(one(sk.mul(sk))).toVar();
          const cap = sqrt(max(one(d.mul(d)), 0.0)).sub(sk).mul(R).div(sL).toVar();
          const ef = smoothstep(0.0, 0.2, B.y.sub(B.x)).mul(keep);
          ap.addAssign(ef.mul(R).div(sL).mul(select(fract(B.z.mul(29.0)).lessThan(0.4),
            lsq(dpSat(one(lsq(d.sub(r0).div(0.4))))).mul(-0.06), lsq(dpSat(one(d.sub(r0.mul(0.7)).div(0.6)))).mul(0.12))));
          If(cap.greaterThan(H), () => {
            H.assign(cap); id.assign(B.z); dd.assign(d.div(r0));
            sock.assign(step(fract(B.z.mul(17.0)), uLvB.z.mul(0.25)));
            ew.assign(e);
          });
        });
      };
      clast(0);
      // (a smaller clast can only show where the larger ones stand lower than its own highest point)
      If(H.lessThanEqual(f32(f32(0.52) / sLof(1))), () => clast(1));
      const on = smoothstep(0.0, 0.012, H).toVar();
      const sur = lvSmax(ap, H, 0.05).toVar();
      const crk = step(fract(id.mul(23.0)), uLvB.w.mul(0.6)).mul(on).toVar();
      If(crk.greaterThan(0.0), () => {
        crk.mulAssign(one(smoothstep(0.0, qpx.add(0.015), abs(dot(ew, vec2(cos(id.mul(40.0)), sin(id.mul(40.0)))).add(sin(dot(ew, vec2(13.0, 7.0))).mul(0.02))))));
      });
      // (c.c: the matrix's granule field, kept so the colour need not look it up again)
      const gn = float(0.0).toVar(), mat = float(0.0).toVar();
      If(on.lessThan(1.0), () => {
        gn.assign(vnoise3(p.mul(28.0)));
        mat.assign(one(on).mul(lkGrit(vec3(q.mul(9.0), 1.0), qpx.mul(9.0)).sub(0.5).mul(0.2)
          .add(smoothstep(0.66, 0.8, gn).mul(0.12).mul(one(smoothstep(0.3, 0.8, px.mul(28.0)))))));
      });
      c.get('a').assign(on); c.get('b').assign(sock); c.get('c').assign(gn); c.get('id').assign(id);
      c.get('e').assign(vec3(dd, crk, H));
      c.get('h').assign(vec2(float(0.5).add(lump.mul(0.15)).add(sur.mul(0.9).sub(0.04).mul(one(sock.mul(2.0).mul(on)))),
        float(0.5).add(mat).sub(crk.mul(0.4)).add(on.mul(0.03).mul(vnoise3(vec3(q.mul(12.0), id)).sub(0.5)))));
    } else if (kind === 'tuff') {
      // (the ash; vesicles; fiamme flattened along the welding with flame ends; angular lithics; tafoni pits)
      const Vc = lvCell2(q.mul(3.5)).toVar(), Vz = Vc.get('f').z.toVar(), vo = Vc.get('o').toVar();
      const vr9 = fract(Vz.mul(9.0)).toVar();
      const vrad = vr9.mul(vr9).mul(0.18).add(0.08).toVar();
      const ves = step(fract(Vz.mul(5.0)), uLvB.x.mul(0.6).add(0.3))
        .mul(one(smoothstep(vrad, vrad.add(0.06), length(vo.mul(vec2(1.0, 1.4))).add(sin(atan(vo.y, vo.x).mul(3.0).add(Vz.mul(30.0))).mul(0.02)))))
        .mul(one(smoothstep(0.3, 0.8, qpx.mul(3.5)))).toVar();
      const Fc = lvCell2(vec2(q.x.mul(0.7), q.y.mul(2.0)).add(5.0)).toVar(), Fz = Fc.get('f').z.toVar(), fo = Fc.get('o').toVar();
      const fl = length(fo.mul(vec2(1.0, 1.8))).add(vnoise3(vec3(q.mul(3.0), Fz)).mul(0.12)).add(abs(fo.x).mul(0.1));
      const fia = step(fract(Fz.mul(3.3)), uLvB.y.mul(0.5)).mul(one(smoothstep(0.26, 0.3, fl))).toVar();
      const Lc = lvCell2(q.mul(2.0).add(9.0)).toVar(), Lz = Lc.get('f').z.toVar();
      const lo = lvRot(Lc.get('o'), Lz.mul(6.2832)).toVar();
      const lr = max(abs(lo.x), abs(lo.y)).add(min(abs(lo.x), abs(lo.y)).mul(0.3));
      const lsz = fract(Lz.mul(7.0)).mul(0.12).add(0.1).toVar();
      const lith = step(fract(Lz.mul(5.3)), uLvB.z.mul(0.6).add(0.25)).mul(one(smoothstep(lsz, lsz.add(0.02), lr))).toVar();
      const pum = step(0.7, fract(Lz.mul(11.0))).mul(lith).toVar();
      const taf = uLvB.w.mul(smoothstep(0.55, 0.8, vnoise3(vec3(q.mul(0.6), 2.0)).add(uLvB.w.mul(0.15)))).toVar();
      c.get('a').assign(ves); c.get('b').assign(fia); c.get('c').assign(lith); c.get('id').assign(Lz);
      c.get('e').assign(vec3(pum, taf, 0.0));
      c.get('h').assign(vec2(float(0.55).add(lump.mul(0.2)).sub(taf.mul(0.6)).sub(ves.mul(0.25)).add(lith.mul(0.1).mul(one(pum))).sub(fia.mul(0.05)),
        float(0.5).add(lkGrit(vec3(q.mul(10.0), 3.0), qpx.mul(10.0)).sub(0.5).mul(0.3)).sub(ves.mul(0.3)).sub(fia.mul(0.12)).add(lith.mul(0.15).mul(one(pum)))));
    } else if (kind === 'ammonite') {
      // (the spiral: whorls in a constant ratio per turn, the outer edge growing round to the aperture; each whorl a
      // rounded tube; ribs across, some forking; where the shell is gone, the suture lines; the matrix and its gap)
      const cut = smoothstep(0.12, 0.15, p.z).toVar();
      const d = lvPlane(p).sub(vec2(0.02, 0.05)).toVar();
      const r = length(d).toVar(), th = atan(d.y, d.x).toVar();
      const W = vr.mul(0.3).add(2.1), Rm = 0.66;
      const uu = log(max(r, 1e-4).div(Rm)).div(log(W)).sub(th.div(6.2832)).add(0.5).toVar();
      const wi = floor(uu).toVar(), wf = fract(uu).toVar();
      const shellIn = step(uu, 0.0).mul(step(-5.0, uu)).mul(cut).toVar();
      const tube = sqrt(dpSat(one(lsq(wf.mul(2.0).sub(1.0))))).toVar();
      const gap = cut.mul(step(0.0, uu)).mul(one(smoothstep(0.0, 0.08, uu))).toVar();
      const nr = vr.mul(10.0).add(26.0).toVar();
      const rph = th.div(6.2832).mul(nr).add(wf.mul(1.4)).add(wi.mul(0.37).mul(nr)).toVar();
      const fork = step(0.55, wf).mul(step(0.5, fract(floor(rph).mul(0.5).add(0.25))));
      const rib = uLvB.x.mul(abs(fract(rph.mul(fork.add(1.0))).sub(0.5)).mul(2.0)).toVar();
      const shell = smoothstep(0.45, 0.55, vnoise3(p.mul(3.0).add(1.0)).add(uLvB.z.sub(0.5).mul(0.5)).add(vnoise3(p.mul(11.0)).mul(0.1))).toVar();
      const ns = 12.0;
      const sp = th.div(6.2832).mul(ns).add(wi.mul(0.41).mul(ns)).toVar();
      const fr = sin(wf.mul(18.85)).mul(0.12).add(sin(wf.mul(43.98).add(1.0)).mul(0.07).mul(sin(wf.mul(3.1416))))
        .add(sin(wf.mul(100.5).add(2.0)).mul(0.04)).add(sin(wf.mul(213.6)).mul(0.025)).toVar();
      const sut = uLvB.y.mul(lkLine(fract(sp.add(fr).add(0.5)).sub(0.5), 0.02, px.mul(ns).div(max(r, 0.05)).mul(0.16).add(0.004))).mul(one(shell)).toVar();
      const ch = floor(sp.add(fr)).toVar();
      const pyr = uLvB.w.mul(step(hash31(vec3(ch, wi, 3.0)), 0.3)).mul(one(shell));
      const mat = float(0.0).toVar();
      If(shellIn.lessThan(1.0), () => { mat.assign(one(shellIn).mul(0.2).mul(lkGrit(p.mul(22.0), px.mul(22.0)).sub(0.5))); });
      c.get('a').assign(shellIn); c.get('b').assign(shell); c.get('c').assign(sut); c.get('id').assign(ch);
      c.get('e').assign(vec3(pyr, gap, wf));
      c.get('h').assign(vec2(mix(float(0.35).add(lump.mul(0.1)).sub(gap.mul(0.15)), float(0.42).add(tube.mul(0.5).mul(min(r.mul(2.0), 1.0).mul(0.75).add(0.25))).add(shell.mul(0.06)), shellIn),
        float(0.5).add(shellIn.mul(rib.sub(0.5).mul(0.18).mul(tube.mul(0.6).add(0.4)).sub(sut.mul(0.25)))).add(mat)));
    } else {
      // (on the face: rings round an eccentric pith, of uneven widths; radial checks; the hollow heart; the bark's
      // rind. On the sides and back: the bark, fissured along the log)
      const cut = smoothstep(0.12, 0.15, p.z).toVar();
      const d = lvPlane(p).sub(vec2(0.1, -0.12)).div(vec2(0.7, 0.9)).toVar();
      const an = atan(d.y, d.x).toVar();
      const ld = length(d).toVar();
      const s = ld.mul(vnoise3(vec3(cos(an), sin(an), 1.0).mul(1.6)).sub(0.5).mul(0.08).add(1.0)).add(one(ld).mul(0.05).mul(vnoise3(vec3(d.mul(5.0), 2.0)).sub(0.5))).toVar();
      const rt = s.mul(uLvB.x.mul(20.0).add(14.0)).mul(k).mul(0.5).add(vnoise3(vec3(d.mul(2.5), 3.0))).toVar();
      const ri = floor(rt).toVar(), rf = fract(rt);
      const late = smoothstep(0.55, 0.95, rf).mul(hash31(vec3(ri, 1.0, 2.0)).mul(0.7).add(0.3)).toVar();
      const nc = 9.0;
      const ca = an.div(6.2832).mul(nc).add(vnoise3(vec3(s.mul(3.0), an, 1.0)).mul(0.5)).add(sin(s.mul(60.0).add(an.mul(7.0))).mul(0.05)).toVar();
      const cid = floor(ca.add(0.5)).toVar();
      const cw = hash31(vec3(cid, 2.0, 2.0)).mul(0.012).add(0.004).mul(one(smoothstep(0.1, 0.85, s))).mul(vnoise3(vec3(s.mul(9.0), cid, 3.0)).add(0.5)).toVar();
      const chk = uLvB.y.mul(step(hash31(vec3(cid, 4.0, 2.0)), 0.6))
        .mul(one(smoothstep(cw.mul(0.6), cw.add(px.mul(3.0)), abs(ca.sub(cid)).div(nc).mul(6.2832).mul(s).mul(0.7))))
        .mul(step(s, hash31(vec3(cid, 5.0, 2.0)).mul(0.6).add(0.25))).toVar();
      const heart = one(smoothstep(0.08, 0.12, s.add(vnoise3(vec3(d.mul(12.0), 4.0)).mul(0.03)))).toVar();
      const bark = max(smoothstep(0.92, 0.95, s), one(cut)).toVar();
      const fis = float(0.5).toVar(), bh = float(0.0).toVar();
      If(bark.greaterThan(0.0), () => {
        fis.assign(vnoise3(vec3(p.x.mul(14.0).add(p.z.mul(14.0)), p.y.mul(2.5), p.z.mul(9.0).sub(p.x.mul(4.0)))));
        bh.assign(bark.mul(uLvB.w).mul(0.2).mul(lkGrit(p.mul(20.0), px.mul(20.0)).sub(0.5)));
      });
      c.get('a').assign(late); c.get('b').assign(chk); c.get('c').assign(heart); c.get('id').assign(ri);
      c.get('e').assign(vec3(s, bark, fis));
      c.get('h').assign(vec2(mix(float(0.5).add(lump.mul(0.03)), float(0.5).add(lump.mul(0.2)).add(uLvB.w.mul(0.3).mul(fis.sub(0.5))), bark),
        float(0.5).add(one(bark).mul(late.mul(0.02).sub(chk.mul(0.06)).sub(heart.mul(0.2).mul(vnoise3(p.mul(40.0)))))).add(bh)));
    }
    return c;
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), metal = float(0.0).toVar();
    const dir = vec3(1.0, 0.0, 0.0).toVar(), aniso = float(0.0).toVar();
    const glow = vec3(0.0).toVar(), gn = vec3(0.0, 0.0, 1.0).toVar(), glint = vec3(0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3)).toVar();
    if (kind === 'flint') {
      // (the flint dark, clouded paler, waxy; a little lighter along the thin ridges; the band grey-blue; the cortex
      // chalky)
      const cloud = smoothstep(0.35, 0.8, vnoise3(p.mul(3.0).add(5.0)).mul(0.7).add(vnoise3(p.mul(12.0)).mul(0.3)));
      const fl = mix(uLvK0, uLvK0.mul(2.4).add(0.05), cloud.mul(0.6)).mul(h.mul(0.4).mul(vr).add(0.8)).toVar();
      fl.assign(mix(fl, fl.mul(1.6).add(0.04), one(smoothstep(0.0, 0.1, ce.x)).mul(0.5)));
      fl.mulAssign(ce.y.mul(0.2).mul(uLvB.z).add(0.9));
      col.assign(mix(fl, uLvK2.mul(mot.mul(0.2).add(0.85)), cb));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.3).add(0.8)).mul(vnoise3(p.mul(30.0)).mul(0.2).add(0.9)), ca));
      col.assign(mix(col, uLvK1.mul(0.9), cc.mul(one(ca))));
      rough.assign(mix(uLvC.x, 0.92, max(ca, cb.mul(0.6))));
      glow.assign(fl.mul(0.2).mul(uLvC.y).mul(one(ca)));
    } else if (kind === 'gneiss') {
      // (the pale bands' grains white, pink and grey quartz; the dark bands' black biotite with a few pale grains; the
      // augen pink)
      const g = cc;
      const pale = mix(uLvK0, select(g.lessThan(0.5), uLvK0, select(g.lessThan(0.8), uLvK3, uLvK2)), smoothstep(0.0, 0.2, ce.y).mul(0.3).add(0.4));
      const dk = mix(uLvK1, select(g.lessThan(0.8), uLvK1.mul(1.3), uLvK3.mul(0.7)), 0.5);
      col.assign(mix(pale, dk, ca).mul(mot.mul(0.25).add(0.85)).mul(fract(g.mul(31.0)).mul(0.16).mul(vr).add(0.92)));
      col.assign(mix(col, uLvK2.mul(mot.mul(0.25).add(0.85)).mul(fract(ce.z.mul(9.0)).mul(0.2).add(0.9)), cb));
      rough.assign(mix(uLvC.x, uLvC.x.mul(0.8), ca));
    } else if (kind === 'schist') {
      // (silvery mica, each sheet a shade apart, darker patches of biotite; garnets red-brown, darker in their middles;
      // quartz lenses white; rust stains; the sheen drawn out along the fold axes)
      const lin = vnoise3(vec3(p.x.mul(2.0), p.y.mul(30.0), p.z.mul(2.0))).mul(0.6).add(vnoise3(vec3(p.x.mul(6.0), p.y.mul(70.0), p.z.mul(6.0))).mul(0.4));
      col.assign(uLvK0.mul(mot.mul(0.25).add(0.75)).mul(lin.mul(0.4).mul(vr).add(0.8)).mul(cc.mul(0.16).add(0.92)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.3).add(0.8)), smoothstep(0.55, 0.8, vnoise3(p.mul(2.5).add(1.0))).mul(0.7)));
      col.assign(mix(col, vec3(0.86, 0.84, 0.8).mul(mot.mul(0.1).add(0.9)), cb.mul(0.8)));
      const gc = uLvK2.mul(ce.y.mul(0.5).add(0.6)).mul(fract(cid.mul(9.0).add(floor(ce.y.mul(3.0)).mul(0.3))).mul(0.5).add(0.75));
      col.assign(mix(col, gc, ca));
      const st = uLvB.w.mul(smoothstep(0.45, 0.8, vnoise3(p.mul(1.8).add(6.0)).add(ce.z.mul(0.3)).add(crevice.mul(0.2)))).toVar();
      col.assign(mix(col, uLvK3.mul(mot.mul(0.5).add(0.7)), st.mul(0.75)));
      rough.assign(mix(uLvC.x, 0.35, ca));
      rough.assign(mix(rough, 0.8, st));
      dir.assign(vec3(uLvD.y.negate(), uLvD.x, 0.0));
      aniso.assign(one(ca).mul(0.6).mul(one(st)));
      If(ca.lessThan(0.5), () => {
        const G = lkGlint(p, n, 110.0, uLvB.z.mul(0.5), 0.9, px).toVar();
        gn.assign(G.get('gn'));
        glint.assign(vec3(G.get('k').mul(one(st))));
      });
    } else if (kind === 'conglomerate') {
      // (each clast's kind by its id: quartzite, red chert, black chert, speckled granite, tan sandstone; its lower
      // flank darker and the matrix's sand and stain carried up onto its foot, grains of it spilling over the edge;
      // dirt in the crease round it; the sockets stained; cracks dark; the matrix sandy, its grains glinting)
      const kd = fract(cid.mul(5.3)).toVar(), sp = float(0.5).toVar();
      const cl = vec3(uLvK0).toVar();
      // (the clast's lookups only where a clast shows)
      If(ca.greaterThan(0.0), () => {
        cl.assign(select(kd.lessThan(0.3), uLvK1, select(kd.lessThan(0.5), uLvK2, select(kd.lessThan(0.62), uLvK3,
          select(kd.lessThan(0.82), mix(uLvK1.mul(0.8), uLvK3.mul(1.5), step(0.98, hash31(floor(p.mul(90.0)))).mul(0.6)), uLvK0.mul(1.05))))));
        cl.assign(mix(cl, uLvK0, 0.25).mul(vnoise3(p.mul(5.0).add(cid.mul(9.0))).mul(0.3).add(0.8)).mul(h.mul(0.3).mul(vr).add(0.85)));
        sp.assign(vnoise3(p.mul(40.0)));
        cl.mulAssign(sp.mul(0.15).add(0.9));
        cl.mulAssign(one(smoothstep(0.55, 1.0, ce.x).mul(0.3)));
      });
      // (granules in the matrix, too small for clasts of their own)
      const gran = one(ca).mul(smoothstep(0.69, 0.75, cc)).toVar();
      // (the matrix's lookups only where the matrix shows: off the clasts, and on their feet)
      const mx = vec3(uLvK0).toVar();
      If(ca.lessThan(1.0).or(ce.x.greaterThan(0.75)), () => {
        mx.mulAssign(mot.mul(0.4).add(0.75).mul(vnoise3(p.mul(50.0)).mul(0.3).add(0.85)));
        If(gran.greaterThan(0.0), () => { mx.assign(mix(mx, mix(uLvK1, uLvK2, step(0.5, vnoise3(p.mul(9.0)))).mul(0.9), gran.mul(0.8))); });
      });
      cl.assign(mix(cl, mx, smoothstep(0.75, 1.0, ce.x).mul(0.55).mul(smoothstep(0.3, 0.6, sp))));
      const on = ca.mul(one(smoothstep(0.55, 0.75, sp).mul(one(smoothstep(0.0, 0.04, ce.z))))).toVar();
      col.assign(mix(mx, cl, on));
      col.assign(mix(col, uLvK0.mul(0.55), cb.mul(ca)));
      col.assign(mix(col, uLvK3.mul(0.6), ce.y));
      col.mulAssign(one(lvContact(p, n, 0.05).mul(0.5)));
      rough.assign(mix(0.85, uLvC.x, on));
      col.mulAssign(step(0.985, hash31(floor(p.mul(150.0)))).mul(0.7).mul(one(on)).add(1.0));
    } else if (kind === 'tuff') {
      // (the ash pink-buff, mottled; vesicles dark; fiamme dark glassy; lithics dark grey, pumice pale; tafoni darker
      // with dust and lichen-brown; feldspar crystals glint)
      col.assign(uLvK0.mul(mot.mul(0.4).add(0.75)).mul(vnoise3(p.mul(45.0)).mul(0.3).add(0.85)).mul(step(0.85, hash31(floor(p.mul(140.0)))).mul(0.2).add(0.9)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.4).add(0.8)), cb));
      col.assign(mix(col, mix(uLvK2.mul(h.mul(0.4).add(0.8)), uLvK3, ce.x), cc));
      col.assign(mix(col, col.mul(0.35), ca));
      col.assign(mix(col, col.mul(0.72), ce.y.mul(0.6)));
      rough.assign(mix(uLvC.x, 0.45, cb.mul(one(cc))));
      col.mulAssign(step(0.985, hash31(floor(p.mul(160.0)))).mul(0.6).mul(one(ca)).add(1.0));
    } else if (kind === 'ammonite') {
      // (the shell cream-brown, pearly toward the aperture; the mould beige-grey with dark sutures; pyritised chambers
      // brass; the matrix grey; the gap dark)
      const sh = uLvK0.mul(mot.mul(0.25).add(0.85)).mul(one(ce.z).mul(0.2).add(0.9)).toVar();
      sh.assign(mix(sh, sh.mul(lkFilm(vnoise3(p.mul(3.0)).mul(0.8).add(0.4))).mul(1.4), smoothstep(0.5, 0.9, vnoise3(p.mul(1.5).add(7.0))).mul(0.2)));
      const mould = mix(uLvK1.mul(mot.mul(0.25).add(0.85)), uLvK3, ce.x);
      const fos = mix(mould, sh, cb).toVar();
      fos.assign(mix(fos, uLvK1.mul(0.25), min(cc.mul(1.5), 1.0)));
      const mx = uLvK2.mul(mot.mul(0.3).add(0.8)).mul(vnoise3(p.mul(40.0)).mul(0.15).add(0.9));
      col.assign(mix(mx, fos, ca));
      col.assign(mix(col, uLvK2.mul(0.4), ce.y));
      metal.assign(ce.x.mul(ca).mul(0.9));
      rough.assign(mix(0.8, mix(0.5, uLvC.x, cb), ca));
      rough.assign(mix(rough, 0.3, ce.x.mul(ca)));
    } else {
      // (broad zones of red, yellow and grey across the rings; latewood darker; checks white quartz; the heart
      // crystals; the bark dark brown)
      const z = vnoise3(vec3(ce.x.mul(2.5), p.x.mul(0.8).add(p.y.mul(0.3)), p.y.mul(0.8))).mul(0.8).add(vnoise3(p.mul(6.0)).mul(0.2)).toVar();
      const wd = mix(uLvK1, uLvK0, smoothstep(0.35, 0.6, z)).toVar();
      wd.assign(mix(wd, uLvK2, uLvB.z.mul(smoothstep(0.62, 0.8, z.add(vnoise3(p.mul(3.0).add(2.0)).mul(0.15))))));
      wd.assign(mix(wd, wd.mul(0.7), ca.mul(vr.mul(0.4).add(0.4))));
      wd.mulAssign(hash31(vec3(cid, 4.0, 1.0)).mul(0.3).mul(vr).add(0.85));
      wd.mulAssign(mot.mul(0.15).add(0.9));
      wd.mulAssign(vnoise3(vec3(ce.x.mul(30.0), p.x.mul(3.0), 1.0)).mul(0.2).add(0.9));
      wd.assign(mix(wd, uLvK3.mul(vnoise3(p.mul(60.0)).mul(0.3).add(0.75)), max(cb.mul(0.85), cc)));
      const bk = vec3(0.24, 0.17, 0.12).mul(ce.z.mul(0.6).add(0.6)).mul(mot.mul(0.4).add(0.8));
      col.assign(mix(wd, bk, ce.y));
      rough.assign(mix(uLvC.x, 0.85, ce.y));
      const q = max(cb, cc).mul(one(ce.y)).toVar();
      If(q.greaterThan(0.0), () => {
        const G = lkGlint(p, n, 90.0, 0.6, 1.2, px).toVar();
        gn.assign(G.get('gn'));
        glint.assign(vec3(G.get('k').mul(q)));
      });
    }
    return RkLook(col.mul(one(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), metal, dir, aniso, glow, gn, glint);
  };
  const lvColour = Fn(([p, px, crevice, n]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n))
    .setLayout({ name: 'lvColour', type: 'RkLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n]: N[]) => colourOf(c, p, px, crevice, n))
    .setLayout({ name: 'lvColourOf', type: 'RkLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf, lithic };
}
