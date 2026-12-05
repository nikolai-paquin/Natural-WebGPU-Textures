// Bare ground, in TSL: the same functions as TERRAIN_HEIGHT and TERRAIN_COLOUR in ../glsl/terrain.ts, checked against
// them by the parity harness (packages/core/test/parity/terrain.parity.ts). V1's define (GR_DUNES … GR_SHINGLE) is the
// `kind` argument here: only the chosen kind's code is built. Dunes, rippled wet sand, cracked earth and salt flats, a
// dried mud flat, clay clods, packed dirt, weathered rock, a bed of pebbles, ropy lava, ash, charcoal and a shingle
// beach; any of them with water standing in its hollows or rain falling on it (tsl/ground.ts). Worked out in the
// object's own coordinates; most kinds laid out in the plane q = (x + 0.7 z, y - 0.45 z), turned to the direction
// where they have one (the wind, the flow, the grain).
//
// The kinds and where their looks come from (each told more fully beside its code below and in ../glsl/terrain.ts):
//  - Dunes: transverse dunes, gentle stoss, sharp brink, slip face at the angle of repose with grain-flow tongues;
//    impact ripples on the stoss, coarse pale grains on their crests, dark heavy minerals in the troughs (Bagnold,
//    "The Physics of Blown Sand and Desert Dunes", 1941, ch. 10 and 13).
//  - Wet sand: wave (oscillation) ripples, symmetric, sharp-crested, forking; shell fragments (Allen, "Sedimentary
//    Structures", 1982).
//  - Cracked earth and salt flats: shrinkage polygons, curled rims, finer cracks inside (Goehring, Mahadevan & Morris,
//    PNAS 2009; Goehring, Phil. Trans. R. Soc. A 2013); a salt pan's borders pushed up into ridges (Lasser et al.,
//    "Salt polygons and porous media convection", Phys. Rev. X 2023). Straight-walled cells: Worley 1996, with the
//    distance to the true wall.
//  - A dried mud flat: cracks in generations (Goehring 2013; Bohn, Pauchard & Couder, Phys. Rev. E 2005), the net
//    tsl/crack.ts's.
//  - Wet clay: kneaded folds as a ridged noise over a warped domain (Musgrave, "Texturing and Modeling", 3rd ed. 2003,
//    ch. 16), lumps, drags of fingers; redoximorphic mottles (Vepraskas, 1992).
//  - Packed dirt, weathered rock with barnacles and weed, a river bed of stones settled in rippled sand.
//  - Pahoehoe lava: ropes, vesicles, a glassy skin (Macdonald, "Pahoehoe, aa, and block lava", Am. J. Sci. 1953).
//  - Ash: soft swells, caked clumps, flecks.
//  - Charcoal: checks along and across the grain, chips, rings, a graphite lustre (Antal & Gronli, "The art, science,
//    and technology of charcoal production", Ind. Eng. Chem. Res. 2003).
//  - Shingle: flattened flint pebbles imbricated in a power diagram (Bird, "Coastal Geomorphology: An Introduction",
//    2nd ed., Wiley 2008, ch. 6); grit, shells and wrack between.
// How V1's globals map here: grPeb.y (the grit banked against a pebble, shingle) rides in the shapes' e.z, which the
// shingle leaves free; lvGn and lvGlint come back in the colour's TrLook as gn and k. The shapes carry the footprint px
// (TrLv), since the colour the harness hands the shapes is given no footprint of its own.
// The small fixed searches that place thin things by a hash (grVor's cells, the pebbles) stay loops, as V1's: written
// out, their constant hashes are folded when the shader is compiled and the features move.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, struct, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min as min_, abs, sin, cos, sqrt, pow, exp, dot, normalize, inverseSqrt, select } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpGrit, dpCell4, dpCellWarped } from './depth';
import { Lv, Solid, solidInit, lvNew, lvPlane, lvRot, lvCell2, lvSmax, lsq, livingFns } from './living';
import { ckCell, ckNet } from './crack';
import { groundFns, gsq, grWet } from './ground';
import type { LvUniforms } from './tanned';
import type { LivingContext } from '../living/node';
import type { TerrainKind } from '../terrain/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, min: N = min_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);
// (detail finer than the footprint faded out: 1 - smoothstep(0.2, 0.6, x), as V1 writes it throughout)
const fade = (x: N): N => one(smoothstep(0.2, 0.6, x));
// (site k of nine round a square, k from a loop's counter: its offset in squares)
const nine = (i: N): N => { const fk = float(i), ky = floor(fk.div(3.0).add(0.01)); return vec2(fk.sub(ky.mul(3.0)).sub(1.0), ky.sub(1.0)); };

/** TrLv: the kind's shapes (Lv's h, id, a, b, c, e) and the footprint they were evaluated at. */
export const TrLv = struct({ h: 'vec2', id: 'float', a: 'float', b: 'float', c: 'float', e: 'vec3', px: 'float' }, 'TrLv') as N;
/** TrLook: the colour's Solid (colour, roughness, metal, the fibres' direction and anisotropy) and the glint (V1's
 * lvGn, lvGlint). */
export const TrLook = struct({ color: 'vec3', rough: 'float', metal: 'float', dir: 'vec3', aniso: 'float', gn: 'vec3', k: 'float' }, 'TrLook') as N;
/** GrVor: grVor's wall distance, the cell's id, and the offset to its centre (V1's out id and o). */
const GrVor = struct({ wall: 'float', id: 'float', o: 'vec2' }, 'GrVor') as N;

// Cells with straight walls (Worley 1996, the wall the nearest bisector): the distance to the wall, the cell's id,
// and the offset to its centre in o.
const grVor = Fn(([q]: N[]) => {
  const b = floor(q).toVar(), f = q.sub(b).toVar(), n1 = vec2(9.0).toVar(), g1 = vec2(0.0).toVar(), d1 = float(99.0).toVar();
  const site = (i: N) => {
    const g = nine(i).toVar(), h = hash31(vec3(b.add(g), 7.7)).toVar();
    return { g, r: g.add(0.15).add(vec2(h, fract(h.mul(37.13))).mul(0.7)).sub(f).toVar() };
  };
  Loop({ start: int(0), end: int(9), type: 'int', condition: '<' }, ({ i }: N) => {
    const { g, r } = site(i), d = dot(r, r).toVar();
    If(d.lessThan(d1), () => { d1.assign(d); n1.assign(r); g1.assign(g); });
  });
  // (the wall: the nearest of the bisectors between the nearest point and each other; V1 kept the points in an
  // array, here each is worked out again from its hash, the same numbers)
  const wall = float(9.0).toVar();
  Loop({ start: int(0), end: int(9), type: 'int', condition: '<' }, ({ i }: N) => {
    const { r } = site(i), w = r.sub(n1).toVar();
    If(dot(w, w).greaterThanEqual(1e-6), () => { wall.assign(min(wall, dot(n1.add(r).mul(0.5), w).mul(inverseSqrt(dot(w, w))))); });
  });
  return GrVor(wall, hash31(vec3(b.add(g1), 3.1)), n1);
}).setLayout({ name: 'grVor', type: 'GrVor', inputs: [V2('q')] }) as N;

/** One kind's lvAt (its shapes, TrLv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → TrLook,
 * lvColourOf (c, p, crevice, n) → TrLook, and lvFlash for the glint. `ctx` gives the depth layer (the shingle's
 * lvContact reads its map); without it lvContact is 0, as V1's before the map is baked. */
