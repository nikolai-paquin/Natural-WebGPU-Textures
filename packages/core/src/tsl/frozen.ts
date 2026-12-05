// Snow, ice and frost on the ground, in TSL: the same functions as FROZEN_HEIGHT and FROZEN_COLOUR in
// ../glsl/frozen.ts, checked against them by the parity harness (packages/core/test/parity/frozen.parity.ts). V1's
// define (FZ_POWDER, FZ_PACKED, FZ_GLACIER, FZ_HOARFROST, FZ_PERMAFROST, FZ_LAKE, FZ_ICICLES, FZ_HAIL) is the `kind`
// argument here: only the chosen kind's code is built. Worked out in the object's own coordinates, in the plane
// q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// The kinds and where their looks come from:
//  - Fresh powder: soft pillows and drifts; stellar dendrites, the six-armed snow crystals with side branches at 60
//    degrees, lying whole on the surface (Libbrecht, "The physics of snow crystals", Rep. Prog. Phys. 2005; Nakaya,
//    "Snow Crystals", 1954), each a flat plate that mirrors a light when it lies just so; blue in the hollows, where
//    light has gone deep in the pack and its red been absorbed (Warren, "Optical properties of snow", Rev. Geophys.
//    1982); light scattered through, so the shading wraps.
//  - Packed snow: old snow compacted and sintered into rounded grains (Colbeck, "An overview of seasonal snow
//    metamorphism", Rev. Geophys. 1982), pressed by a tyre's tread into blocks in a band, polished to glaze in places,
//    grey slush in the tread.
//  - Glacier ice: firn turned to ice, blue in depth (water ice absorbs red: Warren, "Optical constants of ice from the
//    ultraviolet to the microwave", Applied Optics 1984); air bubbles trapped in it, white specks at differing depths,
//    seen along the refracted view so they shift under the face; internal fracture planes catching light; its face
//    melted into ablation cups with sharp rims, a few cryoconite holes with dark dust at their bottoms (Cook et al.,
//    "Cryoconite: the dark biological secret of the cryosphere", Prog. Phys. Geog. 2016).
//  - Hoarfrost: ice crystals grown from vapour on a cold surface on a clear night, needles and feathery plates
//    standing out from the ground, densest on edges (Libbrecht 2005, on hoar and on growth by vapour deposition);
//    each crystal a spine with barbs, white and glinting over the dark ground.
//  - Permafrost: frozen silt cut open, with segregated ice: lenses of clear ice lying across the face, joined by thin
//    veins into a net (reticulate cryostructure: French & Shur, "The principles of cryostratigraphy", Earth-Sci. Rev.
//    2010); small stones set in the silt; rime on it.
//  - Lake ice: black ice, grown clear downward from the surface so dark with the deep water under it (Petrenko &
//    Whitworth, "Physics of Ice", Oxford 1999); gas from the lake bed caught as it froze in flattened bubbles, in
//    stacks where a seep went on bubbling (Walter et al., "Methane bubbling from Siberian thaw lakes as a positive
//    feedback to climate warming", Nature 443, 2006); long thermal cracks in a net, white fracture planes going down
//    into the sheet; snow dust lying in drifts and in the cracks; skate scratches.
//  - Icicles: water running down an icicle freezes as a film, so it grows longer and thicker and tapers to a tip with
//    a drop hanging; ripples of about a centimetre round it (Chen & Morris, "On the origin and evolution of icicle
//    ripples", New J. Phys. 15, 2013); a milky core of bubbles down its middle; clear rim.
//  - Hail: stones grown in a storm's updraft in shells, opaque where droplets froze at once and trapped air (dry
//    growth), clear where they spread first (wet growth), so a white core in rings under a clear rim; large ones
//    lumpy (Pruppacher & Klett, "Microphysics of Clouds and Precipitation", 2nd ed., 1997, ch. 16); lying on dark
//    ground, melting wet.
//
// How V1's globals map here: lvGn and lvGlint (set by grGlint, then changed by the kind) and lvClear come back in the
// colour's FzLook as gn, k and clear; the entry hands them to the harness. The hoarfrost's nine cells a layer and the
// icicles' three columns a layer are layout functions (fzHoar, fzHang) called once a layer, the cells written out
// inside them when the graph is built; the hail's two layers and the glacier's and the lake's two depths are written
// out in place.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot, length, fract, floor, sqrt, cos, sin, abs, atan, mod, pow, normalize, refract, mix as mix_, smoothstep, step, clamp, max as max_, min, select, struct } from 'three/tsl';
import { vnoise3, hash31, hash21 } from './noise';
import { dpLumps, dpGrit, dpCell4, dpCellWarped } from './depth';
import { Lv, lsq, lvPlane, lvCell2, lvSmax, livingFns } from './living';
import { gsq, grWet, groundFns } from './ground';
import type { LivingContext } from '../living/node';
import type { LvUniforms } from './tanned';
import type { FrozenKind } from '../frozen/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** FzLook: the colour's Solid in part (colour, roughness), the glint (V1's lvGn, lvGlint) and what is seen through
 * the ice (V1's lvClear: its tint, and how much). */
export const FzLook = struct({ color: 'vec3', rough: 'float', gn: 'vec3', k: 'float', clear: 'vec4' }, 'FzLook') as N;

// A stellar dendrite at offset o from its centre (in its own size): 1 on its arms and branches, 0 off it.
export const fzStar = Fn(([o, rot]: N[]) => {
  const r = length(o).toVar(), out = float(0.0).toVar();
  If(r.lessThan(1.0), () => {
    const a = mod(atan(o.y, o.x).add(rot), 1.0472).sub(0.5236).toVar();
    const u = r.mul(cos(a)).toVar(), w = abs(r.mul(sin(a))).toVar();
    const arm = float(1.0).sub(smoothstep(0.05, 0.09, w));
    const br = float(1.0).sub(smoothstep(0.1, 0.22, abs(fract(u.sub(w.mul(0.577)).mul(5.0)).sub(0.5)))).mul(step(w, float(1.0).sub(u).mul(0.32))).mul(step(0.2, u));
    out.assign(max(arm, br).mul(float(1.0).sub(smoothstep(0.85, 1.0, r))).add(float(1.0).sub(smoothstep(0.08, 0.14, r))));
  });
  return out;
}).setLayout({ name: 'fzStar', type: 'float', inputs: [V2('o'), F('rot')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → FzLook, lvColourOf
 * (c, p, px, crevice, n, v) → FzLook, and lvFlash for the glint. `ctx` gives the depth layer (the hail's lvContact
 * reads its map); without it lvContact is 0, as V1's before the map is baked. */
export function frozenFns(kind: FrozenKind, u: LvUniforms, ctx: LivingContext = {}) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const g = groundFns(u);
  let contactFn: N = null;
  // (made on first use, inside a function's body, when the depth layer is there to be read)
  const lvContact = (p: N, n: N, R: number): N => {
    if (!ctx.depth) return float(0.0);
    contactFn ??= livingFns(uLvD, ctx.depth).lvContact;
    return contactFn(p, n, R);
  };

  // (hoarfrost: one layer's crystals at ql, nine cells round it, the best so far handed in as (height, on, t, id) and
  // the better handed back; pxl the footprint in the layer's cells, cl the clump field)
  const fzHoar = Fn(([ql, fl, pxl, cl, best0]: N[]) => {
    const best = vec4(best0).toVar();
    const b = floor(ql).toVar();
    for (let j = 0; j < 9; j++) {
      const gc = vec2(j % 3 - 1, Math.floor(j / 3) - 1);
      const h0 = hash31(vec3(b.add(gc), fl.add(5.1))).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)).toVar();
      If(fract(h0.mul(3.3)).lessThanEqual(uLvB.y.mul(cl.mul(1.1).add(0.08))), () => {
        const o = ql.sub(b.add(gc).add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.5))).toVar();
        const a = h0.mul(6.2832).toVar();
        const dd = vec2(cos(a), sin(a)).toVar();
        const Lc = min(1.6, uLvB.x.mul(0.9).add(0.9).mul(h1.mul(0.9).mul(h1).add(0.3)).mul(cl.mul(0.6).add(0.6))).toVar();
        const t = dot(o, dd).div(Lc).add(0.5).toVar();
        If(t.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const w = dot(o, vec2(dd.y.negate(), dd.x)).toVar();
          const W: N = smoothstep(0.0, 0.3, t).mul(0.22).mul(float(1.0).sub(t)).add(0.03);
          If(w.abs().lessThanEqual(W), () => {
            const barb = float(1.0).sub(smoothstep(0.15, 0.32, abs(fract(t.mul(Lc).sub(abs(w).mul(0.6)).mul(9.0)).sub(0.5))));
            const m = max(float(1.0).sub(smoothstep(0.02, pxl.add(0.04), abs(w))), barb.mul(float(1.0).sub(smoothstep(0.2, 0.6, pxl.mul(9.0))))).toVar();
            If(m.greaterThanEqual(0.5), () => {
              const ht = fl.mul(0.18).add(0.35).add(t.mul(0.35).mul(h2.add(0.5)).mul(cl.mul(0.6).add(0.6))).toVar();
              If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, m, t, h0)); });
            });
          });
        });
      });
    }
    return best;
  }).setLayout({ name: 'fzHoar', type: 'vec4', inputs: [V2('ql'), F('fl'), F('pxl'), F('cl'), { name: 'best0', type: 'vec4' }] }) as N;

  // (icicles: the one hanging in column i of layer fl, its height ht (-1 where there is none), its place across (ax),
  // its drop (dr), its place down (tt), its offset (sx) and its id (h))
  const FzHang = struct({ ht: 'float', ax: 'float', dr: 'float', tt: 'float', sx: 'float', h: 'float' }, 'FzHang') as N;
  const fzHang = Fn(([q, top, fl, i]: N[]) => {
    const out = FzHang(-1.0, 1.0, 0.0, 0.0, 0.0, 0.0).toVar();
    const off = fl.mul(0.5), th = float(1.0).sub(fl.mul(0.55)).toVar();
    const col = floor(q.x.sub(off)).add(i).toVar();
    const h = hash31(vec3(col, fl.add(3.0), 1.0)).toVar(), h2 = fract(h.mul(13.7)).toVar(), h3 = fract(h.mul(7.3));
    const xc = col.add(off).add(0.5).add(h2.sub(0.5).mul(0.35)).toVar();
    const len = h3.mul(9.0).add(2.5).mul(uLvB.x.mul(0.8).add(0.4)).mul(th).toVar();
    const tt = top.div(len).toVar();
    If(tt.greaterThanEqual(0.0).and(tt.lessThanEqual(1.08)), () => {
      const r0 = h.mul(0.22).add(0.2).mul(th).toVar();
      const r = r0.mul(pow(dpSat(float(1.0).sub(tt)), 0.65)).mul(float(1.0).add(uLvB.y.mul(0.12).mul(sin(top.mul(18.0).add(h.mul(6.0)))).mul(smoothstep(0.0, 0.2, tt)))).toVar();
      const dx = abs(q.x.sub(xc)).toVar();
      // (the drop at the tip)
      const dd = length(vec2(dx, tt.sub(1.02).mul(len))).div(th.mul(0.07)).toVar();
      const dr = uLvB.z.mul(step(0.35, h2)).mul(dpSat(float(1.0).sub(dd.mul(dd)))).toVar();
      const big = r.greaterThan(1e-3).toVar();
      const prof = select(big, sqrt(dpSat(float(1.0).sub(lsq(dx.div(r))))), float(0.0));
      const ht = max(step(dx, r).mul(prof.mul(0.55).mul(min(r0.div(0.4), 1.0)).add(0.3)), step(1e-4, dr).mul(sqrt(dr).mul(0.25).add(0.3)));
      out.assign(FzHang(ht, select(big, dx.div(r), float(1.0)), dr, tt, q.x.sub(xc), h));
    });
    return out;
  }).setLayout({ name: 'fzHang', type: 'FzHang', inputs: [V2('q'), F('top'), F('fl'), F('i')] }) as N;

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvPlane(p).toVar(), q = lvTurn(pl).mul(k).toVar();
    if (kind === 'powder') {
      // (pillows and drifts; whole crystals lying on top, some broken; fine grains)
      const drift = float(0.5).add(uLvB.x.mul(2.0).mul(dpLumps(p.mul(k).mul(0.3), px.mul(k).mul(0.3)).sub(0.5))).add(dpLumps(p.mul(k).mul(1.2).add(4.0), px.mul(k).mul(1.2)).sub(0.5).mul(0.7)).toVar();
      const Fq = 4.5;
      const C = lvCell2(q.mul(Fq)).toVar(), cz = C.get('f').z.toVar();
      const sz = fract(cz.mul(5.3)).mul(0.3).add(0.3).toVar();
      const star = fzStar(C.get('o').div(sz), cz.mul(6.28)).mul(step(float(1.0).sub(uLvB.y), fract(cz.mul(3.7)))).mul(float(1.0).sub(smoothstep(0.1, 0.35, qpx.mul(Fq).div(sz).mul(0.25)))).toVar();
      const gc = dpCell4(p.mul(k).mul(40.0));
      const grain = sqrt(dpSat(float(1.0).sub(gc.x.mul(1.6)))).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(40.0))));
      return Lv(vec2(drift, float(0.5).add(dpGrit(p.mul(k).mul(10.0), qpx.mul(10.0)).sub(0.5).mul(0.4)).add(grain.sub(0.5).mul(0.15)).add(star.mul(0.12))), cz, star, 0.0, 0.0, vec3(drift, 0.0, 0.0));
    }
    if (kind === 'packed') {
      // (sintered rounded grains; a tyre's tread pressed in a band across: chevron blocks; glazed patches)
      const base = dpLumps(p.mul(k).mul(0.35), px.mul(k).mul(0.35));
      const y0 = vnoise3(vec3(q.x.mul(0.1), 1.0, 1.0)).mul(0.15), wy = abs(q.y.sub(y0)).toVar();
      const band = uLvB.x.mul(float(1.0).sub(smoothstep(1.0, 1.12, wy))).toVar();
      const lug = float(1.0).sub(smoothstep(0.3, 0.34, abs(fract(q.x.mul(2.2).add(wy.mul(0.9))).sub(0.5)))).mul(step(0.12, wy)).toVar();
      const tread = band.mul(lug.mul(0.5).sub(0.5));
      const edge = uLvB.x.mul(smoothstep(0.9, 1.1, wy)).mul(smoothstep(1.4, 1.1, wy));
      const grain = dpGrit(p.mul(k).mul(14.0), qpx.mul(14.0)).sub(0.5).toVar();
      const glaze = uLvB.y.mul(smoothstep(0.55, 0.7, vnoise3(p.mul(k).mul(0.6).add(3.0)).add(band.mul(0.25).mul(lug)))).toVar();
      return Lv(vec2(base.sub(0.5).mul(0.5).add(0.5).add(tread.mul(0.35)).add(edge.mul(0.15)),
        float(0.5).add(float(1.0).sub(glaze).mul(0.2).mul(grain)).add(dpGrit(p.mul(k).mul(4.0), qpx.mul(4.0)).sub(0.5).mul(0.25))), grain, band, lug, glaze, vec3(0.0));
    }
    if (kind === 'glacier') {
      // (ablation cups with sharp rims between; cryoconite holes; a few cracks open at the face)
      const A = dpCellWarped(p, k.mul(2.5)).toVar();
      const cup = gsq(dpSat(A.x.div(0.75))).toVar();
      // (a cryoconite hole at the bottom of a few cups)
      const hole = uLvB.z.mul(smoothstep(0.2, 0.1, A.x)).mul(step(0.85, A.z)).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(2.5)))).toVar();
      return Lv(vec2(uLvB.z.mul(0.12).mul(cup).add(0.4).add(dpLumps(p.mul(k).mul(0.4), px.mul(k).mul(0.4)).sub(0.5).mul(0.35)),
        float(0.5).add(vnoise3(p.mul(k).mul(9.0)).sub(0.5).mul(0.1)).sub(hole.mul(0.6))), A.z, cup, hole, 0.0, vec3(0.0));
    }
    if (kind === 'hoarfrost') {
      // (crystals in two layers over the ground, a fine one and one 3.2 times coarser, so they are of very mixed size;
      // each a spine with barbs, standing out from its root toward its tip. Frost grows thickest where vapour reaches
      // most readily, on protruding lumps and edges, and in clumps, leaving bare ground between (Libbrecht 2005:
      // growth is limited by diffusion of vapour, fastest at protrusions); so the crystals' number and size follow a
      // clump field from the ground's own lumps, and where it is low the ground is bare)
      const g0 = dpLumps(p.mul(k).mul(0.2), px.mul(k).mul(0.2)).toVar();
      const cl = smoothstep(0.32, 0.68, g0.mul(0.55).add(vnoise3(p.mul(k).mul(0.07).add(3.0)).mul(0.45))).toVar();
      const best = vec4(g0.sub(0.5).mul(0.2).add(0.25), 0.0, 0.0, 0.0).toVar();
      for (let l = 0; l < 2; l++) {
        const fl = float(l), sL = l === 0 ? 2.0 : 0.62;
        best.assign(fzHoar(q.mul(sL).add(fl.mul(vec2(0.47, 0.29))), fl, qpx.mul(sL), cl, best));
      }
      return Lv(vec2(g0.sub(0.5).mul(0.5).add(0.3).add(best.y.mul(0.25)), float(0.5).add(best.x.sub(0.4).mul(0.5)).add(dpGrit(p.mul(k).mul(4.0), qpx.mul(4.0)).sub(0.5).mul(0.15))),
        best.w, best.y, best.z, 0.0, vec3(cl, 0.0, 0.0));
    }
    if (kind === 'permafrost') {
      // (lenses of ice lying across the face, thick and thin along their length; thin veins joining them in a net;
      // small stones set in the silt)
      const y = q.y.mul(1.4).add(vnoise3(vec3(q.mul(0.35), 1.0)).mul(0.6)).toVar();
      const th = uLvB.x.mul(0.22).mul(smoothstep(0.3, 0.75, vnoise3(vec3(q.x.mul(0.5), floor(y), 2.0)))).toVar();
      const lens = float(1.0).sub(smoothstep(th, th.add(0.03).add(qpx), abs(fract(y).sub(0.5)))).toVar();
      const Nc = dpCellWarped(p, k.mul(1.3)).toVar();
      const vein = float(1.0).sub(smoothstep(0.0, qpx.mul(2.0).add(0.015), Nc.y.sub(Nc.x))).mul(uLvB.x).mul(step(0.55, fract(Nc.z.add(Nc.w).mul(5.3))));
      const S = lvCell2(q.mul(3.0)).toVar(), sz = S.get('f').z.toVar(), o = S.get('o').toVar();
      const sr = fract(sz.mul(7.1)).mul(0.18).add(0.14).toVar();
      const stone = step(fract(sz.mul(3.9)), uLvB.y).mul(sqrt(dpSat(float(1.0).sub(dot(o, o).div(sr.mul(sr)))))).toVar();
      const ice = max(lens, vein).mul(float(1.0).sub(step(1e-3, stone))).toVar();
      const soil = dpLumps(p.mul(k).mul(0.8), px.mul(k).mul(0.8)).toVar();
      return Lv(vec2(soil.sub(0.5).mul(0.45).mul(float(1.0).sub(ice)).add(0.45).add(ice.mul(0.04)).add(stone.mul(0.12)),
        float(0.5).add(float(1.0).sub(ice).mul(0.45).mul(dpGrit(p.mul(k).mul(8.0), qpx.mul(8.0)).sub(0.5)))), sz, ice, step(1e-3, stone), 0.0, vec3(soil, lens, 0.0));
    }
    if (kind === 'lake') {
      // (black ice, nearly flat: a net of long cracks, only some walls of it open; snow dust in drifts down the wind
      // and caught in the cracks; skate scratches in long arcs)
      const Cr = dpCellWarped(vec3(pl, 3.0), k.mul(1.1)).toVar();
      const crack = uLvB.y.mul(float(1.0).sub(smoothstep(0.0, qpx.add(0.01), Cr.y.sub(Cr.x)))).mul(step(0.35, fract(Cr.z.add(Cr.w).mul(3.7)))).toVar();
      const drift = smoothstep(1.1, 1.25, vnoise3(vec3(pl.x.mul(2.0), pl.y.mul(14.0), 4.0)).add(vnoise3(vec3(pl.mul(12.0), 5.0)).mul(0.35))
        .add(vnoise3(vec3(pl.mul(1.5), 6.0)).sub(0.5).mul(0.3)).add(uLvB.z.mul(0.3))).mul(step(1e-3, uLvB.z)).toVar();
      const Sk = lvCell2(q.mul(0.35).add(2.0)).toVar(), skz = Sk.get('f').z.toVar(), o = Sk.get('o').toVar();
      const sa = skz.mul(6.2832), R = fract(skz.mul(7.0)).mul(3.0).add(2.0).toVar();
      const nr = vec2(cos(sa), sin(sa)).toVar();
      const sd = abs(length(o.negate().sub(nr.mul(R))).sub(R)).toVar(), al = abs(dot(o, vec2(nr.y.negate(), nr.x)));
      const skate = uLvB.w.mul(step(fract(skz.mul(3.0)), 0.6)).mul(float(1.0).sub(smoothstep(0.0, qpx.mul(0.35).add(0.012), min(abs(sd.sub(0.02)), abs(sd.add(0.02))))))
        .mul(float(1.0).sub(smoothstep(0.5, 0.9, al))).toVar();
      return Lv(vec2(float(0.5).add(dpLumps(p.mul(k).mul(0.3), px.mul(k).mul(0.3)).sub(0.5).mul(0.04)).add(drift.mul(0.1)),
        float(0.5).sub(crack.mul(0.3).mul(float(1.0).sub(drift))).sub(skate.mul(0.15)).add(drift.mul(0.25).mul(vnoise3(p.mul(k).mul(8.0)).sub(0.3)))), Cr.z, crack, drift, skate, vec3(0.0));
    }
    if (kind === 'icicles') {
      // (y up: icicles hanging from a ledge at the top, each its own thickness and length, tapering to a tip with a
      // drop; thin ones between; ripples round them; the ledge sheeted in ice; dark rock behind)
      const top = k.mul(0.95).sub(q.y).toVar();
      const H = float(0.18).add(dpLumps(p.mul(2.0), px.mul(2.0)).sub(0.5).mul(0.1)).toVar();
      const id = float(0.0).toVar(), ax = float(1.0).toVar(), drip = float(0.0).toVar(), tip = float(0.0).toVar(), sx = float(0.0).toVar();
      for (let l = 0; l < 2; l++) {
        for (let i = -1; i <= 1; i++) {
          const c = fzHang(q, top, float(l), float(i)).toVar();
          If(c.get('ht').greaterThan(H), () => {
            H.assign(c.get('ht')); id.assign(c.get('h')); ax.assign(c.get('ax')); drip.assign(c.get('dr')); tip.assign(c.get('tt')); sx.assign(c.get('sx'));
          });
        }
      }
      const ledge = smoothstep(0.35, 0.15, top.add(vnoise3(vec3(q.mul(1.5), 2.0)).mul(0.15))).toVar();
      H.assign(mix(H, vnoise3(vec3(q.x.mul(3.0), q.y, 1.0)).mul(0.06).add(0.62), ledge));
      const ice = max(step(0.29, H.sub(0.01)), ledge).toVar();
      return Lv(vec2(H, float(0.5).add(ice.mul(0.12).mul(vnoise3(vec3(q.x.mul(4.0), q.y.mul(14.0), 3.0)).sub(0.5))).add(float(1.0).sub(ice).mul(0.4).mul(dpGrit(p.mul(k).mul(4.0), qpx.mul(4.0)).sub(0.5)))),
        id, ice, ax, drip, vec3(tip, ledge, sx));
    }
    // (hail: stones at two sizes lying on the ground, many small and a few large, the large ones lumpy; each settled
    // into the ground to its own depth, so what shows is a cap meeting the ground at a slant, and melting: a meniscus
    // of meltwater joins it to the ground (lvSmax) and the ground round it is wet. c.b the stone's own radius place,
    // 0 middle to 1 rim; c.e.y how wet the ground is from the stones round it)
    const G = dpLumps(p.mul(k).mul(0.25), px.mul(k).mul(0.25)).sub(0.5).mul(0.25).add(0.2).toVar();
    const H = float(-1.0).toVar(), id = float(0.0).toVar(), rr = float(1.0).toVar(), wet = float(0.0).toVar();
    for (let l = 0; l < 2; l++) {
      const sL = l === 0 ? 1.0 : 2.2;
      const S = lvCell2(q.mul(sL).add(l * 7.3)).toVar(), Sf = S.get('f').toVar(), o = S.get('o').toVar();
      const there = step(fract(Sf.z.mul(3.7)), uLvB.x.mul(0.75 + 0.25 * l).mul(smoothstep(0.2, 0.5, vnoise3(vec3(q.mul(0.2), 4.0)).add(0.35)))).toVar();
      const R = fract(Sf.z.mul(5.3)).mul(0.32).mul(fract(Sf.z.mul(2.9))).mul(uLvB.y.mul(1.2).add(0.4)).add(0.17).mul(there).toVar();
      const lp = float(1.0).add(float(0.18 - 0.1 * l).mul(vnoise3(vec3(normalize(o.add(1e-4)).mul(2.0), Sf.z.mul(9.0))).sub(0.5)));
      const d = length(o).div(max(R.mul(lp), 1e-3)).toVar();
      const ef = smoothstep(0.0, 0.15, Sf.y.sub(Sf.x)).mul(there);
      const sk = fract(Sf.z.mul(8.9)).mul(0.3).add(0.05).toVar(), r0 = sqrt(float(1.0).sub(sk.mul(sk))).toVar();
      wet.assign(max(wet, ef.mul(smoothstep(r0.add(0.6).add(uLvB.w.mul(0.4)), r0, d))));
      If(d.lessThan(1.0), () => {
        const ht = G.add(float(1.0 - 0.25 * l).mul(sqrt(float(1.0).sub(d.mul(d))).sub(sk)).mul(R).div(0.44).mul(0.9)).add(0.05 * (1 - l)).toVar();
        If(ht.greaterThan(H), () => { H.assign(ht); id.assign(Sf.z); rr.assign(d.div(r0)); });
      });
    }
    const on = smoothstep(G, G.add(0.05), H).toVar();
    const sur = lvSmax(G.add(uLvB.w.mul(0.015).mul(wet)), H, uLvB.w.mul(0.04).add(0.04));
    const fine = float(0.5).add(sur.sub(0.3).mul(0.7)).toVar();
    If(on.lessThan(1.0), () => { fine.addAssign(float(1.0).sub(on).mul(float(1.0).sub(wet.mul(0.6))).mul(0.3).mul(dpGrit(p.mul(k).mul(5.0), qpx.mul(5.0)).sub(0.5))); });
    return Lv(vec2(float(0.5).add(dpLumps(p.mul(k).mul(0.3), px.mul(k).mul(0.3)).sub(0.5).mul(0.06)), fine), id, on, rr, 0.0, vec3(0.0, wet, 0.0));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), cid = c.get('id').toVar(), ce = c.get('e').toVar();
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const color = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), clear = vec4(0.0).toVar();
    // (a few grains glint: grGlint's facet and strength, V1's lvGn and lvGlint, which the kind may then change)
    const glint = (f: N, share: number) => {
      const G = g.grGlint(p, n, k.mul(f), share, px).toVar();
      return { gn: vec3(G.get('gn')).toVar(), gk: float(G.get('k')).toVar() };
    };
    let gl: { gn: N; gk: N };
    if (kind === 'powder') {
      // (white, blue where light has gone deep: the hollows and the drifts' low parts; the crystals glint)
      const deep = dpSat(crevice.sub(0.5).mul(1.6).add(dpSat(float(0.42).sub(ce.x)).mul(1.4)));
      color.assign(mix(mix(uLvK0, uLvK1, deep), vec3(1.0), ca.mul(0.6)));
      gl = glint(30.0, 0.4);
      const lies = fract(cid.mul(9.7)).toVar();
      gl.gk.assign(max(gl.gk, ca.mul(step(0.6, lies)).mul(uLvC.z)));
      If(ca.greaterThan(0.5).and(lies.greaterThan(0.6)), () => { gl.gn.assign(normalize(n.add(fract(cid.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(0.5)))); });
    } else if (kind === 'packed') {
      // (packed snow, off-white; glaze greyer-blue and smooth; grey slush and grit pressed into the tread)
      const col = uLvK0.mul(vnoise3(p.mul(k).mul(3.0)).mul(0.08).add(0.94)).toVar();
      col.assign(mix(col, uLvK1, cc.mul(0.6)));
      const slush = ca.mul(float(1.0).sub(cb)).mul(smoothstep(0.4, 0.7, vnoise3(p.mul(k).mul(2.0)))).mul(0.6);
      col.assign(mix(col, uLvK2, slush));
      color.assign(col.mul(float(1.0).sub(crevice.mul(0.15))));
      rough.assign(mix(uLvC.x, 0.08, cc));
      gl = glint(18.0, 0.35);
    } else if (kind === 'glacier') {
      // (clear glacier ice is a deep, dark blue one sees down into: water ice absorbs red over a path of metres (Warren
      // 1984), so the clear ice is drawn as a body seen into, the room through it tinted by that absorption (the
      // harness's clear option), with little lit colour of its own. Where bubbles crowd it is white: the foliation,
      // layers of bubbly ice drawn out into lenses along the flow (Cuffey & Paterson, "The Physics of Glaciers", 4th ed.
      // 2010, ch. 10), which scatter, so are lit and opaque, bluer at their edges where the clear ice thins over them.
      // Bubbles and bubble trails at three depths along the refracted view (Snell, index 1.31), drawn out along the
      // flow, smaller, dimmer and bluer the deeper they lie, so they part and slide as the view moves; fracture planes
      // leaning down into the ice, crossed between two depths where the cell nearest the ray changes (as the lake's
      // cracks); a wet, glossy face (the clear coat); dark dust in the cryoconite holes)
      const rv = refract(v.negate(), n, 0.76).toVar();
      const dn = max(dot(rv, n).negate(), 0.3).toVar();
      const fol = smoothstep(0.6, 0.74, vnoise3(vec3(q.x.mul(0.5), q.y.mul(5.0).add(vnoise3(vec3(q.mul(0.3), 7.0)).mul(2.5)), 5.0))).mul(vnoise3(vec3(q.mul(1.3), 2.0)).mul(0.6).add(0.4)).toVar();
      // (the clear ice: dark blue, a shade apart in broad patches; a paler cyan near the face where the cups thin it)
      const blue = uLvK0.mul(vec3(0.55, 0.85, 1.05)).toVar();
      const thick = vnoise3(vec3(q.mul(0.3), 8.0)).toVar();
      const col = blue.mul(float(0.14).add(vnoise3(vec3(q.x.mul(0.4), q.y.mul(2.0), 3.0)).mul(0.2)).add(ca.mul(0.2)).add(float(1.0).sub(thick).mul(0.15))).toVar();
      const bub = float(0.0).toVar(), bd = float(0.0).toVar();
      for (let l = 0; l < 2; l++) {
        const fl = float(l), dz = 0.02 + 0.1 * l;
        const bp = p.add(rv.mul(dz).div(dn));
        const B = lvCell2(lvTurn(lvPlane(bp)).mul(k).mul(vec2(9.0, 30.0)).mul(1.0 + 0.3 * l).add(l * 9.0)).toVar(), Bz = B.get('f').z.toVar();
        const r = fract(Bz.mul(7.3)).mul(0.1).add(0.05).toVar(), e = length(B.get('o').mul(vec2(0.55, 1.0))).toVar();
        // (a bubble is bright at its rim, where light inside the ice meets the air at a grazing angle and is reflected,
        // and clearer at its middle)
        const on = step(float(0.9).sub(fol.mul(0.4)), fract(Bz.mul(3.1))).mul(float(1.0).sub(smoothstep(r, r.add(0.06).add(qpx.mul(30.0)), e))).mul(smoothstep(r.mul(0.3), r, e).mul(0.6).add(0.4)).toVar();
        on.mulAssign(uLvB.x.mul(1.0 - 0.3 * l).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(30.0).mul(1.0 + 0.3 * l)))));
        If(on.greaterThan(bub), () => { bub.assign(on); bd.assign(fl); });
      }
      const F0 = dpCellWarped(p.add(rv.mul(0.03).div(dn)).add(vec3(0.0, 0.0, 4.0)), k.mul(0.6)).toVar();
      const F2 = dpCellWarped(p.add(rv.mul(0.22).div(dn)).add(vec3(0.0, 0.0, 4.0)), k.mul(0.6)).toVar();
      const frac = uLvB.y.mul(step(1e-4, abs(F0.z.sub(F2.z)))).mul(step(0.5, fract(F0.z.add(F2.z).mul(3.7)))).mul(smoothstep(0.0, 0.3, F2.y.sub(F2.x)).mul(0.4).add(0.35)).toVar();
      frac.assign(max(frac, uLvB.y.mul(float(1.0).sub(smoothstep(0.0, qpx.add(0.012), F0.y.sub(F0.x)))).mul(step(0.5, fract(F0.z.add(F0.w).mul(3.7))))));
      const white = mix(blue.mul(1.6), uLvK1, fol.mul(0.35).add(0.55));
      col.assign(mix(col, white, fol));
      col.assign(mix(col, mix(blue.mul(1.8), vec3(0.9, 0.95, 1.0), float(0.65).sub(bd.mul(0.25))), dpSat(bub.mul(0.75))));
      col.assign(mix(col, vec3(0.75, 0.88, 1.0), dpSat(frac.mul(0.45))));
      col.assign(mix(col, uLvK2, cb));
      color.assign(col);
      rough.assign(uLvC.x.add(fol.mul(0.2)));
      // (what is seen through: clear ice only, bluer the longer the path)
      clear.assign(vec4(vec3(0.04, 0.22, 0.5).mul(float(1.0).sub(thick).mul(0.6).add(0.7)),
        min(0.9, uLvC.y.mul(1.3)).mul(float(1.0).sub(fol.mul(0.85))).mul(float(1.0).sub(dpSat(bub.add(frac)).mul(0.6))).mul(float(1.0).sub(cb))));
      gl = glint(12.0, 0.25);
    } else if (kind === 'hoarfrost') {
      // (the dark ground below; the crystals white, blue-grey in their shade, glinting)
      const gr = uLvK1.mul(vnoise3(p.mul(k).mul(0.8)).mul(0.5).add(0.75));
      const fr = mix(uLvK0, uLvK2, float(1.0).sub(cb).mul(0.4).add(crevice.mul(0.3))).toVar();
      // (a fine rime of crystals too small to draw, a speckle where the clumps are thick, a grey bloom from afar)
      const cell = floor(q.mul(16.0)).toVar();
      const dust = uLvB.y.mul(smoothstep(0.15, 0.8, ce.x)).mul(mix(0.35, smoothstep(0.3, 0.1, length(fract(q.mul(16.0)).sub(0.2).sub(vec2(hash21(cell), hash21(cell.add(7.7))).mul(0.6)))),
        float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(16.0)))));
      // (each crystal a shade of its own, bluer and clearer toward its tip)
      fr.mulAssign(fract(cid.mul(7.3)).mul(0.3).add(0.82));
      fr.assign(mix(fr, uLvK2.mul(0.9), cb.mul(0.35).mul(cb)));
      const cover = max(ca, dust.mul(0.6)).toVar();
      color.assign(mix(gr, fr, cover));
      rough.assign(mix(0.8, uLvC.x, cover));
      gl = glint(14.0, 0.5);
      gl.gk.mulAssign(cover);
    } else if (kind === 'permafrost') {
      // (dark silt, a shade apart in layers; the ice clear and bluish-grey, glossy; the stones; rime on the silt)
      const soil = uLvK0.mul(ce.x.mul(0.16).add(0.92)).mul(vnoise3(vec3(q.x.mul(0.3), q.y.mul(3.0), 1.0)).mul(0.3).add(0.85));
      // (the ice: clear, so dark with the silt behind it, streaked with white bubble trains along the lens)
      const ice = mix(uLvK1.mul(0.35), uLvK1.mul(0.9), smoothstep(0.35, 0.85, vnoise3(vec3(q.x.mul(0.6), q.y.mul(12.0), 4.0)))).mul(vnoise3(p.mul(k).mul(6.0)).mul(0.4).add(0.8));
      const st = uLvK2.mul(fract(cid.mul(7.3)).mul(0.5).add(0.75));
      const col = mix(soil, st, cb).toVar();
      // (rime: fine white specks on the silt, thicker on its proud lumps)
      const rc = lvCell2(q.mul(30.0)).toVar();
      const rime = uLvB.z.mul(smoothstep(0.3, 0.12, length(rc.get('o')))).mul(step(float(0.55).sub(ce.x.sub(0.5).mul(0.3)), fract(rc.get('f').z.mul(5.7))))
        .mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(30.0)))).mul(float(1.0).sub(ca)).toVar();
      col.assign(mix(col, vec3(0.9, 0.92, 0.95), rime.mul(0.85)));
      color.assign(mix(col, ice, ca));
      rough.assign(mix(uLvC.x, 0.12, ca));
      gl = glint(20.0, 0.3);
      gl.gk.mulAssign(max(ca, rime));
    } else if (kind === 'lake') {
      // (dark ice, deep and clear, looked into along the refracted view (Snell, index 1.31): bubbles caught at two
      // depths, flattened discs, smaller and dimmer and bluer the deeper they lie, gathered in stacks over the seeps;
      // the cracks white planes leaning down into the sheet, read at two depths, so a crack is a bright band that fades
      // as it goes down and slides against its surface line as the slab turns (parallax); the snow only on top)
      const rv = refract(v.negate(), n, 0.76).toVar();
      const dn = max(dot(rv, n).negate(), 0.3).toVar();
      const col = uLvK0.mul(vnoise3(vec3(q.mul(0.3), 2.0)).mul(0.4).add(0.75)).toVar();
      const bub = float(0.0).toVar();
      const seep = smoothstep(0.42, 0.68, vnoise3(vec3(q.mul(0.9), 3.0))).toVar();
      for (let l = 0; l < 2; l++) {
        const dz = 0.03 + 0.12 * l, sc = 7.0 - 1.5 * l;
        const bp = p.add(rv.mul(dz).div(dn));
        const B = lvCell2(lvPlane(bp).mul(k).mul(sc).add(l * 17.0)).get('f').toVar();
        const fz = fract(B.z.mul(7.3));
        const r = fz.mul(fz).mul(0.25).add(0.05).toVar(), w = px.mul(0.6).mul(k).mul(sc).add(0.04).toVar();
        const ring = float(1.0).sub(smoothstep(0.0, w, abs(B.x.sub(r))));
        bub.assign(max(bub, uLvB.x.mul(1.3).mul(step(float(0.9).sub(seep.mul(0.55)), fract(B.z.mul(3.1))))
          .mul(float(1.0).sub(smoothstep(r, r.add(w), B.x)).mul(0.35).add(ring.mul(0.65))).mul(1.0 - 0.3 * l).mul(seep.mul(0.85).add(0.15))));
      }
      // (a crack is crossed between two depths where the cell nearest the ray changes, so a plane is a continuous band,
      // fading with depth by how far into the band the deep end lies; and its line at the surface)
      // (the surface's own crack lookup, kept by dpCellWarped from the relief, so it costs nothing)
      const C0 = dpCellWarped(vec3(lvTurn(lvPlane(p)), 3.0), k.mul(1.1)).toVar();
      const C2 = dpCellWarped(vec3(lvPlane(p.add(rv.mul(0.15).div(dn))).add(vec2(0.8, 0.6).mul(0.1)), 3.0), k.mul(1.1)).toVar();
      const plane = step(1e-4, abs(C0.z.sub(C2.z))).mul(step(0.35, fract(C0.z.add(C2.z).mul(3.7)))).mul(smoothstep(0.0, 0.25, C2.y.sub(C2.x)).mul(0.4).add(0.45)).toVar();
      plane.assign(max(plane, float(1.0).sub(smoothstep(0.0, px.mul(1.5).mul(k).add(0.05), C0.y.sub(C0.x))).mul(step(0.35, fract(C0.z.add(C0.w).mul(3.7))))));
      plane.mulAssign(uLvB.y);
      col.assign(mix(col, uLvK3, smoothstep(0.4, 0.8, vnoise3(vec3(q.mul(0.15), 6.0))).mul(0.4)));
      col.assign(mix(col, vec3(0.9, 0.95, 1.0), dpSat(bub.mul(0.8))));
      col.assign(mix(col, vec3(0.75, 0.85, 0.95), dpSat(plane.mul(0.45))));
      col.assign(mix(col, uLvK2, ca.mul(0.8)));
      const grain = smoothstep(0.3, 0.7, vnoise3(p.mul(k).mul(40.0)));
      col.assign(mix(col, uLvK1, max(cb.mul(grain.mul(0.45).add(0.55)), cc.mul(0.9))));
      color.assign(col);
      rough.assign(mix(uLvC.x, 0.8, max(cb, cc.mul(0.5))));
      gl = glint(20.0, 0.3);
      gl.gk.mulAssign(cb);
    } else if (kind === 'icicles') {
      // (clear ice, the dark rock seen through it: an icicle is a rough cylinder of ice, a lens across its width, so
      // the rock behind it is seen turned left for right and drawn in (the ray refracted through a cylinder: Hecht,
      // "Optics", 2002, ch. 5 on thick lenses), dimmed and a little blue; bright at its two edges, where the view meets
      // its surface at a grazing angle and is reflected (Fresnel), the ribs catching light across it; a milky core of
      // bubbles down its middle, in streaks and beads where they froze in (Chen & Morris 2013), fading toward the tip;
      // the drops clearest; frost on the rock)
      const rock = uLvK1.mul(vnoise3(vec3(q.mul(0.35), 1.7)).mul(0.7).add(0.6)).toVar();
      rock.assign(mix(rock, vec3(0.85, 0.9, 0.95), smoothstep(0.6, 0.75, dpLumps(p.mul(k).mul(3.0), px.mul(k).mul(3.0))).mul(0.2).mul(smoothstep(0.3, 0.1, cb)).mul(float(1.0).sub(ca))));
      // (the rock seen through is lit by the light the rock gets, not by the light on the icicle's curved face, which
      // the shader will apply; so it is darkened here by about what that face's light adds)
      const behind = uLvK1.mul(vnoise3(vec3(q.add(vec2(ce.z.mul(-2.2), 0.15)).mul(0.35), 1.7)).mul(0.9).add(0.5)).mul(vec3(0.3, 0.4, 0.5));
      // (a drop's rim is its own: bright at its edge, clear in its middle)
      const rim = select(cc.greaterThan(0.0), smoothstep(0.5, 0.0, cc), smoothstep(0.78, 0.98, cb)).toVar();
      const ice = mix(behind, uLvK0.mul(0.9), rim.mul(0.7).mul(rim).add(0.06)).toVar();
      const beads = smoothstep(0.35, 0.75, vnoise3(vec3(q.x.mul(9.0), q.y.mul(26.0), 4.0))).toVar();
      const core = uLvB.w.mul(float(1.0).sub(smoothstep(0.08, beads.mul(0.12).add(0.38), cb))).mul(beads.mul(0.55).add(0.45)).mul(float(1.0).sub(ce.y)).mul(float(1.0).sub(smoothstep(0.55, 0.95, ce.x))).toVar();
      ice.assign(mix(ice, uLvK2, core.mul(0.85)));
      // (the ledge: a sheet of clear ice on the rock, the rock dark through it, glossy)
      ice.assign(mix(ice, mix(rock.mul(vec3(0.7, 0.85, 1.0)), uLvK0, 0.25), ce.y));
      color.assign(mix(rock, ice, ca));
      rough.assign(mix(0.85, uLvC.x, ca));
      // (what the clear path adds is the room through the ice; here what lies behind is the dark rock, so it adds little)
      clear.assign(vec4(vec3(0.22, 0.28, 0.34), ca.mul(uLvC.y).mul(cc.mul(0.1).add(0.9)).mul(float(1.0).sub(core)).mul(float(1.0).sub(rim.mul(0.5)))));
      gl = glint(6.0, 0.4);
      gl.gk.mulAssign(ca);
    } else {
      // (dark ground; each stone milky, in shells: a white core where it grew dry and trapped air, then rings of clear
      // and milky ice from wet and dry growth (Pruppacher & Klett 1997, ch. 16), each ring's clear part showing the dark
      // wet ground under the stone, a clear rim; wet and glossy all over as it melts)
      const gr = uLvK1.mul(vnoise3(p.mul(k).mul(1.3)).mul(0.6).add(0.7)).mul(vnoise3(p.mul(k).mul(6.0)).mul(0.3).add(0.85)).toVar();
      const wob = vnoise3(p.mul(k).mul(8.0)).sub(0.5).toVar();
      const core = select(ca.greaterThan(0.0), float(1.0).sub(smoothstep(0.08, 0.5, cb.add(wob.mul(0.3)))), float(0.0));
      const ring = abs(fract(cb.mul(uLvB.z.mul(3.0).add(2.0)).add(wob.mul(0.15)).add(fract(cid.mul(7.0)))).sub(0.5)).mul(2.0);
      const milky = float(0.5).add(uLvB.z.mul(0.35).mul(smoothstep(0.2, 0.8, ring).sub(0.5))).mul(float(1.0).sub(smoothstep(0.55, 0.9, cb.add(wob.mul(0.15)))));
      // (the ground under the stone, wet and dark; its own pattern, not looked up again where the stone bends it, which
      // cost more than the line allows)
      const under = grWet(gr, 1.0).mul(0.5);
      const st = under.mul(vec3(0.8, 0.9, 1.0)).add(uLvK0.mul(0.05)).toVar();
      st.assign(mix(st, mix(uLvK0, uLvK2, 0.5).mul(fract(cid.mul(5.3)).mul(0.15).add(0.85)), milky));
      st.assign(mix(st, uLvK2.mul(fract(cid.mul(5.3)).mul(0.1).add(0.9)), core.mul(0.85)));
      color.assign(mix(gr, st, ca));
      rough.assign(mix(0.8, uLvC.x.mul(float(1.0).sub(uLvB.w.mul(0.7))), ca));
      gl = glint(8.0, 0.35);
      gl.gk.mulAssign(ca);
      const mw = float(0.0).toVar();
      If(ca.lessThan(1.0), () => {
        mw.assign(float(1.0).sub(ca).mul(max(ce.y.mul(uLvB.w.mul(0.5).add(0.5)), uLvB.w.mul(0.6).mul(smoothstep(0.4, 0.7, vnoise3(p.mul(1.4).add(2.0)))))));
      });
      color.assign(mix(color, grWet(color, 1.0).mul(0.7), mw));
      rough.assign(mix(rough, 0.2, float(1.0).sub(ca).mul(ce.y).mul(uLvB.w)));
      color.mulAssign(float(1.0).sub(lvContact(p, n, 0.03).mul(0.5)));
    }
    return FzLook(grWet(color, uLvC.w), rough, gl.gn, gl.gk, clear);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'FzLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'FzLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf, lvFlash: g.lvFlash };
}
