// The cloth as a piece, around its yarns (tsl/weave.ts, tsl/knit.ts), in TSL: the same functions as CLOTH in
// ../glsl/cloth.ts, function for function and under the same names, checked against them by the parity harness
// (packages/core/test/parity/fabric.parity.ts). The creases and crumples of cloth that has been washed and handled,
// ironed fold lines, the cut edge fraying into loose threads, a stitched hem, open gaps you can see through, and the
// cloth's own marks of wear (pills, snagged yarns). Its height function, clothHeight, is the structure height the
// shared depth layer (tsl/depth.ts) draws: x the large relief (creases, folds, the hem's double layer), carried by the
// mesh where it is dense enough, y the yarns' relief, marched. Everything is read in the cloth's UVs, which are in
// world units (a UV unit is a unit of cloth).
//
// Crumple: a network of soft, irregular creases. Washed cloth dries with sharp fold lines and soft pillows between
// them; here each of three scales (about 40, 15 and 6 cm across) is a ridged noise (one minus the folded value noise,
// sharp where the noise crosses its middle: Musgrave's ridged multifractal, in Ebert et al., "Texturing and Modeling:
// A Procedural Approach", 1994/2003), stretched and turned so the creases run long and every way, its lookup warped by
// a coarser noise so they wander, and each crease made a ridge or a valley by a slow noise of its own. Pressed: a few
// straight, sharp fold lines, as left by an iron on a folded cloth. Fray: within `fray` of a cut edge the yarns that
// run along the edge have pulled out, so the crossing yarns hang free as a fringe, each to its own length, curling a
// little towards its end. Openness: where neither a warp nor a weft yarn covers, the cloth is a hole (cut out by a
// dithered test, after J. Jimenez's interleaved gradient noise, "Next Generation Post Processing in Call of Duty:
// Advanced Warfare", SIGGRAPH 2014, so partial cover at a distance becomes a fine even screen).
// Written for this project from the sources cited; no third-party shader code.
//
// How V1's GLSL maps onto this file:
//  - V1's #defines (CL_KNIT, CL_CRUMPLE, CL_PRESSED, CL_OPEN, CL_FRAY, CL_PILL, CL_PULL) are the options of clothFns().
//  - The loom's LM_YARNS and LM_COVER are its `yarns` and `cover` options: functions the loom entry hands in.
//  - V1's global clStitch, set by clFray, is a member of clFray's returned ClFray.
//  - V1's global clSide (-1 on a back face, so the back sees the large relief inverted) cannot be read inside a WGSL
//    function, and the shared depth layer has no per-face sign to hand it (see fabric/node.ts): clothHeight here is
//    V1's front face, as V1's bake was.
//  - clShapes is new: the yarns, edges and marks evaluated once at the marched point, read by both the height and the
//    colour (V1 evaluated the yarns once for each).
// Cost per pixel of clothHeight: the yarns' height (weave or knit) plus, when used, crumple 6 vnoise, pressed a few
// adds, the edges 4 hash21 and 1 vnoise, pills 1 hash21, pulls 2 hash21. Cut holes: a few smoothsteps.
import { Fn, Loop, float, int, vec2, vec4, dot, floor, fract, mix, step, smoothstep, min, max, abs, sqrt, cos, sin, atan, length, struct } from 'three/tsl';
import { hash21, vnoise } from './noise';
import { weave } from './weave';
import { knitFn } from './knit';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** The cloth's uniforms, named as V1's (fabric/material.ts says what each component holds). */
export interface ClUniforms {
  uWeavePattern: N; uWeaveThreads: N; uWeaveWarp: N; uWeaveWeft: N; uWeaveFleck: N; uWeaveShape: N; uWeaveFibre: N;
  uCloth: N; uClothEdge: N; uClothBox: N; uClothSides: N; uClothWear: N;
}

/** Which parts are built (V1's defines). */
export interface ClothOptions {
  /** 0 woven; 1 stockinette, 2 rib, 3 garter, 4 all purl (V1's CL_KNIT). */
  knit?: number;
  crumple?: boolean; pressed?: boolean; open?: boolean; fray?: boolean; pill?: boolean; pull?: boolean;
  /** The loom's yarns in place of the weave (V1's LM_YARNS: lmYarns(uv, foot, diagW) → Weave). */
  yarns?: (uv: N, foot: N, diagW: N) => N;
  /** The loom's holes (V1's LM_COVER: lmCover(uv, foot) → float). */
  cover?: (uv: N, foot: N) => N;
}

