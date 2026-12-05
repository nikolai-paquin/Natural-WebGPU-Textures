// Cloth that is not a plain interlacing of two yarns, in TSL: the same functions as TEXTILE in ../glsl/textile.ts,
// function for function and under the same names, checked against them by the parity harness
// (packages/core/test/parity/textile.parity.ts). Corduroy's wales of cut pile, felt's matted fibres, the hexagonal
// net of tulle and the motifs of lace on it, sequins sewn in overlapping rows, satin-stitch embroidery on a linen
// ground, a quilt's stitched pillows and terry's loops. Each is worked out per pixel in the cloth's UVs (world units,
// as the woven cloth's are: tsl/cloth.ts), one kind built by its argument, and gives the shared depth layer
// (tsl/depth.ts) one height (x the large relief, carried by the drape's mesh; y the fine relief, marched) so the pile,
// loops, cords, stitches and pillows stand up, shade each other and cast their own shadow.
//
// Sources (written for this project from them, no third-party shader code):
// - Corduroy: a cut pile, shaded as velvet's is in fabric/node.ts (Ashikhmin, Premoze & Shirley, "A Microfacet-based
//   BRDF Generator", SIGGRAPH 2000: dark looked into, bright at a slant), ridged into wales with a round crest and a
//   narrow groove where the ground weave shows (the cloth's construction as in Hatch, "Textile Science", 1993). Worn
//   corduroy has its pile crushed flat and pale along the crests first.
// - Felt: fibres matted every way, as short streaks of value noise stretched along a few random directions at three
//   scales (fibre-like noise after Perlin, "An Image Synthesizer", SIGGRAPH 1985, stretched; the felted look as in
//   Schröder, Zinke & Klein, "Image-Based Reverse Engineering and Visual Prototyping of Woven Cloth", 2015, for the
//   way loose fibre layers scatter), with the soft lumps of uneven density.
// - Tulle: bobbinet, a net of hexagonal meshes (the standard hexagonal tiling, two offset rectangular lattices and the
//   nearer centre), its threads round in section; the holes are cut by the same dithered test as open cloth
//   (tsl/cloth.ts, after Jimenez's interleaved gradient noise, SIGGRAPH 2014), at a distance an even screen.
// - Lace: flowers of dense cloth stitch on that net, outlined by a raised cord (the cordonnet of needle and bobbin
//   lace), their petals a polar rose r = a + b |cos(n θ / 2)|.
// - Sequins: discs sewn in rows, each hanging over the one below and the one beside it (the order of overlapping
//   scales), each a little tilted so it catches the light alone: a metallic mirror whose spread of normals turns to
//   roughness once the discs are under a pixel (Toksvig, "Mipmapping Normal Maps", JGT 2005).
// - Embroidery: padded satin stitch (parallel floss laid across each petal, a domed padding under it), fishbone
//   stitch on the leaves, stem stitch, French knots, on a plain-weave ground; the floss's highlight runs along it.
// - Quilted: two layers and wadding stitched in a diamond grid, the wadding puffing each diamond into a pillow
//   (sin u sin v, raised to a power below one so the pillows are full and the seams sharp), the cloth puckered in
//   fine wrinkles across the seams, the stitches dashes along them.
// - Terry: uncut loops of yarn standing up from the ground, each seen from above as a ring tilted its own way, two
//   offset rows of them per cell (Worley-style search over the four nearest cells, "A Cellular Texture Basis Function",
//   SIGGRAPH 1996).
//
// How V1's GLSL maps onto this file:
//  - V1's defines (TX_CORD, TX_FELT, TX_NET with TX_LACE, TX_SEQ, TX_EMB, TX_QUILT, TX_TERRY) are textileFns()'s
//    `kind`: only that kind's code is built.
//  - V1's global txSide (-1 on a back face, so the back sees the large relief inverted) cannot be read inside a WGSL
//    function: textileHeight here is V1's front face, as the woven cloth's clothHeight is (tsl/cloth.ts).
//  - Loops whose passes seed a noise or a hash (felt's three scales, the embroidery's petals and leaves, terry's two
//    rows of four cells) stay WGSL loops, each pass's seed worked out from the loop's index; the sequins' 3 x 2 search
//    in the rows (no hash of the pass) is written out, the first disc found kept as V1's.
//  - Terry's exp(-pow(x, 2.0)) and the net's pow(x, 2.0) are x * x: pow of a negative base is undefined in GLSL and
//    WGSL alike.
// Cost per pixel of textileHeight: corduroy 2 vnoise; felt 8 vnoise; net 1 hex lookup (lace adds a few
// trigonometric calls); sequins up to 6 disc tests and 4 hash21; embroidery 5 petals, 2 leaves and a stem, 3 vnoise
// and a plain weave; quilted 2 sines and 2 vnoise and a weave; terry 8 loop tests, 3 hash21 each. No textures.
import { Fn, Loop, If, float, int, vec2, vec3, dot, floor, fract, mix, mod, step, smoothstep, min, max, abs, sqrt, pow, exp, sin, cos, atan, length, normalize, select, sign, struct } from 'three/tsl';
import { hash21, vnoise } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** The textile's uniforms, named as V1's (glsl/textile.ts says what each holds). */
export interface TxUniforms { uTxA: N; uTxB: N; uTxC: N; uTxK0: N; uTxK1: N; uTxK2: N; uTxK3: N; uTxK4: N; uTxK5: N; uTxK6: N }

