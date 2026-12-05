// Feathers seen close, in TSL: the same functions as PLUMAGE_HEIGHT and PLUMAGE_COLOUR in ../glsl/plumage.ts, checked
// against them by the parity harness (packages/core/test/parity/plumage.parity.ts). V1's defines (PL_DOWN, PL_VANE and,
// on a vane, PL_BARRED) are the `kind` and `barred` arguments here: only the chosen kind's code is built. Worked out in
// the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// Where the looks come from (each kind's make and sources in full in ../glsl/plumage.ts):
//  - Down: plumulaceous feathers with no vane, their soft barbs springing from a short calamus in a loose tuft (Lucas
//    & Stettenheim, "Avian Anatomy: Integument", USDA Handbook 362, 1972, ch. 6); the fuzz lit at grazing angles by
//    three's sheen lobe (Estevez & Kulla, "Production Friendly Microfacet Sheen BRDF", 2017).
//  - Vane feathers: a rachis, barbs leaving it at an acute angle, splits where the hooked barbules have let go (Lucas
//    & Stettenheim 1972; Prum & Williamson, "Theory of the growth and evolution of feather shape", J. Exp. Zool.
//    2001); a pheasant's chevron bars (Prum & Williamson, "Reaction-diffusion models of within-feather pigmentation
//    patterning", Proc. R. Soc. B 2002) and the barbules' structural sheen (Prum, "Anatomy, physics and evolution of
//    structural colours", in Hill & McGraw, "Bird Coloration" vol. 1, 2006, ch. 7). The barbs' fine ridges draw the
//    highlight across the vane (three's anisotropy, turned per pixel).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, sin, cos, sqrt, dot, sign } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps } from './depth';
import { Lv, Solid, lsq, lvPlane, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { PlumageKind } from '../plumage/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. `barred`
 * is V1's PL_BARRED (a vane with bars: a pheasant's). */
