// The sea's creatures and what they leave, in TSL: the same functions as MARINE_HEIGHT and MARINE_COLOUR in
// ../glsl/marine.ts, checked against them by the parity harness (packages/core/test/parity/marine.parity.ts). V1's
// define (MR_BARNACLES … MR_FOAM) is the `kind` argument here, and LV_DISORDER the `disorder` one: only the chosen
// kind's code is built. Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to
// the direction; the sand dollar and the jellyfish round an axis toward the viewer (mrPolar), for the sphere; the
// nautilus in the coiled shell's UVs (p = (u, v, 0)), so its stripes run across the whorl.
//
// V1's globals: mrWall (the barnacle's distance from its cell's wall, set by the shapes and read by the colour) is a
// member of the shapes' struct here (MrLv.w); lvAlpha and lvGlowK (the jellyfish's opacity and the light carried
// through its bell) are members of the colour's (MrLook).
//
// Where the looks come from (each kind's make and sources in full in ../glsl/marine.ts):
//  - Acorn barnacles: cones of six wall plates, ribbed, with growth lines, closed by opercular plates; crowded into
//    polygons; dead ones empty; young ones in the gaps (Darwin, "A Monograph on the Sub-class Cirripedia", vol. 2,
//    Ray Society 1854); the crowding a power diagram (Aurenhammer 1987, via crack.ts).
//  - Oyster shell: stacked foliated lamellae with frills, purple rays, chalk where frills broke, Cliona borings,
//    Spirorbis coils (Galtsoff, "The American Oyster Crassostrea virginica Gmelin", Fishery Bulletin 64, 1964, ch. 3).
//  - Nautilus: porcelain with flame stripes across the whorl, growth lines, nacre where worn (Ward, "The Natural
//    History of Nautilus", Allen & Unwin 1987; nacre's colour as a thin film's, Born & Wolf, "Principles of Optics",
//    ch. 7).
//  - Sand dollar's test: a five-petalled petaloid edged by paired pore slits, tubercles all over (Smith, "Echinoid
//    Palaeobiology", Allen & Unwin 1984).
//  - Moon jellyfish: a clear bell, ring and radial canals, four horseshoe gonads, a fringe notched by eight rhopalia
//    (Arai, "A Functional Biology of Scyphozoa", Chapman & Hall 1997); see-through and carrying light.
//  - Sea foam: bubbles of every size packed together, Plateau borders, thin-film colours (Weaire & Hutzler, "The
//    Physics of Foams", Oxford 1999; Born & Wolf, ch. 7).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, select, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, atan, acos, sin, cos, sqrt, dot as dot_, log, normalize as normalize_, cross as cross_, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpGrit } from './depth';
import { lvPlane, lvRot, lvLobe, lvSmax, lvCell2, livingFns } from './living';
import { ckCell } from './crack';
import type { LvUniforms } from './tanned';
import type { LivingContext } from '../living/node';
import type { MarineKind } from '../marine/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const dot: N = dot_, normalize: N = normalize_, cross: N = cross_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The marine shapes: the living Lv (h, id, a, b, c, e) and w, V1's mrWall (the barnacle's distance from its cell's
 * wall, 0 on it to 1, for the stain round each foot). */
export const MrLv = struct({ h: 'vec2', id: 'float', a: 'float', b: 'float', c: 'float', e: 'vec3', w: 'float' }, 'MrLv') as N;
/** The colour as the harness takes it: colour, roughness, opacity (V1's lvAlpha) and glow (V1's lvGlowK). */
export const MrLook = struct({ color: 'vec3', rough: 'float', alpha: 'float', glow: 'vec3' }, 'MrLook') as N;

const mrLine = Fn(([d, w, f]: N[]) => float(1.0).sub(smoothstep(w, w.add(f).add(1e-5), abs(d))).mul(min(1.0, w.div(max(f.mul(0.5), 1e-5)))))
  .setLayout({ name: 'mrLine', type: 'float', inputs: [F('d'), F('w'), F('f')] }) as N;
// (polar coordinates round an axis toward the viewer, a little raised: x the angle from the axis in radians, y the
// angle round it; and the point laid flat, the azimuthal equidistant projection, in z, w)
const mrPolar = Fn(([p]: N[]) => {
  const A = normalize(vec3(0.0, 0.35, 1.0)).toVar(), U = normalize(cross(vec3(0.0, 1.0, 0.0), A)).toVar(), V = cross(A, U).toVar();
  const d = normalize(p.add(vec3(0.0, 0.0, 1e-4))).toVar();
  const th = acos(clamp(dot(d, A), -1.0, 1.0)).toVar(), ph = atan(dot(d, V), dot(d, U)).toVar();
  return vec4(th, ph, th.mul(cos(ph)), th.mul(sin(ph)));
}).setLayout({ name: 'mrPolar', type: 'vec4', inputs: [V3('p')] }) as N;
const mrFilm = (x: N): N => vec3(0.5).add(cos(vec3(x).add(vec3(0.0, 0.33, 0.67)).mul(6.2832)).mul(0.5));