export type TxKind = 'corduroy' | 'felt' | 'tulle' | 'lace' | 'sequins' | 'embroidery' | 'quilted' | 'terry';

/** V1's struct Tx: the cloth at a point. */
export const Tx = struct({
  color: 'vec3', rough: 'float', metal: 'float', fibre: 'vec2', aniso: 'float', pile: 'float', h: 'float', mac: 'float', cover: 'float',
}, 'Tx') as N;

// (V1's txRot(a) * p: mat2(c, s, -s, c), columns, times p)
const txRot = (a: N, p: N): N => { const c: N = cos(a), s: N = sin(a); return (vec2 as N)(c.mul(p.x).sub(s.mul(p.y)), s.mul(p.x).add(c.mul(p.y))); };
const txKeep = (foot: N): N => float(1.0).sub(smoothstep(0.25, 0.6, foot));

// A plain weave of round yarns, g in threads: x its height (0 the gaps, 1 a crown), y 1 where the warp is up.
export const txWeave = Fn(([g, foot]: N[]) => {
  const c: N = floor(g).toVar(), f: N = fract(g).sub(0.5).toVar();
  const up = mod(c.x.add(c.y), 2.0).toVar();
  const a = select(up.greaterThan(0.5), f.x, f.y).toVar(), s = select(up.greaterThan(0.5), f.y, f.x);
  const h = sqrt(max(float(1.0).sub(a.mul(a).mul(3.6)), 0.0)).mul(cos(s.mul(3.1416)).mul(0.45).add(0.55));
  return vec2(mix(0.55, h, txKeep(foot)), up);
}).setLayout({ name: 'txWeave', type: 'vec2', inputs: [V2('g'), F('foot')] }) as N;

// The hexagonal mesh at q (cells one unit apart): x the distance in from its edge (0 on it, 0.5 at the centre), yz its
// centre (an id).
export const txHex = Fn(([q]: N[]) => {
  const s = vec2(1.0, 1.7320508), h = s.mul(0.5);
  const a = mod(q, s).sub(h).toVar(), b = mod(q.sub(h), s).sub(h).toVar();
  const g = select(dot(a, a).lessThan(dot(b, b)), a, b).toVar(), ag = abs(g).toVar();
  return vec3(float(0.5).sub(max(dot(ag, vec2(0.5, 0.8660254)), ag.x)), q.sub(g));
}).setLayout({ name: 'txHex', type: 'vec3', inputs: [V2('q')] }) as N;

