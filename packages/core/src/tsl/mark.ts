// A mark (a word or a logo) as relief in the shared depth layer, in TSL: the same functions as MARK_PARS and MARK_FOIL in
// ../glsl/mark.ts, function for function and under the same names, checked against them number for number by the
// parity harness (packages/core/test/parity/mark.parity.ts, `node scripts/parity.mjs`).
//
// The mark's signed distance field (mark/field.ts), read from a texture, shaped by a bevel profile into height and
// added to the structure's relief, so the march's parallax, the self-shadow toward the key light, the normal, the
// cavity and the rubbed edges all see it as they see the stone or the leather round it. Not baked into the layer's
// map: that map is 128 texels across on a solid, far too coarse for a letter's edge; the distance field is a texture of
// its own, a tap where the march reads the map. The profiles are first principles: each is the height across the edge
// as a function of the distance s from it (negative inside), over the bevel's width b. The cavity and the edge are the
// profile's curvature across the edge (a second difference): concave where the wall meets the floor or the ground
// (dust and shade), convex at a lip or a shoulder (rubbed bright). Written for this project; no third-party shader code.
//
// How V1's GLSL maps onto this file:
//  - MK_MODE (0 emboss, 1 deboss, 2 carve, 3 cast, 4 foil, 5 stitch, 6 etch) and DP_BAKE3 (read in object space, not
//    the UVs) are arguments of markFns(): only the chosen mode's code is built, and the functions that depend on it
//    carry it in their names (a layout function is written once per device by name).
//  - V1's globals set by the depth layer's patches (dpMkPx the footprint, dpMkW the face's weight, dpMkFar beyond the
//    mark's reach, dpMkS0 the distance at the marched point, dpMkT0 the thread there, dpMkDeep, dpRub) are parameters.
//    What dpMarkH set as it went (dpMkS, dpMkF, dpMkR, dpMkT) is the struct it returns (MkH); dpMarkB returns its height
//    and its press factor (dpMkF) together; dpMkStitch returns its thread (dpMkT) with its height (MkStitch). dpMkOn
//    is not carried: a caller that wants the mark's height off (the normal's differences) uses only the press factor.
//  - The texture reads go through a MkField (default: the mark's own textures), so the parity cases can hand both
//    sides the same analytic field.
//
// Cost per pixel as V1: one tap per step of the march and of the self-shadow, one at the marched point, and near the
// mark's edges 16 fetches for its slope (dpMarkG). A stitched outline taps its stitch texture beside the field at each
// of those (two taps a step), and near the line 8 for its slope instead of the 16; an etch costs what a deboss does.
import { Fn, If, float, vec2, vec3, vec4, ivec2, clamp, floor, max, abs, sqrt, sin, mix, smoothstep, struct } from 'three/tsl';
import { vnoise3 } from './noise';
import { DpLook } from './depth';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** The uniforms a mark reads (as V1's): uMkA (its middle in object space, one over its span), uMkO (its middle in the
 * UVs, the foil's roughness), uMkB (depth, bevel width, foil 0 or 1, units per texel), uMkC (the foil's or thread's
 * colour). */
export interface MkUniforms { uMkA: N; uMkO: N; uMkB: N; uMkC: N }

/** How the field is read: `dist(q)` the field's texel value filtered at texture point q (level 0), `fetch(c)` one
 * texel at integer c (clamped by the caller), `size()` the texture's size (ivec2), `stitch(q)` the stitch texture's two
 * channels at q. `tag` names a reader other than the textures (part of the functions' names). */
export interface MkField { dist: (q: N) => N; fetch: (c: N) => N; size: () => N; stitch?: (q: N) => N; tag?: string }

/** The reader of a mark's own textures: uMkT, the distance field, and for a stitched outline uMkS, its stitches. Each
 * read is a copy of the texture node, which does not keep the name: named again (see touch in tsl/depth.ts). */
export function markTextures(uMkT: N, uMkS?: N): MkField {
  return {
    dist: (q) => uMkT.sample(q).level(0).setName('uMkT').r,
    fetch: (c) => uMkT.load(c).setName('uMkT').r,
    size: () => ivec2(uMkT.size(0)),
    stitch: uMkS ? (q) => uMkS.sample(q).level(0).setName('uMkS').rg : undefined,
  };
}

/** dpMarkH's result: r its height (V1's dpMkR), s the distance (dpMkS), f the press factor (dpMkF), t the thread's
 * cover and the position along its stitch (dpMkT; zero but for a stitched outline). */
