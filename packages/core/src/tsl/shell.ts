// Hard parts, in TSL: the same functions as SHELL_HEIGHT and SHELL_COLOUR in ../glsl/shell.ts, checked against them by
// the parity harness (packages/core/test/parity/shell.parity.ts). V1's define (LV_TORTOISE … LV_QUILL) is the `kind`
// argument here: only the chosen kind's code is built. Worked out in the object's own coordinates, or for antler in the
// mesh's UVs (p = (u, v, 0), u along the beam).
//
// Where the looks come from (each kind's make and sources in full in ../glsl/shell.ts):
//  - Tortoiseshell: keratin in thin layers, melanin blotches at different depths seen through the clear body; scutes
//    meeting in seams, growth lines round each one's centre (Alibardi, "Morphological and cellular aspects of tail and
//    limb regeneration", 2010).
//  - Dense, bone-like material: fine lamellae laid one way, vascular pores drawn out along them (Currey, "Bones",
//    2002), yellowed, the old polish crazed. Nothing in it is taken from elephant ivory's own marks.
//  - Antler: the velvet's blood vessels left as gutters along the beam, pearls toward the base, tines rubbed pale
//    (Chapman, "Antlers: bones of contention", Mammal Review 1975).
//  - Snail shell: a logarithmic helicospiral with its suture, growth lines and spiral bands (Raup, "Geometric analysis
//    of shell coiling", J. Paleontology 1966; Meinhardt, "The Algorithmic Beauty of Sea Shells", 2009).
//  - Crab carapace: granules of two sizes, tubercles in clusters, grooves over the regions (as Cancer pagurus).
//  - Porcupine quills: banded tapering keratin spines lying over each other, the highlight drawn out along each
//    (Kajiya & Kay, "Rendering fur with three dimensional textures", SIGGRAPH 1989).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, sin, sqrt, atan, log, normalize, refract, select } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpCellWarped } from './depth';
import { Lv, solidInit, lvPlane, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { ShellKind } from '../shell/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

// A mottle of four octaves of value noise, each faded to its mean once finer than the pixel (tortoiseshell's
// blotches; read twice, near the face and deeper along the refracted view).
const lvMottle = Fn(([a, apx]: N[]) => {
  const s = float(0.0).toVar();
  let w = 0.5, f = 1.0;
  for (let i = 0; i < 4; i++) {
    s.addAssign(mix(0.5, vnoise3(a.mul(f).add(i * 5.3)), float(1.0).sub(smoothstep(0.25, 0.6, apx.mul(f)))).mul(w));
    f *= 2.2; w *= 0.5;
  }
  return s.div(0.94);
}).setLayout({ name: 'lvMottle', type: 'float', inputs: [V3('a'), F('apx')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. */
export function shellFns(kind: ShellKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2 } = u;
  const { lvTurn } = livingFns(uLvD);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    if (kind === 'tortoise') {
      // (scutes: large warped cells, each faintly domed; seams where they meet; growth lines round each one's middle)
      const S = dpCellWarped(p, k).toVar();
      const seam = float(1.0).sub(smoothstep(0.0, px.mul(k).add(0.05), S.y.sub(S.x))).mul(uLvB.y).toVar();
      const g = S.x.mul(22.0).add(vnoise3(p.mul(3.0)).mul(1.5));
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(22.0))).toVar();
      const growth = sin(g.mul(6.2832)).mul(0.5).add(0.5).mul(keep).toVar();
      return Lv(vec2(float(0.5).add(sat(float(1.0).sub(S.x)).mul(0.15)).sub(seam.mul(0.5)).add(vnoise3(p.mul(2.0)).sub(0.5).mul(0.05)),
        float(0.5).add(uLvB.z.mul(0.15).mul(growth.sub(0.5))).add(vnoise3(p.mul(40.0)).sub(0.5).mul(0.05).mul(keep))),
      S.z, seam, growth, 0.0, vec3(0.0));
    }
    if (kind === 'dense') {
      // (lamellae along the direction, wavering; pores drawn out along them; crazing: warped cells' borders, hairline)
      const q = lvTurn(lvPlane(p)).toVar();
      const lam = vnoise3(vec3(q.x.mul(k).mul(0.4), q.y.mul(k).mul(6.0), p.z.mul(2.0))).add(vnoise3(p.mul(3.0)).mul(0.4)).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(6.0)));
      const po = dpCell4(vec3(q.x.mul(k).mul(4.0), q.y.mul(k).mul(18.0), p.z.mul(k).mul(6.0))).toVar();
      const pore = float(1.0).sub(smoothstep(0.1, 0.22, po.x)).mul(step(0.55, po.z)).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(18.0)))).mul(uLvB.y).toVar();
      const cr = dpCellWarped(p, k.mul(2.5)).toVar();
      const craze = float(1.0).sub(smoothstep(0.0, px.mul(k).mul(2.5).add(0.025), cr.y.sub(cr.x))).mul(step(fract(cr.z.mul(3.1).add(cr.w.mul(7.3))), 0.85)).mul(uLvB.z).toVar();
      return Lv(vec2(float(0.5).add(dpLumps(p.mul(0.7), px).sub(0.5).mul(0.25)),
        float(0.5).add(uLvB.x.mul(0.08).mul(lam.sub(0.7)).mul(keep)).sub(pore.mul(0.4)).sub(craze.mul(0.35))),
      0.0, lam, pore, craze, vec3(0.0));
    }
    if (kind === 'antler') {
      // (in the UVs, u along the beam: gutters as ridged noise stretched along it; pearls as cells squeezed along it,
      // thicker in patches; rubbed smooth where the wear noise is high)
      const q = lvTurn(p.xy).mul(k).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(5.0))).toVar();
      const n1 = vnoise3(vec3(q.x.mul(0.15), q.y.mul(2.5), 1.0)), n2 = vnoise3(vec3(q.x.mul(0.3), q.y.mul(5.0), 5.0));
      const gutter = max(float(1.0).sub(smoothstep(0.0, 0.22, abs(n1.mul(2.0).sub(1.0)))), float(1.0).sub(smoothstep(0.0, 0.2, abs(n2.mul(2.0).sub(1.0)))).mul(0.6).mul(keep));
      const pe = dpCell4(vec3(q.x.mul(0.9), q.y.mul(2.4), 3.0)).toVar();
      const pat = smoothstep(0.3, 0.6, vnoise3(vec3(q.mul(0.1), 9.0)));
      const pearl = pow(sat(float(1.0).sub(pe.x.div(0.48))), 1.1).mul(pat).mul(step(0.2, pe.z)).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(2.4))));
      const worn = smoothstep(0.6, 0.8, vnoise3(vec3(q.mul(0.04), 2.0)).add(vnoise3(vec3(q.mul(0.3), 4.0)).mul(0.15))).mul(uLvB.z).toVar();
      const grit = mix(0.5, vnoise3(vec3(q.mul(6.0), 7.0)), keep).toVar();
      const ca = gutter.mul(float(1.0).sub(worn)).toVar(), cb = pearl.mul(float(1.0).sub(worn)).toVar();
      return Lv(vec2(float(0.5).add(vnoise3(vec3(q.mul(0.15), 7.0)).sub(0.5).mul(0.2)).add(uLvB.y.mul(0.55).mul(cb)).sub(worn.mul(0.12)),
        float(0.6).sub(uLvB.x.mul(0.55).mul(ca)).add(grit.sub(0.5).mul(0.15).mul(float(1.0).sub(worn)))),
      0.0, ca, cb, worn, vec3(grit, 0.0, 0.0));
    }
    if (kind === 'spiral') {
      // (a logarithmic helicospiral, as Raup 1966 models coiling, with the constants of the studio's shell specimen
      // (shapes/index.ts): about y, the apex at (0, 0.62, 0), each turn the shell scaled by W = e^(2 pi b) = 2.1 about
      // the apex. A shell made so is the same after a turn T and a scaling by e^(bT), so w = log(d) / (2 pi b) - T /
      // (2 pi), d the distance to the apex and T the angle round y, is constant along every line that coils with it:
      // its whole numbers are the suture (offset 0.688, where the specimen's whorls meet), and its fraction runs across
      // each whorl from one suture to the next, so bands laid at fixed fractions follow the coil. Growth lines run
      // across the whorl at fixed T, unevenly spaced, the same number on every turn; a few deeper growth checks. On
      // another shape the same field draws a spiral round y.)
      const ap = p.sub(vec3(0.0, 0.62, 0.0));
      const dd = max(length(ap), 1e-3).toVar();
      const th = atan(p.z, p.x).div(6.2832).add(0.5).toVar();
      const w = log(dd).div(6.2832 * 0.1181).sub(th).add(0.5 + 0.688 + 8.0).toVar();
      const fw = fract(w).toVar(), phi = dd.div(1.2);
      // (one whorl's width on the skin, for fading what is finer than the pixel)
      const ww = max(dd.mul(0.5), 1e-3).toVar(), keepW = float(1.0).sub(smoothstep(0.15, 0.5, px.div(ww))).toVar();
      const sut = float(1.0).sub(smoothstep(0.0, px.mul(2.0).div(ww).add(0.05), min(fw, float(1.0).sub(fw)))).mul(uLvB.z).mul(keepW).toVar();
      // (the same number of growth lines on every turn, so they stay across the whorl and never run along it)
      const gn = 70.0;
      const gl = th.add(floor(w).mul(0.37)).mul(gn).add(vnoise3(p.mul(4.0)).mul(2.0)).add(vnoise3(p.mul(15.0)).mul(0.6)).toVar();
      const keep = float(1.0).sub(smoothstep(0.15, 0.4, max(px, 0.02).mul(gn).div(max(length(p.xz).mul(6.2832), 0.05))));
      const growth = sin(gl.mul(6.2832)).mul(0.5).add(0.5).mul(keep);
      const check = step(0.93, hash31(vec3(floor(gl.div(9.0)), floor(w), 1.0))).mul(float(1.0).sub(smoothstep(0.0, 0.6, abs(fract(gl.div(9.0)).sub(0.5)).mul(9.0)))).mul(keepW).toVar();
      return Lv(vec2(float(0.45).add(sqrt(sat(sin(fw.mul(3.1416)))).mul(0.3).mul(keepW)).add(float(1.0).sub(keepW).mul(0.15)).sub(sut.mul(0.45)),
        float(0.5).add(uLvB.y.mul(0.25).mul(growth.sub(0.5))).sub(check.mul(0.3))),
      0.0, fw, w, check, vec3(th, phi, sut));
    }
    if (kind === 'crab') {
      // (granules at two sizes, the larger only in clusters; grooves: level lines of a slow noise; pits between)
      const G = dpCell4(p.mul(k).mul(2.2)).toVar(), T = dpCellWarped(p, k).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(2.2)));
      const gran = pow(sat(float(1.0).sub(G.x.div(0.5))), 1.2).mul(keep).toVar();
      const clus = smoothstep(0.45, 0.7, vnoise3(p.mul(k).mul(0.25).add(4.0)));
      const tub = pow(sat(float(1.0).sub(T.x.div(fract(T.z.mul(5.1)).mul(0.1).add(0.32)))), 1.2).mul(clus).mul(step(0.3, T.z)).toVar();
      const gv = vnoise3(p.mul(1.2).add(2.0)).mul(3.0);
      const groove = float(1.0).sub(smoothstep(0.0, px.mul(3.0).add(0.06), abs(fract(gv).sub(0.5)))).mul(smoothstep(0.3, 0.6, vnoise3(p.mul(0.9).add(7.0)))).mul(uLvB.y).toVar();
      return Lv(vec2(float(0.5).add(vnoise3(p.mul(1.5)).sub(0.5).mul(0.12)).add(tub.mul(0.6).mul(uLvB.x)).sub(groove.mul(0.4)), float(0.3).add(uLvB.x.mul(0.75).mul(gran))),
        G.z, gran, tub, groove, vec3(0.0));
    }
    // quill: (lanes across the direction, one quill a lane, its root and tip at random along it; quills from the lanes
    // either side lie partly over it, the one whose hash is highest on top; each a cylinder tapering to its point)
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const best = float(-1.0).toVar(), s = float(0.0).toVar(), t = float(0.0).toVar(), id = float(0.0).toVar();
    for (let j = 0; j < 9; j++) {
      const lane = floor(q.y).add(Math.floor(j / 3) - 1).toVar();
      const L = hash31(vec3(lane, 1.0, 3.0)).mul(10.0).add(26.0).toVar();
      const off = hash31(vec3(lane, 2.0, 3.0)).mul(L).toVar();
      const seg = floor(q.x.sub(off).div(L)).sub(j % 3).add(1.0).toVar();
      const h = vec3(hash31(vec3(lane, seg, 1.0)), hash31(vec3(lane, seg, 2.0)), hash31(vec3(lane, seg, 3.0))).toVar();
      const len = L.mul(h.x.mul(0.25).add(1.05)).toVar();
      const x0 = off.add(seg.mul(L)).add(h.y.sub(0.5).mul(0.6));
      const uu = q.x.sub(x0).div(len).toVar();
      If(uu.greaterThanEqual(0.0).and(uu.lessThanEqual(1.0)), () => {
        const yc = lane.add(0.5).add(h.z.sub(0.5).mul(0.35).mul(vr)).add(sin(uu.mul(3.0).add(h.x.mul(6.0))).mul(0.25).mul(vr))
          .add(uu.sub(0.5).mul(len).mul(0.06).mul(h.y.sub(0.5)).mul(vr));
        const taper = select(uu.lessThan(0.7), float(1.0), pow(max(float(1.0).sub(uu).div(0.3), 0.0), 0.8));
        const r = h.y.mul(0.3).add(0.7).mul(0.62).mul(taper).mul(smoothstep(0.0, 0.02, uu));
        const tt = q.y.sub(yc).div(max(r, 1e-3)).toVar();
        If(abs(tt).lessThan(1.0).and(h.z.greaterThan(best)), () => { best.assign(h.z); s.assign(uu); t.assign(tt); id.assign(h.x); });
      });
    }
    const on = step(0.0, best).toVar();
    return Lv(vec2(mix(0.1, best.mul(0.25).add(0.3).add(sqrt(float(1.0).sub(t.mul(t))).mul(0.4)), on),
      mix(0.4, float(0.5).add(vnoise3(vec3(q.mul(vec2(0.3, 3.0)), id)).sub(0.5).mul(0.08)), on)),
    id, on, s, t, vec3(0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const s = solidInit(uLvK0, uLvC.x).toVar();
    if (kind === 'tortoise') {
      // (the mottle near the face, sharp; a second set deeper along the refracted view, softer; streaks drawn out a
      // little along the scute's growth; the amber clear between)
      const at = p.add(refract(v.negate(), n, 0.66).mul(0.08));
      const st = vec3(1.0, 1.6, 1.0);
      const near = lvMottle(p.mul(st).mul(2.2).add(3.0), px.mul(2.2));
      const deep = lvMottle(at.mul(st).mul(1.6).add(11.0), px.mul(1.6));
      const m1 = smoothstep(0.5, 0.64, near).mul(uLvB.x), m2 = smoothstep(0.46, 0.66, deep).mul(uLvB.x);
      const col = uLvK0.mul(vnoise3(p.mul(5.0)).mul(0.2).add(0.9)).toVar();
      col.assign(mix(col, uLvK2, m2.mul(0.75)));
      col.assign(mix(col, uLvK1, m1.mul(0.9)));
      col.mulAssign(float(1.0).sub(ca.mul(0.35)));
      s.get('color').assign(col.mul(cb.mul(0.08).add(0.92)));
      s.get('rough').assign(uLvC.x.add(ca.mul(0.25)));
    } else if (kind === 'dense') {
      // (cream, the lamellae a shade apart; yellowed into the crazing and the low places; pores a little darker)
      const col = uLvK0.mul(uLvB.x.mul(0.14).mul(ca.sub(0.7)).add(0.95)).toVar();
      const yel = uLvB.w.mul(sat(float(1.0).sub(crevice).mul(0.4).add(smoothstep(0.4, 0.8, vnoise3(p.mul(1.3).add(2.0))).mul(0.6))));
      col.assign(mix(col, uLvK1, yel.mul(0.55)));
      col.assign(mix(col, uLvK2, max(cc, cb.mul(0.5)).mul(0.6)));
      s.get('color').assign(col);
      s.get('rough').assign(uLvC.x.add(cc.mul(0.25)));
    } else if (kind === 'antler') {
      // (brown in the gutters, paler on the ridges and pearls, the worn places pale and polished)
      const col = mix(uLvK0.mul(vnoise3(vec3(p.xy.mul(3.0), 2.0)).mul(0.35).add(0.8)).mul(ce.x.mul(0.3).add(0.85)), uLvK1, ca.mul(0.8)).toVar();
      col.assign(mix(col, uLvK2.mul(0.85), cb.mul(0.45)));
      col.assign(mix(col, uLvK2.mul(vnoise3(vec3(p.xy.mul(6.0), 1.0)).mul(0.15).add(0.9)), cc.mul(0.7)));
      s.get('color').assign(col.mul(crevice.mul(0.3).add(0.8)));
      s.get('rough').assign(mix(uLvC.x, 0.3, cc));
    } else if (kind === 'spiral') {
      // (the ground colour; dark bands at fixed places across the whorl, some fused, each its own width; flecks; the
      // growth checks pale; the apex worn pale and chalky)
      const fw = ca, wid = vr.mul(0.012).add(0.02).toVar();
      const keepW = float(1.0).sub(smoothstep(0.15, 0.5, px.div(max(ce.y.mul(0.6), 1e-3))));
      // (five bands, as Cepaea's, from under the suture to the base of the body whorl, where w runs on past the line
      // the next whorl would cover)
      const bandAt = (x: number, wm: number): N => { const ws = wid.mul(wm); return smoothstep(ws.add(0.015), ws, abs(fw.sub(x))); };
      const b1 = bandAt(0.28, 1.0), b2 = bandAt(0.46, 1.0), b3 = bandAt(0.66, 1.8), b4 = bandAt(0.84, 1.4), b5 = bandAt(0.1, 1.0);
      const band = mix(0.35, max(max(max(b1, b2), max(b3, b4)), b5), keepW).mul(uLvB.x).toVar();
      const fl = smoothstep(0.62, 0.78, vnoise3(vec3(ce.x.mul(220.0), fw.mul(18.0), floor(cb)))).mul(uLvB.w);
      const col = uLvK0.mul(vnoise3(p.mul(3.0)).mul(0.15).add(0.9)).toVar();
      col.assign(mix(col, uLvK1, max(band, fl.mul(0.7))));
      col.assign(mix(col, uLvK2, cc.mul(0.6)));
      // (the suture a shade darker, where the next whorl laps over this one)
      col.mulAssign(float(1.0).sub(ce.z.mul(0.45)));
      const apex = smoothstep(0.08, 0.02, ce.y).toVar();
      col.assign(mix(col, uLvK2, apex.mul(0.7)));
      s.get('color').assign(col.mul(crevice.mul(0.2).add(0.85)));
      s.get('rough').assign(uLvC.x.add(apex.mul(0.4)).add(ce.z.mul(0.15)));
    } else if (kind === 'crab') {
      // (the shell's colour, darker in the hollows between granules; the granules' and tubercles' tips pale; dark spots)
      const col = uLvK0.mul(vnoise3(p.mul(2.5)).mul(0.2).add(0.9)).toVar();
      col.assign(mix(col, uLvK2, float(1.0).sub(smoothstep(0.0, 0.4, ca)).mul(float(1.0).sub(cb)).mul(0.5)));
      col.assign(mix(col, uLvK1, uLvB.z.mul(smoothstep(0.55, 0.95, max(ca, cb)))));
      col.assign(mix(col, uLvK2.mul(0.6), cc.mul(0.6)));
      s.get('color').assign(col.mul(crevice.mul(0.25).add(0.85)));
      s.get('rough').assign(uLvC.x.sub(cb.mul(0.15)));
    } else {
      // quill: (bands along each quill: a pale root, a dark middle band, a pale band, a dark tip; each quill a shade
      // apart; the shadow between them dark)
      const sh = cb.add(cid.sub(0.5).mul(0.06)).toVar();
      const dark = smoothstep(0.42, 0.46, sh).mul(float(1.0).sub(smoothstep(0.6, 0.64, sh))).add(smoothstep(0.76, 0.8, sh));
      const col = mix(uLvK0, uLvK1, dark.mul(uLvB.x)).mul(cid.mul(0.2).add(0.9));
      s.get('color').assign(mix(uLvK2, col.mul(sqrt(max(0.0, float(1.0).sub(cc.mul(cc)))).mul(0.3).add(0.8)), ca));
      s.get('rough').assign(mix(0.8, uLvC.x, ca));
      s.get('dir').assign(normalize(vec3(uLvD.xy, 0.0)));
      s.get('aniso').assign(ca.mul(0.7));
    }
    return s;
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  // (handed the shapes the height used; px is not among the harness's arguments, so the kinds whose colour reads it
  // (tortoise's mottle, the snail's bands) are given it with the shapes, see shell/index.ts)
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