/** The textile's functions for one kind. */
export function textileFns(kind: TxKind, u: TxUniforms) {
  const { uTxA, uTxB, uTxC, uTxK0, uTxK1, uTxK2, uTxK3, uTxK4, uTxK5 } = u;
  const net = kind === 'tulle' || kind === 'lace';

  // The cloth at uv (UV units), px the pixel's footprint there.
  const txAt = Fn(([uv, px]: N[]) => {
    const S = uTxA.x, foot = px.mul(S).toVar(), keep = txKeep(foot).toVar();
    const color = vec3(uTxK0).toVar(), rough = float(1.0).toVar(), metal = float(0.0).toVar(), fibre = vec2(0.0, 1.0).toVar();
    const aniso = float(0.0).toVar(), pile = float(0.0).toVar(), h = float(0.5).toVar(), mac = float(0.0).toVar(), cover = float(1.0).toVar();
    const vary = uTxB.x;
    if (kind === 'corduroy') {
      // Wales along v: a round crest of pile, a narrow groove between where the ground weave shows.
      const q = uv.mul(S).toVar();
      const id = floor(q.x).toVar(), gw = uTxB.w.mul(0.1).add(0.06).toVar();
      const x = fract(q.x).sub(0.5).div(float(0.5).sub(gw)).toVar(), crest = pow(max(float(1.0).sub(x.mul(x)), 0.0), 0.5).toVar();
      const groove = smoothstep(0.92, 1.12, abs(x)).toVar();
      // (the cut tufts: about ten across a wale, stippled; crushed flat and pale in worn patches along the crests)
      const tk = float(1.0).sub(smoothstep(0.03, 0.08, foot)), tuft = mix(0.5, vnoise(q.mul(vec2(10.0, 12.0)).add(id.mul(3.7))), tk).toVar();
      const worn = uTxC.x.mul(smoothstep(0.35, 0.75, vnoise(q.mul(vec2(0.6, 0.04)).add(2.0)))).mul(smoothstep(0.4, 0.9, crest)).toVar();
      const top = min(crest.mul(0.7).add(0.3), float(1.0).sub(worn.mul(0.3))).add(uTxA.y.mul(0.14).mul(tuft.sub(0.5)).mul(float(1.0).sub(worn)));
      h.assign(mix(0.6, mix(top, 0.2, groove), keep));
      const c = uTxK0.mul(vary.mul(0.3).mul(hash21(vec2(id, 1.3)).sub(0.5)).add(1.0)).mul(tuft.sub(0.5).mul(0.18).add(1.0)).toVar();
      c.assign(mix(c, min(c.mul(1.5).add(0.05), vec3(1.0)), worn.mul(0.6)));
      color.assign(mix(mix(c, uTxK1.mul(0.55), groove), uTxK0.mul(float(1.0).sub(gw.mul(0.25))), float(1.0).sub(keep)));
      pile.assign(uTxA.y.mul(float(1.0).sub(groove)).mul(float(1.0).sub(worn.mul(0.7))));
      rough.assign(0.9); fibre.assign(vec2(0.0, 1.0)); aniso.assign(uTxB.y.mul(0.25));
    }
    if (kind === 'felt') {
      // Fibres matted every way: ridged streaks of noise along three directions, at three scales.
      const q = uv.mul(S).toVar();
      const m = float(0.0).toVar(), a = float(0.5).toVar(), f = float(1.0).toVar();
      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
        const fi: N = float(i).toVar();
        const r: N = txRot(fi.mul(2.1).add(0.7), q).mul(f).toVar();
        const n: N = vnoise(r.mul(vec2(1.0, 3.5)).add(fi.mul(13.0))), n2: N = vnoise(txRot(float(1.3), r).mul(vec2(3.5, 1.0)).add(7.0));
        const k: N = float(1.0).sub(smoothstep(0.25, 0.6, foot.mul(f).mul(6.0)));
        m.addAssign(a.mul(mix(0.5, max(float(1.0).sub(abs(n.mul(2.0).sub(1.0))), float(1.0).sub(abs(n2.mul(2.0).sub(1.0)))), k)));
        f.mulAssign(2.3); a.mulAssign(0.5);
      });
      m.divAssign(0.875);
      // (uneven density: soft lumps a few centimetres across, and the fibres' colour mottled with them)
      const lump = vnoise(uv.mul(3.0).add(5.0)).mul(0.6).add(vnoise(uv.mul(9.0).add(1.0)).mul(0.4)).toVar();
      mac.assign(lump.sub(0.5).mul(0.8));
      h.assign(m.sub(0.6).mul(0.9).add(0.5));
      // (flecks: now and then a fibre of the paler colour, a streak a few fibres long, faded once under a pixel)
      const fr = txRot(vnoise(q.mul(0.2)).mul(2.0).add(0.9), q).mul(0.5).toVar();
      const fn = vnoise(fr.mul(vec2(1.0, 8.0)).add(3.0)).toVar();
      const fl = smoothstep(0.9, 0.98, float(1.0).sub(abs(fn.mul(2.0).sub(1.0)))).mul(smoothstep(0.55, 0.7, vnoise(q.mul(0.3).add(9.0))))
        .mul(float(1.0).sub(smoothstep(0.1, 0.3, foot.mul(4.0))));
      const cloud = vnoise(uv.mul(22.0).add(2.0));
      color.assign(mix(uTxK0.mul(lump.mul(0.28).add(0.86)).mul(cloud.mul(0.2).add(0.9)).mul(m.sub(0.5).mul(0.34).mul(keep).add(0.88)), uTxK1, vary.mul(fl)));
      pile.assign(uTxA.y.mul(0.4)); rough.assign(0.95);
    }
    if (net) {
      // The net: hexagonal meshes stretched a little lengthwise, round threads along their edges, thicker where they
      // cross and twist at the corners.
      const q = uv.mul(S).mul(vec2(1.0, 0.87));
      const hx = txHex(q).toVar();
      const tw = mix(0.12, 0.04, uTxB.w).toVar(), aa = foot.add(0.02).toVar();
      const onT = float(1.0).sub(smoothstep(tw.sub(aa), tw.add(aa), hx.x)).toVar();
      const fz = float(0.5).sub(tw).div(0.5), far = float(1.0).sub(fz.mul(fz));
      const hz = hx.x.div(tw), hT = sqrt(max(float(1.0).sub(hz.mul(hz)), 0.0)).toVar();
      cover.assign(mix(far, onT, float(1.0).sub(smoothstep(0.3, 0.6, foot))));
      h.assign(mix(0.55, hT.mul(0.45).mul(onT).add(0.3), keep));
      color.assign(uTxK0.mul(hT.mul(0.12).add(0.92)));
      rough.assign(0.7); aniso.assign(0.0);
      if (kind === 'lace') {
        // Lace: flowers of dense cloth stitch on the net, five to eight petals, each outlined by a raised cord.
        const mq0 = uv.mul(S).mul(0.085).toVar();
        const mq = vec2(mq0.x.add(mod(floor(mq0.y), 2.0).mul(0.5)), mq0.y).toVar();
        const mc = floor(mq).toVar(), mf = txRot(hash21(mc).mul(6.2832), fract(mq).sub(0.5)).toVar();
        const n = floor(hash21(mc.add(7.0)).mul(3.0)).add(5.0).toVar(), r = length(mf).toVar(), th = atan(mf.y, mf.x).toVar();
        const size = uTxB.z.mul(0.2).add(0.25);
        const petal = size.mul(abs(cos(n.mul(0.5).mul(th))).mul(0.45).add(0.55)).toVar();
        const d = r.sub(petal).toVar(), mfoot = foot.mul(0.085).toVar(), ma = mfoot.add(0.004).toVar();
        const inside = float(1.0).sub(smoothstep(ma.negate(), ma, d)).toVar();
        // (the open eye at the centre, net showing through, ringed by its own cord; veins of cord down each petal)
        const eye = hash21(mc.add(2.0)).mul(0.03).add(0.06).toVar(), hole = float(1.0).sub(smoothstep(eye.sub(ma), eye.add(ma), r));
        const cw = 0.014;
        const cord = max(float(1.0).sub(smoothstep(ma.negate().add(cw), ma.add(cw), abs(d))), float(1.0).sub(smoothstep(ma.negate().add(cw), ma.add(cw), abs(r.sub(eye))))).toVar();
        const vein = float(1.0).sub(smoothstep(0.004, ma.add(0.006), abs(sin(n.mul(0.5).mul(th).add(1.5708))).mul(r))).mul(step(eye, r)).mul(step(r, petal.mul(0.8)));
        cord.assign(max(cord, vein.mul(0.7).mul(inside)));
        const solid = inside.mul(float(1.0).sub(hole)).toVar();
        // (cloth stitch: a fine close weave of the lace thread)
        const cs = txWeave(uv.mul(S).mul(2.2), foot.mul(2.2)).toVar();
        const mk = float(1.0).sub(smoothstep(0.3, 0.6, mfoot.mul(8.0))).toVar();
        cover.assign(max(cover, max(solid, cord)));
        h.assign(mix(h, mix(0.6, cs.x.mul(0.2).add(0.45), mk), solid));
        h.assign(mix(h, 0.95, cord.mul(mk)));
        color.assign(mix(color, uTxK0.mul(cs.x.mul(0.1).add(0.95)), solid));
        color.assign(mix(color, min(uTxK0.mul(1.12).add(0.03), vec3(1.0)), cord.mul(mk)));
      }
    }
    if (kind === 'sequins') {
      // Sequins in rows, each over the one below and the one to its left; the first disc found covering the point, in
      // that order, is the one seen.
      const q = uv.mul(S).toVar();
      const j = floor(q.y).toVar(), R = 0.64;
      const o = vec2(9.0).toVar(), cell = vec2(0.0).toVar();
      for (const dj of [1, 0, -1]) {
        const row = j.add(dj).toVar(), off = mod(row, 2.0).mul(0.5).toVar(), cx = floor(q.x.sub(off)).toVar();
        for (const dc of [1, 0]) {
          const c = vec2(cx.add(dc), row).toVar(), oo = q.sub(c.add(vec2(off.add(0.5), 0.5))).toVar();
          If(o.x.greaterThan(8.0).and(dot(oo, oo).lessThan(R * R)), () => { o.assign(oo); cell.assign(c); });
        }
      }
      const on = step(o.x, 8.0).toVar(), r = length(o).toVar();
      const h1 = hash21(cell.add(0.7)), h2 = hash21(cell.add(5.1)), h3 = hash21(cell.add(9.3)).toVar();
      // (each disc tilted its own way, the lower and left part lifted where it lies over its neighbours)
      const tilt = vec2(h1, h2).sub(0.5).mul(1.1).add(vec2(-0.25, -0.35));
      const hole = float(1.0).sub(smoothstep(0.08, 0.12, r)).toVar();
      const disc = float(0.6).add(dot(o, tilt).mul(0.45)).sub(smoothstep(R - 0.1, R, r).mul(0.12));
      const g = txWeave(uv.mul(S).mul(6.0), foot.mul(6.0)).toVar();
      h.assign(mix(0.55, mix(g.x.mul(0.2).add(0.12), mix(disc, 0.25, hole), on), keep));
      const mt = select(h3.lessThan(0.5), uTxK3, select(h3.lessThan(0.8), uTxK4, uTxK5)).mul(hash21(cell.add(2.2)).mul(0.3).mul(vary).add(0.85)).toVar();
      const m = on.mul(float(1.0).sub(hole)).toVar();
      color.assign(mix(mix(uTxK1, mt, m), mix(mt, uTxK1, 0.06), float(1.0).sub(keep)));
      color.assign(mix(color, uTxK2, on.mul(hole).mul(0.8).mul(keep)));
      metal.assign(mix(m, 0.94, float(1.0).sub(keep)));
      // (far off, the discs' spread of tilts becomes a broad, sparkling sheen rather than single flashes)
      rough.assign(mix(mix(0.8, float(1.0).sub(uTxB.y).mul(0.25).add(0.12), m), 0.42, smoothstep(0.15, 0.7, foot)));
    }
    if (kind === 'embroidery') {
      // A flower in padded satin stitch on each repeat, French knots at its heart, a stem in stem stitch and two
      // leaves in fishbone, on a plain-weave linen ground.
      const g = txWeave(uv.mul(110.0), px.mul(110.0)).toVar();
      h.assign(g.x.mul(0.22).add(0.3));
      color.assign(uTxK1.mul(g.x.mul(0.12).add(0.9)).mul(vary.mul(0.15).mul(vnoise(uv.mul(vec2(110.0, 3.0))).sub(0.5)).add(1.0)));
      rough.assign(0.85); fibre.assign(select(g.y.greaterThan(0.5), vec2(0.0, 1.0), vec2(1.0, 0.0)));
      const q0 = uv.mul(S).toVar();
      const q = vec2(q0.x.add(mod(floor(q0.y), 2.0).mul(0.5)), q0.y).toVar();
      const c = floor(q).toVar();
      const ang = hash21(c).sub(0.5).mul(1.0).toVar(), sz = hash21(c.add(3.1)).mul(0.3).mul(uTxB.z.add(0.5)).add(0.85).toVar();
      const f = txRot(ang, fract(q).sub(0.5)).div(sz).toVar(), fc = f.sub(vec2(0.0, 0.1)).toVar();
      const tw = 0.028, mf = foot.div(sz).toVar(), ek = float(1.0).sub(smoothstep(0.02, 0.05, mf)).toVar();
      const best = float(0.0).toVar(), hh = float(0.0).toVar(), col = vec3(0.0).toVar(), dir = vec2(1.0, 0.0).toVar();
      const ply = (s: N): N => sqrt(max(float(1.0).sub(s.mul(s)), 0.0));
      Loop({ start: int(0), end: int(5), type: 'int', condition: '<' }, ({ i }: N) => {
        const fk: N = float(i).toVar();
        const a: N = fk.mul(1.2566).add(0.3).add(hash21(c.add(fk)).mul(0.4)).toVar();
        const uu: N = vec2(cos(a), sin(a)).toVar(), v: N = vec2(uu.y.negate(), uu.x).toVar();
        const al: N = dot(fc, uu).sub(0.12).toVar(), ac: N = dot(fc, v).toVar(), e: N = al.mul(al).div(0.0081).add(ac.mul(ac).div(0.0025)).toVar();
        If(e.lessThan(1.0).and(float(1.0).sub(e).greaterThan(best)), () => {
          best.assign(float(1.0).sub(e));
          // (satin stitch: floss laid across the petal, side by side along it)
          const s: N = fract(al.div(tw)).mul(2.0).sub(1.0).toVar();
          hh.assign(float(0.62).add(sqrt(float(1.0).sub(e)).mul(0.28)).add(ek.mul(0.1).mul(ply(s))));
          col.assign(uTxK3.mul(ek.mul(0.16).mul(ply(s)).add(0.86)).mul(float(1.0).sub(float(i.bitAnd(1)).mul(0.15).mul(vary))));
          dir.assign(v);
        });
      });
      // (the leaves, either side of the stem, in fishbone stitch: slanted floss meeting at a centre vein)
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const sd: N = float(i).mul(2.0).sub(1.0).toVar();
        const o: N = f.sub(vec2(sd.mul(0.03), sd.mul(0.05).sub(0.26))).toVar(), uu: N = normalize(vec2(sd, 0.85)).toVar(), v: N = vec2(uu.y.negate(), uu.x).toVar();
        const al: N = dot(o, uu).sub(0.09).toVar(), ac: N = dot(o, v).toVar(), e: N = al.mul(al).div(0.0072).add(ac.mul(ac).div(0.0016)).toVar();
        If(e.lessThan(1.0).and(float(1.0).sub(e).greaterThan(best)), () => {
          best.assign(float(1.0).sub(e));
          const fd: N = normalize(uu.mul(0.7).add(v.mul(sign(ac)).mul(0.7))).toVar();
          const s: N = fract(dot(o, vec2(fd.y.negate(), fd.x)).div(tw)).mul(2.0).sub(1.0).toVar();
          hh.assign(float(0.6).add(sqrt(float(1.0).sub(e)).mul(0.22)).add(ek.mul(0.1).mul(ply(s))).sub(float(1.0).sub(smoothstep(0.0, 0.008, abs(ac))).mul(0.12)));
          col.assign(uTxK5.mul(ek.mul(0.18).mul(ply(s)).add(0.85)));
          dir.assign(fd);
        });
      });
      // (the stem: stem stitch, short slanted stitches overlapping along a gentle curve)
      const sx = f.x.sub(sin(f.y.mul(7.0)).mul(0.035)).toVar(), sw = 0.014;
      If(abs(sx).lessThan(sw).and(f.y.lessThan(0.02)).and(f.y.greaterThan(-0.44)).and(best.lessThan(0.2)), () => {
        const s = fract(f.y.add(sx.mul(1.5)).div(0.035)).mul(2.0).sub(1.0).toVar(), x = sx.div(sw).toVar();
        best.assign(1.0); hh.assign(float(0.6).add(sqrt(float(1.0).sub(x.mul(x))).mul(0.25).mul(ek.mul(0.3).mul(ply(s)).add(0.7))));
        col.assign(uTxK2.mul(ek.mul(0.2).mul(ply(s)).add(0.85))); dir.assign(normalize(vec2(0.5, 1.0)));
      });
      // (French knots: tight round knots crowded at the flower's heart)
      const rc = length(fc).toVar();
      If(rc.lessThan(0.055), () => {
        const kq = fc.mul(45.0), kc = floor(kq).toVar();
        const kf = fract(kq).sub(0.5).sub(vec2(hash21(kc.add(c)), hash21(kc.add(c).add(4.0))).sub(0.5).mul(0.3)).toVar();
        const kn = sqrt(max(float(1.0).sub(dot(kf, kf).mul(4.0)), 0.0));
        const km = mix(0.6, kn, ek).toVar();
        best.assign(1.0); hh.assign(float(0.72).add(km.mul(0.25).mul(float(1.0).sub(smoothstep(0.045, 0.055, rc)))));
        col.assign(uTxK4.mul(km.mul(0.3).add(0.75))); dir.assign(normalize(kf.add(1e-4)));
      });
      const on = smoothstep(0.0, mf.mul(0.3).add(0.05), best).mul(step(1e-4, best)).toVar();
      h.assign(mix(h, hh, on));
      color.assign(mix(color, col, on));
      rough.assign(mix(rough, float(0.55).sub(uTxB.y.mul(0.25)), on));
      fibre.assign(normalize(mix(fibre, txRot(ang.negate(), dir), on).add(1e-4)));
      aniso.assign(on.mul(uTxB.y).mul(0.8));
      h.assign(mix(0.45, h, keep));
    }
    if (kind === 'quilted') {
      // Diamonds of wadding between stitched seams, each puffed into a pillow; fine wrinkles across the seams.
      const d = vec2(uv.x.add(uv.y), uv.y.sub(uv.x)).mul(0.70710678).mul(S).toVar(), fq = fract(d).toVar();
      const pil = pow(max(sin(fq.x.mul(3.1416)).mul(sin(fq.y.mul(3.1416))), 0.0), 0.5).toVar();
      const e = min(fq, vec2(1.0).sub(fq)).toVar();
      const el = min(e.x, e.y).toVar(), along = select(e.x.lessThan(e.y), d.y, d.x).toVar();
      const sk = float(1.0).sub(smoothstep(0.1, 0.3, foot.mul(20.0)));
      const stitch = float(1.0).sub(smoothstep(0.006, foot.add(0.012), el)).mul(step(0.4, fract(along.mul(16.0)))).mul(sk).toVar();
      const wr = sin(along.mul(70.0).add(vnoise(d.mul(8.0)).mul(5.0))).mul(exp(el.mul(-14.0))).mul(float(1.0).sub(pil.mul(0.5)));
      const g = txWeave(uv.mul(160.0), px.mul(160.0)).toVar();
      mac.assign(pil.sub(0.6).mul(1.6).mul(uTxA.w));
      h.assign(float(0.45).add(g.x.mul(0.22).mul(float(1.0).sub(stitch))).add(wr.mul(0.18).mul(float(1.0).sub(smoothstep(0.3, 0.6, foot.mul(10.0))))).add(stitch.mul(0.25)));
      color.assign(uTxK0.mul(g.x.mul(0.1).add(0.94)).mul(vary.mul(0.2).mul(vnoise(uv.mul(2.0)).sub(0.5)).add(1.0)));
      color.assign(mix(color, uTxK2, stitch));
      rough.assign(0.75); fibre.assign(select(g.y.greaterThan(0.5), vec2(0.0, 1.0), vec2(1.0, 0.0))); aniso.assign(uTxB.y.mul(0.4));
    }
    if (kind === 'terry') {
      // Uncut loops: in each cell two rings of yarn standing up, each tilted its own way; the highest one is seen.
      const q = uv.mul(S).toVar();
      const best = float(0.0).toVar(), id = float(0.0).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<', name: 'tl' } as N, ({ tl: l }: N) => {
        const fl: N = float(l).toVar();
        const ql: N = q.add(vec2(0.5, 0.37).mul(fl)).toVar(), b: N = floor(ql.sub(0.5)).toVar();
        Loop({ start: int(0), end: int(4), type: 'int', condition: '<', name: 'ti' } as N, ({ ti: i }: N) => {
          const ij: N = vec2(float(i.bitAnd(1)), float(i.shiftRight(1))).toVar();
          const c: N = b.add(ij).add(fl.mul(17.0)).toVar();
          const h1: N = hash21(c).toVar(), h2: N = hash21(c.add(3.3)).toVar();
          const o: N = txRot(h1.mul(3.1416), ql.sub(b.add(ij).add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.45)))).toVar();
          const rr: N = length(o.mul(vec2(1.0, 1.6))), w = 0.11;
          const z: N = rr.sub(0.28).div(w).toVar();
          const ring: N = exp(z.mul(z).negate()).mul(hash21(c.add(8.1)).mul(0.25).add(0.75));
          const yarn: N = ring.mul(cos(atan(o.y, o.x).mul(2.0).add(h2.mul(6.0))).mul(0.15).add(0.85)).toVar();
          If(yarn.greaterThan(best), () => { best.assign(yarn); id.assign(h2); });
        });
      });
      h.assign(mix(0.55, best.mul(0.95).add(0.05), keep));
      color.assign(uTxK0.mul(mix(0.82, best.mul(0.5).add(0.55).mul(vary.mul(0.35).mul(id.sub(0.5)).add(1.0)), keep)));
      rough.assign(0.97); pile.assign(uTxA.y.mul(0.3));
    }
    return Tx(color, rough, metal, fibre, aniso, pile, h, mac, cover);
  }).setLayout({ name: 'txAt', type: 'Tx', inputs: [V2('uv'), F('px')] }) as N;

  // How much of the cloth there is at uv (only the net has holes), for the dithered cut and the shadow pass's.
  const txCover = (uv: N, px: N): N => (net ? txAt(uv, px).get('cover') : float(1.0));
  const txDither = (px: N): N => fract(fract(dot(px, vec2(0.06711056, 0.00583715))).mul(52.9829189));
  // The height the depth layer draws: x the large relief (V1's front face, see the top of this file), y the fine.
  const textileHeight = Fn(([p, px]: N[]) => {
    const t = txAt(p.xy, px).toVar();
    return vec2(t.get('mac').mul(0.5).add(0.5), t.get('h'));
  }).setLayout({ name: 'textileHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  return { txAt, txCover, txDither, textileHeight, net };
}
export type TextileFns = ReturnType<typeof textileFns>;