export function terrainFns(kind: TerrainKind, u: LvUniforms, ctx: LivingContext = {}) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2 } = u;
  const { lvTurn } = livingFns(uLvD);
  const g = groundFns(u);
  let contactFn: N = null;
  // (made on first use, inside a function's body, when the depth layer is there to be read)
  const lvContact = (p: N, n: N, R: number): N => {
    if (!ctx.depth) return float(0.0);
    contactFn ??= livingFns(uLvD, ctx.depth).lvContact;
    return contactFn(p, n, R);
  };

  const grKind = Fn(([p, px]: N[]) => {
    const c = lvNew().toVar();
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const pl = lvPlane(p).toVar();
    const set = (a: N, b: N, id: N, e: N, h: N, cc?: N) => {
      c.get('a').assign(a); c.get('b').assign(b); c.get('id').assign(id); c.get('e').assign(e); c.get('h').assign(h);
      if (cc !== undefined) c.get('c').assign(cc);
    };
    if (kind === 'dunes') {
      // (x along the wind; the crest wanders; t the place in the dune's wavelength, the brink at sf)
      const q = lvTurn(pl).mul(k).toVar();
      const x = q.x.add(vr.mul(0.9).mul(vnoise3(vec3(q.y.mul(0.4), 1.0, 2.0)).sub(0.5))).add(vnoise3(vec3(q.mul(0.9), 5.0)).sub(0.5).mul(0.3)).toVar();
      const t = fract(x).toVar(), sf = 0.86, slip = step(sf, t).toVar();
      const uu = t.div(sf).toVar(), v = t.sub(sf).div(1.0 - sf).toVar();
      // (stoss: rising, steepest near the brink; slip face: a straight fall at the angle of repose; the two lines met in
      // a smooth minimum, so the brink is sharp but not a crease finer than a pixel)
      const sl = one(v).toVar(), st = uu.mul(uu).mul(float(1.2).sub(uu.mul(0.2))).toVar(), bk = max(float(0.06).sub(abs(sl.sub(st))), 0.0).div(0.06).toVar();
      const dune = min(sl, st).sub(bk.mul(bk).mul(0.015));
      // (impact ripples on the stoss, across the wind, wandering and forking; none on the slip face)
      const R = 11.0, rx = x.mul(R).add(vnoise3(vec3(q.mul(1.6), 3.0)).mul(1.4)).add(vnoise3(vec3(q.mul(4.1), 9.0)).mul(0.5));
      const rt = fract(rx).toVar(), rip0 = select(rt.lessThan(0.72), rt.div(0.72), one(rt).div(0.28)).toVar();
      const rip = rip0.mul(rip0).mul(float(3.0).sub(rip0.mul(2.0))).toVar();
      const on = one(slip).mul(smoothstep(0.0, 0.15, uu)).mul(smoothstep(1.0, 0.85, uu)).mul(fade(qpx.mul(R))).toVar();
      // (grain-flow tongues down the slip face: shallow lobes side by side)
      const tongue = slip.mul(vnoise3(vec3(q.y.mul(7.0), v.mul(1.2), 7.0)).sub(0.5)).mul(smoothstep(0.0, 0.3, v)).mul(fade(qpx.mul(7.0)));
      set(rip.mul(on), slip, t, vec3(uu, v, on),
        vec2(float(0.5).add(uLvB.y.mul(dune.sub(0.5))).add(uLvB.x.mul(0.09).mul(rip.sub(0.5)).mul(on)).add(tongue.mul(0.14)),
          float(0.5).add(dpGrit(p.mul(220.0), px.mul(220.0)).sub(0.5).mul(0.5))));
    } else if (kind === 'ripples') {
      // (wave ripples: symmetric, sharp-crested, round-troughed; the phase wandering so crests fork; broad hollows)
      const q = lvTurn(pl).mul(k).toVar();
      const rx = q.x.add(vnoise3(vec3(q.mul(0.35), 2.0)).mul(1.1)).add(vnoise3(vec3(q.mul(1.2), 4.0)).mul(0.35));
      const rip = one(pow(abs(sin(rx.mul(3.1416))), 0.75)).mul(one(smoothstep(0.15, 0.5, qpx))).toVar();
      const low = dpLumps(p.mul(0.45), px.mul(0.45)).toVar();
      // (shell fragments: a few flat flakes lying on the sand)
      const S = lvCell2(pl.mul(k).mul(6.0).add(1.3)).toVar(), shz = S.get('f').z.toVar();
      const shell = smoothstep(0.17, 0.12, length(S.get('o').mul(vec2(1.0, 1.7)))).mul(step(one(uLvB.y.mul(0.5)), fract(shz.mul(3.1)))).mul(fade(qpx.mul(6.0))).toVar();
      set(rip, shell, shz, vec3(low, 0.0, 0.0),
        vec2(float(0.5).add(low.sub(0.5).mul(0.55)).add(uLvB.x.mul(0.32).mul(rip.sub(0.55))),
          float(0.5).add(dpGrit(p.mul(k).mul(40.0), qpx.mul(40.0)).sub(0.5).mul(0.35)).add(shell.mul(0.25))));
    } else if (kind === 'cracks') {
      // (straight-sided plates; each crack its own width along it; the plates curl up at their rims; ridges instead of
      // gaps on a salt pan; a finer net inside the plates)
      const pk = pl.mul(k).toVar();
      const q = pk.add(vec2(vnoise3(vec3(pk.mul(0.6), 1.0)), vnoise3(vec3(pk.mul(0.6), 5.0))).mul(0.25)).toVar();
      const V = grVor(q).toVar(), wall = V.get('wall').toVar(), id = V.get('id').toVar();
      const wn = vnoise3(vec3(q.mul(3.0), 2.0)).toVar();
      const w = uLvB.x.mul(wn.mul(0.06).add(0.03)).mul(one(uLvB.z)).toVar();
      const crack = one(smoothstep(w, w.add(0.02).add(qpx), wall)).toVar();
      const curl = smoothstep(0.32, 0.0, wall).mul(uLvB.y).toVar();
      const ridge = uLvB.z.mul(exp(gsq(wall.div(wn.mul(0.04).add(0.035))).negate())).toVar();
      const fine = float(0.0).toVar();
      If(uLvB.z.lessThan(0.5), () => {
        const f = dpCell4(vec3(q.mul(3.1), 4.0).add(vnoise3(vec3(q.mul(5.0), 3.0)).mul(0.3))).toVar();
        fine.assign(one(smoothstep(0.0, qpx.mul(8.0).add(0.04), f.y.sub(f.x))).mul(step(0.35, f.z)).mul(one(smoothstep(0.1, 0.3, qpx.mul(3.1)))).mul(one(crack)).mul(one(uLvB.z)));
      });
      // (the crust's blisters and knobs, the plate's own lumps)
      const crust = uLvB.w.mul(smoothstep(0.4, 0.8, vnoise3(vec3(q.mul(7.0), 6.0))).add(smoothstep(0.5, 0.8, vnoise3(vec3(q.mul(19.0), 2.0))).mul(0.5)).sub(0.4)).mul(fade(qpx.mul(9.0)));
      set(crack, curl, id, vec3(fine, ridge, wall),
        vec2(float(0.62).add(curl.mul(0.16)).add(ridge.mul(0.25)).sub(crack.mul(0.6)).add(vnoise3(vec3(q.mul(0.7), 8.0)).sub(0.5).mul(0.1)).add(fract(id.mul(7.1)).sub(0.5).mul(0.03)),
          float(0.5).add(mix(0.5, vnoise3(p.mul(k).mul(25.0)), one(smoothstep(0.25, 0.6, qpx.mul(25.0)))).sub(0.5).mul(0.3)).sub(fine.mul(0.4)).add(crust.mul(0.6))));
    } else if (kind === 'mud') {
      // (a crack net in generations, tsl/crack.ts: wide old cracks round uneven plates, narrower later ones splitting
      // each plate and ending on its rim; each crack wider and narrower along its length; the plates dished, their rims
      // curled up, highest at the corners where two cracks meet; a thin dusty skin over them)
      const q = pl.mul(k).toVar();
      const Nn = ckNet(q, 2.1, uLvB.w).toVar();
      const wn = vnoise3(vec3(q.mul(1.6), 2.0)).toVar(), wm = vnoise3(vec3(q.mul(4.5), 9.0)).toVar();
      const w1 = uLvB.x.mul(float(0.025).add(wn.mul(0.075).mul(wn)).add(wm.mul(0.015))).toVar();
      const w2 = uLvB.x.mul(wm.mul(0.022).add(0.006)).mul(wn.add(0.4)).toVar();
      const keep2 = one(smoothstep(0.15, 0.45, qpx.mul(2.1))).mul(Nn.w).toVar();
      // (the walls fall away in a rounded V, softened by the footprint so the edge does not stair-step)
      const c1 = one(smoothstep(w1, w1.add(0.015).add(qpx), Nn.x)).toVar();
      const c2 = one(smoothstep(w2, w2.add(0.01).add(qpx), Nn.y)).mul(keep2).toVar();
      const v1 = smoothstep(w1.add(0.014).add(qpx), w1.mul(0.3), Nn.x).toVar(), v2 = smoothstep(w2.add(0.007).add(qpx), 0.0, Nn.y).mul(keep2).toVar();
      const rim = min(Nn.x, Nn.y.mul(1.6).add(0.02));
      const curl = uLvB.y.mul(smoothstep(0.3, 0.0, Nn.x).mul(0.8).add(smoothstep(0.06, 0.0, Nn.y).mul(0.3).mul(keep2))).mul(one(c1)).toVar();
      const crust = uLvB.z.mul(smoothstep(0.45, 0.8, vnoise3(vec3(q.mul(6.0), 6.0))).sub(0.3)).mul(fade(qpx.mul(9.0)));
      const tilt = fract(Nn.z.mul(7.1)).sub(0.5).mul(0.06).mul(one(v1));
      set(max(c1, c2.mul(0.8)), curl, Nn.z, vec3(0.0, rim, c2),
        vec2(float(0.66).add(curl.mul(0.16)).add(tilt).sub(v1.mul(0.62)).sub(v2.mul(0.22).mul(one(v1))).add(vnoise3(vec3(q.mul(0.6), 8.0)).sub(0.5).mul(0.07)),
          float(0.5).add(vnoise3(p.zxy.mul(k).mul(9.0)).sub(0.5).mul(0.2)).add(mix(0.5, vnoise3(p.yzx.mul(k).mul(23.0).add(5.0)), one(smoothstep(0.25, 0.6, qpx.mul(23.0)))).sub(0.5).mul(0.2))
            .add(crust.mul(0.5)).add(c1.mul(0.25).mul(wm.sub(0.5)))));
    } else if (kind === 'clods') {
      // (wet clay worked by hand, one continuous plastic mass: a slow swell; soft kneaded folds, the ridges of a ridged
      // noise over a warped domain (Musgrave, "Texturing and Modeling", 3rd ed. 2003, ch. 16, ridged multifractals),
      // their crests rounded, as dough folds; lumps that rise out of the mass rather than lie on it, each a smooth bump
      // whose foot runs into the surface with no edge (a bump flat in value and slope at its rim); and the drags of
      // fingers or a tool, strokes each its own way and length, smoothing the clay under them, three or four parallel
      // furrows in each with the displaced clay heaped in low ridges along the stroke's sides, fading at its ends)
      const q = lvTurn(pl).mul(k).toVar();
      const w = q.add(vec2(vnoise3(vec3(q.mul(0.35), 2.0)), vnoise3(vec3(q.mul(0.35), 6.0))).mul(0.8)).toVar();
      const swell = vnoise3(vec3(w.mul(0.45), 1.0)).mul(0.6).add(vnoise3(vec3(w.mul(1.2), 4.0)).mul(0.4)).toVar();
      const fn = vnoise3(vec3(w.mul(0.85), 9.0)).add(vnoise3(vec3(w.mul(2.3), 3.0)).mul(0.25));
      const fold = smoothstep(0.2, 0.95, one(abs(fn.mul(2.0).sub(1.25)))).toVar();
      const C = lvCell2(w.mul(0.75).add(3.0)).get('f').toVar();
      // (the bump from the distance to the nearest point alone, its size and share from a smooth noise, so nothing
      // changes where the nearest point does)
      const lump = smoothstep(0.35, 0.65, vnoise3(vec3(w.mul(0.5), 5.0))).mul(lsq(dpSat(one(lsq(C.x.div(0.5)))))).toVar();
      // (a drag: in cells of a coarse grid, one stroke each, turned its own way; along runs its length, across its width)
      const Sc = lvCell2(q.mul(0.5).add(7.0)).toVar(), S = Sc.get('f').toVar();
      const sa = fract(S.z.mul(9.1)).mul(6.2832);
      const sl = lvRot(Sc.get('o'), sa).toVar();
      const slen = fract(S.z.mul(4.3)).mul(0.15).add(0.45), swid = fract(S.z.mul(6.1)).mul(0.05).add(0.13);
      const along = abs(sl.x).div(slen).toVar();
      // (bowed, as a hand's drag is, and narrowing toward its ends)
      const acr = sl.y.sub(fract(S.z.mul(5.9)).sub(0.5).mul(1.2).mul(sl.x).mul(sl.x)).div(swid.mul(one(along.mul(0.45).mul(along)))).toVar();
      // (each stroke kept inside its own cell, fading before the cell's wall, so none is cut where the nearest changes)
      const inside = smoothstep(0.02, 0.2, S.y.sub(S.x)).toVar();
      const stroke = uLvB.y.mul(step(0.15, fract(S.z.mul(2.7)))).mul(smoothstep(1.0, 0.6, along)).mul(smoothstep(1.15, 0.85, abs(acr))).mul(inside).toVar();
      const nf = floor(fract(S.z.mul(8.3)).mul(2.0)).add(2.0).toVar();
      const furrow = float(0.5).sub(cos(nf.mul(6.2832).mul(0.5).mul(acr.add(1.0))).mul(0.5)).mul(smoothstep(1.0, 0.7, abs(acr))).mul(one(along.mul(along)))
        .mul(vnoise3(vec3(sl.mul(6.0), 2.0)).mul(0.4).add(0.6)).mul(fade(qpx.mul(6.0).mul(nf))).toVar();
      const heap = exp(lsq(abs(acr).sub(1.05).div(0.2)).negate()).mul(smoothstep(1.1, 0.6, along)).mul(inside);
      const base = float(0.4).add(swell.sub(0.5).mul(0.7)).add(fold.mul(0.38)).add(uLvB.x.mul(0.35).mul(lump));
      const hx = mix(base, float(0.42).add(swell.sub(0.5).mul(0.35)), stroke.mul(0.6)).sub(stroke.mul(0.08).mul(furrow)).add(uLvB.y.mul(0.08).mul(heap).mul(step(0.15, fract(S.z.mul(2.7)))));
      set(stroke, 0.0, C.z, vec3(swell, fold, furrow.mul(stroke)),
        vec2(hx, float(0.5).add(one(stroke).mul(0.1).mul(dpGrit(p.mul(k).mul(14.0), qpx.mul(14.0)).sub(0.5)))
          .sub(stroke.mul(0.12).mul(vnoise3(vec3(sl.x.mul(k).mul(2.0), acr.mul(9.0), 3.0)).sub(0.5)).mul(fade(qpx.mul(9.0))))), lump);
    } else if (kind === 'dirt') {
      // (trodden earth in broad swells and hollows; small stones set in it, the larger standing out)
      const swell = dpLumps(p.mul(k).mul(0.3), px.mul(k).mul(0.3)).toVar();
      const St = lvCell2(pl.mul(k).mul(3.0)).toVar(), sz = St.get('f').z.toVar();
      const r = fract(sz.mul(5.7)).mul(0.2).add(0.1).mul(uLvB.x).mul(1.6);
      // (angular: half round, half diamond, each turned its own way)
      const lo = lvRot(St.get('o'), sz.mul(6.28)).mul(vec2(1.0, 1.3)).toVar();
      const dl = mix(length(lo), abs(lo.x).add(abs(lo.y)).mul(0.75), 0.6).div(max(r, 1e-3)).toVar();
      const stone = sqrt(dpSat(one(dl.mul(dl)))).mul(step(0.55, fract(sz.mul(9.1)))).toVar();
      const rut = uLvB.y.mul(smoothstep(0.25, 0.0, abs(fract(lvTurn(pl).x.mul(k).mul(0.35).add(vnoise3(p.mul(0.7)).mul(0.3))).sub(0.5)).sub(0.12))).toVar();
      set(step(1e-3, stone), 0.0, sz, vec3(swell, stone, rut),
        vec2(float(0.5).add(swell.sub(0.5).mul(0.9)).sub(rut.mul(0.3)).add(stone.mul(0.12).mul(one(smoothstep(0.3, 0.8, qpx.mul(3.0))))),
          float(0.5).add(dpGrit(p.mul(k).mul(14.0), qpx.mul(14.0)).sub(0.5).mul(0.45))));
    } else if (kind === 'rock') {
      // (lumps; fissures along joints; small solution pits; barnacles where the kind asks for them)
      const lump = dpLumps(p.mul(k).mul(0.5), px.mul(k).mul(0.5)).toVar();
      const J = dpCellWarped(p, k.mul(0.8)).toVar();
      const fis = one(smoothstep(0.0, uLvB.x.mul(0.05).add(0.01).add(qpx), J.y.sub(J.x))).mul(step(0.3, fract(J.z.add(J.w).mul(7.3)))).toVar();
      const pn = vnoise3(p.mul(k).mul(6.0).add(4.0));
      const pit = uLvB.y.mul(smoothstep(0.7, 0.8, pn)).mul(fade(qpx.mul(6.0))).toVar();
      const o = vec2(1.0).toVar(), B = vec4(0.0).toVar();
      If(uLvB.z.greaterThan(0.0), () => { const Cb = lvCell2(pl.mul(k).mul(5.0).add(2.1)).toVar(); B.assign(Cb.get('f')); o.assign(Cb.get('o')); });
      const br = length(o).div(fract(B.z.mul(3.1)).mul(0.24).add(0.16)).toVar();
      const barn = uLvB.z.mul(step(0.3, fract(B.z.mul(5.9)))).mul(step(0.45, vnoise3(p.mul(k).mul(1.3).add(8.0)).add(fract(B.z.mul(2.3)).mul(0.2)))).mul(fade(qpx.mul(5.0))).toVar();
      const cone = barn.mul(smoothstep(1.0, 0.25, br).sub(smoothstep(0.32, 0.18, br).mul(1.3))).mul(step(br, 1.0));
      set(fis, pit, J.z, vec3(lump, barn.mul(step(br, 1.0)), br),
        vec2(float(0.5).add(lump.sub(0.5).mul(0.95)).sub(fis.mul(0.45)).sub(pit.mul(0.2)),
          float(0.5).add(dpGrit(p.mul(k).mul(10.0), qpx.mul(10.0)).sub(0.5).mul(0.35)).add(cone.mul(0.45))));
    } else if (kind === 'pebbles') {
      // (stones settled one per cell, overlapping: the proudest at the point wins; the sand between rippled by the
      // current. Kept a loop, as V1's: see the header)
      const q = pl.mul(k).toVar(), b = floor(q).toVar(), f = q.sub(b).toVar();
      const best = vec4(0.0).toVar();
      Loop({ start: int(0), end: int(9), type: 'int', condition: '<' }, ({ i }: N) => {
        const gg = nine(i).toVar();
        const h0 = hash31(vec3(b.add(gg), 1.3)).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71));
        const o = gg.add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.55)).sub(f).toVar();
        const R = float(0.42).add(vr.mul(0.3).mul(fract(h0.mul(93.7)).sub(0.5))).toVar(), el = float(1.0).add(vr.mul(0.6).mul(fract(h0.mul(7.3)))).toVar();
        const lo = lvRot(o, fract(h0.mul(3.7)).mul(6.2832)).div(vec2(R.mul(sqrt(el)), R.div(sqrt(el)))).toVar();
        const d = dot(lo, lo).toVar();
        If(d.lessThan(1.0), () => {
          const ht = R.div(0.42).mul(h1.mul(0.3).add(0.75)).mul(pow(one(d), 0.45)).toVar();
          If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, sqrt(d), h0, 1.0)); });
        });
      });
      const cq = lvTurn(pl).mul(k).mul(3.0).toVar();
      const sr = fract(cq.x.add(vnoise3(vec3(cq.mul(0.4), 2.0)).mul(0.8))).toVar();
      const sand = float(0.2).add(select(sr.lessThan(0.7), sr.div(0.7), one(sr).div(0.3)).mul(0.08).mul(fade(qpx.mul(3.0)))).add(vnoise3(vec3(q.mul(0.5), 4.0)).sub(0.5).mul(0.1)).toVar();
      const bury = uLvB.x.mul(0.5);
      const stone = best.x.mul(0.75).add(0.1).sub(bury).toVar();
      const on = smoothstep(sand.sub(0.01), sand.add(0.02), stone).toVar();
      set(on, best.y, best.z, vec3(0.0),
        vec2(max(stone, sand), float(0.5).add(mix(dpGrit(p.mul(k).mul(20.0), qpx.mul(20.0)).sub(0.5).mul(0.4), vnoise3(p.mul(k).mul(6.0)).sub(0.5).mul(0.15), on))));
    } else if (kind === 'lava') {
      // (ropes: folds across the flow, bowed downstream, in belts; vesicles of two sizes; fine cooling cracks)
      const q = lvTurn(pl).mul(k).toVar();
      // (the flow in lobes side by side; in each, the folds in arcs bowed downstream about the lobe's middle, each lobe
      // its own spacing; rounded crests, creased troughs; the ropes fade toward the lobe's edges)
      const wn = vnoise3(vec3(q.mul(0.5), 1.0)).toVar();
      const L = lvCell2(q.mul(0.35).add(vec2(wn, one(wn)).mul(0.3))).toVar(), lb = L.get('f').toVar(), lo = L.get('o').toVar();
      const uu = lo.x.negate().add(fract(lb.z.mul(3.1)).mul(0.8).add(0.8).mul(lo.y).mul(lo.y)).mul(fract(lb.z.mul(7.7)).mul(5.0).add(11.0)).add(wn.mul(1.2));
      const belt = smoothstep(0.75, 0.35, lb.x).mul(smoothstep(0.0, 0.12, lb.y.sub(lb.x))).toVar();
      const rope = sqrt(abs(sin(uu.mul(3.1416)))).mul(belt).mul(uLvB.x).mul(fade(qpx.mul(5.0))).toVar();
      // (vesicles: one per cell in some cells, of every size from pinholes to large; the deep ones in the large relief,
      // the pinholes in the fine)
      const V = lvCell2(pl.mul(k).mul(6.0).add(5.3)).get('f').toVar();
      const vr2 = pow(fract(V.z.mul(3.7)), 2.0).mul(0.3).add(0.06).toVar();
      const vs = uLvB.y.mul(smoothstep(vr2, vr2.mul(0.4), V.x)).mul(step(0.45, V.z)).mul(fade(qpx.mul(6.0).mul(0.15).div(vr2))).toVar();
      const ves = vs.mul(step(0.12, vr2)).toVar(), ves2 = vs.mul(step(vr2, 0.12)).toVar();
      // (each lobe inflated, highest in its middle)
      const lobe = sqrt(dpSat(one(gsq(lb.x.div(0.9))))).toVar();
      set(rope, max(ves, ves2), V.z, vec3(belt, lobe, V.z.add(step(V.x, 0.1).mul(step(V.z, 0.45)))),
        vec2(float(0.5).add(lobe.sub(0.5).mul(0.7)).add(rope.mul(0.3)).sub(ves.mul(0.45)),
          float(0.5).add(mix(0.5, vnoise3(p.mul(k).mul(12.0)), one(smoothstep(0.25, 0.6, qpx.mul(12.0)))).sub(0.5).mul(0.2)).sub(ves2.mul(0.5))));
    } else if (kind === 'ash') {
      // (soft swells and slumps; small caked clumps; fine powder)
      const sw = dpLumps(p.mul(k).mul(0.4), px.mul(k).mul(0.4)).toVar();
      const C = dpCell4(p.mul(k).mul(4.0)).toVar();
      const clump = uLvB.x.mul(smoothstep(0.38, 0.1, C.x)).mul(step(0.55, C.z)).mul(fract(C.z.mul(7.0)).mul(0.4).add(0.6)).mul(fade(qpx.mul(4.0))).toVar();
      const Fc = lvCell2(pl.mul(k).mul(9.0)).toVar(), fz = Fc.get('f').z.toVar();
      const fleck = step(one(uLvB.y.mul(0.35)), fract(fz.mul(3.7))).mul(smoothstep(0.3, 0.16, length(Fc.get('o').mul(vec2(1.0, fract(fz.mul(9.0)).add(0.6)))))).mul(fade(qpx.mul(9.0))).toVar();
      set(clump, fleck, fz, vec3(sw, 0.0, 0.0),
        vec2(float(0.5).add(sw.sub(0.5).mul(1.2)).add(clump.mul(0.25)), float(0.5).add(dpGrit(p.mul(k).mul(30.0), qpx.mul(30.0)).sub(0.5).mul(0.25)).add(fleck.mul(0.25))));
    } else if (kind === 'charcoal') {
      // (u across the grain, v along it. Wood shrinks about twice as much round the rings as along the rays and hardly at
      // all along the grain (Antal & Gronli 2003), so a lump checks deep along the grain first, into columns of very
      // uneven width whose walls wander and are jagged, and then across it, each column at its own places, spacing and
      // slant, so the cross-breaks never line up from column to column. Each block is a chunk of its own: tipped its own
      // way and standing at its own height, its edges broken soft, one corner of many knocked off in a facet that slopes
      // away (a chip); a hairline splits some again; a few show end grain, their growth rings as fine arcs)
      const q = lvTurn(pl).mul(k).toVar();
      const jg = vnoise3(vec3(q.mul(5.0), 3.0)).sub(0.5).toVar();
      const uu = q.y.add(vnoise3(vec3(q.mul(0.35), 1.0)).mul(0.9)).add(vnoise3(vec3(q.mul(1.4), 6.0)).mul(0.25)).add(jg.mul(0.06)).toVar();
      const cu = floor(uu).toVar();
      const edgeAt = (cc: N) => cc.add(hash31(vec3(cc, 1.0, 3.0)).sub(0.5).mul(0.7));
      const u0 = edgeAt(cu).toVar(), u1 = edgeAt(cu.add(1.0)).toVar();
      const col = select(uu.lessThan(u0), cu.sub(1.0), select(uu.greaterThan(u1), cu.add(1.0), cu)).toVar();
      const a0 = edgeAt(col).toVar(), a1 = edgeAt(col.add(1.0));
      const wu = a1.sub(a0).toVar(), fu = uu.sub(a0).div(wu).toVar();
      const hc = hash31(vec3(col, 2.0, 3.0)).toVar();
      const rl = hc.mul(1.2).add(0.45).toVar();
      const v = q.x.mul(rl).div(wu).add(hc.mul(7.0)).add(fract(hc.mul(13.7)).sub(0.5).mul(0.8).mul(fu)).add(vnoise3(vec3(q.mul(0.8), 8.0)).mul(0.45)).add(jg.mul(0.08)).toVar();
      const row = floor(v).toVar(), fv = v.sub(row).toVar();
      const hb = hash31(vec3(col, row, 5.0)).toVar();
      // (the distance to the block's walls in q's units: along the grain checks are the deeper, older ones)
      const eu = min(fu, one(fu)).mul(wu).toVar(), ev = min(fv, one(fv)).mul(wu).div(rl).toVar();
      const jag = jg.mul(0.05).toVar();
      const wa = uLvB.x.mul(0.08).mul(vnoise3(vec3(q.mul(1.3), 5.0)).add(0.4)).add(0.03).toVar();
      const wb = uLvB.x.mul(0.06).mul(fract(hb.mul(5.3))).add(0.015).mul(vnoise3(vec3(q.mul(2.1), 9.0)).add(0.3)).toVar();
      const ca = one(smoothstep(wa, wa.add(0.04).add(qpx), eu.add(jag))).toVar();
      const cb = one(smoothstep(wb, wb.add(0.04).add(qpx), ev.add(jag))).toVar();
      // (hairline checks: some blocks split once more, across or along, short of their rims)
      const sp = step(0.6, fract(hb.mul(3.1)));
      const hx = select(fract(hb.mul(7.7)).lessThan(0.5), abs(fu.sub(0.35).sub(fract(hb.mul(11.0)).mul(0.3))).mul(wu), abs(fv.sub(0.35).sub(fract(hb.mul(13.0)).mul(0.3))).mul(wu).div(rl));
      const hair = sp.mul(one(smoothstep(0.006, qpx.add(0.02), hx.add(jag.mul(0.5))))).mul(smoothstep(0.02, 0.12, min(eu, ev))).mul(fade(qpx.mul(20.0))).toVar();
      const crack = max(ca, cb.mul(0.9)).mul(uLvB.x).toVar();
      // (a knocked-off corner: in most blocks one corner, chosen by its hash, cut by a plane sloping down into it)
      const cc = vec2(select(fract(hb.mul(17.3)).lessThan(0.5), fu, one(fu)), select(fract(hb.mul(23.9)).lessThan(0.5), fv, one(fv))).mul(vec2(wu, wu.div(rl))).toVar();
      const chipS = step(0.3, fract(hb.mul(31.1))).mul(fract(hb.mul(37.7)).mul(0.35).add(0.2));
      const chip = max(0.0, chipS.sub(cc.x.add(cc.y).mul(jg.mul(0.3).add(0.9)))).toVar();
      // (the face proper, clear of the checks' walls and the chip: only some faces take the graphite sheen)
      const face = smoothstep(wa.add(0.03), wa.add(0.1), eu).mul(smoothstep(wb.add(0.03), wb.add(0.1), ev)).mul(one(smoothstep(0.0, 0.04, chip)));
      const edge = smoothstep(0.0, 0.06, min(eu, ev).add(jg.mul(0.03)));
      const endg = step(0.78, fract(hb.mul(29.3))).toVar();
      const rc = q.add(vec2(fract(hb.mul(41.0)).mul(3.0).sub(1.5), fract(hb.mul(43.0)).mul(3.0).sub(1.5)));
      const ring = mix(sin(q.y.mul(3.0).add(vnoise3(vec3(q.mul(0.8), 4.0)).mul(2.0)).mul(6.2832)).mul(smoothstep(0.4, 0.7, vnoise3(vec3(q.mul(0.6), 12.0)))),
        sin(length(rc).mul(4.0).add(vnoise3(vec3(q.mul(1.5), 4.0)).mul(0.6)).mul(6.2832)), endg).mul(fade(qpx.mul(5.0))).toVar();
      set(crack, ring, hb, vec3(face, chip, endg),
        vec2(float(0.5).add(edge.mul(0.12).mul(one(crack))).sub(ca.mul(0.6).mul(uLvB.x)).sub(cb.mul(0.4).mul(uLvB.x).mul(one(ca))).add(hb.sub(0.5).mul(0.3))
          .add(fv.sub(0.5).mul(0.3).mul(hb.sub(0.5))).add(fu.sub(0.5).mul(0.25).mul(fract(hb.mul(7.0)).sub(0.5))).sub(chip.mul(0.8)),
          float(0.5).add(uLvB.y.mul(0.12).mul(ring).mul(endg.add(1.0))).sub(hair.mul(0.35))
            .add(vnoise3(vec3(q.x.mul(2.0), q.y.mul(45.0).add(vnoise3(vec3(q, 2.0)).mul(3.0)), 1.0)).sub(0.5).mul(0.08).mul(one(endg)).mul(fade(qpx.mul(60.0))))), hair);
    } else {
      // (shingle: flattened pebbles packed edge to edge in a power diagram, each a flattened ellipsoid in its cell
      // leaning one way, so they overlap like tiles; grit and small stones in the gaps, shell bits among them; strands
      // of wrack laid over all. c.b the place across the pebble, 0 middle to 1 rim)
      const q = lvTurn(pl).mul(k).toVar();
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.5), 1.0)), vnoise3(vec3(q.mul(0.5), 3.0))).mul(0.2));
      const Ck = ckCell(wq, 0.95, one(uLvB.x).mul(0.3).add(0.06), 2.0).toVar(), C = Ck.get('f').toVar(), o = Ck.get('o').toVar();
      const ro = length(o).toVar(), t = ro.div(max(ro.add(C.x), 1e-4)).toVar();
      const fill = mix(fract(C.z.mul(3.1)).mul(0.25).add(0.7), 0.93, uLvB.x).toVar();
      const an = fract(C.z.mul(5.7)).sub(0.5).mul(0.6).toVar();
      const ro2 = lvRot(o, an).toVar();
      const e = length(ro2.mul(vec2(0.85, 1.25))).div(fill.mul(0.68));
      const tt = max(t.div(fill), e).toVar();
      const thick = fract(C.z.mul(9.1)).mul(0.35).add(0.55);
      // (imbricated: each pebble tilted, its upstream end lower, so it lies on its neighbour)
      const tilt = dot(ro2, vec2(1.0, 0.0)).mul(0.18);
      const peb = step(tt, 1.0).mul(thick.mul(sqrt(dpSat(one(tt.mul(tt))))).add(tilt)).toVar();
      // (the gaps' grit looked up only where no pebble covers the point)
      const G = vec4(0.0, 0.0, C.z, 0.0).toVar(), gd = float(1.0).toVar();
      If(tt.greaterThan(0.95), () => {
        const Gc = lvCell2(q.mul(3.3).add(5.0)).toVar();
        G.assign(Gc.get('f'));
        gd.assign(mix(1.0, length(Gc.get('o')).div(fract(G.z.mul(7.0)).mul(0.15).add(0.3)), smoothstep(0.95, 1.0, tt)));
      });
      // (the grit banked up against each pebble's foot, as the backwash leaves it, highest at the pebble and falling
      // away into the gap; the pebble joined to it by a fillet (lvSmax), so it lies in the beach rather than on it)
      const bank = smoothstep(1.0, 0.6, t).mul(smoothstep(0.8, 1.05, tt)).mul(0.1).toVar();
      const grit = float(0.18).add(bank).add(dpSat(one(gd.mul(gd))).mul(0.06)).add(vnoise3(p.mul(k).mul(6.0)).sub(0.5).mul(0.1)).toVar();
      const shell = uLvB.z.mul(step(fract(G.z.mul(11.0)), 0.25)).mul(step(gd, 0.8));
      const pebH = peb.mul(0.6).add(0.2).toVar();
      const on = smoothstep(-0.01, 0.01, pebH.sub(grit)).toVar();
      const H = lvSmax(grit, pebH, 0.06).toVar();
      // (the strands looked up only where the wrack lies)
      const wrack = uLvB.y.mul(smoothstep(0.45, 0.6, vnoise3(vec3(q.mul(0.15), 9.0)).add(uLvB.y.mul(0.3)))).toVar();
      If(wrack.greaterThan(0.0), () => {
        const wv = vnoise3(vec3(q.mul(0.22), 7.0)).add(vnoise3(vec3(q.mul(1.2), 8.0)).mul(0.15));
        wrack.mulAssign(one(smoothstep(0.012, qpx.mul(0.3).add(0.03), abs(wv.sub(0.5)))));
      });
      // (V1's grPeb.y, the bank, kept in e.z for the colour's foot)
      set(on, tt, select(on.greaterThan(0.5), C.z, G.z), vec3(shell.mul(one(on)), t, bank),
        vec2(max(H, H.mul(0.6).add(wrack.mul(0.42))).add(dpLumps(p.mul(k).mul(0.15), px.mul(k).mul(0.15)).sub(0.5).mul(0.05)),
          float(0.5).add(mix(select(on.lessThan(1.0), mix(0.5, vnoise3(p.mul(k).mul(20.0)), one(smoothstep(0.25, 0.6, qpx.mul(20.0)))).sub(0.5).mul(0.35), 0.0),
            select(on.greaterThan(0.0), vnoise3(p.mul(k).mul(5.0).add(C.z.mul(9.0))).sub(0.5).mul(0.1), 0.0), on)).add(wrack.mul(0.1))), wrack);
    }
    return c;
  }).setLayout({ name: 'grKind', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  // (the kind's shapes, flooded where water stands, with the footprint they were evaluated at)
  const lvAt = Fn(([p, px]: N[]) => {
    const c = g.grFlood(grKind(p, px), p, px).toVar();
    return TrLv(c.get('h'), c.get('id'), c.get('a'), c.get('b'), c.get('c'), c.get('e'), px);
  }).setLayout({ name: 'lvAt', type: 'TrLv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N): N => {
    const k = uLvA.x, vr = uLvA.y, px = c.get('px').toVar(), qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), id = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), metal = float(0.0).toVar();
    const dir = vec3(1.0, 0.0, 0.0).toVar(), aniso = float(0.0).toVar();
    const gn = vec3(0.0, 0.0, 1.0).toVar(), gk = float(0.0).toVar();
    const tone = vnoise3(p.mul(1.7)).mul(0.2).add(0.9).toVar();
    const damp = uLvC.w.mul(smoothstep(0.3, 0.7, vnoise3(p.mul(0.8).add(5.0)).add(0.3))).toVar();
    const glint = (f: N, share: number) => { const G = g.grGlint(p, n, f, share, px).toVar(); gn.assign(G.get('gn')); gk.assign(G.get('k')); };
    const fine = (s: number) => mix(0.5, vnoise3(p.mul(k).mul(s)), fade(qpx.mul(s)));
    if (kind === 'dunes') {
      // (coarse pale grains on the ripple crests, dark heavy minerals in the troughs; the slip face a little paler and
      // smoother where fresh sand has slid; grains speckled)
      const gr = mix(0.5, vnoise3(p.mul(260.0)), fade(px.mul(260.0)));
      col.assign(uLvK0.mul(vnoise3(p.mul(1.3)).mul(0.1).add(0.95)).mul(gr.mul(0.16).add(0.92)));
      col.assign(mix(col, uLvK1, ce.z.mul(0.55).mul(smoothstep(0.45, 0.05, ca)).mul(vr)));
      col.assign(mix(col, uLvK2, ce.z.mul(0.35).mul(smoothstep(0.7, 1.0, ca)).add(cb.mul(0.18))));
      glint(160.0, 0.3);
    } else if (kind === 'ripples') {
      // (dark heavy minerals in the troughs; shell fragments pale; the sand speckled)
      col.assign(uLvK0.mul(tone).mul(fine(50.0).mul(0.16).add(0.92)));
      col.assign(mix(col, uLvK1, smoothstep(0.35, 0.0, ca).mul(0.45).mul(vr)));
      col.assign(mix(col, uLvK2.mul(fract(id.mul(11.0)).mul(0.3).add(0.85)), cb));
      glint(k.mul(70.0), 0.2);
    } else if (kind === 'cracks') {
      // (the plates bleached paler at their curled rims; the cracks dark, the ground deep in them damp; a salt pan's
      // ridges whitest, its crust glinting)
      col.assign(uLvK0.mul(tone).mul(fract(id.mul(7.3)).mul(0.12).mul(vr).add(0.94)));
      col.mulAssign(cb.mul(0.12).add(1.0));
      col.assign(mix(col, uLvK1, ca.mul(0.85).add(ce.x.mul(0.25))));
      col.assign(mix(col, uLvK2, ce.y.mul(0.6)));
      rough.assign(mix(uLvC.x, 0.95, ca));
      damp.assign(max(damp, ca.mul(uLvC.w).mul(2.0)));
      glint(k.mul(60.0), 0.3);
    } else if (kind === 'mud') {
      // (the plates' tops bleached paler and dustier as they dried first, more so on the curled rims; each plate a shade
      // apart; down the cracks the walls darker and the floor darkest and damp; the hairlines faint)
      const dusty = fine(30.0);
      col.assign(uLvK0.mul(tone).mul(fract(id.mul(7.3)).mul(0.14).mul(vr).add(0.93)).mul(dusty.mul(0.12).add(0.94)));
      col.assign(mix(col, uLvK2, cb.mul(0.35).add(smoothstep(0.5, 0.8, vnoise3(p.mul(k).mul(2.0).add(3.0))).mul(0.12))));
      col.assign(mix(col, uLvK1, ca.mul(0.9)));
      rough.assign(mix(uLvC.x, 0.97, ca));
      damp.assign(max(damp, ca.mul(uLvC.w).mul(2.0)));
    } else if (kind === 'clods') {
      // (clay brown-grey, mottled rust-orange and blue-grey in soft patches that follow the kneading; wet all over with
      // water drawn to the surface, the drags smoothest, darkest and glossiest, the tops of the folds and lumps drying a
      // little paler and duller)
      const m1 = smoothstep(0.55, 0.75, vnoise3(p.mul(k).mul(1.3).add(3.0))).mul(uLvB.z), m2 = smoothstep(0.6, 0.8, vnoise3(p.mul(k).mul(0.9).add(9.0))).mul(uLvB.z);
      col.assign(uLvK0.mul(tone).mul(vnoise3(p.mul(k).mul(4.0)).mul(0.12).add(0.92)));
      col.assign(mix(col, uLvK1, m1.mul(0.6)));
      col.assign(mix(col, uLvK2, m2.mul(0.45)));
      const top = smoothstep(0.55, 0.9, ce.y).mul(0.5).add(smoothstep(0.3, 0.8, cc).mul(0.5)).toVar();
      const wet = clamp(float(0.55).add(ca.mul(0.45)).sub(top.mul(0.35)).add(crevice.mul(0.25)), 0.0, 1.0).toVar();
      col.assign(mix(col, grWet(col, 0.6), wet));
      col.mulAssign(top.mul(0.06).add(1.0));
      rough.assign(mix(uLvC.x, 0.22, wet));
    } else if (kind === 'dirt') {
      // (earth, darker in the ruts and hollows; the stones each their own colour)
      col.assign(uLvK0.mul(tone).mul(fine(20.0).mul(0.2).add(0.9)));
      col.mulAssign(one(ce.z.mul(0.25)));
      const st = mix(uLvK1, uLvK2, fract(id.mul(13.1))).mul(fract(id.mul(7.7)).mul(0.4).add(0.8));
      col.assign(mix(col, st, ca.mul(smoothstep(0.0, 0.2, ce.y))));
      rough.assign(mix(uLvC.x, 0.6, ca));
    } else if (kind === 'rock') {
      // (stone with darker lichen-free streaks; fissures dark; barnacles chalky; below the water line red coralline crust
      // and green algae in patches)
      col.assign(uLvK0.mul(tone).mul(fine(18.0).mul(0.24).add(0.88)));
      col.assign(mix(col, col.mul(0.45), ca.mul(0.8)));
      col.assign(mix(col, col.mul(0.7), cb.mul(0.5)));
      const below = select(uLvA.z.greaterThan(0.0), smoothstep(0.0, -0.08, cc.sub(uLvA.z).sub(0.05)), 0.0).toVar();
      const weed = uLvB.w.mul(below).mul(smoothstep(0.45, 0.7, vnoise3(p.mul(k).mul(4.0).add(2.0)).add(vnoise3(p.mul(k).mul(13.0)).sub(0.5).mul(0.3))));
      const red = uLvB.w.mul(below).mul(smoothstep(0.55, 0.75, vnoise3(p.mul(k).mul(3.0).add(7.0)).add(vnoise3(p.mul(k).mul(11.0).add(3.0)).sub(0.5).mul(0.3))));
      col.assign(mix(col, uLvK1.mul(vnoise3(p.mul(k).mul(9.0)).mul(0.4).add(0.8)), weed));
      col.assign(mix(col, uLvK2, red.mul(0.85)));
      col.assign(mix(col, vec3(0.62, 0.6, 0.55).mul(smoothstep(0.2, 0.7, ce.z).mul(0.4).add(0.6)).mul(fract(id.mul(9.0)).mul(0.3).add(0.8)), ce.y.mul(one(below)).mul(smoothstep(1.0, 0.9, ce.z))));
      // (the stone's own crystals: dark and pale specks)
      const sp = vnoise3(p.mul(90.0)).toVar(), kp = fade(px.mul(90.0));
      col.mulAssign(float(1.0).add(kp.mul(smoothstep(0.62, 0.7, sp).mul(0.35).sub(smoothstep(0.38, 0.3, sp).mul(0.4)))));
    } else if (kind === 'pebbles') {
      // (each stone its own, from the palette; some speckled; the sand paler, the stones' feet darker where they meet it)
      const h1 = fract(id.mul(13.7)).toVar();
      const st = select(h1.lessThan(0.45), uLvK0, select(h1.lessThan(0.8), uLvK1, mix(uLvK0, uLvK2, 0.5))).mul(fract(id.mul(7.1)).mul(0.5).add(0.75)).toVar();
      st.mulAssign(vnoise3(p.mul(k).mul(3.0).add(id.mul(20.0))).mul(0.2).add(0.9));
      st.assign(mix(st, st.mul(0.5), smoothstep(0.62, 0.7, vnoise3(p.mul(k).mul(14.0).add(id.mul(40.0)))).mul(step(0.75, fract(id.mul(5.3)))).mul(fade(qpx.mul(14.0)))));
      const sand = uLvK2.mul(tone).mul(fine(30.0).mul(0.2).add(0.9));
      col.assign(mix(sand.mul(one(crevice.mul(0.3))), st, ca));
      rough.assign(mix(0.9, uLvC.x, ca));
    } else if (kind === 'lava') {
      // (black glassy skin; oxidised red-brown in patches; the vesicles' insides darker and duller)
      col.assign(uLvK0.mul(vnoise3(p.mul(k).mul(2.0)).mul(0.3).add(0.85)));
      const ox = uLvB.z.mul(smoothstep(0.5, 0.8, vnoise3(p.mul(k).mul(0.6).add(4.0)).add(cb.mul(0.3)))).toVar();
      col.assign(mix(col, uLvK1.mul(vnoise3(p.mul(k).mul(6.0)).mul(0.4).add(0.8)), ox));
      col.assign(mix(col, uLvK2, smoothstep(0.6, 1.0, ca).mul(0.4).mul(one(ox))));
      col.assign(mix(col, col.mul(0.5), cb));
      rough.assign(mix(uLvC.x, 0.9, max(cb, ox)));
      // (the glass glints facet by facet: a spot in the middle of some of the vesicles' cells that hold none)
      const fz = fract(ce.z).toVar();
      gn.assign(normalize(n.add(fract(fz.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(1.2))));
      gk.assign(step(0.5, fract(fz.mul(3.3))).mul(step(1.0, ce.z)).mul(one(smoothstep(0.25, 0.8, qpx.mul(12.0)))).mul(uLvC.z).mul(one(max(cb, ox))));
    } else if (kind === 'ash') {
      // (pale grey ash; flecks of charcoal and of white ash; damper and darker in the hollows)
      col.assign(uLvK0.mul(vnoise3(p.mul(k).mul(3.0)).mul(0.16).add(0.92)).mul(ce.x.mul(0.1).add(0.95)));
      const fk = fract(id.mul(7.3));
      col.assign(mix(col, select(fk.lessThan(0.6), uLvK1, uLvK2), cb));
      col.mulAssign(one(ca.mul(0.06)));
    } else if (kind === 'charcoal') {
      // (deep black, each chunk a shade apart; about half the faces with a silvery graphite sheen (the faint metal of
      // turbostratic carbon), the rest dull, so the sheen comes and goes from chunk to chunk; the chips' facets fresh and
      // dull; the rings faintly; the checks blacker, grey ash lodged in them and dusting the low places; the hairlines dark)
      const sil = step(0.45, fract(id.mul(41.7))).mul(ce.x).toVar();
      col.assign(uLvK0.mul(id.mul(0.6).add(0.7)).mul(cb.mul(0.05).mul(uLvB.y).add(0.97)));
      col.assign(mix(col, uLvK2.mul(0.22), sil.mul(0.6)));
      col.assign(mix(col, uLvK0.mul(0.4), max(ca, cc.mul(0.7))));
      const ash = max(ca, smoothstep(0.02, 0.2, ce.y).mul(0.5)).mul(smoothstep(0.55, 0.8, vnoise3(p.mul(k).mul(3.0)).add(vnoise3(p.mul(k).mul(11.0)).mul(0.2)))).toVar();
      ash.assign(max(ash, smoothstep(0.75, 0.9, vnoise3(p.mul(k).mul(0.9).add(4.0))).mul(0.35).mul(one(ce.x))));
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(k).mul(20.0)).mul(0.3).add(0.6)), ash.mul(0.8)));
      metal.assign(uLvB.z.mul(0.7).mul(one(ca)).mul(sil));
      rough.assign(mix(mix(0.85, uLvC.x.mul(0.8), sil), 0.95, ash));
      dir.assign(normalize(vec3(uLvD.x, uLvD.y, 0.0)));
      aniso.assign(uLvB.z.mul(0.55).mul(sil).mul(one(ce.z)));
    } else {
      // (shingle. Flint: grey, brown or near black, each its own, a white cortex rind on some; chalk pebbles white and
      // pitted; grit greyer; shell bits white and blue; wrack dark olive-brown and glossy)
      const h1 = fract(id.mul(13.7)).toVar(), h2 = fract(id.mul(7.1));
      const st = select(h1.lessThan(0.4), uLvK0, select(h1.lessThan(0.7), uLvK1, uLvK0.mul(0.4))).mul(h2.mul(0.45).add(0.75)).toVar();
      const chalk = step(one(uLvB.w.mul(0.5)), fract(id.mul(5.3))).toVar();
      const rind = step(0.6, fract(id.mul(3.9))).mul(smoothstep(0.75, 0.95, cb));
      st.assign(mix(st, uLvK2.mul(0.95), max(rind.mul(0.8), chalk)));
      // (each lookup made only where it shows: the chalk's pits on chalk, the grit's grain off the pebbles' middles, the
      // wrack's tone on the wrack)
      If(chalk.greaterThan(0.0), () => { st.assign(mix(st, st.mul(0.7), chalk.mul(smoothstep(0.6, 0.7, vnoise3(p.mul(k).mul(12.0).add(id.mul(30.0))))))); });
      st.mulAssign(vnoise3(p.mul(k).mul(3.0).add(id.mul(20.0))).mul(0.2).add(0.9));
      const gg = float(0.5).toVar();
      If(ca.lessThan(1.0).or(cb.greaterThan(0.82)), () => { gg.assign(fine(25.0)); });
      const grit = mix(uLvK0.mul(0.6), uLvK2, 0.15).mul(tone).mul(fract(id.mul(9.7)).mul(0.4).add(0.75)).mul(gg.mul(0.3).add(0.85)).toVar();
      grit.assign(mix(grit, mix(vec3(0.92, 0.9, 0.86), vec3(0.2, 0.24, 0.35), step(0.5, fract(id.mul(17.0)))), ce.x));
      // (the pebble's lower flank darker, and the grit's dust and stain carried up onto its foot; the grit banked
      // against it darker and damper; dirt and shadow in the crease)
      st.mulAssign(one(smoothstep(0.6, 1.0, cb).mul(0.25)));
      st.assign(mix(st, grit, smoothstep(0.82, 1.0, cb).mul(0.45).mul(smoothstep(0.35, 0.65, fract(id.mul(3.3)).add(tone.sub(1.0).mul(0.5).mul(5.0))))));
      grit.mulAssign(one(ce.z.mul(1.2).add(0.1).mul(one(ca))));
      col.assign(mix(grit.mul(one(crevice.mul(0.3))), st, ca));
      col.mulAssign(one(lvContact(p, n, 0.025).mul(0.5)));
      If(cc.greaterThan(0.0), () => { col.assign(mix(col, vec3(0.16, 0.14, 0.06).mul(vnoise3(p.mul(k).mul(2.0)).mul(0.6).add(0.7)), cc)); });
      rough.assign(mix(mix(0.85, uLvC.x, ca), 0.3, cc));
    }
    const s0 = solidInit(uLvK0, uLvC.x).toVar();
    const s = g.grWater(Solid(col, rough, metal, s0.get('height'), s0.get('grad'), dir, aniso), Lv(c.get('h'), id, ca, cb, cc, ce), p, px, damp).toVar();
    If(uLvA.z.greaterThan(0.0).and(uLvA.z.greaterThan(cc)), () => { gk.assign(0.0); });
    return TrLook(s.get('color'), s.get('rough'), s.get('metal'), s.get('dir'), s.get('aniso'), gn, gk);
  };
  const lvColour = Fn(([p, px, crevice, n]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n))
    .setLayout({ name: 'lvColour', type: 'TrLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n]: N[]) => colourOf(c, p, crevice, n))
    .setLayout({ name: 'lvColourOf', type: 'TrLook', inputs: [{ name: 'c', type: 'TrLv' }, V3('p'), F('crevice'), V3('n')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf, lvFlash: g.lvFlash };
}