/** clFray's result: f = (in the fringe, thread cover, across position, in the hem); stitch: V1's clStitch. */
export const ClFray = struct({ f: 'vec4', stitch: 'float' }, 'ClFray') as N;
/** What the height and the colour share at the marched point: the yarns (V1's Weave, flattened), the height, the
 * fray and the marks. */
export const ClShapes = struct({
  color: 'vec3', yh: 'float', fibre: 'vec2', aniso: 'float', spread: 'float', hgt: 'vec2', fray: 'vec4', stitch: 'float',
  pill: 'float', pull: 'float', crumple: 'float',
}, 'ClShapes') as N;

// (V1's clRot(a) * p: mat2(c, s, -s, c), columns, times p)
const rot = (a: N, p: N): N => { const c: N = cos(a), s: N = sin(a); return (vec2 as N)(c.mul(p.x).sub(s.mul(p.y)), s.mul(p.x).add(c.mul(p.y))); };

/** The cloth's functions for one material. */
export function clothFns(o: ClothOptions, u: ClUniforms) {
  const knit = o.knit ?? 0;

  // The crumple's height at p (UV units), about -1 to 1, scales finer than the footprint px faded out. (Each scale's
  // noise is two lookups at a fifth apart, so value noise's flat facets do not show as patches; the crease's crest is
  // rounded a little, the fold of a cloth rather than of paper.)
  const clCrumple = Fn(([p, px]: N[]) => {
    const s = float(0.0).toVar(), a = float(0.5).toVar(), f = float(2.6).toVar();
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
      const fi: N = float(i).toVar();
      const q: N = rot(fi.mul(1.9).add(0.4), p).mul(f).toVar();
      q.addAssign(vec2(vnoise(q.mul(0.4).add(3.1)), vnoise(q.mul(0.4).add(8.3))).mul(0.7));
      const e: N = q.mul(vec2(0.5, 1.5)).add(fi.mul(17.0)).toVar();
      const n: N = vnoise(e).mul(0.6).add(vnoise(e.mul(1.23).add(5.0)).mul(0.4)), d: N = n.mul(2.0).sub(1.0).toVar();
      // (the ridge: 1 on the crease line, falling off quickly; soft pillows between)
      const r: N = float(1.0).sub(sqrt(d.mul(d).mul(5.0).add(0.01)));
      const sgn: N = smoothstep(0.3, 0.7, vnoise(q.mul(0.23).add(41.0))).mul(2.0).sub(1.0);
      s.addAssign(a.mul(sgn.mul(max(r, 0.0)).mul(1.3).add(d.mul(d).mul(0.8))).mul(float(1.0).sub(smoothstep(0.15, 0.45, px.mul(f).mul(1.6)))));
      f.mulAssign(2.5); a.mulAssign(0.42);
    });
    return s.sub(0.25);
  }).setLayout({ name: 'clCrumple', type: 'float', inputs: [V2('p'), F('px')] }) as N;

  // Ironed fold lines: the cloth once folded in three one way and in two the other, each fold a crisp ridge (rounded
  // at its crest, about a centimetre across) standing up where the iron pressed it, fading in and out along its length.
  const clPressed = Fn(([p]: N[]) => {
    const q: N = rot(float(0.03), p).toVar(), k = q.div(vec2(1.13, 0.94)).add(vec2(0.35, 0.25));
    const d = fract(k).sub(0.5).mul(vec2(1.13, 0.94)).div(vec2(0.012, 0.014)).toVar();
    const along = vec2(vnoise(vec2(q.y.mul(2.0), 1.0)), vnoise(vec2(q.x.mul(2.0), 4.0))).mul(0.4).add(0.6).toVar();
    return along.x.div(d.x.mul(d.x).add(1.0)).add(along.y.div(d.y.mul(d.y).add(1.0)));
  }).setLayout({ name: 'clPressed', type: 'float', inputs: [V2('p')] }) as N;

  // The cut edges: how far in from each cut edge the point lies, in UV units; the least of them and which way the
  // threads hanging there run (0 along u, from a side edge; 1 along v, from the top or bottom).
  const clEdge = Fn(([uv]: N[]) => {
    const B = u.uClothBox;
    const d = mix(vec4(9.0), vec4(uv.x.sub(B.x), B.z.sub(uv.x), uv.y.sub(B.y), B.w.sub(uv.y)), u.uClothSides).toVar();
    const side = min(d.x, d.y).toVar(), end = min(d.z, d.w).toVar();
    return side.lessThan(end).select(vec2(side, 0.0), vec2(end, 1.0));
  }).setLayout({ name: 'clEdge', type: 'vec2', inputs: [V2('uv')] }) as N;

  // The fray at uv: x 1 in the fringe (beyond the ragged edge of the woven body), y how much of the fringe thread covers
  // the point, z the thread's across position (-1 to 1, for its round section), w 1 in the hem's band; and stitch, 1 on
  // a stitch of the hem's seam (V1's clStitch).
  const clFray = Fn(([uv]: N[]) => {
    const e = clEdge(uv).toVar();
    const T = u.uWeaveThreads, fray = u.uClothEdge.x;
    const g = uv.mul(T).toVar();
    // (along the edge: the thread's index; t: yarns in from the edge)
    const along = e.y.greaterThan(0.5).select(g.x, g.y).toVar(), t = e.x.mul(T).toVar();
    const Fmax = fray.mul(8.0).toVar(), Fr = Fmax.mul(vnoise(vec2(along.mul(0.15), 3.0)).mul(0.4).add(0.6)).toVar();
    const id = floor(along).toVar(), hid = hash21(vec2(id, 5.0)).toVar();
    // (each thread hangs to its own length; a few are gone; each curls a little sideways towards its end)
    const len = Fr.mul(hash21(vec2(id, 9.0)).mul(0.8).add(0.2)).mul(step(0.12, hid));
    const beyond = max(Fr.sub(t), 0.0).toVar();
    const a = fract(along.add(hid.sub(0.5).mul(0.15).mul(beyond).mul(beyond).div(max(Fr, 1.0)))).sub(0.5).toVar();
    const hw = float(0.32).mul(float(1.0).sub(u.uCloth.z.mul(0.3))).toVar();
    const cover = float(1.0).sub(smoothstep(hw.mul(0.8), hw, abs(a))).mul(step(Fr.sub(len), t));
    // (the hem: a straight band inside the fray, folded under and sewn, a row of stitches along its inner side)
    const hemW = u.uClothEdge.y.mul(0.1).mul(T).toVar();
    const hem = u.uClothEdge.y.greaterThan(0.0).select(step(Fmax, t).mul(step(t, Fmax.add(hemW))), float(0.0)).toVar();
    const sw = abs(t.sub(Fmax).sub(hemW).add(2.0));
    const stitch = hem.mul(float(1.0).sub(smoothstep(0.25, 0.45, sw))).mul(step(0.3, fract(along.div(5.0).add(floor(t).mul(0.1)))));
    return ClFray(vec4(step(t, Fr).mul(step(0.001, fray)), cover, a.div(hw), hem), stitch);
  }).setLayout({ name: 'clFray', type: 'ClFray', inputs: [V2('uv')] }) as N;

  // How much of the cloth there is at uv, 0 a hole to 1 solid: the open gaps between yarns (openness), the fray's
  // fringe. Woven cloth only; knits and the hem are solid. foot: threads in a pixel; once the yarns are under about two
  // pixels the gaps are their mean share, so the dithered cut is an even screen rather than a moire.
  const clCover = Fn(([uv, foot]: N[]) => {
    const c = float(1.0).toVar();
    if (o.cover) c.assign(o.cover(uv, foot));
    if (o.open) {
      // (each yarn wandering sideways as the weave's slub has it: the same noise as tsl/weave.ts's n2)
      const p: N = uv.mul(u.uWeaveThreads).toVar(), cell: N = floor(p).toVar();
      const n2 = vec2(vnoise(vec2(p.y.mul(0.25).add(13.1), cell.x.mul(1.618).add(77.0))), vnoise(vec2(p.x.mul(0.25).add(13.1), cell.y.mul(1.618).add(5.7))));
      const g = abs(fract(p).sub(0.5).sub(u.uWeaveShape.z.mul(n2.sub(0.5)).mul(0.16))).toVar();
      const hw = float(0.5).sub(u.uCloth.z.mul(0.4)).toVar(), e = foot.add(0.04).toVar();
      const band = vec2(1.0).sub(smoothstep(vec2(hw.sub(e)), vec2(hw.add(e)), g)).toVar();
      const open = float(1.0).sub(hw.mul(2.0)).toVar();
      c.assign(mix(float(1.0).sub(open.mul(open)), max(band.x, band.y), float(1.0).sub(smoothstep(0.3, 0.6, foot))));
    }
    if (o.fray) {
      const f = clFray(uv).get('f').toVar();
      c.assign(mix(c, f.y, f.x));
      c.assign(max(c, f.w));
    }
    return c;
  }).setLayout({ name: 'clCover', type: 'float', inputs: [V2('uv'), F('foot')] }) as N;

  // Stray fibres lying across the yarns (g in threads, foot threads per pixel): in cells two and a half threads wide,
  // some holding an arc of fibre, of its own radius and turn, a few hundredths of a thread thick (widened to a pixel and
  // faded by as much, so a fibre finer than a pixel is a faint line, never a sparkle). How many: fuzz; how long:
  // fuzzLength. 4 cells looked at, 3 hash21 each; a WGSL loop, each cell's seed worked out from the loop's index.
  const clStray = Fn(([g, foot]: N[]) => {
    const m = float(0.0).toVar(), b = floor(g.div(2.5).sub(0.5)).toVar();
    Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }: N) => {
      const c: N = b.add(vec2(float(i.bitAnd(1)), float(i.shiftRight(1)))).toVar();
      const h: N = hash21(c.add(0.3)), a0: N = hash21(c.add(4.1)).mul(6.2832), R: N = hash21(c.add(8.9)).mul(3.0).add(1.0);
      const off: N = g.sub(c.add(0.5).mul(2.5)).toVar(), d: N = off.div(max(length(off), 1e-4)).toVar();
      const ang: N = abs(fract(atan(d.y, d.x).sub(a0).div(6.2832).add(0.5)).sub(0.5)).mul(6.2832);
      const run: N = step(h, u.uWeaveFibre.x.mul(0.7)).mul(float(1.0).sub(smoothstep(0.4, 0.6, ang.div(u.uClothEdge.z.mul(1.2).add(0.3)))));
      const w = 0.05;
      m.assign(max(m, run.mul(float(1.0).sub(smoothstep(0.0, foot.add(w), abs(length(off).sub(R))))).mul(w).div(foot.add(w))));
    });
    return m;
  }).setLayout({ name: 'clStray', type: 'float', inputs: [V2('g'), F('foot')] }) as N;

  // (a stable threshold per pixel for the cut: interleaved gradient noise)
  const clDither = (px: N): N => fract(fract(dot(px, vec2(0.06711056, 0.00583715))).mul(52.9829189));

  // The yarns at uv: the loom's, a knit, or the weave.
  const knitK = knit ? knitFn(knit) : null;
  const clYarns = (uv: N, foot: N, diagW: N): N => {
    if (o.yarns) return o.yarns(uv, foot, diagW);
    if (knitK) return knitK(uv.mul(u.uWeaveThreads), foot, u.uWeaveWarp, u.uWeaveWeft, u.uWeaveFleck, u.uWeaveShape, u.uWeaveFibre);
    return weave(uv.mul(u.uWeaveThreads), foot, diagW, u.uWeavePattern, u.uWeaveWarp, u.uWeaveWeft, u.uWeaveShape, u.uWeaveFibre);
  };

  // Pills: small balls of tangled fibre, scattered, more where the cloth rubs (the crowns of creases).
  const clPill = Fn(([uv, px]: N[]) => {
    const g = uv.mul(u.uWeaveThreads).mul(0.45).toVar(), c = floor(g).toVar(), f = fract(g).sub(0.5);
    const h = hash21(c.add(3.7)).toVar();
    const off = f.sub(vec2(hash21(c.add(1.1)), hash21(c.add(2.3))).sub(0.5).mul(0.5));
    const r = h.mul(0.12).add(0.16).toVar();
    return step(h, u.uClothWear.y.mul(0.55)).mul(smoothstep(r, r.mul(0.3), length(off))).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(u.uWeaveThreads).mul(0.45))));
  }).setLayout({ name: 'clPill', type: 'float', inputs: [V2('uv'), F('px')] }) as N;

  // Thread pulls: now and then a yarn snagged and drawn up for a stretch, standing proud of its neighbours.
  const clPull = Fn(([uv]: N[]) => {
    const g = uv.mul(u.uWeaveThreads).toVar();
    const id = floor(g.y).toVar(), run = g.x.mul(0.04).add(hash21(vec2(id, 1.0)).mul(9.0)).toVar(), seg = floor(run);
    const on = step(hash21(vec2(id, seg)), u.uClothWear.z.mul(0.025));
    return on.mul(smoothstep(0.0, 0.2, fract(run))).mul(smoothstep(1.0, 0.75, fract(run))).mul(float(1.0).sub(smoothstep(0.15, 0.45, abs(fract(g.y).sub(0.5)))));
  }).setLayout({ name: 'clPull', type: 'float', inputs: [V2('uv')] }) as N;

  // The height from the yarns' height y at uv (and the fray there): x the large relief, y the yarns, each 0..1 about
  // 0.5. Returns the parts too, for the shapes.
  const heightParts = (uv: N, px: N, y0: N) => {
    const big = float(0.0).toVar(), y = float(y0).toVar();
    const crumple = o.crumple ? clCrumple(uv, px).toVar() : float(0.0);
    if (o.crumple) big.addAssign(u.uCloth.x.mul(crumple));
    if (o.pressed) big.addAssign(u.uCloth.y.mul(clPressed(uv)));
    let fray: N = vec4(0.0), stitch: N = float(0.0);
    if (o.fray) {
      // (the fringe's threads lie round and loose, the hem's double layer stands a little proud, its stitches pull in)
      const fr = clFray(uv).toVar();
      fray = fr.get('f').toVar(); stitch = fr.get('stitch').toVar();
      y.assign(mix(y, sqrt(max(float(1.0).sub(fray.z.mul(fray.z)), 0.0)).mul(0.5).add(0.25), fray.x).add(stitch.mul(0.35)));
      big.addAssign(fray.w.mul(0.35));
    }
    const pill = o.pill ? clPill(uv, px).toVar() : float(0.0);
    if (o.pill) y.addAssign(pill.mul(0.6));
    const pull = o.pull ? clPull(uv).toVar() : float(0.0);
    if (o.pull) y.addAssign(pull.mul(0.5));
    // (V1: 0.5 + 0.5 * clSide * big; the front face, see the top of this file)
    return { hgt: vec2(big.mul(0.5).add(0.5), y), fray, stitch, pill, pull, crumple };
  };

  // The height the depth layer draws (bake, march, slope): x the large relief, y the yarns, each 0..1 about 0.5.
  const clothHeight = Fn(([p, px]: N[]) => {
    const uv = p.xy.toVar(), foot = px.mul(u.uWeaveThreads).toVar();
    return heightParts(uv, px, clYarns(uv, foot, foot).get('h')).hgt;
  }).setLayout({ name: 'clothHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // The shapes at the marched point, evaluated once: the yarns with the height's own footprint (so the relief's slope,
  // taken against clothHeight a step away, sees the same yarns), the colour's twill filter width diagW, and every mark.
  const clShapes = Fn(([p, px, diagW]: N[]) => {
    const uv = p.xy.toVar(), foot = px.mul(u.uWeaveThreads).toVar();
    const w = clYarns(uv, foot, diagW).toVar();
    const s = heightParts(uv, px, w.get('h'));
    return ClShapes(w.get('color'), w.get('h'), w.get('fibre'), w.get('aniso'), w.get('spread'), s.hgt, s.fray, s.stitch, s.pill, s.pull, s.crumple);
  }).setLayout({ name: 'clShapes', type: 'ClShapes', inputs: [V3('p'), F('px'), F('diagW')] }) as N;

  return { clCrumple, clPressed, clEdge, clFray, clCover, clStray, clDither, clYarns, clPill, clPull, clothHeight, clShapes };
}
export type ClothFns = ReturnType<typeof clothFns>;
