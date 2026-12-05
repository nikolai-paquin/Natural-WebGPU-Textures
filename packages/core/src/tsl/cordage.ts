// Rope, twine, basketry and netting, in TSL: the same functions as CORDAGE_HEIGHT and CORDAGE_COLOUR in
// ../glsl/cordage.ts, checked against them by the parity harness (packages/core/test/parity/cordage.parity.ts). V1's
// define (CD_ROPE … CD_NET) is the `kind` argument here: only the chosen kind's code is built. Twine, wicker and the
// mat are worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the
// direction; the rope (on the knot) and the net (on the drape, cut through) in the mesh's UVs (p = (u, v, 0)).
//
// Where the looks come from (each kind's make and sources in full in ../glsl/cordage.ts):
//  - Laid rope: fibres into yarns, yarns into strands twisted the other way, three strands laid into rope ("hawser-
//    laid": Ashley, "The Ashley Book of Knots", 1944, ch. 1; Himmelfarb, "The Technology of Cordage Fibres and Rope",
//    1957). The strands are helices whose phase is the angle round times three plus the length times the lay.
//  - Twine: two plies twisted together, wound in close turns as on a spool, each turn a little off the last.
//  - Willow randing: round rods in front of one stake and behind the next, each row one stake on (Wright, "The
//    Complete Book of Baskets and Basketry", 1977; Gabriel & Goymer, "The Complete Book of Basketry Techniques", 1991).
//  - Plaited mat: flat rush strips plaited on the diagonal in a two-over, two-under twill.
//  - Fishing net: twine knotted into diamond meshes with sheet bends at each crossing (Garner, "How to Make and Set
//    Nets", 1962); the meshes open, so the cut lets the light through; some bars broken, their ends frayed.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, sin, cos, sqrt, mod, select, normalize } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps } from './depth';
import { Lv, Solid, lsq, lvPlane, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { CordageKind } from '../cordage/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

// A cord seen from the side: x across it -1..1, s along it (in its own units), n plies twisted, twist plies per unit
// along: the height (a round profile per ply, grooves between), the ply's number and the fibre streaks along it.
const cdCord = Fn(([x, s, n, twist, seed, f]: N[]) => {
  const ph = x.mul(0.5).add(0.5).mul(n).mul(0.5).add(s.mul(twist)).toVar();
  const c = fract(ph).toVar(), id = floor(ph).toVar();
  const px = c.sub(0.5).mul(2.0).toVar();
  const body = sqrt(dpSat(float(1.0).sub(x.mul(x))));
  const ply = sqrt(dpSat(float(1.0).sub(px.mul(px))));
  const fib = vnoise3(vec3(c.mul(6.0).add(s.mul(twist).mul(3.0)), s.mul(4.0), seed.add(mod(id, n).mul(7.0)))).toVar();
  fib.assign(mix(0.5, fib, float(1.0).sub(smoothstep(0.3, 0.8, f.mul(twist).mul(6.0)))));
  const groove = mix(ply, 0.7, smoothstep(0.3, 0.8, f.mul(twist).mul(n)));
  return vec3(body.mul(groove.mul(0.35).add(0.65)), mod(id, n), fib);
}).setLayout({ name: 'cdCord', type: 'vec3', inputs: [F('x'), F('s'), F('n'), F('twist'), F('seed'), F('f')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvCut (p) → float (the net) and lvColour
 * (p, px, crevice, n, v) → Solid. */
export function cordageFns(kind: CordageKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    if (kind === 'rope') {
      // (in the knot's UVs: u along, v round, 1.5 round; three strands, helices that close round the tube)
      const uu = p.x, v = p.y;
      const ph = v.div(1.5).mul(3.0).add(uu.mul(k)).toVar();
      const sc = fract(ph).toVar(), sid = mod(floor(ph), 3.0).toVar();
      const x = sc.sub(0.5).mul(2.0).toVar();
      const prof = float(1.0).sub(x.mul(x)).toVar();
      // (the yarns in each strand, leaning the other way)
      const yph = sc.mul(4.0).sub(uu.mul(k).mul(5.0)).toVar();
      const yc = fract(yph).toVar(), yid = floor(yph).toVar();
      const yarn = sqrt(dpSat(float(1.0).sub(lsq(yc.sub(0.5).mul(2.0))))).toVar();
      const f = px.mul(k).mul(8.0);
      yarn.assign(mix(yarn, 0.7, smoothstep(0.3, 0.8, f)));
      const fib = vnoise3(vec3(yc.mul(5.0).add(uu.mul(k).mul(2.0)), uu.mul(0.7).add(v.mul(0.7)).mul(30.0), sid.mul(3.0).add(yid))).toVar();
      fib.assign(mix(0.5, fib, float(1.0).sub(smoothstep(0.3, 0.8, px.mul(30.0).mul(k)))));
      const hair = uLvB.x.mul(smoothstep(0.8, 0.95, vnoise3(vec3(uu.mul(15.0).add(v.mul(15.0)), uu.sub(v).mul(220.0), 2.0)))).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(220.0)))).toVar();
      return Lv(vec2(float(0.15).add(prof.mul(0.7)).add(yarn.sub(0.7).mul(prof).mul(0.12)), float(0.5).add(yarn.sub(0.7).mul(prof).mul(0.35)).add(fib.sub(0.5).mul(0.15)).add(hair.mul(0.1))),
        fract(sid.mul(0.37).add(yid.mul(0.113))), prof, sid, yarn, vec3(fib, hair, x));
    }
    if (kind === 'twine') {
      // (turns of two-ply twine across, each a little off the last, a few lying across the rest)
      const q = lvTurn(lvPlane(p)).mul(k).toVar();
      const wob = vnoise3(vec3(q.x.mul(0.15), floor(q.y), 1.0)).sub(0.5).mul(0.12).toVar();
      const row = floor(q.y.add(wob)).toVar(), fy = fract(q.y.add(wob)).toVar();
      const x = fy.sub(0.5).mul(2.0).div(0.9).toVar();
      const cd = cdCord(clamp(x, -1.0, 1.0), q.x, 2.0, uLvB.x.mul(0.2).add(1.3), row, qpx).toVar();
      const on = step(abs(x), 1.0);
      const H = on.mul(cd.x.mul(0.45).add(0.3)).toVar(), ply = float(cd.y).toVar(), fib = float(cd.z).toVar(), id = float(row).toVar();
      // (a turn laid across the others, higher)
      const cross_ = float(0.0).toVar();
      If(uLvB.y.greaterThan(0.0), () => {
        const cr = q.x.mul(0.35).add(q.y.mul(0.94)).toVar();
        const ci = floor(cr.div(4.0)).toVar(), cf = fract(cr.div(4.0)).mul(4.0).sub(2.0).toVar();
        const keep = step(hash31(vec3(ci, 3.0, 1.0)), uLvB.y).toVar();
        const xc = cf.div(0.9).toVar();
        If(keep.greaterThan(0.5).and(abs(xc).lessThan(1.0)), () => {
          const c2 = cdCord(xc, q.x.mul(0.94).sub(q.y.mul(0.35)), 2.0, 1.4, ci.add(50.0), qpx).toVar();
          const h2 = c2.x.mul(0.4).add(0.55).toVar();
          If(h2.greaterThan(H), () => { H.assign(h2); ply.assign(c2.y); fib.assign(c2.z); id.assign(ci.add(50.0)); cross_.assign(1.0); });
        });
      });
      const hair = uLvB.z.mul(smoothstep(0.8, 0.95, vnoise3(vec3(q.x.mul(30.0).add(q.y.mul(8.0)), q.y.mul(30.0).sub(q.x.mul(8.0)), 4.0)))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(30.0)))).toVar();
      return Lv(vec2(float(0.15).add(H.mul(0.75)).add(dpLumps(p, px).sub(0.5).mul(0.04)), float(0.5).add(fib.sub(0.5).mul(0.2)).add(hair.mul(0.2))),
        fract(id.mul(0.618)), H, ply, fib, vec3(hair, cross_, on));
    }
    if (kind === 'wicker') {
      // (stakes up, rows of round rods across, each row in front of one stake and behind the next, starting one on)
      const q = lvTurn(lvPlane(p)).mul(k).toVar();
      const rowH = uLvB.x.mul(0.4).add(0.8).mul(0.55);
      const ry = q.y.div(rowH).toVar(), row = floor(ry).toVar(), fy = fract(ry).toVar();
      const sx = q.x.add(0.5).toVar();
      const inout_ = cos(sx.mul(3.1416).add(mod(row, 2.0).mul(3.1416))).toVar();
      // (a rod tapers along its length; the next starts where it ends)
      const rodL = hash31(vec3(row, 1.0, 1.0)).mul(1.5).add(3.5);
      const rs = q.x.add(hash31(vec3(row, 2.0, 1.0)).mul(7.0)).div(rodL).toVar(), rid = floor(rs).toVar(), rt = fract(rs).toVar();
      const thick = float(0.92).sub(rt.mul(0.25)).mul(hash31(vec3(row, rid, 3.0)).mul(0.2).add(0.9)).toVar();
      const x = fy.sub(0.5).mul(2.0).div(thick).toVar();
      const prof = sqrt(dpSat(float(1.0).sub(x.mul(x)))).toVar();
      const on = step(abs(x), 1.0);
      // (the stake: a rib showing between the rows where the rod passes behind it)
      const sd = abs(fract(sx).sub(0.5)).mul(2.0);
      const stake = sqrt(dpSat(float(1.0).sub(lsq(sd.div(0.35)))));
      const bud = smoothstep(0.85, 0.95, vnoise3(vec3(q.x.mul(3.0), row, 5.0))).mul(smoothstep(0.6, 0.0, abs(x))).toVar();
      const fib = vnoise3(vec3(q.x.mul(1.5), fy.mul(8.0), row.mul(3.0).add(rid))).toVar();
      fib.assign(mix(0.5, fib, float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(8.0)))));
      const H = on.mul(float(0.4).add(inout_.mul(0.18)).add(prof.mul(thick).mul(0.28))).toVar();
      const S = stake.mul(0.25).add(0.2).toVar();
      const isStake = step(H, S);
      H.assign(max(H, S));
      return Lv(vec2(H.mul(0.8).add(0.1), float(0.5).add(fib.sub(0.5).mul(0.15)).add(bud.mul(0.25))),
        hash31(vec3(row, rid, 9.0)), prof, isStake, rt, vec3(fib, bud, inout_));
    }
    if (kind === 'mat') {
      // (strips on the two diagonals in a 2/2 twill; the top strip arches over its crossings; fibres along it)
      const q = lvTurn(lvPlane(p)).mul(k).toVar();
      const s1 = q.x.add(q.y).mul(0.70711).toVar(), s2 = q.x.sub(q.y).mul(0.70711).toVar();
      const i = floor(s1).toVar(), j = floor(s2).toVar();
      const aTop = step(mod(i.add(j), 4.0), 1.5).toVar();
      const top = aTop.greaterThan(0.5);
      // (the top strip: its across coordinate, along coordinate and number)
      const across = select(top, fract(s1), fract(s2)).toVar();
      const along = select(top, s2, s1).toVar();
      const sid = select(top, i, j.add(1000.0)).toVar();
      const x = across.sub(0.5).mul(2.0).toVar();
      const gw = float(0.97).sub(uLvB.y.mul(0.12)).toVar();
      const on = step(abs(x), gw).toVar();
      // (arching over the two strips it crosses: highest between them, lowest where it dives under)
      const other = select(top, s2, s1).toVar(), oi = floor(other).toVar(), base = select(top, i, j);
      const arch = sin(clamp(fract(other.sub(oi.sub(mod(oi.add(base), 2.0))).div(2.0)), 0.0, 1.0).mul(3.1416)).toVar();
      const flat_ = sqrt(dpSat(float(1.0).sub(lsq(x.div(gw))))).mul(0.3).add(smoothstep(gw, gw.mul(0.7), abs(x)).mul(0.7)).toVar();
      const fib = vnoise3(vec3(along.mul(3.0), across.mul(18.0), sid.mul(3.0))).mul(0.6).add(vnoise3(vec3(along.mul(8.0), across.mul(40.0), sid.mul(3.0))).mul(0.4)).toVar();
      fib.assign(mix(0.5, fib, float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(30.0)))));
      return Lv(vec2(float(0.25).add(on.mul(float(0.4).add(flat_.mul(0.1)).add(pow(arch, 0.5).mul(0.2)))), float(0.5).add(fib.sub(0.5).mul(0.2).mul(on)).sub(float(1.0).sub(on).mul(0.25))),
        hash31(vec3(sid, 4.0, 1.0)), on, flat_, fib, vec3(aTop, x, arch));
    }
    // net: (in the drape's UVs: a diamond mesh of twine, a knot at each crossing; some bars broken; e.x the cut)
    const uv = p.xy.toVar();
    const a = uv.x.add(uv.y).mul(k), b = uv.x.sub(uv.y).mul(k);
    const ab = vec2(a, b).add(vec2(vnoise3(vec3(uv.mul(3.0), 1.0)), vnoise3(vec3(uv.mul(3.0), 2.0))).mul(0.06)).toVar();
    const fc: N = fract(ab.add(0.5)).sub(0.5);
    const dd: N = abs(fc).div(k).mul(0.70711).toVar();
    const w = uLvB.x.mul(0.004).add(0.0045).toVar();
    // (which bar: its two knots' cells; a broken one keeps short frayed stubs by its knots)
    const ci: N = floor(ab.add(0.5)).toVar();
    const alongA = fract(ab.y).toVar(), alongB = fract(ab.x).toVar();
    const brokeA = step(hash31(vec3(ci.x, floor(ab.y), 5.0)), uLvB.y.mul(0.12)).toVar();
    const brokeB = step(hash31(vec3(floor(ab.x), ci.y, 7.0)), uLvB.y.mul(0.12)).toVar();
    const stubA = float(1.0).sub(brokeA.mul(smoothstep(0.25, 0.32, min(alongA, float(1.0).sub(alongA)))));
    const stubB = float(1.0).sub(brokeB.mul(smoothstep(0.25, 0.32, min(alongB, float(1.0).sub(alongB)))));
    const fray = float(1.0).add(brokeA.add(brokeB).mul(1.5).mul(vnoise3(vec3(uv.mul(300.0), 3.0)))).toVar();
    const barA = float(1.0).sub(smoothstep(w.mul(0.8), w.mul(fray), dd.x)).mul(stubA).toVar();
    const barB = float(1.0).sub(smoothstep(w.mul(0.8), w.mul(fray), dd.y)).mul(stubB).toVar();
    const kd = length(dd).toVar();
    const knot = float(1.0).sub(smoothstep(w.mul(1.8), w.mul(2.4), kd)).toVar();
    // (the twine's two plies, along each bar)
    const sA = ab.y.div(k), sB = ab.x.div(k);
    const plyA = sin(dd.x.div(w).mul(2.0).add(sA.mul(900.0 * 0.7))).mul(0.5).add(0.5).toVar();
    const plyB = sin(dd.y.div(w).mul(2.0).add(sB.mul(900.0 * 0.7))).mul(0.5).add(0.5).toVar();
    const f = px.div(w).toVar();
    plyA.assign(mix(plyA, 0.5, smoothstep(0.2, 0.6, f))); plyB.assign(mix(plyB, 0.5, smoothstep(0.2, 0.6, f)));
    const hA = barA.mul(sqrt(dpSat(float(1.0).sub(lsq(dd.x.div(w)))))).mul(plyA.mul(0.3).add(0.7));
    const hB = barB.mul(sqrt(dpSat(float(1.0).sub(lsq(dd.y.div(w)))))).mul(plyB.mul(0.3).add(0.7));
    const hK = knot.mul(sqrt(dpSat(float(1.0).sub(lsq(kd.div(w.mul(2.4)))))).mul(0.4).add(0.8)).mul(vnoise3(vec3(uv.mul(200.0), 1.0)).mul(0.3).add(0.85));
    const H = max(max(hA, hB), hK).toVar();
    const cover = max(max(barA, barB), knot);
    return Lv(vec2(float(0.5).add(vnoise3(vec3(uv.mul(2.0), 5.0)).sub(0.5).mul(0.2)), H.mul(0.6).add(0.3)),
      hash31(vec3(ci, 2.0)), H, knot, max(plyA.mul(barA), plyB.mul(barB)), vec3(cover.sub(0.5), brokeA.add(brokeB), 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  const lvCut = kind === 'net'
    ? Fn(([p]: N[]) => lvAt(p, 0.0).get('e').x).setLayout({ name: 'lvCut', type: 'float', inputs: [V3('p')] }) as N
    : undefined;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N): N => {
    const vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    let dir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0);
    if (kind === 'rope') {
      // (each strand its own shade, the yarns' grooves darker, fibre streaks, stray hairs paler; valleys dark)
      col.assign(uLvK0.mul(vr.mul(0.18).mul(fract(cb.mul(0.61).add(0.2)).sub(0.5)).mul(2.0).add(0.9)).mul(ce.x.mul(0.35).add(0.8)).mul(cc.mul(0.25).add(0.75)));
      col.assign(mix(col, uLvK1, smoothstep(0.55, 0.85, mot).mul(0.3)));
      col.assign(mix(uLvK3, col, smoothstep(0.0, 0.5, ca)));
      col.assign(mix(col, uLvK2, ce.y.mul(0.6)));
      // (the strand runs round the tube and along it: its highlight drawn out that way, in the UVs)
      dir = normalize(vec3(1.0, 0.6, 0.0)); aniso = float(0.4);
    } else if (kind === 'twine') {
      // (the two plies a shade apart; hairs paler; gaps between turns dark)
      col.assign(uLvK0.mul(float(0.85).add(cb.mul(0.15)).add(vr.mul(0.15).mul(cid.sub(0.5)))).mul(cc.mul(0.35).add(0.8)));
      col.assign(mix(col, uLvK1, smoothstep(0.5, 0.85, mot).mul(0.25)));
      col.assign(mix(uLvK3, col, smoothstep(0.05, 0.35, ca)));
      col.assign(mix(col, uLvK2, ce.x.mul(0.5)));
      dir = vec3(uLvD.xy, 0.0); aniso = float(0.3);
    } else if (kind === 'wicker') {
      // (rods buff, brown or green-grey by the row's rod; darker toward their butts; buds dark; stakes behind darker)
      const h = cid;
      const rod = vec3(select(h.lessThan(0.75), uLvK0, select(h.lessThan(0.92), uLvK1, uLvK2))).toVar();
      rod.mulAssign(vr.mul(0.25).mul(fract(h.mul(7.3))).add(0.85).mul(ce.x.mul(0.3).add(0.8)).mul(cc.mul(0.15).add(0.85)));
      rod.mulAssign(ca.mul(0.35).add(0.65));
      rod.assign(mix(rod, uLvK1.mul(0.6), ce.y.mul(0.6)));
      rod.mulAssign(ce.z.mul(0.15).add(0.85));
      col.assign(mix(rod, uLvK0.mul(0.55), cb));
      col.assign(mix(uLvK3, col, smoothstep(0.0, 0.2, ca.add(cb))));
      dir = vec3(uLvD.xy, 0.0); aniso = float(0.5);
    } else if (kind === 'mat') {
      // (each strip its own green to straw; fibres; the strip under in shadow; gaps dark)
      const st = mix(uLvK0, uLvK1, fract(cid.mul(7.3)).mul(vr).mul(1.2)).mul(cc.mul(0.35).add(0.8)).toVar();
      st.mulAssign(cb.mul(0.2).add(0.8));
      col.assign(mix(uLvK3, st, ca));
      const a = select(ce.x.greaterThan(0.5), float(1.0), float(-1.0));
      const d = vec2(0.70711, a.mul(-0.70711)).toVar();
      dir = vec3(d.x.mul(uLvD.x).sub(d.y.mul(uLvD.y)), d.x.mul(uLvD.y).add(d.y.mul(uLvD.x)), 0.0); aniso = float(0.4);
    } else {
      // (the twine's tone, knots darker and dirtier, each mesh a shade apart; frayed ends paler)
      col.assign(uLvK0.mul(cc.mul(0.25).add(0.85)).mul(vr.mul(0.16).mul(cid.sub(0.5)).add(0.92)));
      col.assign(mix(col, uLvK1, cb.mul(0.5)));
      col.assign(mix(col, uLvK2, smoothstep(0.5, 0.85, mot).mul(0.25)));
    }
    return Solid(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(uLvC.x, 0.04, 1.0), 0.0, 0.0, vec3(0.0), dir, aniso);
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice]: N[]) => colourOf(c, p, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice')] }) as N;

  return { lvAt, lvHeight, lvCut, lvColour, lvColourOf };
}