export const MkH = struct({ r: 'float', s: 'float', f: 'float', t: 'vec2' }, 'MkH') as N;
/** dpMkStitch's result: the thread's height, and what it set in dpMkT. */
export const MkStitch = struct({ h: 'float', t: 'vec2' }, 'MkStitch') as N;

/** The mark's functions for mode index `mode` (MARK_MODES), read in object space (`object`, a solid marked on its face
 * toward +z) or in the UVs (a sheet, a cloth). */
export function markFns(mode: number, object: boolean, u: MkUniforms, field: MkField) {
  const { uMkA, uMkO, uMkB, uMkC } = u, tag = field.tag ?? '', stitch = mode === 5;

  // The mark's texture coordinates at a point in height space: the object's x and y (a solid is marked on its face
  // toward +z, as a slab's front), or the UVs (a sheet, a cloth, which are marked in their own plane).
  const dpMkQ = Fn(([p]: N[]) => p.xy.sub(object ? uMkA.xy : uMkO.xy).mul(uMkA.zw).add(0.5))
    .setLayout({ name: `dpMkQ${object ? 3 : 2}`, type: 'vec2', inputs: [V3('p')] }) as N;
  // (the signed distance from the mark's edge, in height-space units, negative inside)
  const dpMkDist = Fn(([q]: N[]) => field.dist(q).mul(uMkB.w))
    .setLayout({ name: `dpMkDist${tag}`, type: 'float', inputs: [V2('q')] }) as N;

  // The profile across the edge, 0 on the ground, 1 at full height (raised modes) or -1 at full depth (sunk ones).
  const dpMkProf = Fn(([s, b]: N[]) => {
    const ss = (t: N): N => t.mul(t).mul(float(3.0).sub(t.mul(2.0)));
    if (mode === 0) {
      // emboss: pushed up from behind, a soft roll that starts a little outside the edge
      return ss(clamp(b.mul(0.5).sub(s).div(b.mul(1.5)), 0.0, 1.0).toVar());
    } else if (mode === 1) {
      // deboss: pressed in by a die, a softened lip, a wall and a flat floor
      return ss(clamp(b.mul(0.2).sub(s).div(b.mul(1.2)), 0.0, 1.0).toVar()).negate();
    } else if (mode === 2) {
      // carve: a V-cut, as letters cut in stone; straight walls meeting along the middle of the stroke, its full depth
      // where the stroke is at least twice the bevel wide
      return clamp(s.negate().div(b), 0.0, 1.0).negate();
    } else if (mode === 3) {
      // cast: raised with steep walls and a rounded shoulder, as letters cast in bronze
      const t = float(1.0).sub(clamp(b.mul(0.15).sub(s).div(b), 0.0, 1.0)).toVar();
      return float(1.0).sub(t.mul(t));
    } else if (mode === 4) {
      // foil: a metal leaf pressed a little into the sheet by a heated die, crisp and shallow
      return ss(clamp(b.mul(0.15).sub(s).div(b.mul(0.6)), 0.0, 1.0).toVar()).mul(-0.35);
    } else if (mode === 5) {
      // stitch: the line the thread runs along, pulled a little into the surface by the thread's tension (the thread
      // itself is dpMkStitch, below)
      return ss(float(1.0).sub(clamp(abs(s).div(b.mul(1.5)), 0.0, 1.0)).toVar()).mul(-0.25);
    }
    // etch: acid or sand takes off a shallow skin of the surface, its edge soft by the width of the resist's blur
    return ss(clamp(b.mul(0.3).sub(s).div(b.mul(0.8)), 0.0, 1.0).toVar()).mul(-0.12);
  }).setLayout({ name: `dpMkProf${mode}`, type: 'float', inputs: [F('s'), F('b')] }) as N;

  // (the bevel never narrower than a pixel and a half, so a far-off mark's edge is not aliased)
  const dpMkBevel = (px: N): N => max(uMkB.y, px.mul(1.5));

  // How much of the surface's own relief is left where the mark is pressed in: a die (deboss, foil) presses the grain
  // or the tooth flat in the mark, as a hot stamp does leather; a carving, a casting or an emboss leaves it.
  const dpMkPress = Fn(([prof]: N[]) => {
    if (mode === 1) return float(1.0).sub(clamp(prof.negate(), 0.0, 1.0).mul(0.75));
    if (mode === 4) return float(1.0).sub(clamp(prof.negate().div(0.35), 0.0, 1.0).mul(0.75));
    if (mode === 5) return float(1.0).sub(clamp(prof.negate().div(0.25), 0.0, 1.0).mul(0.5));
    // (an etch takes off the polish, not the grain: the surface's own relief mostly stays)
    if (mode === 6) return float(1.0).sub(clamp(prof.negate().div(0.12), 0.0, 1.0).mul(0.3));
    return float(1.0);
  }).setLayout({ name: `dpMkPress${mode}`, type: 'float', inputs: [F('prof')] }) as N;

  // The thread of a stitched outline at texture point q: a round thread (a half circle across it, b wide) laid over
  // the line, its ends drawn down into the needle holes, read from the stitch texture; returned with its cover and the
  // position along it (V1's dpMkT). In the profile's units (1 the mark's full depth); added to the line's groove.
  const dpMkStitch = stitch ? Fn(([q, b]: N[]) => {
    const st: N = vec2(field.stitch!(q)).toVar();
    const r: N = b.mul(0.5).toVar(), d: N = st.x.mul(uMkB.w).toVar(), a: N = clamp(float(1.0).sub(d.mul(d).div(r.mul(r))), 0.0, 1.0);
    // (the thread dips toward each end, where it goes into its hole)
    const end = smoothstep(0.0, 0.18, st.y).mul(smoothstep(1.0, 0.82, st.y));
    return MkStitch(sqrt(a).mul(0.55).mul(end.mul(0.45).add(0.55)), vec2(smoothstep(r, r.mul(0.7), d), st.y));
  }).setLayout({ name: `dpMkStitch${tag}`, type: 'MkStitch', inputs: [V2('q'), F('b')] }) as N : null;

  // The mark's height at a point evaluated in full (the marched point), with what V1 remembered of it (MkH). px the
  // footprint, w the face's weight, far (0 or 1) the pixel beyond the mark's reach (no taps).
  const dpMarkH = Fn(([p, px, w, far]: N[]) => {
    const r = float(0.0).toVar(), s = float(1e3).toVar(), f = float(1.0).toVar(), t = vec2(0.0).toVar();
    If(far.lessThan(0.5), () => {
      s.assign(dpMkDist(dpMkQ(p)));
      const b = dpMkBevel(px).toVar(), pr = w.mul(dpMkProf(s, b)).toVar();
      f.assign(dpMkPress(pr));
      if (dpMkStitch) {
        const th = dpMkStitch(dpMkQ(p), b).toVar();
        pr.addAssign(w.mul(th.get('h'))); t.assign(th.get('t'));
      }
      r.assign(uMkB.x.mul(pr));
    });
    return MkH(r, s, f, t);
  }).setLayout({ name: `dpMarkH${mode}${object ? 3 : 2}${tag}`, type: 'MkH', inputs: [V3('p'), F('px'), F('w'), F('far')] }) as N;

  // The mark's height for the march and the self-shadow, one tap: vec2(height, press factor).
  const dpMarkB = Fn(([p, px, w, far]: N[]) => {
    const out = vec2(0.0, 1.0).toVar();
    If(far.lessThan(0.5), () => {
      const b = dpMkBevel(px).toVar(), pr = w.mul(dpMkProf(dpMkDist(dpMkQ(p)), b)).toVar();
      const f = dpMkPress(pr).toVar();
      if (dpMkStitch) pr.addAssign(w.mul(dpMkStitch(dpMkQ(p), b).get('h')));
      out.assign(vec2(uMkB.x.mul(pr), f));
    });
    return out;
  }).setLayout({ name: `dpMarkB${mode}${object ? 3 : 2}${tag}`, type: 'vec2', inputs: [V3('p'), F('px'), F('w'), F('far')] }) as N;

  // The field as a uniform cubic B-spline at q, in texels: its value (x) and its slope along the texture's axes (y, z),
  // from the 4 by 4 texels round q. The texture's own bilinear filtering is enough for the height (the march, the
  // shadow), but its slope jumps from texel to texel, and a normal taken from it shows the texel grid as facets on a
  // bevel seen close; the B-spline's slope is continuous. (Weights and their derivatives: the uniform cubic B-spline,
  // as in Sigg & Hadwiger, "Fast Third-Order Texture Filtering", GPU Gems 2, 2005, ch. 20; here fetched directly.)
  // (the sixteen fetches written out when the graph is built: a fixed 4 by 4 with no hash in it)
  const dpMkCubic = Fn(([q]: N[]) => {
    const n: N = ivec2(field.size()).toVar();
    const x: N = q.mul(vec2(n)).sub(0.5).toVar(), f: N = floor(x).toVar(), a: N = x.sub(f).toVar(), b: N = float(1.0).sub(a).toVar();
    const w4 = (A: N, B: N): N => vec4(B.mul(B).mul(B), A.mul(A).mul(A).mul(3.0).sub(A.mul(A).mul(6.0)).add(4.0),
      A.mul(A).mul(A).mul(-3.0).add(A.mul(A).mul(3.0)).add(A.mul(3.0)).add(1.0), A.mul(A).mul(A)).div(6.0);
    const d4 = (A: N, B: N): N => vec4(B.mul(B).negate(), A.mul(A).mul(3.0).sub(A.mul(4.0)),
      A.mul(A).mul(-3.0).add(A.mul(2.0)).add(1.0), A.mul(A)).mul(0.5);
    const wx: N = w4(a.x, b.x).toVar(), wy: N = w4(a.y, b.y).toVar(), dx: N = d4(a.x, b.x).toVar(), dy: N = d4(a.y, b.y).toVar();
    const C = ['x', 'y', 'z', 'w'], fi: N = ivec2(f).toVar(), hi: N = n.sub(1).toVar();
    const r = vec3(0.0).toVar();
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const v = field.fetch((clamp as N)(fi.add(ivec2(i - 1, j - 1)), ivec2(0), hi));
      r.addAssign(vec3(wx[C[i]].mul(wy[C[j]]), dx[C[i]].mul(wy[C[j]]), wx[C[i]].mul(dy[C[j]])).mul(v));
    }
    return r;
  }).setLayout({ name: `dpMkCubic${tag}`, type: 'vec3', inputs: [V2('q')] }) as N;

  // The mark's slope at a point, in height space: the profile's slope across the edge along the field's gradient (a
  // distance field's gradient is the unit normal to its contours; in texels per texel it is the same in height-space
  // units). Nothing to do away from the bevel, where the profile is flat (most of the face: a branch the whole quad
  // takes together). s0 the distance at the marched point.
  const dpMarkG = Fn(([p, px, w, s0]: N[]) => {
    const b: N = dpMkBevel(px).toVar(), e: N = b.mul(0.2).toVar(), g: N = vec3(0.0).toVar();
    if (dpMkStitch) {
      // (a stitched line: the groove and the thread together, by central differences a texel apart, near the line only)
      If(w.greaterThan(0.0).and(abs(s0).lessThanEqual(b.mul(1.5).add(uMkB.w.mul(2.0)))), () => {
        const q: N = dpMkQ(p).toVar(), t: N = vec2(1.0).div(vec2(ivec2(field.size()))).toVar();
        const at = (o: N): N => dpMkProf(dpMkDist(q.add(o)), b).add(dpMkStitch(q.add(o), b).get('h'));
        const hx: N = at(vec2(t.x, 0.0)).sub(at(vec2(t.x.negate(), 0.0)));
        const hy: N = at(vec2(0.0, t.y)).sub(at(vec2(0.0, t.y.negate())));
        g.assign((vec3 as N)(vec2(hx, hy).mul(uMkB.x).mul(w).div(uMkB.w.mul(2.0)), 0.0));
      });
      return g;
    }
    If(w.greaterThan(0.0).and(s0.lessThanEqual(b.mul(0.6).add(e.mul(2.0)))).and(s0.greaterThanEqual(b.mul(-1.3).sub(e.mul(2.0)))), () => {
      const c: N = dpMkCubic(dpMkQ(p)).toVar(), s: N = c.x.mul(uMkB.w).toVar();
      g.assign(vec3(c.yz.mul(uMkB.x).mul(w).mul(dpMkProf(s.add(e), b).sub(dpMkProf(s.sub(e), b))).div(e.mul(2.0)), 0.0));
    });
    return g;
  }).setLayout({ name: `dpMarkG${mode}${object ? 3 : 2}${tag}`, type: 'vec3', inputs: [V3('p'), F('px'), F('w'), F('s0')] }) as N;

  // The cavity (x) and the edge (y) of the mark at the marched point, from the profile's curvature across its edge,
  // weaker for a shallow mark. s0 the distance there, t0 the thread's cover there (a stitch).
  const dpMarkCurve = Fn(([s0, px, w, t0]: N[]) => {
    const b: N = dpMkBevel(px).toVar(), deep: N = w.mul(clamp(uMkB.x.mul(60.0), 0.0, 1.0)).toVar();
    // (a stitch: shade in the groove beside the thread and in the needle holes, none on the thread)
    if (stitch) return (vec2 as N)(clamp(dpMkProf(s0, b).negate().mul(2.4), 0.0, 1.0).mul(float(1.0).sub(t0)).mul(deep), 0.0);
    const e = b.mul(0.3).toVar();
    const k = dpMkProf(s0.add(e), b).sub(dpMkProf(s0, b).mul(2.0)).add(dpMkProf(s0.sub(e), b)).mul(deep).toVar();
    return clamp(vec2(k, k.negate()).mul(3.0), 0.0, 1.0);
  }).setLayout({ name: `dpMarkCurve${mode}`, type: 'vec2', inputs: [F('s0'), F('px'), F('w'), F('t0')] }) as N;

  // The die's marks on the colour, roughness and metalness at the marched point (V1's MARK_FOIL, first thing in the
  // layer's wear, before the cavity's darkening): a deboss pressed darker and smoother; the foil mirror-bright metal on
  // the mark, its edge drawn to the pixel, rubbed through where the wear rubs; a stitch's thread; an etch's frosting.
  // p and px the marched point and footprint, s0 the distance there, deep how deep it lies (V1's dpMkDeep), t0 the
  // thread there, rub the layer's rubbed edges (V1's dpRub).
  const markLook = Fn(([p, px, s0, w, deep, t0, rub, color0, rough0, metal0]: N[]) => {
    const color = vec3(color0).toVar(), rough = float(rough0).toVar(), metal = float(metal0).toVar();
    if (mode === 1) {
      // (a die's heat and pressure darken the pressed surface a little and burnish it)
      color.mulAssign(float(1.0).sub(deep.mul(0.3)));
      rough.mulAssign(float(1.0).sub(deep.mul(0.25)));
    } else if (mode === 4) {
      const on = float(1.0).sub(smoothstep(px.negate(), px, s0)).mul(w).mul(uMkB.z).mul(float(1.0).sub(rub.mul(0.85))).toVar();
      If(on.greaterThan(0.0), () => {
        color.assign(mix(color, uMkC.mul(vnoise3(vec3(p.xy.mul(300.0), 1.7)).mul(0.16).add(0.92)), on));
        metal.assign(mix(metal, 1.0, on));
        rough.assign(mix(rough, uMkO.z, on));
      });
    } else if (mode === 5) {
      // (the thread: its own colour, matt, a little darker toward each end where it goes into its hole, and worn a
      // little paler where the wear rubs)
      const on = t0.x.mul(w).toVar();
      If(on.greaterThan(0.0), () => {
        const twist = sin(t0.y.mul(3.1416)).mul(0.16).add(0.84);
        color.assign(mix(color, uMkC.mul(twist).mul(rub.mul(0.15).add(1.0)), on));
        rough.assign(mix(rough, 0.75, on));
        metal.assign(mix(metal, 0.0, on));
      });
    } else if (mode === 6) {
      // (frosted: the polish taken off in a fine grain, so the light is scattered; a little paler, as frosted glass and
      // sandblasted stone are, and on glass the light through it blurred by the roughness)
      const on = float(1.0).sub(smoothstep(px.negate(), px, s0)).mul(w).toVar(), g = vnoise3(vec3(p.xy.mul(900.0), 3.3)).toVar();
      If(on.greaterThan(0.0), () => {
        rough.assign(mix(rough, max(rough, g.mul(0.12).add(0.62)), on));
        color.assign(mix(color, color.mul(0.88).add(0.09).add(g.mul(0.03)), on.mul(0.6)));
      });
    }
    return DpLook(color, rough, metal);
  }).setLayout({ name: `markLook${mode}`, type: 'DpLook', inputs: [V3('p'), F('px'), F('s0'), F('w'), F('deep'), V2('t0'), F('rub'), V3('color'), F('rough'), F('metal')] }) as N;

  return { dpMkQ, dpMkDist, dpMkProf, dpMkBevel, dpMkPress, dpMkStitch, dpMarkH, dpMarkB, dpMkCubic, dpMarkG, dpMarkCurve, markLook };
}
export type MarkFns = ReturnType<typeof markFns>;

/** The face's weight (V1's dpMkW): the mark lies on the faces toward +z only (a slab's front, not its back and sides,
 * which share its UVs). n the object-space normal, normalised. */
export const markWeight = (n: N): N => smoothstep(0.3, 0.6, n.z);
