// What insects and spiders build and wear, in TSL: the same functions as INSECT_HEIGHT and INSECT_COLOUR in
// ../glsl/insect.ts, checked against them by the parity harness (packages/core/test/parity/insect.parity.ts). V1's
// define (IK_NEST … IK_MOTH) is the `kind` argument here: only the chosen kind's code is built. The nest and the
// cocoon are worked out in the object's own coordinates, the web and the two wings in the mesh's UVs (p = (u, v, 0)).
//
// Where the looks come from (each kind's make and sources in full in ../glsl/insect.ts):
//  - Hornet's paper nest: scalloped shells of chewed wood pulp laid in arcs, each load the colour of its wood (Wenzel,
//    "Evolution of nest architecture", in Ross & Matthews, "The Social Biology of Wasps", 1991).
//  - Orb web: radii at uneven angles, a capture spiral laid sector by sector, glue droplets along it at an even spacing
//    (the Rayleigh-Plateau instability), frame threads (Foelix, "Biology of Spiders", 3rd ed., OUP 2011).
//  - Dragonfly's wing: long veins alternately raised and sunk (the pleats), cross-veins in the leading field, polygonal
//    cells behind, the pterostigma; a thin membrane whose colour is a thin film's (Born & Wolf, ch. 7).
//  - Silk cocoon: the bave laid in figure-of-eight loops, drawn as the contours of a warped noise in four layers.
//  - Moth's wing: veins fanning from the base, scales in rows like tiles, cross-lines, a discal spot, the fringe;
//    patches rubbed bare showing the membrane (Nijhout, "The Development and Evolution of Butterfly Wing Patterns",
//    Smithsonian 1991).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, Loop, If, int, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, exp, abs, atan, sin, cos, sqrt, dot, mod, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps } from './depth';
import { Lv, lsq, lvPlane, lvRot, lvCell2, ckCell, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { InsectKind } from '../insect/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** What an insect kind's colour gives: colour, roughness, and how opaque the body is (V1's lvAlpha). */
export const IkLook = struct({ color: 'vec3', rough: 'float', alpha: 'float' }, 'IkLook') as N;

// A line of half-width w at d = 0, f the filter width: dimmed to keep its average once thinner than a pixel.
const ikLine = Fn(([d, w, f]: N[]) => float(1.0).sub(smoothstep(w, w.add(f).add(1e-5), abs(d))).mul(min(1.0, w.div(max(f.mul(0.5), 1e-5)))))
  .setLayout({ name: 'ikLine', type: 'float', inputs: [F('d'), F('w'), F('f')] }) as N;
const ikFilm = (x: N): N => vec3(0.5).add(cos(vec3(x).add(vec3(0.0, 0.33, 0.67)).mul(6.2832)).mul(0.5));

// (the wing's outline as shapes/index.ts makes it, the dragonfly's on the long wing, the moth's on the broad one: its
// length, its leading edge and its width along it; from the UVs, the place along it (t, 0 at the base), across it
// (s, -1 at the leading edge to 1 at the trailing) and its half width there)
const wingOf = (dragonfly: boolean) => {
  const L = dragonfly ? 2.4 : 2.0;
  const lead = (t: N): N => sin(t.mul(3.1416)).mul(dragonfly ? 0.02 : 0.05);
  const wd = (t: N): N => (dragonfly
    ? pow(sin(min(1.0, pow(t, 0.55)).mul(3.1416)), 0.75).mul(0.44).add(float(1.0).sub(t).mul(0.05))
    : pow(sin(min(1.0, t.div(0.74)).mul(1.5708)), 0.8).mul(1.1).mul(pow(cos(max(0.0, t.sub(0.74).div(0.26)).mul(1.5708)), 0.55)).add(float(1.0).sub(t).mul(0.06)));
  const ikWing = Fn(([uv]: N[]) => {
    const t = clamp(uv.x.div(L), 0.0, 1.0).toVar(), w = max(wd(t).mul(0.5), 1e-3).toVar();
    return vec3(t, lead(t).sub(w).sub(uv.y).div(w), w);
  }).setLayout({ name: 'ikWing', type: 'vec3', inputs: [{ name: 'uv', type: 'vec2' }] }) as N;
  return { L, ikWing };
};

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvCut (p) → float (web, dragonfly) and lvColour
 * (p, px, crevice, n, v) → IkLook. */
export function insectFns(kind: InsectKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);
  const wing = kind === 'dragonfly' || kind === 'moth' ? wingOf(kind === 'dragonfly') : null;

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    if (kind === 'nest') {
      // (scalloped shells in rows that do not line up, each upper one's free edge over the one below; within each
      // shell, arcs of pulp following its free edge; e.x the place across the shell)
      const q = lvTurn(lvPlane(p)).mul(k).toVar();
      q.addAssign(vec2(vnoise3(vec3(q.mul(0.4), 1.0)), vnoise3(vec3(q.mul(0.4), 4.0))).mul(0.35).sub(0.175));
      const yy = q.y.negate().toVar(), best = float(1e9).toVar(), t = float(1.0).toVar(), ang = float(0.0).toVar(), id = float(0.0).toVar();
      for (let j = -1; j <= 1; j++) {
        const row = floor(yy).add(j).toVar();
        const sh = hash31(vec3(row, 3.0, 1.0)).mul(1.7).toVar();
        for (let i = 0; i < 3; i++) {
          const col = floor(q.x.sub(sh).div(1.7)).add(i - 1).toVar();
          const h = hash31(vec3(col, row, 7.0)).toVar();
          const ce = vec2(sh.add(col.add(0.5).mul(1.7)).add(fract(h.mul(13.1)).sub(0.5).mul(0.5)), row.add(fract(h.mul(7.7)).sub(0.5).mul(0.55)));
          const o = vec2(q.x.sub(ce.x), yy.sub(ce.y)).toVar();
          const R = float(1.0).add(fract(h.mul(3.3)).mul(0.45).mul(vr.add(0.5)));
          const d = length(o.mul(vec2(fract(h.mul(5.9)).mul(0.15).add(0.6), 1.0))).div(R).toVar();
          // (the shell's free edge ragged with the loads of pulp)
          d.addAssign(vnoise3(vec3(atan(o.x, o.y).mul(4.0), h.mul(20.0), 2.0)).sub(0.5).mul(0.04));
          const key = row.add(fract(h.mul(2.1)).mul(0.3)).toVar();
          If(d.lessThan(1.0).and(key.lessThan(best)), () => { best.assign(key); t.assign(d); ang.assign(atan(o.x, o.y)); id.assign(h); });
        }
      }
      const nb = fract(id.mul(5.3)).mul(5.0).add(7.0).toVar();
      const bt = t.mul(nb).add(vnoise3(vec3(ang.mul(3.0), t.mul(4.0), id.mul(9.0))).mul(0.35)).toVar();
      const arc = floor(bt);
      const ridge = float(1.0).sub(smoothstep(0.0, qpx.mul(nb).add(0.18), abs(fract(bt).sub(0.5)).sub(0.32))).toVar();
      const fib = mix(0.5, vnoise3(vec3(ang.mul(40.0), t.mul(90.0), id.mul(3.0))), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(40.0)))).toVar();
      // (torn places, where the cells inside show dark)
      const hole = uLvB.w.mul(smoothstep(0.7, 0.76, vnoise3(vec3(q.mul(0.45), 9.0)).add(uLvB.w.mul(0.25)).sub(0.05))).toVar();
      const edge = smoothstep(0.9, 1.0, t);
      return Lv(vec2(mix(float(0.3).add(uLvB.y.mul(0.45).mul(pow(t, 0.7)).mul(float(1.0).sub(edge.mul(0.35)))).add(dpLumps(p.mul(1.5), px.mul(1.5)).sub(0.5).mul(0.06)), 0.05, hole),
        float(0.5).add(ridge.mul(0.12)).add(uLvB.z.mul(0.35).mul(fib.sub(0.5)).mul(float(1.0).sub(hole)))),
      id, t, arc, hole, vec3(fib, ridge, ang));
    }
    if (kind === 'web') {
      // (on the swatch's UVs: the hub a little off the middle; radii at uneven angles, the capture spiral laid sector
      // by sector, each segment at its own phase; glue droplets along it; frame threads; e.x the cut)
      const uv = p.xy.sub(vec2(0.74, 1.0)).toVar();
      const fw = max(px, 1e-4).toVar();
      const r = length(uv).toVar(), a = atan(uv.y, uv.x).add(3.1416).toVar();
      const Nr = floor(uLvB.x.mul(16.0).add(20.0)).toVar();
      const sec = floor(a.div(6.2832).mul(Nr)).toVar();
      // (the nearest radius: each its own jittered angle, so sectors differ in width)
      const dr = float(9.0).toVar();
      for (let i = -1; i <= 1; i++) {
        const si = sec.add(i).toVar();
        const th = si.add(0.5).add(hash31(vec3(mod(si, Nr), 2.0, 5.0)).sub(0.5).mul(0.7)).mul(6.2832).div(Nr).toVar();
        const d = r.mul(abs(sin(a.sub(th)))).toVar();
        If(d.lessThan(dr).and(cos(a.sub(th)).greaterThan(0.0)), () => { dr.assign(d); });
      }
      const hs = hash31(vec3(mod(sec, Nr), 1.0, 9.0)).toVar();
      const Rout = hs.mul(0.12).add(0.62).add(vnoise3(vec3(a.mul(2.0), 1.0, 1.0)).mul(0.05)).toVar();
      const radius = ikLine(dr, 0.0028, fw).mul(step(r, Rout.add(0.06))).toVar();
      // (the spiral: the gap grows a little outward; each sector's segment its own phase, so neighbours step)
      const gap = float(0.028).add(float(1.0).sub(uLvB.y).mul(0.02)).mul(r.mul(0.4).add(0.8)).toVar();
      const uu = r.div(gap).sub(a.div(6.2832)).add(hs.mul(0.35)).add(vnoise3(vec3(r.mul(30.0), sec, 3.0)).mul(0.15)).toVar();
      const lane = floor(uu.add(0.5)).toVar();
      const ds = abs(uu.sub(lane)).mul(gap).toVar();
      const onSp = step(0.13, r).mul(step(r, Rout)).mul(step(hash31(vec3(lane, sec, 4.0)), float(1.0).sub(uLvB.w.mul(0.35)))).toVar();
      // (glue beads at an even spacing along the thread, each its own size: Rayleigh-Plateau)
      const al = r.mul(a);
      const bd = abs(fract(al.div(0.012).add(hash31(vec3(lane, sec, 6.0)))).sub(0.5)).mul(0.012);
      const bead = onSp.mul(float(1.0).sub(smoothstep(0.0032, fw.mul(0.5).add(0.0048), length(vec2(bd, ds))))).toVar();
      const spiral = onSp.mul(ikLine(ds, 0.0022, fw)).toVar();
      // (dew: larger drops at a few places on the threads)
      const Dw = lvCell2(uv.mul(55.0)).toVar();
      const dew = uLvB.z.mul(step(fract(Dw.get('f').z.mul(7.0)), uLvB.z.mul(0.5))).mul(float(1.0).sub(smoothstep(0.006, fw.add(0.008), length(Dw.get('o')).div(55.0))))
        .mul(step(0.5, max(spiral, radius).add(bead))).toVar();
      // (the hub: a tangle of short threads; the frame: a few long straight lines round the web)
      const Hb = lvCell2(uv.mul(70.0).add(3.0)).get('f').toVar();
      const hub = float(1.0).sub(smoothstep(0.07, 0.11, r)).mul(ikLine(Hb.y.sub(Hb.x).div(70.0), 0.002, fw)).toVar();
      // (a loop, not written out: its hashes of constants would be folded when the shader is compiled)
      const frame = float(0.0).toVar();
      Loop({ start: int(0), end: int(5), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi = float(i).toVar();
        const th = fi.add(hash31(vec3(fi, 8.0, 1.0)).mul(0.3)).mul(1.2566).toVar();
        const n = vec2(cos(th), sin(th));
        frame.assign(max(frame, ikLine(dot(uv, n).sub(hash31(vec3(fi, 9.0, 1.0)).mul(0.06).add(0.66)), 0.0032, fw)));
      });
      // (torn places: everything gone but the frame)
      const torn = smoothstep(0.62, 0.68, vnoise3(vec3(uv.mul(3.0), 5.0)).add(uLvB.w.mul(0.4)).sub(0.2));
      const on = max(max(radius, spiral), max(hub, bead)).toVar();
      on.assign(max(on.mul(float(1.0).sub(torn)), frame));
      on.assign(max(on, dew));
      return Lv(vec2(on.mul(0.2).add(0.45).add(bead.add(dew).mul(0.15)), bead.add(dew).mul(0.3).add(0.5)), hs, on, bead.add(dew), dew, vec3(on.sub(0.35), frame, spiral));
    }
    if (kind === 'dragonfly') {
      // (on the long wing's UVs: the leading edge on one side, the long veins, cross-veins in the leading field,
      // polygonal cells behind, the pterostigma near the tip; e.x the cut, negative where the membrane is torn away)
      const W = wing!.ikWing(p.xy).toVar();
      const t = W.x, s = W.y, w = W.z;
      const q = vec2(s.mul(w), t.mul(wing!.L)).toVar();
      const fw = max(px.mul(1.5), 1e-4).toVar();
      const sw = vnoise3(vec3(q.mul(3.0), 1.0)).sub(0.5).mul(0.04).toVar();
      // (the long veins at fixed shares across, closing toward the tip; alternately raised and sunk: the pleats)
      const lv = float(0.0).toVar(), pleat = float(0.0).toVar();
      for (let i = 0; i < 7; i++) {
        const at = sin(t.mul(6.0).add(i)).mul(0.03).add(-1.0 + 0.13 * i + 0.06 * i * i * 0.33);
        const d = s.add(sw).sub(at).mul(w).toVar();
        const wd = float(1.3).sub(t.mul(0.6)).mul(i === 0 ? 0.0055 : 0.003 - 0.0003 * i);
        lv.assign(max(lv, ikLine(d, wd, fw)));
        pleat.addAssign(exp(lsq(d.div(0.04)).negate()).mul(i % 2 === 0 ? 1.0 : -1.0));
      }
      // (the leading field: cross-veins between the long ones, each band its own spacing, so they do not line up)
      const band = floor(s.add(sw).add(1.0).div(0.13)).toVar();
      const lead = step(s.add(sw), -0.2).toVar();
      const cv = lead.mul(ikLine(fract(q.y.mul(hash31(vec3(band, 1.0, 2.0)).mul(8.0).add(20.0)).mul(k).div(14.0).add(hash31(vec3(band, 3.0, 2.0))).add(vnoise3(vec3(q.mul(9.0), band)).mul(0.1))).sub(0.5), 0.06, fw.mul(30.0)));
      // (the trailing field: power-diagram cells, smaller toward the margin)
      const cs = k.mul(1.3).mul(smoothstep(0.3, 1.0, s).add(1.0)).toVar();
      const C = ckCell(q.mul(cs), 0.9, 0.2, 3.0).get('f').toVar();
      const poly = float(1.0).sub(lead).mul(ikLine(C.x.div(cs), 0.0016, fw));
      const nodus = float(1.0).sub(smoothstep(0.003, 0.006, abs(t.sub(0.45)))).mul(step(s, -0.8));
      const stig = float(1.0).sub(smoothstep(0.0, 0.01, abs(t.sub(0.84)).sub(0.035))).mul(float(1.0).sub(smoothstep(0.0, 0.015, s.add(1.0).mul(w).sub(0.028)))).toVar();
      const vein = max(max(lv, cv), max(poly, nodus)).toVar();
      vein.assign(max(vein, ikLine(float(1.0).sub(abs(s)).mul(w), 0.003, fw)));
      // (torn: the trailing margin frayed near the tip, and a few cells broken out)
      const tear = uLvB.w.mul(smoothstep(0.6, 0.7, vnoise3(vec3(q.mul(6.0), 4.0)).mul(smoothstep(0.5, 1.0, t.add(s.mul(0.3))))));
      const gone = tear.mul(float(1.0).sub(vein));
      return Lv(vec2(pleat.mul(0.12).add(0.5), vein.mul(0.35).add(0.5).add(stig.mul(0.2))), C.z, vein, stig, C.z,
        vec3(float(0.5).sub(gone).sub(smoothstep(0.98, 1.0, abs(s)).mul(0.6).mul(float(1.0).sub(vein))), pleat, t));
    }
    if (kind === 'cocoon') {
      // (layers of silk, the threads the contour lines of a warped noise, wandering and closing into loops as the
      // larva's figure-of-eight bave does; four layers, the topmost thread at a point winning; under them the felt)
      const q = lvTurn(lvPlane(p)).mul(k).toVar();
      const H = float(0.42).add(dpLumps(p.mul(1.3), px.mul(1.3)).sub(0.5).mul(0.05)).toVar(), on = float(0.0).toVar(), id = float(0.0).toVar();
      // (a loop over a runtime index, as V1's: written out, each layer's scale, turn and seeds became constants the
      // WGSL compiler folds in its own precision, and the fine threads' masks moved)
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar(), sL = fl.mul(0.45).add(1.0).toVar();
        const ql = lvRot(q, fl.mul(1.7)).mul(sL).add(vec2(3.1, 1.7).mul(fl)).toVar();
        const n = vnoise3(vec3(ql, fl.mul(7.0))).add(vnoise3(vec3(ql.mul(2.3), fl.mul(7.0).add(3.0))).mul(0.45));
        const uu = n.mul(4.0).add(fl.mul(0.37)).toVar();
        const d = abs(fract(uu).sub(0.5)).toVar();
        const wd = 0.07, fw = qpx.mul(sL).mul(6.0);
        const m = float(1.0).sub(smoothstep(wd, fw.add(wd + 1e-4), d)).toVar();
        const ht = float(0.46).add(fl.mul(0.035)).add(sqrt(sat(float(1.0).sub(d.mul(d).div(wd * wd)))).mul(0.05).mul(step(d, wd))).toVar();
        If(m.greaterThan(0.3).and(ht.greaterThan(H)), () => { H.assign(ht); on.assign(mix(0.5, 1.0, uLvB.x).mul(m)); id.assign(hash31(vec3(floor(uu), fl, 1.0))); });
      });
      // (floss: fine loose fibres, a fuzz over the loops)
      const floss = uLvB.y.mul(mix(0.5, vnoise3(vec3(q.mul(5.0), 7.0)).mul(vnoise3(vec3(q.mul(11.0), 2.0))).mul(2.0), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(11.0))))).toVar();
      const stain = uLvB.w.mul(smoothstep(0.58, 0.8, vnoise3(p.mul(1.7).add(5.0)).add(vnoise3(p.mul(6.0)).mul(0.15))));
      return Lv(vec2(float(0.5).add(uLvB.z.mul(0.35).mul(dpLumps(p.mul(0.8), px.mul(0.8)).sub(0.5))), float(0.5).add(uLvB.x.mul(1.2).mul(H.sub(0.47))).add(floss.sub(0.25).mul(0.12))),
        id, on, floss, stain, vec3(0.0));
    }
    // moth: (on the broad wing's UVs, from the wing's base: veins fanning out, scales in rows across them like
    // tiles, the cross-lines, a discal spot, the fringe; patches rubbed bare)
    const W = wing!.ikWing(p.xy).toVar();
    const t = W.x, s = W.y, w = W.z;
    const q = vec2(s.mul(w), t.mul(wing!.L)).toVar();
    const r = length(q.add(vec2(0.0, 0.05))).toVar(), a = atan(q.x, q.y.add(0.05)).toVar();
    const fw = max(px.mul(1.5), 1e-4).toVar();
    const va = a.mul(5.5).add(vnoise3(vec3(r.mul(3.0), 1.0, 1.0)).mul(0.12));
    const vein = ikLine(fract(va.add(0.5)).sub(0.5).div(5.5).mul(r), float(1.4).sub(r.mul(0.4)).mul(0.004), fw).mul(smoothstep(0.08, 0.2, r)).toVar();
    // (the discal cell's closing vein)
    vein.assign(max(vein, ikLine(r.sub(0.85).sub(vnoise3(vec3(a.mul(4.0), 2.0, 1.0)).mul(0.05)), 0.003, fw).mul(step(abs(a), 0.35))));
    // (scales: rows across the wing, each scale overlapping the next outward; each its own shade)
    const sk = k.mul(6.0).toVar();
    const row = r.mul(sk).add(vnoise3(vec3(a.mul(30.0), 1.0, 1.0)).mul(0.15)).toVar();
    const ri = floor(row).toVar();
    const cl = a.mul(r).mul(sk).mul(1.4).add(hash31(vec3(ri, 1.0, 1.0)).mul(0.5)).toVar();
    const sh = hash31(vec3(ri, floor(cl), 3.0)).toVar();
    const along = fract(row).toVar(), across = fract(cl).sub(0.5).toVar();
    const keep = float(1.0).sub(smoothstep(0.25, 0.6, px.mul(sk).mul(1.5))).toVar();
    const tile = mix(0.5, along.mul(float(1.0).sub(smoothstep(0.38, 0.5, abs(across).add(along.mul(along).mul(0.3))))), keep);
    // (rubbed bare: the scales gone in patches, most at the wing's edges and middle)
    const rub = uLvB.w.mul(smoothstep(0.58, 0.72, vnoise3(vec3(q.mul(2.2), 5.0)).add(vnoise3(vec3(q.mul(9.0), 2.0)).mul(0.15)).add(smoothstep(0.7, 1.0, abs(s)).mul(0.1)))).toVar();
    const socket = float(1.0).sub(smoothstep(0.08, fw.mul(sk).add(0.16), length(vec2(along.sub(0.2), across)))).mul(keep);
    return Lv(vec2(float(0.5).add(dpLumps(vec3(q, 0.0), px).sub(0.5).mul(0.05)).add(vein.mul(0.03)),
      float(0.5).add(float(1.0).sub(rub).mul(uLvB.z.mul(0.35).mul(tile.sub(0.5)).add(0.06))).add(rub.mul(vein.mul(0.12).sub(0.08).sub(socket.mul(0.1))))),
    sh, vein, sh, rub, vec3(r, a, socket));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  const lvCut = kind === 'web' || kind === 'dragonfly'
    ? Fn(([p]: N[]) => lvAt(p, 0.0).get('e').x).setLayout({ name: 'lvCut', type: 'float', inputs: [V3('p')] }) as N
    : undefined;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), alpha = float(1.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3));
    if (kind === 'nest') {
      // (each arc the colour of the wood its pulp came from: grey, buff, brown, a few dark; the fibres a shade apart;
      // the torn places dark, the cells' walls faintly paler within)
      const ah = hash31(vec3(cb, cid.mul(31.0), 2.0)).toVar();
      const arc = vec3(select(ah.lessThan(0.4), uLvK0, select(ah.lessThan(0.7), uLvK2, select(ah.lessThan(0.92), uLvK1, uLvK1.mul(0.55))))).toVar();
      arc.assign(mix(uLvK0, arc, uLvB.x).mul(fract(ah.mul(13.0)).mul(0.24).mul(vr).add(0.88)));
      col.assign(arc.mul(ce.x.mul(0.3).add(0.85)));
      col.mulAssign(smoothstep(0.0, 0.8, ca).mul(0.25).add(0.8));
      const cells = lvCell2(lvPlane(p).mul(k).mul(3.0)).get('f').toVar();
      col.assign(mix(col, mix(uLvK3, uLvK0.mul(0.4), smoothstep(0.08, 0.02, cells.y.sub(cells.x))), cc));
      rough.assign(mix(uLvC.x, 1.0, cc.mul(0.5)));
    } else if (kind === 'web') {
      // (the silk pale and dull; beads and dew clear and bright, catching the light)
      col.assign(uLvK0.mul(mot.mul(0.25).add(0.85)));
      col.assign(mix(col, uLvK1, sat(cb).mul(0.7)));
      rough.assign(mix(uLvC.x, 0.05, sat(cb)));
    } else if (kind === 'dragonfly') {
      // (veins near black, browner toward the base; the pterostigma dark red-brown; the membrane faintly smoky, its
      // colour the thin film's, shifting with the angle; mostly see-through)
      const cv = abs(dot(n, v)).toVar();
      const film = ikFilm(vnoise3(vec3(p.xy.mul(3.0), 1.0)).mul(1.6).add(0.55).add(float(1.0).sub(cv).mul(0.9)));
      const mem = mix(uLvK0, film, uLvB.z.mul(0.55)).mul(mot.mul(0.2).add(0.9));
      const vn = mix(uLvK1.mul(1.6), uLvK1, smoothstep(0.0, 0.3, ce.z));
      col.assign(mix(mem, vn, ca));
      col.assign(mix(col, uLvK2.mul(mot.mul(0.3).add(0.8)), cb.mul(uLvB.y)));
      alpha.assign(max(max(ca, cb.mul(uLvB.y)), uLvB.x.mul(0.25).mul(float(1.0).sub(cv)).add(0.1).add(mot.mul(0.08))));
      rough.assign(mix(0.12, uLvC.x, ca));
    } else if (kind === 'cocoon') {
      // (cream silk, the loops' threads a touch brighter, the felt between a shade darker; floss paler; stains brown)
      col.assign(uLvK0.mul(mot.mul(0.18).add(0.86)).mul(h.mul(0.12).mul(vr).add(0.9)));
      col.assign(mix(col.mul(0.9), col.mul(1.06), ca));
      col.assign(mix(col, uLvK2, cb.mul(0.4)));
      col.assign(mix(col, uLvK1, cc.mul(0.55).mul(mot.mul(0.4).add(0.6))));
    } else {
      // (buff ground speckled scale by scale and mottled in darker clouds; jagged dark cross-lines, a pale edge on
      // their outer side; a shaded median band; a discal spot; the dark fringe between the veins at the margin; the
      // veins hidden under the scales but showing where they are rubbed off, the grey membrane with its sockets)
      const r = ce.x, a = ce.y;
      const q = vec2(r.mul(sin(a)), r.mul(cos(a))).toVar();
      const spk = cb.sub(0.5).mul(0.7).mul(vr).add(step(0.9, cb).mul(0.35)).sub(step(cb, 0.05).mul(0.3));
      const cloud = smoothstep(0.5, 0.8, vnoise3(vec3(q.mul(4.0), 3.0)).add(vnoise3(vec3(q.mul(11.0), 4.0)).mul(0.3)).sub(0.15));
      const dark = uLvK1.mul(mot.mul(0.4).add(0.8)).toVar();
      const g = uLvK0.mul(mot.mul(0.25).add(0.85)).mul(spk.add(1.0)).toVar();
      g.assign(mix(g, mix(g, dark, 0.55), cloud));
      const lines = float(0.0).toVar(), pale = float(0.0).toVar();
      for (let i = 0; i < 3; i++) {
        // (each line zigzags between the veins and wanders)
        const zz = abs(fract(a.mul(5.5).add(0.5 + 0.2 * i)).sub(0.5)).mul(2.0);
        const at = sin(a.mul(2.5).add(i * 2.0)).mul(0.06).add(0.5 + 0.43 * i).add(zz.mul(0.04 * (1.0 + i * 0.5))).add(vnoise3(vec3(a.mul(8.0), i, 1.0)).mul(0.03));
        const d = r.sub(at).toVar();
        const wl = vnoise3(vec3(a.mul(12.0), i, 2.0)).mul(0.006).add(0.007).toVar();
        lines.assign(max(lines, uLvB.x.mul(float(1.0).sub(smoothstep(wl, wl.add(0.008), abs(d))))));
        pale.assign(max(pale, uLvB.x.mul(float(1.0).sub(smoothstep(0.006, 0.014, abs(d.sub(wl).sub(0.016)))))));
      }
      const med = uLvB.x.mul(0.45).mul(smoothstep(0.56, 0.6, r.sub(sin(a.mul(3.0)).mul(0.03)))).mul(float(1.0).sub(smoothstep(0.88, 0.93, r.sub(sin(a.mul(2.0)).mul(0.04)))));
      g.assign(mix(g, mix(g, dark, 0.5), med));
      g.assign(mix(g, uLvK2.mul(mot.mul(0.2).add(0.9)), pale.mul(0.45)));
      g.assign(mix(g, dark.mul(0.7), lines));
      const sp = vec2(r.mul(cos(a)).sub(0.75), r.mul(sin(a)).mul(1.4).sub(0.02)).toVar();
      const ls = length(sp.mul(vec2(1.0, 0.7))).toVar();
      const disc = uLvB.y.mul(float(1.0).sub(smoothstep(0.03, 0.045, ls)));
      const ring = uLvB.y.mul(float(1.0).sub(smoothstep(0.006, 0.014, abs(ls.sub(0.055)))));
      g.assign(mix(g, uLvK2, ring.mul(0.5)));
      g.assign(mix(g, uLvK3, disc));
      // (the fringe along the outer and inner margins, the trailing edge)
      const sx = wing!.ikWing(p.xy).y;
      const fringe = smoothstep(0.92, 0.98, sx).mul(step(0.5, fract(a.mul(5.5).add(0.5))).mul(0.6).add(0.4));
      g.assign(mix(g, uLvK3.mul(1.8), fringe.mul(0.7)));
      g.assign(mix(g, dark.mul(0.85), ca.mul(0.25)));
      const mem = vec3(0.3, 0.29, 0.27).mul(mot.mul(0.3).add(0.8)).mul(float(1.0).sub(ce.z.mul(0.5))).toVar();
      mem.assign(mix(mem, uLvK3, ca.mul(0.8)));
      col.assign(mix(g, mem, cc));
      rough.assign(mix(uLvC.x, 0.4, cc));
    }
    return IkLook(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), alpha);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'IkLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n, v]: N[]) => colourOf(c, p, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'IkLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvCut, lvColour, lvColourOf };
}
