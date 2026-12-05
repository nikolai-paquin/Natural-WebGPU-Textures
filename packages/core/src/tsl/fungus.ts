// Fungi and soft plant matter, in TSL: the same functions as FUNGUS_HEIGHT and FUNGUS_COLOUR in ../glsl/fungus.ts,
// checked against them by the parity harness (packages/core/test/parity/fungus.parity.ts). V1's define (FG_GILLS …
// FG_KELP) is the `kind` argument here: only the chosen kind's code is built. The bracket and the kelp are worked out
// in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction; the gills and
// the cap (on the mushroom) and the leaf skeleton (on the leaf, cut through) in the mesh's UVs (p = (u, v, 0)).
//
// Where the looks come from (each kind's make and sources in full in ../glsl/fungus.ts):
//  - Gills: blades hanging radially from the cap, shorter lamellulae starting part way out as the gaps widen
//    (Largent, "How to Identify Mushrooms to Genus I: Macroscopic Features", 1986).
//  - Fly agaric cap: red-orange skin with radial fibrils, carrying the white warts of the torn universal veil
//    (Tulloss & Yang, "Amanita studies").
//  - Bracket fungus (turkey tail): thin velvety fans in tiers, zoned in concentric bands, the margin pale and wavy
//    (Ryvarden & Gilbertson, "European Polypores", 1993).
//  - Leaf skeleton: the lignified veins left when the leaf rots: midrib, secondaries, the net round the areoles
//    (Ellis et al., "Manual of Leaf Architecture", 2009); the areoles Worley cells (Worley, SIGGRAPH 1996).
//  - Kelp: olive-brown blades with frilled edges, glossy and translucent where thin, with gas bladders, lying in
//    layers on wet sand (Lobban & Harrison, "Seaweed Ecology and Physiology", 1994).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, atan, sin, cos, sqrt, dot, select } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4 } from './depth';
import { Lv, Solid, lsq, lvPlane, lvRot, lvCell2, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { FungusKind } from '../fungus/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

// A line of half-width w at d = 0, f the filter width: dimmed to keep its average once thinner than a pixel.
const fgLine = Fn(([d, w, f]: N[]) => float(1.0).sub(smoothstep(w, w.add(f).add(1e-5), abs(d))).mul(min(1.0, w.div(max(f.mul(0.5), 1e-5)))))
  .setLayout({ name: 'fgLine', type: 'float', inputs: [F('d'), F('w'), F('f')] }) as N;

// (the blade's half width along it, as the leaf shape makes it)
const fgLeafW = (t: N): N => pow(sin(pow(clamp(t, 0.0, 1.0), 0.7).mul(3.1416)), 0.8).mul(0.55);

// (gills round a stem, at d from its middle: whole gills from the stem, then halves and then quarters starting further
// out as the gaps widen, each blade a sharp ridge of thickness tw, waving a little; the blade, how far they have faded
// to a tone at this pixel size, the angle round, the radius)
const fgGills = Fn(([d, k, px, tw]: N[]) => {
  const r = length(d).toVar();
  const th = atan(d.y, d.x).add(vnoise3(vec3(r.mul(3.0), 1.0, 2.0)).sub(0.5).mul(0.12)).add(vnoise3(vec3(r.mul(12.0), 3.0, 2.0)).sub(0.5).mul(0.03)).toVar();
  const Nn = floor(k.mul(10.0)).toVar(), g = th.div(6.2832).mul(Nn).toVar();
  const o1 = smoothstep(0.32, 0.36, r.add(hash31(vec3(floor(g.mul(2.0)), 1.0, 1.0)).sub(0.5).mul(0.06))).toVar();
  const o2 = smoothstep(0.55, 0.6, r.add(hash31(vec3(floor(g.mul(4.0)), 2.0, 1.0)).sub(0.5).mul(0.1))).toVar();
  const bladeA = float(1.0).sub(smoothstep(tw, tw.mul(2.5).add(px), abs(fract(g).sub(0.5)).mul(6.2832).mul(r).div(Nn))).toVar();
  const bladeB = float(1.0).sub(smoothstep(tw, tw.mul(2.5).add(px), abs(fract(g.mul(2.0).add(0.5)).sub(0.5)).mul(6.2832).mul(r).div(Nn.mul(2.0)))).mul(o1).mul(float(1.0).sub(bladeA)).toVar();
  const bladeC = float(1.0).sub(smoothstep(tw.mul(0.8), tw.mul(2.2).add(px), abs(fract(g.mul(4.0).add(0.5)).sub(0.5)).mul(6.2832).mul(r).div(Nn.mul(4.0)))).mul(o2).mul(float(1.0).sub(bladeA)).mul(float(1.0).sub(bladeB)).toVar();
  const fade = smoothstep(0.2, 0.7, px.div(max(r.mul(6.2832).div(Nn.mul(float(1.0).add(o1).add(o2.mul(2.0)))), 1e-4))).toVar();
  return vec4(mix(max(bladeA, max(bladeB.mul(0.92), bladeC.mul(0.8))), 0.45, fade), fade, th, r);
}).setLayout({ name: 'fgGills', type: 'vec4', inputs: [{ name: 'd', type: 'vec2' }, F('k'), F('px'), F('tw')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvCut (p) → float (the skeleton) and lvColour
 * (p, px, crevice, n, v) → Solid. */
export function fungusFns(kind: FungusKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl: N = lvTurn(lvPlane(p)).toVar();
    const lump = kind === 'skeleton' ? null : dpLumps(p, px).sub(0.5).toVar();
    // (on the mushroom's UVs (shapes/index.ts): the cap's top a polar chart round (0, 0) by the distance over it from
    // its middle, the underside one round (5, 0) by the distance from the stem, the stem unrolled from u 8; part 0, 1, 2)
    const mush = kind === 'gills' || kind === 'cap';
    const part: N = mush ? select(p.x.greaterThan(7.0), float(2.0), select(p.x.greaterThan(3.0), float(1.0), float(0.0))).toVar() : null;
    const under: N = mush ? select(part.equal(1.0), float(1.0), float(0.0)).toVar() : null;
    if (kind === 'gills') {
      // (the gills on the underside, polar round the stem; the cap's top and the stem smooth and white (c.b))
      const G = fgGills(p.xy.sub(vec2(5.0, 0.0)), k, px, uLvB.x.mul(0.003).add(0.0035)).toVar();
      const blade = G.x.mul(under).toVar(), isStem = float(1.0).sub(under).toVar(), th = G.z, r = G.w;
      const edge = blade.mul(vnoise3(vec3(th.mul(30.0), r.mul(40.0), 1.0)).mul(0.5).add(0.5));
      return Lv(vec2(mix(blade.mul(0.6).add(0.2), vnoise3(vec3(pl.mul(30.0), 1.0)).mul(0.03).add(0.5), isStem).add(lump!.mul(0.06)),
        float(0.5).add(vnoise3(vec3(th.mul(4.0), r.mul(60.0), 1.0)).sub(0.5).mul(0.2).mul(blade)).add(isStem.mul(0.08).mul(vnoise3(vec3(pl.x.mul(60.0), pl.y.mul(8.0), 4.0)).sub(0.5)))),
      edge, blade, isStem, r, vec3(th, G.y.mul(under), 0.0));
    }
    if (kind === 'cap') {
      // (the cap's top: warts, two sizes of jittered cells, each a broken low dome, denser and larger toward the middle;
      // fine radial fibrils in the skin. Under it white gills round the stem; the stem white, finely streaked along it)
      const onTop = select(part.equal(0.0), float(1.0), float(0.0)).toVar();
      const top = onTop.mul(float(1.0).sub(smoothstep(0.0, 1.35, length(p.xy)))).toVar();
      // (the cells cut through their middles: the chart is the plane z = 0, a cell's centres lie at z 0.25 to 0.75)
      const W = dpCell4(p.mul(k).add(vec3(vnoise3(p.mul(3.0)).mul(0.3), vnoise3(p.mul(3.0).add(4.0)).mul(0.3), 0.5))).toVar();
      const rad = fract(W.z.mul(7.0)).mul(0.18).add(0.2).mul(top.mul(0.7).add(0.5)).toVar();
      const on = onTop.mul(step(fract(W.z.mul(3.3)), uLvB.x.mul(top.mul(0.8).add(0.4))));
      const wart = on.mul(float(1.0).sub(smoothstep(rad.mul(0.75), rad, W.x.add(vnoise3(p.mul(k).mul(6.0)).sub(0.5).mul(0.08)))));
      const W2 = dpCell4(p.mul(k).mul(2.6).add(vec3(11.0, 11.0, 11.5))).toVar();
      const wart2 = onTop.mul(step(fract(W2.z.mul(5.1)), uLvB.x.mul(0.6).mul(top))).mul(float(1.0).sub(smoothstep(0.15, 0.24, W2.x))).toVar();
      const wt = max(wart, wart2.mul(0.8)).toVar();
      const fibril = select(onTop.greaterThan(0.5), vnoise3(vec3(atan(p.y, p.x).mul(60.0), length(p.xy).mul(3.0), 1.0)), vnoise3(vec3(p.x.mul(40.0), p.y.mul(3.0), 2.0))).toVar();
      fibril.assign(mix(0.5, fibril, float(1.0).sub(smoothstep(0.3, 0.8, px.mul(60.0)))));
      const G = fgGills(p.xy.sub(vec2(5.0, 0.0)), k, px, 0.005).toVar();
      const gill = under.mul(mix(G.x, 0.6, G.y));
      return Lv(vec2(float(0.5).add(lump!.mul(0.08)).add(wt.mul(0.45)).sub(under.mul(0.3).mul(float(1.0).sub(G.x))),
        float(0.5).add(wt.mul(0.3).mul(vnoise3(p.mul(k).mul(8.0)).sub(0.5))).add(fibril.sub(0.5).mul(0.08).mul(float(1.0).sub(wt)))),
      W.z, wt, top, fibril, vec3(wart2, part, gill));
    }
    if (kind === 'bracket') {
      // (fans scattered over the log, each growing from a point, turned its own way about downward, a half disc with a
      // wavy rim; which lies over which by each fan's own number, so they overlap in no rows)
      const H = float(-1e9).toVar(), zr = float(0.0).toVar(), fid = float(0.0).toVar(), edge = float(0.0).toVar(), best = float(-1.0).toVar();
      const q = pl.mul(k).toVar(), b = floor(q).toVar();
      for (let j = 0; j < 9; j++) {
        const cell = b.add(vec2((j % 3) - 1, Math.floor(j / 3) - 1)).toVar();
        const h0 = hash31(vec3(cell, 3.0)).toVar();
        const base = cell.add(0.5).add(vec2(fract(h0.mul(7.0)), fract(h0.mul(3.0))).sub(0.5).mul(0.5));
        const ang = fract(h0.mul(11.0)).sub(0.5).mul(0.7).toVar();
        const dir = vec2(sin(ang), cos(ang).negate()).toVar();
        const o = q.sub(base).toVar();
        const uu = dot(o, dir).toVar(), w = dot(o, vec2(dir.y.negate(), dir.x)).toVar();
        const R = fract(h0.mul(13.0)).mul(0.35).add(0.85);
        const a = atan(w.mul(0.8), uu).toVar();
        const rr = length(vec2(w.mul(0.8), max(uu, 0.0))).div(R).toVar();
        const wav = float(1.0).add(sin(a.mul(6.0).add(h0.mul(20.0))).mul(0.04)).add(sin(a.mul(13.0).add(h0.mul(9.0))).mul(0.025)).toVar();
        // (V1's two `continue`s: a fan behind its base, or the point past its rim)
        If(uu.lessThan(-0.08).not().and(rr.greaterThan(wav).not()).and(h0.greaterThan(H)), () => {
          H.assign(h0); zr.assign(rr.div(wav)); fid.assign(h0); edge.assign(wav.sub(rr)); best.assign(0.0);
        });
      }
      const on = step(0.0, best).toVar();
      const hair = vnoise3(vec3(pl.mul(k).mul(60.0), 1.0)).toVar();
      hair.assign(mix(0.5, hair, float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(60.0)))));
      return Lv(vec2(mix(0.1, float(0.3).add(smoothstep(0.0, 1.0, zr).mul(0.5)).add(fid.mul(0.08)).sub(float(1.0).sub(smoothstep(0.0, 0.06, edge)).mul(0.12)), on).add(lump!.mul(0.05)),
        float(0.5).add(hair.sub(0.5).mul(0.05).mul(on)).add(on.mul(0.15).mul(sin(zr.mul(6.2832).mul(uLvB.x.mul(6.0).add(4.0)))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(8.0)))))),
      fid, on, zr, edge, vec3(hair, H, 0.0));
    }
    if (kind === 'skeleton') {
      // (in the leaf's UVs: the midrib, secondary veins curving up to the margin, and the areoles' walls; the margin
      // vein; e.x the cut, positive on a vein)
      const t = p.y, s = p.x.mul(2.0).sub(1.0).toVar(), w = fgLeafW(t).toVar();
      const q = vec2(s.mul(w), t.mul(2.0)).toVar();
      const ax = abs(q.x).toVar(), fw = max(px.mul(2.0), 1e-4).toVar();
      const out_ = abs(s).sub(1.0);
      const mw = float(1.5).sub(t).mul(0.012).toVar();
      const mid = float(1.0).sub(smoothstep(mw, mw.add(fw), ax)).toVar();
      const sp = q.y.sub(ax.mul(1.1)).add(ax.mul(ax).mul(0.15).div(max(w, 0.05))).mul(k).mul(0.45).add(select(q.x.greaterThan(0.0), float(0.5), float(0.0)));
      const sec = fgLine(fract(sp.add(vnoise3(vec3(q.mul(4.0), 2.0)).mul(0.06))).sub(0.5), float(0.012).mul(k).mul(0.45).mul(float(1.2).sub(ax.mul(0.6).div(max(w, 0.05)))), fw.mul(k).mul(0.45)).toVar();
      const aq = q.mul(k).mul(2.2).toVar();
      aq.addAssign(vec2(vnoise3(vec3(aq.mul(0.6), 1.0)), vnoise3(vec3(aq.mul(0.6), 3.0))).mul(0.35));
      const A = lvCell2(aq).get('f').toVar();
      const ter = fgLine(A.y.sub(A.x).mul(0.5).div(k.mul(2.2)), 0.0016, fw).toVar();
      const B = lvCell2(aq.mul(2.3).add(5.0)).get('f').toVar();
      const qua = fgLine(B.y.sub(B.x).mul(0.5).div(k.mul(5.06)), 0.0009, fw).mul(uLvB.x).toVar();
      const marg = float(1.0).sub(smoothstep(0.012, fw.add(0.012), abs(abs(s).mul(w).sub(w)))).toVar();
      const holes = uLvB.y.mul(smoothstep(0.6, 0.75, vnoise3(vec3(q.mul(2.5), 9.0))));
      const vein = max(max(mid, sec), max(max(ter, qua.mul(0.8)), marg)).toVar();
      vein.mulAssign(float(1.0).sub(holes.mul(float(1.0).sub(max(mid, marg)))));
      return Lv(vec2(float(0.5).add(mid.mul(0.2)).add(sec.mul(0.1)), float(0.5).add(vein.mul(0.35))),
        A.z, vein, mid, sec, vec3(min(vein.sub(0.18), out_.mul(-50.0)), ter, qua));
    }
    // kelp: (blades in layers: long strips with frilled, ruffled edges and a thicker midrib, the higher on the lower;
    // gas bladders on some; wet sand below)
    const q = pl.mul(k).toVar();
    const H = float(0.15).add(vnoise3(p.mul(4.0)).sub(0.5).mul(0.05)).toVar(), along = float(0.0).toVar(), across = float(0.0).toVar(), id = float(0.0).toVar(), layer = float(-1.0).toVar();
    for (let L = 0; L < 3; L++) {
      const ql = lvRot(q, vnoise3(vec3(q.mul(0.2), L)).mul(0.3).add(0.9 * (L - 1))).add(vec2(2.3, 1.1).mul(L)).toVar();
      const b = floor(ql.y).toVar();
      for (let j = 0; j < 3; j++) {
        const cy0 = b.add(j - 1).toVar();
        const h0 = hash31(vec3(0.0, cy0, L + 7.0)).toVar();
        const cy = cy0.add(0.5).add(fract(h0.mul(7.0)).sub(0.5).mul(0.3));
        const yy = ql.y.sub(cy).sub(sin(ql.x.mul(h0.mul(0.4).add(0.6)).add(h0.mul(9.0))).mul(0.35));
        const W = fract(h0.mul(3.0)).mul(0.2).add(0.42);
        const sf = sin(ql.x.mul(9.0).add(h0.mul(20.0))).toVar();
        const frill = uLvB.x.mul(0.06).mul(sf).mul(sin(ql.x.mul(2.3).add(h0.mul(5.0))));
        const v = yy.div(W.add(frill)).toVar();
        // (V1's `continue` where the point is off this blade)
        If(abs(v).lessThan(1.0), () => {
          const ht = float(0.3 + 0.13 * L).add(sqrt(float(1.0).sub(v.mul(v))).mul(0.08)).add(float(1.0).sub(smoothstep(0.0, 0.15, abs(v))).mul(0.06))
            .add(uLvB.x.mul(0.07).mul(smoothstep(0.6, 1.0, abs(v))).mul(sf)).toVar();
          If(ht.greaterThan(H), () => { H.assign(ht); along.assign(ql.x); across.assign(v); id.assign(h0); layer.assign(L); });
        });
      }
    }
    // (bladders: round swellings on some blades)
    const Bc = lvCell2(q.mul(1.8).add(3.0)).toVar();
    const bz = Bc.get('f').z.toVar(), o = Bc.get('o').toVar();
    const blad = step(0.0, layer).mul(step(fract(bz.mul(5.0)), uLvB.y.mul(0.5))).mul(sqrt(dpSat(float(1.0).sub(dot(o, o).div(lsq(fract(bz.mul(3.0)).mul(0.1).add(0.22))))))).toVar();
    return Lv(vec2(H.add(blad.mul(0.25)).add(lump!.mul(0.04)), float(0.5).add(vnoise3(vec3(along.mul(3.0), across.mul(2.0), id.mul(9.0))).sub(0.5).mul(0.1)).add(blad.mul(0.2))),
      id, along, across, layer, vec3(blad, H, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  const lvCut = kind === 'skeleton'
    ? Fn(([p]: N[]) => lvAt(p, 0.0).get('e').x).setLayout({ name: 'lvCut', type: 'float', inputs: [V3('p')] }) as N
    : undefined;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    if (kind === 'gills') {
      // (gills pale, their edges paler, dusted darker with spores toward the stem; the gaps deep; the stem white)
      const gl = uLvK0.mul(mot.mul(0.25).add(0.85)).mul(cid.mul(0.2).add(0.9)).toVar();
      gl.assign(mix(gl, uLvK1, uLvB.y.mul(smoothstep(0.6, 0.2, cc)).mul(0.6)));
      col.assign(mix(uLvK3.mul(mot.mul(0.3).add(0.8)), gl, mix(ca, 0.6, ce.y)));
      col.assign(mix(col, uLvK2.mul(mot.mul(0.15).add(0.9)), cb));
    } else if (kind === 'cap') {
      // (red-orange, more orange toward the margin, fibrils streaked; warts white to cream, dirtied)
      const cap = mix(uLvK1, uLvK0, smoothstep(0.2, 0.9, cb)).mul(cc.mul(0.2).add(0.88)).mul(mot.mul(0.15).mul(vr).add(0.92));
      const wt = uLvK2.mul(vnoise3(p.mul(k).mul(9.0)).mul(0.2).add(0.85)).mul(mix(1.0, 0.85, smoothstep(0.5, 0.9, mot)));
      col.assign(mix(cap, wt, ca));
      rough.assign(mix(uLvC.x, 0.85, ca));
      // (under the cap the gills white, the gaps between them shaded; the stem white)
      If(ce.y.greaterThan(0.5), () => {
        col.assign(uLvK2.mul(cc.mul(0.14).add(0.86)).mul(select(ce.y.lessThan(1.5), ce.z.mul(0.45).add(0.55), float(0.95))));
        rough.assign(0.8);
      });
    } else if (kind === 'bracket') {
      // (concentric zones cycling through the palette; the margin cream; velvety; bark between)
      const z = cb.mul(uLvB.x.mul(8.0).add(4.0)).add(vnoise3(vec3(p.xy.mul(4.0), cid.mul(9.0))).mul(0.35)).add(cid.mul(3.0)).toVar();
      const zs = sin(z.mul(6.2832)).mul(0.5).add(0.5), zt = sin(z.mul(2.3).add(1.0)).mul(0.5).add(0.5);
      const zc = mix(uLvK0, uLvK1, smoothstep(0.3, 0.8, zs).mul(zt.mul(0.6).add(0.4))).mul(smoothstep(0.2, 0.9, sin(z.mul(3.1).add(2.0)).mul(0.5).add(0.5)).mul(0.5).add(0.6)).toVar();
      zc.assign(mix(zc, uLvK2, smoothstep(0.82, 0.97, cb)));
      zc.mulAssign(ce.x.mul(0.12).add(0.92));
      col.assign(mix(uLvK3.mul(mot.mul(0.5).add(0.7)), zc, ca));
      rough.assign(mix(1.0, uLvC.x, ca));
    } else if (kind === 'skeleton') {
      // (pale straw veins, the midrib browner, the finest net paler and finer)
      col.assign(mix(uLvK0, uLvK1, cb.mul(0.6).add(cc.mul(0.3))).mul(mot.mul(0.25).add(0.85)));
      col.assign(mix(col, uLvK0.mul(1.12), ce.z.mul(0.3)));
    } else {
      // (olive-brown blades, darker and greener in the thick midline, paler and yellower at thin frilled edges; the
      // bladders amber; sand between)
      const on = step(0.0, cc).toVar(), h = fract(cid.mul(7.3));
      const kb = mix(uLvK0, uLvK1, dpSat(abs(cb).mul(1.2).sub(0.3)).mul(0.7).add(h.mul(0.3).mul(vr))).mul(mot.mul(0.25).add(0.8)).toVar();
      kb.assign(mix(kb, uLvK1.mul(1.3), ce.x.mul(0.5)));
      const sand = uLvK3.mul(vnoise3(p.mul(40.0)).mul(0.4).add(0.8)).mul(mot.mul(0.3).add(0.85));
      col.assign(mix(sand, kb, on));
      rough.assign(mix(0.6, uLvC.x, on));
    }
    return Solid(col.mul(float(1.0).sub(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice]: N[]) => colourOf(c, p, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice')] }) as N;

  return { lvAt, lvHeight, lvCut, lvColour, lvColourOf };
}