export function plumageFns(kind: PlumageKind, barred: boolean, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const bars = kind === 'vane' && barred;

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'down') {
      // (tufts on jittered cells, each wider than its cell so they overlap; the highest at a point is seen; in each the
      // barbs radiate from the middle, wandering)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.4), 1.0)), vnoise3(vec3(q.mul(0.4), 4.0))).mul(0.4)).toVar();
      const b = floor(wq).toVar();
      const H = float(0.0).toVar(), barbs = float(0.5).toVar(), rr = float(1.0).toVar(), tid = float(0.0).toVar();
      const bk = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(12.0))).toVar();
      const bd = vec2(0.0).toVar();
      // (first the tuft on top, from its size alone; then its barbs, once)
      for (let j = 0; j < 9; j++) {
        const g = vec2((j % 3) - 1.0, Math.floor(j / 3) - 1.0);
        const hh = hash31(vec3(b.add(g), 2.0)).toVar();
        const d = wq.sub(b.add(g).add(0.5).add(vec2(hh, fract(hh.mul(37.1))).sub(0.5).mul(0.8))).toVar();
        const R = float(1.1).add(fract(hh.mul(13.3)).mul(0.6).mul(vr.add(0.5)));
        const r = length(d).div(R).toVar();
        const fl = pow(sat(float(1.0).sub(r)), 0.5).mul(fract(hh.mul(5.7)).mul(0.4).add(0.6)).toVar();
        If(r.lessThan(1.0).and(fl.greaterThan(H)), () => { H.assign(fl); rr.assign(r); tid.assign(hh); bd.assign(d); });
      }
      If(H.greaterThan(0.0), () => {
        // (fine barbs as streaks of noise drawn out along the radius, wandering, rather than an even fan)
        // (read round a circle in the direction from the tuft's middle, not by angle, so there is no seam where the
        // angle wraps)
        const dn = bd.div(max(length(bd), 1e-4)).toVar();
        const wob = vnoise3(vec3(dn.mul(1.5), rr.mul(4.0).add(tid.mul(30.0)))).toVar();
        const br = vnoise3(vec3(dn.mul(tid.mul(2.0).add(5.0)).add(wob.mul(0.4)), rr.mul(2.5).add(tid.mul(30.0)))).mul(0.7)
          .add(vnoise3(vec3(dn.mul(13.0).add(wob.mul(0.6)), rr.mul(6.0).add(tid.mul(50.0)))).mul(0.3));
        barbs.assign(mix(0.5, mix(0.5, br, smoothstep(0.0, 0.3, rr)), bk));
        H.mulAssign(barbs.mul(0.15).add(0.85));
      });
      const loft = uLvB.x;
      return Lv(vec2(float(0.5).add(lump.mul(0.1)).add(loft.mul(0.5).mul(H.sub(0.45))), float(0.5).add(barbs.sub(0.5).mul(0.18).mul(float(1.0).sub(rr.mul(0.5))))),
        tid, H, barbs, rr, vec3(0.0));
    }
    // vane: (a feather a lane, its rachis gently curved; barbs leaving it toward the tip and curving; splits where
    // the barbs part; the vane's edge ragged against the next feather's)
    const lane = floor(q.x).toVar(), hl = hash31(vec3(lane, 1.0, 7.0)).toVar();
    const xr = lane.add(0.5).add(hl.sub(0.5).mul(0.1)).add(sin(q.y.mul(0.6).add(hl.mul(6.0))).mul(0.06));
    const ux = q.x.sub(xr).toVar(), ax = abs(ux).toVar(), side = sign(ux).toVar();
    const rw = float(0.028).mul(sin(q.y.mul(0.2).add(hl.mul(4.0))).mul(0.3).add(1.0)).toVar();
    const rach = sqrt(sat(float(1.0).sub(lsq(ux.div(rw)))));
    const nb = 45.0;
    const sb = q.y.sub(ax).sub(ax.mul(ax).mul(0.5)).mul(nb).add(side.mul(0.37)).add(vnoise3(vec3(ax.mul(3.0), q.y.mul(0.15), lane.add(side))).mul(2.0)).toVar();
    // (splits: in stretches the barbs part from some way out to the edge)
    const per = hl.mul(6.0).add(11.0).toVar();
    const sid = floor(sb.div(per));
    const hs = hash31(vec3(sid, lane, side.add(3.0))).toVar();
    const split = step(hs, uLvB.x).mul(step(fract(hs.mul(7.0)).mul(0.3).add(0.08), ax));
    const gap = split.mul(float(1.0).sub(smoothstep(0.0, fract(hs.mul(3.0)).mul(0.2).add(0.12), abs(fract(sb.div(per)).sub(0.5)).mul(2.0)))).toVar();
    const bk = float(1.0).sub(smoothstep(0.2, 0.45, qpx.mul(nb * 1.6))).toVar();
    const barb = mix(0.5, cos(sb.mul(6.2832)).mul(0.5).add(0.5), bk).toVar();
    const edge = float(0.52).sub(vnoise3(vec3(q.y.mul(3.0), lane, 2.0)).mul(0.04)).sub(gap.mul(0.05)).toVar();
    if (bars) {
      // (a barred vane seen closer: each barb its own fibre, a little higher or lower than the next and its tip ending
      // at its own length, so the vane's edge is a fringe of barb ends rather than a line; here and there two barbs
      // part, a fine dark slit; toward the base of the feather (in stretches along the lane) the barbs near the rachis
      // are plumulaceous, loose and downy, without the hooked barbules that zip a vane shut (Lucas & Stettenheim 1972,
      // ch. 6))
      const bi = floor(sb), hb = hash31(vec3(bi, lane, side.add(9.0))).toVar();
      edge.addAssign(fract(hb.mul(7.3)).sub(0.5).mul(0.06));
      const part = step(fract(hb.mul(13.1)), uLvB.x.mul(0.12)).mul(step(fract(hb.mul(5.9)).mul(0.25).add(0.2), ax))
        .mul(float(1.0).sub(smoothstep(0.0, 0.12, abs(fract(sb).sub(0.5)).mul(2.0).sub(0.82)))).mul(bk);
      const dn = smoothstep(0.55, 0.8, vnoise3(vec3(q.y.mul(0.15), lane, 5.0))).mul(float(1.0).sub(smoothstep(0.08, 0.26, ax)));
      barb.assign(mix(barb, mix(0.5, vnoise3(vec3(q.mul(vec2(30.0, 60.0)), lane)), bk), dn));
      barb.assign(mix(barb, barb.mul(fract(hb.mul(3.7)).mul(0.4).add(0.8)), bk));
      gap.assign(max(gap, part.mul(0.6)));
    }
    const vane = smoothstep(edge, edge.sub(0.03), ax).mul(float(1.0).sub(gap)).toVar();
    const cb = rach.mul(step(ax, rw)).toVar();
    return Lv(vec2(mix(0.15, float(0.5).add(lump.mul(0.12)).add(float(1.0).sub(ax.mul(2.0)).mul(0.12)).add(cb.mul(0.25)), max(vane, cb)),
      float(0.5).add(barb.sub(0.5).mul(0.3).mul(vane))),
    hl, vane, cb, barb, vec3(ux, gap, sb.div(nb)));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar();
    const dir = vec3(1.0, 0.0, 0.0).toVar(), aniso = float(0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3)).toVar();
    if (kind === 'down') {
      // (white or grey down, each tuft its own shade, greyer toward its middle; shadow between tufts)
      col.assign(uLvK0.mul(h.mul(0.25).mul(vr).add(0.85)).mul(mot.mul(0.12).add(0.92)));
      col.assign(mix(mix(uLvK1, col, 0.4), col, smoothstep(0.0, uLvB.y.mul(0.4).add(0.3), cc)));
      col.assign(mix(col, uLvK2, smoothstep(0.7, 1.0, cc).mul(0.3)));
      col.mulAssign(cb.mul(0.15).add(0.9));
      col.assign(mix(uLvK3, col, smoothstep(0.0, 0.35, ca)));
    } else {
      // (the vane shading from the body colour to the second along the feather (and a little across it); pheasant
      // bars in chevrons following the barbs; the rachis pale; splits and the gaps between feathers dark; barbs'
      // ridges lighter; a sheen toward grazing)
      const along = ce.z;
      const sh = step(0.01, uLvB.z).mul(smoothstep(float(0.85).sub(uLvB.z.mul(0.35)), float(0.95).sub(uLvB.z.mul(0.35)),
        vnoise3(vec3(along.mul(0.18), cid.mul(13.0), 1.0)).add(abs(ce.x).mul(0.3)).add(mot.sub(0.5).mul(0.1))));
      const base = mix(uLvK0, uLvK1, sh).mul(h.mul(0.2).mul(vr).add(0.88)).mul(mot.mul(0.12).add(0.92)).toVar();
      if (bars) {
        // (the bars as the feather grew them (Prum & Williamson 2002), but read barb by barb: each barb's piece of a
        // bar starts and ends a little apart from its neighbours' (its own phase), and the bar's edge leans across the
        // barbs, so it is serrated at the barbs rather than ruled; soft-edged, its darkness uneven along it and paler
        // toward the vane's edge; the downy base pale and grey. The dark melanin parts carry a thin-film sheen whose
        // hue turns with the view, copper to violet to green (Prum 2006, ch. 7; the hue as a cosine palette of the
        // path difference, as fwFilm and the iridescence chunk do))
        const hb = hash31(vec3(floor(along.mul(45.0)), floor(cid.mul(1e3)), sign(ce.x).add(9.0)));
        const ax = abs(ce.x).toVar();
        const ph = along.mul(6.5).add(cid.mul(6.0)).add(ax.mul(2.0)).add(vnoise3(p.mul(3.0)).mul(0.5)).add(hb.sub(0.5).mul(0.35));
        const bar = uLvB.y.mul(smoothstep(0.58, 0.72, sin(ph).mul(0.5).add(0.5))).mul(vnoise3(vec3(along.mul(9.0), ax.mul(6.0), cid.mul(7.0))).mul(0.35).add(0.75))
          .mul(float(1.0).sub(smoothstep(0.3, 0.5, ax).mul(0.25))).toVar();
        base.assign(mix(base, uLvK3.mul(mot.mul(0.8).add(1.2)), min(bar.mul(1.3), 1.0)));
        base.mulAssign(cc.mul(0.3).add(0.82));
        const qq = lvTurn(lvPlane(p)).mul(k).toVar();
        const dn = smoothstep(0.55, 0.8, vnoise3(vec3(qq.y.mul(0.15), floor(qq.x), 5.0))).mul(float(1.0).sub(smoothstep(0.08, 0.26, ax))).toVar();
        base.assign(mix(base, mix(uLvK2, vec3(0.6, 0.58, 0.55), 0.5).mul(mot.mul(0.3).add(0.8)), dn.mul(0.8)));
        bar.mulAssign(float(1.0).sub(dn));
        const cv = abs(dot(n, v)).toVar();
        const film = vec3(0.5).add(cos(vec3(0.0, 0.33, 0.67).add(cv.mul(0.7).add(0.15).add(mot.mul(0.25))).mul(6.2832)).mul(0.5));
        const gl = uLvB.w.mul(pow(float(1.0).sub(cv), 1.5).mul(0.65).add(0.35));
        base.addAssign(film.mul(uLvK0).mul(0.5).mul(gl).mul(bar.mul(0.8).add(0.2)));
        base.assign(mix(base, uLvK2, uLvB.w.mul(0.3).mul(pow(float(1.0).sub(cv), 3.0))));
        col.assign(mix(uLvK3, base, ca));
        // (the rachis horn-coloured, not white: a little of the vane's colour through it, darker at its sides)
        col.assign(mix(col, mix(uLvK2.mul(0.8), base, 0.45).mul(mot.mul(0.2).add(0.8)), cb.mul(cb)));
      } else {
        const bar = uLvB.y.mul(smoothstep(0.55, 0.62, sin(along.mul(3.6).add(cid.mul(6.0)).add(vnoise3(p.mul(3.0)).mul(0.6))).mul(0.5).add(0.5)));
        base.assign(mix(base, uLvK3.mul(1.6), bar));
        base.mulAssign(cc.mul(0.3).add(0.82));
        const gl = uLvB.w.mul(pow(float(1.0).sub(abs(dot(n, v))), 2.0));
        base.assign(mix(base, uLvK2, gl));
        col.assign(mix(uLvK3, base, ca));
        col.assign(mix(col, uLvK2.mul(mot.mul(0.2).add(0.85)), cb));
      }
      dir.assign(vec3(uLvD.x, uLvD.y, 0.0));
      aniso.assign(ca.mul(0.5));
    }
    return Solid(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(uLvC.x, 0.04, 1.0), 0.0, 0.0, vec3(0.0), dir, aniso);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n, v]: N[]) => colourOf(c, p, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