/** One kind's lvAt (its shapes, MrLv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → MrLook and
 * lvColourOf (shapes, p, crevice, n, v) → MrLook. `disorder` is V1's LV_DISORDER (the foam's, uLvD.w); `ctx` gives the
 * depth layer (lvContact reads its map); without it lvContact is 0, as V1's before the map is baked. */
export function marineFns(kind: MarineKind, u: LvUniforms, disorder = false, ctx: LivingContext = {}) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const DIS: N = disorder ? uLvD.w : float(0.0);
  let contactFn: N = null;
  // (made on first use, inside a function's body, when the depth layer is there to be read)
  const lvContact = (p: N, n: N, R: number): N => {
    if (!ctx.depth) return float(0.0);
    contactFn ??= livingFns(uLvD, ctx.depth).lvContact;
    return contactFn(p, n, R);
  };

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'barnacles') {
      // (crowded cones in a power diagram, so neighbours press into polygons; each with its opening, plates and slit,
      // ribbed walls with growth lines; some dead and empty; young ones in the gaps)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.5), 1.0)), vnoise3(vec3(q.mul(0.5), 4.0))).mul(0.3)).toVar();
      const Bc = ckCell(wq, 0.95, vr.add(0.4).mul(0.3), 5.0).toVar(), B = Bc.get('f').toVar(), o = Bc.get('o').toVar();
      const ro = length(o).toVar(), t = mix(ro.div(max(ro.add(B.x), 1e-4)), ro.div(0.48), 0.45).toVar();
      const crowd = uLvB.x.mul(0.45).add(0.55).toVar();
      const big = fract(B.z.mul(3.7)).mul(0.5).add(0.75).toVar();
      // (the wall's foot spreads onto the rock as a thin basal margin, not standing on it in a step; faded before the
      // cell's wall so neighbours meet without a seam)
      const wall0 = smoothstep(0.0, 0.12, B.x).toVar();
      const foot = smoothstep(crowd.add(0.12), crowd.sub(0.04), t).mul(wall0).toVar();
      const dead = step(fract(B.z.mul(11.0)), uLvB.y.mul(0.6)).toVar();
      const ori = fract(B.z.mul(5.3)).mul(0.12).add(0.3).mul(dead.mul(0.4).add(1.0)).toVar();
      const ang = atan(o.y, o.x).toVar();
      // (the six wall plates' sutures, at uneven angles; fine ribs down the walls; growth lines round them)
      const pa = ang.div(1.0472).add(vnoise3(vec3(B.z.mul(9.0), ang, 1.0)).mul(0.25)).add(B.z.mul(6.0));
      const suture = float(1.0).sub(smoothstep(0.0, qpx.mul(3.0).add(0.06), abs(fract(pa).sub(0.5)).sub(0.44))).toVar();
      const ribs = float(0.5).toVar();
      If(foot.greaterThan(0.0), () => {
        ribs.assign(cos(ang.mul(fract(B.z.mul(2.3)).mul(8.0).add(14.0)).add(vnoise3(vec3(o.mul(6.0), B.z)).mul(2.0))).mul(0.5).add(0.5));
      });
      const gl = float(1.0).sub(smoothstep(0.0, qpx.mul(6.0).add(0.25), abs(fract(t.mul(9.0).add(B.z)).sub(0.5)).sub(0.2))).toVar();
      const wall = float(1.0).sub(smoothstep(ori, crowd, t)).mul(foot).toVar();
      const cu = dpSat(crowd.add(0.1).sub(t).div(max(crowd.add(0.1).sub(ori), 1e-3))).toVar();
      const cone = big.mul(pow(cu, 0.8)).mul(smoothstep(0.0, 0.4, cu)).mul(foot);
      // (inside the opening: the opercular plates, low domes meeting in a slit at the cell's own angle; a dead one empty)
      const so = lvRot(o, B.z.mul(6.2832)).div(max(ro.add(B.x), 1e-4)).toVar();
      const slit = float(1.0).sub(smoothstep(0.0, qpx.add(0.035), abs(so.y)));
      const valves = float(1.0).sub(dead).mul(big.mul(0.4).sub(slit.mul(0.2)).sub(smoothstep(0.0, ori, t).mul(0.1).mul(step(0.0, so.x))));
      const mouth = step(t, ori).toVar();
      const h = mix(cone.add(uLvB.z.mul(0.06).mul(ribs.sub(0.5).mul(float(1.0).sub(suture.mul(0.5))).sub(suture))), mix(valves, 0.05, dead), mouth);
      // (the young: small cones in the gaps between the grown)
      const young = float(0.0).toVar();
      If(foot.lessThan(0.99), () => {
        const Yc = lvCell2(q.mul(3.1).add(7.0)).toVar(), Yz = Yc.get('f').z.toVar();
        const yd = length(Yc.get('o')).div(fract(Yz.mul(5.0)).mul(0.15).add(0.25));
        // (each a little cone of its own height flaring into the rock, not a bead on it)
        young.assign(float(1.0).sub(foot).mul(step(fract(Yz.mul(3.0)), 0.4)).mul(fract(Yz.mul(7.0)).mul(0.6).add(0.4))
          .mul(smoothstep(0.0, 1.0, float(1.0).sub(yd))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(3.1)))));
      });
      const rock = lump.add(0.5).mul(0.3).mul(0.4).add(0.12);
      const rockN = float(0.0).toVar();
      If(foot.lessThan(1.0), () => { rockN.assign(vnoise3(vec3(q.mul(4.0), 1.0)).sub(0.5).mul(0.15).mul(float(1.0).sub(foot))); });
      return MrLv(vec2(lvSmax(rock.add(young.mul(0.08)), h.mul(0.7).add(0.12), 0.12).add(lump.mul(0.1)),
        gl.mul(0.2).mul(wall).mul(uLvB.z).add(0.5).add(young.mul(0.1)).add(rockN)),
      B.z, t, mouth, dead, vec3(foot, suture.mul(wall), young), wall0);
    }
    if (kind === 'oyster') {
      // (round an umbo off the top: frilled lamellae in growth increments, each its own thickness; purple rays; frills
      // broken off to chalk; sponge borings; Spirorbis coils)
      const d = pl.sub(vec2(-0.25, 1.35)).mul(vec2(1.0, 0.85)).toVar();
      const r = length(d).toVar(), a = atan(d.x, d.y.negate()).toVar();
      const rw = r.add(vnoise3(vec3(a.mul(3.0), r.mul(2.0), 1.0)).mul(0.06)).add(vnoise3(vec3(a.mul(9.0), r.mul(5.0), 2.0)).mul(0.03)).toVar();
      const g = rw.mul(k).mul(14.0).add(vnoise3(vec3(a.mul(1.5), rw.mul(4.0), 4.0)).mul(1.5)).toVar();
      const fr = uLvB.y.mul(sin(a.mul(vr.mul(10.0).add(40.0)).add(floor(g).mul(2.3))).mul(0.12).add(vnoise3(vec3(a.mul(25.0), floor(g), 3.0)).sub(0.5).mul(0.15))).toVar();
      const gi = floor(g.add(fr)).toVar(), gf = fract(g.add(fr)).toVar();
      const lam = uLvB.x.mul(pow(gf, fract(hash31(vec3(gi, 1.0, 1.0)).mul(3.0)).add(1.6))).mul(hash31(vec3(gi, 2.0, 1.0)).mul(0.6).add(0.6)).toVar();
      // (where a lamella's frill has flaked away: a stretch of one growth band, broken along the growth line on one side
      // (a lamella goes whole or not at all) and raggedly across it on the others, the layer under it lower and chalky,
      // its own growth lines still faintly there)
      const fa = a.mul(6.0).add(sin(rw.mul(19.0).add(gi.mul(2.1))).mul(0.6)).add(sin(rw.mul(170.0).add(gi.mul(5.3))).mul(0.15)).toVar(), fs = fract(fa).toVar();
      const g0 = hash31(vec3(gi, floor(fa), 3.0)).mul(0.45).add(0.15).toVar();
      const broke = step(hash31(vec3(gi, floor(fa), 7.0)), uLvB.y.mul(0.14).add(0.04))
        .mul(smoothstep(0.0, 0.3, fs)).mul(smoothstep(1.0, 0.7, fs)).mul(smoothstep(g0, g0.add(0.1), gf.add(sin(a.mul(140.0).add(gi.mul(3.7))).mul(0.06)))).toVar();
      // (sponge borings: holes of differing sizes, their mouths a little ragged and worn round, not punched; looked up
      // only in the patches where the sponge is)
      const bore = uLvB.z.mul(smoothstep(0.55, 0.7, vnoise3(vec3(q.mul(0.5), 9.0)).add(uLvB.z.mul(0.3)))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(7.0)))).toVar();
      If(bore.greaterThan(0.0), () => {
        const Pc = lvCell2(q.mul(7.0)).toVar(), Pz = Pc.get('f').z.toVar(), o = Pc.get('o').toVar();
        const br = fract(Pz.mul(13.0)).mul(0.08).add(0.09).mul(lvLobe(atan(o.y, o.x), Pz).mul(0.12).add(1.0)).toVar();
        bore.mulAssign(step(fract(Pz.mul(5.0)), 0.5).mul(float(1.0).sub(smoothstep(br.mul(0.7), br.mul(1.35), length(o)))));
      });
      const Sc = lvCell2(q.mul(4.0).add(3.0)).toVar(), o = Sc.get('o').toVar();
      const sr = length(o).toVar(), sa = atan(o.y, o.x);
      const coil = uLvB.w.mul(step(fract(Sc.get('f').z.mul(7.0)), 0.15))
        .mul(float(1.0).sub(smoothstep(0.02, qpx.add(0.04), abs(sr.sub(0.1).sub(sa.add(3.1416).mul(0.035).div(6.2832)))))).mul(step(sr, 0.15)).toVar();
      return MrLv(vec2(lump.mul(0.25).add(0.5).add(smoothstep(0.0, 2.0, r).mul(0.15)),
        lam.sub(0.3).mul(0.55).mul(float(1.0).sub(broke.mul(0.75))).add(0.5).sub(broke.mul(0.12)).sub(bore.mul(0.5)).add(coil.mul(0.35))
          .add(dpGrit(vec3(q.mul(6.0), 1.0), qpx.mul(6.0)).sub(0.5).mul(0.08))),
      gi, gf, broke, bore, vec3(a, coil, r), 1.0);
    }
    if (kind === 'nautilus') {
      // (on the coil's UVs: u along the whorl from the aperture, v round it from the venter, the inside wall's v moved on
      // by 8. The stripes are laid by the turn, not by the distance, so they widen as the shell grows: T, the angle back
      // from the aperture, comes from u by the coil's constants in shapes/index.ts (a whorl's centre at R = 0.6 e^(b T),
      // b = ln 3 / 2 pi, u = 3.48 (1 - e^(b T))), and the place round the whorl is in units of its size. Flame stripes
      // across the whorl, about seventeen to a turn, wandering and forking, gone from the last part of the body whorl,
      // from the venter first; growth lines along them; the porcelain worn through to nacre in places, nacre inside;
      // chips)
      const inside = step(4.0, p.y).toVar(), gu = max(float(1.0).sub(p.x.div(3.48)), 1e-3).toVar(), T = log(gu).negate().div(0.1748).toVar();
      const sq = vec2(T.mul(k).mul(0.55), p.y.sub(inside.mul(8.0)).div(gu.mul(0.543)).mul(1.2)).toVar();
      const x = sq.x.add(sin(sq.y.mul(0.9).add(0.5)).mul(0.35)).add(vnoise3(vec3(sq.mul(0.4), 1.0)).mul(0.45)).add(vnoise3(vec3(sq.mul(2.0), 2.0)).mul(0.12)).toVar();
      const si = floor(x).toVar(), sf = fract(x).sub(0.5).add(vnoise3(vec3(sq.mul(5.0), 8.0)).sub(0.5).mul(0.07)).toVar();
      const sw = vnoise3(vec3(si, sq.y.mul(0.9), 3.0)).mul(0.13).add(0.07).toVar();
      // (a stripe forks: a second, thinner branch beside it, over part of its length)
      const fork = step(0.55, vnoise3(vec3(si, sq.y.mul(0.35), 5.0))).mul(float(1.0).sub(smoothstep(0.0, 0.05, abs(sf.sub(0.3)).sub(sw.mul(0.4)))));
      const fade = smoothstep(0.5, 2.4, T.add(smoothstep(0.4, 1.9, abs(sq.y)).mul(1.4)).add(vnoise3(vec3(sq.mul(0.4), 7.0)).mul(0.6)));
      const flame = uLvB.x.mul(max(float(1.0).sub(smoothstep(sw.sub(0.03), sw.add(0.03), abs(sf))), fork)).mul(fade).mul(float(1.0).sub(inside)).toVar();
      const gl = mrLine(fract(x.mul(7.0).add(vnoise3(vec3(sq.mul(0.6), 4.0)).mul(0.4))).sub(0.5), 0.06, qpx.mul(7.0).mul(0.55).div(gu.mul(0.1748))).mul(uLvB.y).toVar();
      const wear = max(uLvB.z.mul(smoothstep(0.62, 0.72, vnoise3(p.mul(1.4).add(2.0)).add(vnoise3(p.mul(6.0)).mul(0.15)))), inside).toVar();
      const Chc = lvCell2(q.mul(1.5).add(9.0)).toVar(), Chz = Chc.get('f').z.toVar(), o = Chc.get('o').toVar();
      const chip = uLvB.w.mul(float(1.0).sub(inside)).mul(step(fract(Chz.mul(9.0)), 0.25))
        .mul(float(1.0).sub(smoothstep(0.1, 0.16, length(o.mul(vec2(1.0, 1.6))).add(vnoise3(vec3(o.mul(20.0), Chz)).mul(0.04))))).toVar();
      return MrLv(vec2(lump.mul(0.18).add(0.5), float(0.5).sub(gl.mul(0.12)).sub(wear.mul(0.15)).sub(chip.mul(0.35)).add(vnoise3(vec3(q.mul(12.0), 1.0)).sub(0.5).mul(0.03))),
        si, flame, wear, chip, vec3(0.0), 1.0);
    }
    if (kind === 'sanddollar') {
      // (round the axis: five petals from the apical disc, each edged by rows of paired pore slits; tubercles all over;
      // the genital pores; grooves running on past the petals)
      const P = mrPolar(p).toVar();
      const r = P.x, a = P.y.add(0.3).toVar();
      const pa = a.div(1.2566).toVar();
      const pi = floor(pa.add(0.5)), pf = pa.sub(pi).mul(1.2566).toVar();
      const r0 = 0.1, r1 = 0.62;
      const pt = dpSat(r.sub(r0).div(r1 - r0)).toVar();
      const pw = pow(sin(pt.mul(3.1416)), 0.7).mul(0.3).mul(step(r0, r)).mul(step(r, r1)).add(1e-3);
      const across = pf.div(pw).toVar();
      const inPetal = float(1.0).sub(smoothstep(0.9, 1.0, abs(across))).toVar();
      // (the pore rows: near each edge of the petal, slits across it, two to a pair)
      const row = smoothstep(0.55, 0.65, abs(across)).mul(float(1.0).sub(smoothstep(0.88, 0.96, abs(across)))).toVar();
      const sl = r.mul(k).mul(1.6).add(step(0.0, across).mul(0.2));
      const slit = uLvB.y.mul(row).mul(float(1.0).sub(smoothstep(0.15, qpx.mul(2.0).add(0.28), abs(fract(sl).sub(0.5))))).mul(inPetal).toVar();
      const pairgap = row.mul(float(1.0).sub(smoothstep(0.02, 0.06, abs(abs(across).sub(0.76)))));
      const Tc = lvCell2(vec2(P.z, P.w).mul(k).mul(4.0)).toVar(), o = Tc.get('o').toVar();
      const tub = sqrt(dpSat(float(1.0).sub(dot(o, o).div(0.09)))).mul(float(1.0).sub(smoothstep(0.15, 0.45, qpx.mul(4.0)))).mul(uLvB.z).toVar();
      const groove = float(1.0).sub(smoothstep(0.0, 0.03, abs(pf).sub(r.mul(0.005)))).mul(smoothstep(r1 + 0.05, r1 + 0.15, r)).mul(smoothstep(1.5, 1.2, r)).toVar();
      const gp = vec2(P.z, P.w).toVar();
      // (the four genital pores, written out)
      const gen = float(0.0).toVar();
      for (let i = 0; i < 4; i++) {
        const ga = i * 1.5708 + 0.8;
        gen.assign(max(gen, float(1.0).sub(smoothstep(0.012, 0.02, length(gp.sub(vec2(cos(float(ga)), sin(float(ga))).mul(0.065)))))));
      }
      const wear = uLvB.w.mul(smoothstep(0.55, 0.75, vnoise3(p.mul(2.0).add(4.0)).add(vnoise3(p.mul(9.0)).mul(0.1)))).toVar();
      const ca = inPetal.mul(step(r, r1)).toVar();
      return MrLv(vec2(lump.mul(0.1).add(0.5).add(ca.mul(0.12).mul(uLvB.x).mul(sin(pt.mul(3.1416)))),
        tub.mul(0.18).mul(float(1.0).sub(wear.mul(0.6))).mul(float(1.0).sub(row.mul(0.7))).add(0.5).sub(slit.mul(0.45)).sub(groove.mul(0.25)).sub(gen.mul(0.5)).add(pairgap.mul(0.1))),
      Tc.get('f').z, ca, slit, wear, vec3(groove, gen, r), 1.0);
    }
    if (kind === 'jellyfish') {
      // (round the axis: the bell's ring canal and radial canals, the interradial ones branching; four horseshoe gonads;
      // the fringe of tentacles at the margin, notched by eight rhopalia)
      const P = mrPolar(p).toVar();
      const r = P.x, a = P.y;
      const f = vec2(P.z, P.w).toVar();
      const fw = max(px.mul(1.2), 1e-4).toVar();
      const Rm = sin(a.mul(8.0)).mul(0.03).add(1.15).toVar();
      const n16 = a.div(6.2832).mul(16.0).toVar();
      const ci = floor(n16.add(0.5)).toVar();
      const wob = vnoise3(vec3(r.mul(4.0), ci, 1.0)).mul(0.03);
      const rad = mrLine(n16.sub(ci).div(16.0).mul(6.2832).mul(r).add(wob), 0.006, fw).mul(smoothstep(0.25, 0.32, r));
      // (the interradial canals fork past the middle: a second set at 32 round)
      const n32 = a.div(6.2832).mul(32.0).add(0.5).toVar();
      const br = mrLine(fract(n32.add(vnoise3(vec3(r.mul(2.0), floor(n32), 2.0)).mul(0.5).mul(0.2))).sub(0.5).div(32.0).mul(6.2832).mul(r), 0.004, fw)
        .mul(smoothstep(0.7, 0.8, r)).mul(step(0.5, fract(floor(n32).mul(0.5))));
      const ring = mrLine(r.sub(Rm.sub(0.07)), 0.008, fw);
      const canal = uLvB.x.mul(max(max(rad, br), ring)).mul(step(r, Rm)).toVar();
      // (the four gonads, written out)
      const gon = float(0.0).toVar();
      for (let i = 0; i < 4; i++) {
        const ga = float(i * 1.5708 + 0.785);
        const cg = vec2(cos(ga), sin(ga)).mul(0.3).toVar();
        const dg = f.sub(cg).toVar();
        const dd = length(dg).toVar();
        const open = smoothstep(-0.55, -0.75, dot(dg.div(max(dd, 1e-4)), normalize(cg)));
        gon.assign(max(gon, float(1.0).sub(smoothstep(0.025, fw.add(0.045), abs(dd.sub(0.12)))).mul(float(1.0).sub(open))));
      }
      gon.mulAssign(uLvB.y);
      const notch = float(1.0).sub(smoothstep(0.0, 0.04, abs(fract(a.div(6.2832).mul(8.0).add(0.5)).sub(0.5)).mul(0.785)));
      const fringe = uLvB.z.mul(smoothstep(Rm.sub(0.04), Rm, r)).mul(float(1.0).sub(smoothstep(Rm.add(0.04), Rm.add(0.08), r)))
        .mul(cos(a.mul(160.0)).mul(0.5).add(0.5)).mul(float(1.0).sub(notch)).toVar();
      const specks = smoothstep(0.78, 0.9, vnoise3(p.mul(18.0))).mul(0.5).mul(smoothstep(0.5, 0.9, r)).mul(step(r, Rm)).toVar();
      return MrLv(vec2(lump.mul(0.1).add(0.5), canal.mul(0.2).add(0.5).add(gon.mul(0.3)).add(fringe.mul(0.15)).add(specks.mul(0.1))),
        ci, canal, gon, fringe, vec3(r, Rm, specks), 1.0);
    }
    // (foam: bubbles at three sizes, the small filling where the large leave room; the foam thinning to water between
    // rafts)
    // (the rafts parted along the walls of large warped cells, so the water shows as a lace of channels and holes)
    const Rf = lvCell2(q.mul(0.3).add(vec2(vnoise3(vec3(q.mul(0.4), 1.0)), vnoise3(vec3(q.mul(0.4), 2.0))).mul(0.6))).get('f').toVar();
    const no = vnoise3(vec3(q.mul(0.7), 4.0)).toVar();
    const open = smoothstep(0.45, 0.6, no.add(uLvB.y.sub(0.4).mul(0.4)));
    const raft = float(1.0).sub(open.mul(float(1.0).sub(smoothstep(0.0, 0.12, Rf.y.sub(Rf.x).add(vnoise3(vec3(q.mul(1.6), 3.0)).sub(0.5).mul(0.25)).sub(uLvB.y.mul(0.25)).add(0.08))))).toVar();
    const H = float(0.0).toVar(), rim = float(0.0).toVar(), id = float(0.0).toVar(), lev = float(0.0).toVar(), cen = float(0.0).toVar();
    // (disorder, uLvD.w: a real foam is polydisperse, its bubbles spread over a wide range of sizes and sorted in
    // patches, coarsening where it has stood longest (Weaire & Hutzler 1999, ch. 7, on coarsening): by the same slow
    // noise that parts the rafts, the large bubbles gather toward the open water and the fine ones crowd in
    // the thick of the raft, where the large give way; each bubble's radius spreads from a tenth to a half of its cell)
    const co = disorder ? DIS.mul(2.0).mul(no.sub(0.45)).toVar() : null;
    // (the three sizes as a loop over a runtime index, as V1's: written out, the three calls of lvCell2 with constant
    // offsets made a shader the GPU never finished drawing with the disorder on, and folded each size's seeds)
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
      const fl = float(i).toVar();
      const sL = select(fl.equal(0.0), float(1.0), select(fl.equal(1.0), float(2.3), float(5.2))).toVar();
      const Bc = lvCell2(q.mul(sL).add(fl.mul(13.7))).toVar(), Bz = Bc.get('f').z.toVar();
      const R = (disorder
        ? mix(fract(Bz.mul(7.3)).mul(0.2).mul(uLvB.x.add(0.5)).add(0.3), fract(Bz.mul(7.3)).mul(0.42).add(0.08), DIS)
          .mul(step(fract(Bz.mul(3.1)), raft.mul(0.4).add(0.55).add(fl.mul(0.1)).add(co.mul(float(1.0).sub(fl)).mul(0.45))))
        : fract(Bz.mul(7.3)).mul(0.2).mul(uLvB.x.add(0.5)).add(0.3).mul(step(fract(Bz.mul(3.1)), raft.mul(0.4).add(0.55).add(fl.mul(0.1))))).toVar();
      const d = length(Bc.get('o')).div(max(R, 1e-3)).toVar();
      If(d.lessThan(1.0), () => {
        const cap = sqrt(float(1.0).sub(d.mul(d))).mul(R).div(sL).mul(1.6).add(float(2.0).sub(fl).mul(0.1).mul(0.3)).toVar();
        If(cap.greaterThan(H), () => { H.assign(cap); rim.assign(d); id.assign(Bz); lev.assign(fl); cen.assign(float(1.0).sub(d)); });
      });
    });
    const on = step(1e-4, H).toVar();
    return MrLv(vec2(raft.mul(0.3).add(0.32).add(lump.mul(0.08)), H.mul(0.9).mul(raft).add(0.3).add(on.mul(0.1))),
      id, rim, raft, lev, vec3(on, cen, 0.0), 1.0);
  }).setLayout({ name: 'lvAt', type: 'MrLv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N, v: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const alpha = float(1.0).toVar(), glow = vec3(0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3)).toVar();
    const cv = abs(dot(n, v)).toVar();
    if (kind === 'barnacles') {
      // (off-white plates, greyer down the walls, each barnacle its own shade; the opening dark, the valves buff; dead
      // ones bleached, their hollow dark; the rock dark grey; algae green over the rock and the walls' feet)
      const sh = uLvK0.mul(h.mul(0.3).mul(vr).add(0.8).add(mot.mul(0.15))).toVar();
      sh.assign(mix(sh, sh.mul(0.72), smoothstep(0.3, 0.9, ca)));
      sh.assign(mix(sh, uLvK0.mul(0.6), ce.y.mul(0.6)));
      const valve = vec3(0.4, 0.36, 0.3).mul(mot.mul(0.3).add(0.85)).mul(0.62);
      const bar = mix(sh, mix(valve, uLvK3, cc.mul(0.85)), cb).toVar();
      bar.assign(mix(bar, uLvK0.mul(1.1), cc.mul(0.35).mul(float(1.0).sub(cb))));
      // (the rock stained darker in a ring round each foot, where water and silt sit against the wall; the plates' own
      // lower flanks darker; dirt in the crease where wall meets rock)
      const rock = uLvK1.mul(mot.mul(0.6).add(0.7)).toVar();
      const crowd = uLvB.x.mul(0.45).add(0.55).toVar();
      rock.mulAssign(float(1.0).sub(c.get('w').mul(0.3).mul(smoothstep(crowd.add(0.25), crowd.add(0.04), ca)).mul(mot.mul(0.4).add(0.6))));
      col.assign(mix(rock, mix(rock, uLvK0.mul(0.9), 0.7), ce.z));
      col.assign(mix(col, mix(rock, bar, smoothstep(crowd.add(0.06), crowd.sub(0.06), ca)), ce.x));
      col.mulAssign(float(1.0).sub(lvContact(p, n, 0.03).mul(0.5)));
      const alg = uLvB.w.mul(smoothstep(0.4, 0.7, vnoise3(p.mul(1.5).add(6.0)).add(float(1.0).sub(ce.x).mul(0.1)).add(smoothstep(0.6, 1.0, ca).mul(0.2).mul(ce.x)).sub(0.25))).toVar();
      col.assign(mix(col, uLvK2.mul(mot.mul(0.5).add(0.7)), alg.mul(0.85)));
      rough.assign(mix(uLvC.x, 0.45, alg));
    } else if (kind === 'oyster') {
      // (grey-buff, the lamellae's edges paler; purple rays and bands; chalk white where broken; the borings dark; the
      // coils white)
      const ray = smoothstep(0.55, 0.75, vnoise3(vec3(ce.x.mul(22.0), ce.z.mul(0.8), 2.0)).add(vnoise3(vec3(ce.x.mul(60.0), ce.z.mul(3.0), 5.0)).mul(0.2))).toVar();
      const bnd = step(0.78, hash31(vec3(cid, 3.0, 1.0)));
      col.assign(uLvK0.mul(mot.mul(0.35).add(0.75)).mul(h.mul(0.2).mul(vr).add(0.9)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.3).add(0.8)), max(ray.mul(0.8), bnd.mul(0.45)).mul(0.7)));
      col.assign(mix(col, col.mul(1.25).add(0.05), smoothstep(0.75, 1.0, ca).mul(0.6)));
      // (the chalky layer under a flake: whitest in the middle, greyed and still faintly rayed toward the ragged edge, the
      // same grain and stain as the rest; the step at its rim and the borings' mouths dark with dirt)
      const chalk = mix(uLvK2.mul(mot.mul(0.15).add(0.9)), col, float(1.0).sub(smoothstep(0.4, 1.0, cb)).mul(0.35).add(ray.mul(0.15)));
      col.assign(mix(col, chalk.mul(0.92), smoothstep(0.0, 0.7, cb).mul(0.7)));
      col.mulAssign(float(1.0).sub(lvContact(p, n, 0.03).mul(0.45)));
      col.assign(mix(col, uLvK3, cc));
      col.assign(mix(col, uLvK2, ce.y));
    } else if (kind === 'nautilus') {
      // (ivory porcelain, the flames red-brown, darker at their middles; growth lines a faint shade; nacre where worn,
      // its colour the thin film's; chips white)
      col.assign(uLvK0.mul(mot.mul(0.1).add(0.92)));
      const fl = uLvK1.mul(mot.mul(0.4).add(0.75)).mul(fract(cid.mul(3.7)).mul(0.2).mul(vr).add(0.9));
      col.assign(mix(col, fl, ca));
      const nac = mix(uLvK3, mrFilm(vnoise3(p.mul(4.0)).mul(1.2).add(0.3).add(float(1.0).sub(cv).mul(0.7))), 0.35);
      col.assign(mix(col, nac, cb));
      col.assign(mix(col, uLvK2, cc.mul(0.8)));
      rough.assign(mix(uLvC.x, 0.12, cb));
    } else if (kind === 'sanddollar') {
      // (bleached white, the petals creamier; pores and slits dark; stains of sand in patches; grooves greyer)
      col.assign(uLvK0.mul(mot.mul(0.12).add(0.9)));
      col.assign(mix(col, uLvK1, ca.mul(0.5)));
      col.assign(mix(col, uLvK3, max(cb.mul(0.8), ce.y.mul(0.9))));
      col.assign(mix(col, uLvK3.mul(1.6), ce.x.mul(0.4)));
      col.assign(mix(col, uLvK2.mul(mot.mul(0.4).add(0.8)), cc.mul(0.7)));
    } else if (kind === 'jellyfish') {
      // (the bell clear and faintly blue, its canals milky, the gonads violet, the fringe pale; denser toward the rim
      // and toward grazing angles; light carried through)
      const rimz = smoothstep(0.75, 1.15, ce.x);
      col.assign(uLvK0.mul(mot.mul(0.2).add(0.85)));
      col.assign(mix(col, uLvK2, ca.mul(0.75)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.4).add(0.8)), cb));
      col.assign(mix(col, vec3(0.95), cc.mul(0.6).add(ce.z.mul(0.5))));
      const beyond = step(ce.y, ce.x).toVar();
      alpha.assign(mix(uLvB.w.mul(0.3).mul(float(1.0).sub(cv)).add(0.12).add(rimz.mul(0.15)).add(ca.mul(0.35)).add(cb.mul(0.6)).add(cc.mul(0.5)).add(ce.z.mul(0.3)), 0.06, beyond));
      glow.assign(mix(uLvK0, uLvK1, cb).mul(cb.mul(0.5).add(0.25)).mul(float(1.0).sub(beyond)));
      rough.assign(uLvC.x);
    } else {
      // (white at the bubbles' rims and the borders between, clearer and greyer in their middles where the water below
      // shows; thin-film colours on the large ones; dark water between the rafts; brown scum)
      const water = uLvK1.mul(mot.mul(0.5).add(0.7)).toVar();
      const rim = smoothstep(0.55, 0.95, ca);
      const bub = mix(mix(uLvK0.mul(0.7), water, float(1.0).sub(cc.mul(0.4)).mul(0.3)), uLvK0, rim).toVar();
      bub.assign(mix(bub, bub.mul(mrFilm(ca.mul(2.0).add(0.2).add(float(1.0).sub(cv).mul(0.6)).add(cid.mul(3.0)))).mul(1.3), uLvB.z.mul(0.45).mul(smoothstep(0.4, 0.9, ca)).mul(step(cc, 0.5))));
      const border = uLvK0.mul(0.95);
      col.assign(mix(border, bub, ce.x));
      col.assign(mix(water, col, smoothstep(0.1, 0.5, cb)));
      const scum = uLvB.w.mul(smoothstep(0.5, 0.75, vnoise3(p.mul(1.2).add(9.0)).add(vnoise3(p.mul(5.0)).mul(0.2)))).toVar();
      col.assign(mix(col, uLvK2.mul(mot.mul(0.3).add(0.8)), scum.mul(0.7).mul(cb)));
      const grit = uLvB.w.mul(step(0.9, hash31(floor(p.mul(160.0))))).mul(cb);
      col.assign(mix(col, uLvK2.mul(0.5), grit));
      rough.assign(mix(0.08, 0.3, scum));
    }
    return MrLook(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), alpha, glow);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'MrLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n, v]: N[]) => colourOf(c, p, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'MrLook', inputs: [{ name: 'c', type: 'MrLv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
