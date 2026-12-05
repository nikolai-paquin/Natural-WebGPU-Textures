// Horizon mapping for the baked relief (first for uv-space, 2D maps; a 3D map's are further down): after Max, "Horizon Mapping: Shadows for Bump-mapped
// Surfaces" (The Visual Computer 4, 1988). For every texel of the relief map, and for eight directions round it in the
// map's plane, the highest elevation the relief reaches as seen from that texel is found once, when the map is baked,
// and stored as the sine of that angle. A light is then in shadow at a point where its own elevation is under the
// horizon in its direction (the stored values on either side of its azimuth, interpolated), and the ambient occlusion
// is the part of a cosine-weighted sky the horizons hide (for a horizon at elevation h, the sky above it in that
// direction lets through 1 - sin^2 h of the light a whole sky would), averaged over the directions.
// Written for this project from the paper; no third-party shader code.
//
// Here are both the shader functions (TSL) and the same arithmetic in plain numbers (the hz* functions below), which
// the tests check against a ray marched on the CPU (test/horizon.test.ts) and the parity harness checks the shader
// functions against (test/parity/horizon.parity.ts). The two must change together.
//
// The horizon maps: two RGBA16F textures the size of the relief map, A the directions 0, 45, 90 and 135 degrees (from
// the map's +u toward +v), B 180 to 315, each the sine of the horizon's elevation (0 for a horizon at or under the
// mean plane). Mip-mapped, so a distant pixel reads the horizon of the patch it covers.
//
// Cost: the bake, one pass per texture, 16 steps out along each of 4 directions: 64 reads of the relief map a texel.
// Per pixel, in place of the six marched taps of the self-shadow (and the tap at the point): 2 reads (A and B) for the
// shadow, 2 more for the occlusion, the same texels.
import { Fn, Loop, float, vec2, vec3, vec4, uniform, texture, texture3D, uv, max, sqrt, log2, atan, cos, sin, abs, fract, floor, step, dot, length, normalize, clamp, smoothstep, select } from 'three/tsl';
import { DataTexture, Data3DTexture, Vector4, NodeMaterial, QuadMesh, type Texture } from 'three/webgpu';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Directions round each texel, steps out along each, the reach in relief depths (as far as the marched shadow
 * reached: its tangential step per unit of rise is at most 1 / 0.12), and the penumbra's width in sine of elevation. */
export const HZ_DIRS = 8, HZ_STEPS = 16, HZ_REACH = 8, HZ_SOFT = 0.1;
const QUARTER = Math.PI / 4;

// ---- The arithmetic in plain numbers (the shaders below do the same) ----

/** How far out the horizon is looked for, in height-space units: HZ_REACH times the relief's whole depth, at least
 * four texels, at most half the map's longer side. */
export function hzReach(depth: number, texel: number, side: number): number {
  return Math.min(Math.max(HZ_REACH * depth, 4 * texel), 0.5 * side);
}
/** The distance of step i (0 to HZ_STEPS - 1) out of `reach`: closer together near the texel, where the relief's own
 * slope matters most, quadratically farther apart beyond. */
export function hzStep(i: number, reach: number): number {
  const s = (i + 1) / HZ_STEPS;
  return reach * s * s;
}
/** The sine of a horizon's elevation given its slope (rise over run), 0 for none above the plane. */
export function hzSin(slope: number): number {
  const h = Math.max(slope, 0);
  return h / Math.sqrt(1 + h * h);
}
/** The weight of each stored direction for azimuth a (radians): the two either side of it, linearly. Sums to 1. */
export function hzWeights(a: number): number[] {
  const x = a / QUARTER;
  return Array.from({ length: HZ_DIRS }, (_, k) => {
    const v = (x - k) / HZ_DIRS + 0.5;
    return Math.max(1 - Math.abs(v - Math.floor(v) - 0.5) * HZ_DIRS, 0);
  });
}
/** The horizon (sine of elevation) toward azimuth a, from the eight stored. */
export function hzAt(h: readonly number[], a: number): number {
  return hzWeights(a).reduce((s, w, k) => s + w * h[k], 0);
}
/** Self-shadow for a unit light direction L in the map's frame (z along the surface normal): 1 lit, 0 in shadow,
 * fading over HZ_SOFT of sine below the horizon. A light at or under the plane (z at most 0.02) is left to the
 * lighting, as the marched shadow does. */
export function hzShadow(h: readonly number[], L: readonly number[]): number {
  if (L[2] <= 0.02) return 1;
  const x = Math.min(Math.max((L[2] - hzAt(h, Math.atan2(L[1], L[0])) + HZ_SOFT) / HZ_SOFT, 0), 1);
  return x * x * (3 - 2 * x);
}
/** How much of a cosine-weighted sky the horizons hide (0 open, 1 closed): the mean of sin^2 h. */
export function hzOcclusion(h: readonly number[]): number {
  return h.reduce((s, v) => s + v * v, 0) / HZ_DIRS;
}
/** The eight horizons at (x, y) of a height field (height-space units, as the bake: the field read at each step's
 * distance along each direction, its largest slope above the point). The pass below does this on the GPU, reading the
 * relief map, coarser mip levels farther out. */
export function hzHorizons(height: (x: number, y: number) => number, x: number, y: number, reach: number): number[] {
  const r0 = height(x, y);
  return Array.from({ length: HZ_DIRS }, (_, k) => {
    const dx = Math.cos(k * QUARTER), dy = Math.sin(k * QUARTER);
    let best = 0;
    for (let i = 0; i < HZ_STEPS; i++) {
      const t = hzStep(i, reach);
      best = Math.max(best, (height(x + dx * t, y + dy * t) - r0) / t);
    }
    return hzSin(best);
  });
}

// ---- A 3D map's horizons (object space), in plain numbers ----
//
// A solid's relief is a field through its whole box, and the surface cuts it wherever the mesh lies, so a texel cannot
// know its surface's plane when the map is drawn. Max's horizon is still a number per texel and direction: the largest
// slope of the relief from the texel along a direction d, (r(p + d t) - r(p)) / t, which reads the field alone and is
// the horizon of any surface through p that holds d in its tangent plane. So it is stored for directions over the
// whole sphere instead of round a circle: the 26 from a texel to its neighbours in a 3 by 3 by 3 block (6 along the
// axes, 12 across the faces' diagonals, 8 to the corners), no two neighbours more than 55 degrees apart and most 35 to
// 45, as the eight of a 2D map are 45 apart (Sloan and Cohen, "Interactive Horizon Mapping", Eurographics Workshop
// on Rendering 2000, store Max's horizons in a fixed set of directions as textures and interpolate between them at
// shading time; here the set is on the sphere). A face of a box holds eight of the 26 in its own plane, where this is
// Max's horizon map exactly; on a surface turned any other way the horizon toward the light's direction in the
// tangent plane is interpolated from the stored directions within 35 degrees of it, some of them out of the plane by
// up to that much (test/horizon.test.ts measures how often that agrees with a marched ray).
// Seven RGBA8 3D textures the size of the relief map (26 of their 28 channels), each the sine of a horizon's
// elevation. Not mip-mapped, as the 3D relief map is not: a far step may pass over relief narrower than its gap.

/** Directions a 3D map's horizons are stored for, the textures that hold them, and the cosine of the angle within
 * which a stored direction counts toward a queried one (35.26 degrees, a corner to the nearest face diagonal: at a
 * stored direction every other weighs nothing, and no direction on the sphere is farther than that from all 26). */
export const HZ3_DIRS = 26, HZ3_MAPS = 7, HZ3_COS = Math.sqrt(2 / 3);

/** Stored direction i (0 to 25; unit): the 3 by 3 by 3 block's cells in order, x fastest, the middle left out. A
 * channel past the last (26, 27) has none: [0, 0, 0]. */
export function hz3Dir(i: number): number[] {
  if (i < 0 || i >= HZ3_DIRS) return [0, 0, 0];
  const m = i < 13 ? i : i + 1, v = [(m % 3) - 1, (Math.floor(m / 3) % 3) - 1, Math.floor(m / 9) - 1], l = Math.hypot(v[0], v[1], v[2]);
  return v.map((x) => x / l);
}
/** The weight of each stored direction for a unit direction d: how far its cosine to d is over HZ3_COS, made to sum to 1. */
export function hz3Weights(d: readonly number[]): number[] {
  const w = Array.from({ length: HZ3_DIRS }, (_, i) => { const k = hz3Dir(i); return Math.max(k[0] * d[0] + k[1] * d[1] + k[2] * d[2] - HZ3_COS, 0); });
  const sum = w.reduce((s, v) => s + v, 0);
  return w.map((v) => v / Math.max(sum, 1e-9));
}
/** The horizon (sine of elevation) toward unit direction d, from the 26 stored. */
export function hz3At(h: readonly number[], d: readonly number[]): number {
  return hz3Weights(d).reduce((s, w, k) => s + w * h[k], 0);
}
/** Self-shadow at a point of a surface with unit normal n for a unit light direction L (both object space): the
 * light's elevation over the tangent plane against the horizon toward its direction in that plane; as hzShadow. */
export function hz3Shadow(h: readonly number[], L: readonly number[], n: readonly number[]): number {
  const nl = L[0] * n[0] + L[1] * n[1] + L[2] * n[2];
  if (nl <= 0.02) return 1;
  const t = [L[0] - n[0] * nl, L[1] - n[1] * nl, L[2] - n[2] * nl], l = Math.max(Math.hypot(t[0], t[1], t[2]), 1e-6);
  const x = Math.min(Math.max((nl - hz3At(h, t.map((v) => v / l)) + HZ_SOFT) / HZ_SOFT, 0), 1);
  return x * x * (3 - 2 * x);
}
/** The 26 horizons at p of a relief field (object units), as the bake: the field read at each step's distance along
 * each direction, its largest slope above the point. */
export function hz3Horizons(relief: (x: number, y: number, z: number) => number, p: readonly number[], reach: number): number[] {
  const r0 = relief(p[0], p[1], p[2]);
  return Array.from({ length: HZ3_DIRS }, (_, k) => {
    const d = hz3Dir(k);
    let best = 0;
    for (let i = 0; i < HZ_STEPS; i++) {
      const t = hzStep(i, reach);
      best = Math.max(best, (relief(p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t) - r0) / t);
    }
    return hzSin(best);
  });
}

// ---- The shader functions ----

// (each direction's place in the vec4s: A holds 0 to 3, B 4 to 7)
const KA = vec4(0.0, 1.0, 2.0, 3.0), KB = vec4(4.0, 5.0, 6.0, 7.0);
const weights = (x: N, k: N): N => max(float(1.0).sub(abs(fract(x.sub(k).div(HZ_DIRS).add(0.5)).sub(0.5)).mul(HZ_DIRS)), 0.0);

/** Self-shadow from the horizons A, B for a unit light direction L in the map's frame (hzShadow). */
export const hzShadowFn = Fn(([A, B, L]: N[]) => {
  const x = atan(L.y, L.x).div(QUARTER).toVar();
  const h = dot(A, weights(x, KA)).add(dot(B, weights(x, KB)));
  return select(L.z.greaterThan(0.02), smoothstep(-HZ_SOFT, 0.0, L.z.sub(h)), 1.0);
}).setLayout({ name: 'hzShadow', type: 'float', inputs: [{ name: 'A', type: 'vec4' }, { name: 'B', type: 'vec4' }, { name: 'L', type: 'vec3' }] }) as N;

/** The occlusion of a cosine-weighted sky from the horizons A, B (hzOcclusion). */
export const hzOcclusionFn = Fn(([A, B]: N[]) => dot(A, A).add(dot(B, B)).div(HZ_DIRS))
  .setLayout({ name: 'hzOcclusion', type: 'float', inputs: [{ name: 'A', type: 'vec4' }, { name: 'B', type: 'vec4' }] }) as N;

/** What the depth layer reads, for one material (tsl/depth.ts's `horizon` option): the shadow and the occlusion at
 * map coordinate c (0..1) and mip level lod, the uniforms to declare in each stage (touch), and set(), which hands
 * it a mesh's horizon maps (node-layer.ts's prepare). */
export interface HorizonShade {
  /** (on a 3D map also: n the surface's unit normal in object space, as L is there, and how far the point lies under
   * the map's smoothed surface, in texels) */
  shadow(c: N, lod: N, L: N, n?: N, below?: N): N;
  occlusion(c: N, lod: N): N;
  touch(): N;
  set(maps?: { textures: Texture[] }): void;
}

/** The depth layer's reads of the horizon maps, for one material. */
export function horizonShade(): HorizonShade {
  // (named, the same in every shader built from these functions, as the relief map is: see touch in tsl/depth.ts;
  // made with a coordinate, so no texture matrix is read)
  const a: N = texture(new DataTexture(), vec2(0.0)).setName('uDpHzA'), b: N = texture(new DataTexture(), vec2(0.0)).setName('uDpHzB');
  const read = (c: N, lod: N): N[] => [a.sample(c).level(lod).setName('uDpHzA'), b.sample(c).level(lod).setName('uDpHzB')];
  return {
    shadow: (c, lod, L) => hzShadowFn(...read(c, lod), L),
    occlusion: (c, lod) => hzOcclusionFn(...read(c, lod)),
    touch: () => read(vec2(0.5), 0.0).reduce((s: N, t: N) => s.add(t.x), float(0.0)),
    set(maps) { if (maps) { a.value = maps.textures[0]; b.value = maps.textures[1]; } },
  };
}

/** The bake's pass: one fragment a texel of a horizon map, drawn with a QuadMesh. `map` is the relief map read (its
 * value set before each drawing); size (x, y) the map's box in height-space units, z a texel, w the reach;
 * depth (x, y, z) what the relief map's channels are multiplied by to give the relief (tsl/depth.ts's dpReliefB with
 * the tool mask 1: x the large relief's depth as the shadow sees it, y the fine relief's, z the whole), w which half of
 * the directions (0 for A, 1 for B). */
export function horizonPass() {
  const map: N = texture(new DataTexture(), vec2(0.0)).setName('uHzMap');
  const size = uniform(new Vector4()).setName('uHzSize'), depth = uniform(new Vector4()).setName('uHzDepth');
  const relief = (c: N, lod: N): N => {
    const t = map.sample(c).level(lod).setName('uHzMap');
    return t.r.mul(2.0).sub(1.0).mul(depth.x).add(t.g.mul(2.0).sub(1.0).add(t.b.mul(3.0).sub(1.5)).mul(depth.y)).add(t.a.mul(2.8).sub(2.5).mul(depth.z));
  };
  const node = Fn(() => {
    const c = uv().toVar(), r0 = relief(c, 0.0).toVar(), best = vec4(0.0).toVar();
    // (the four directions of this half, each as a step in map coordinates per unit of height space)
    const dir = [0, 1, 2, 3].map((k) => {
      const f = depth.w.mul(4.0).add(k).mul(QUARTER).toVar();
      return vec2(cos(f), sin(f)).div(size.xy).toVar();
    });
    Loop(HZ_STEPS, ({ i }: N) => {
      const s = float(i).add(1.0).div(HZ_STEPS).toVar(), t = size.w.mul(s).mul(s).toVar();
      // (the map read at the level of the gap between this step and the last, so no relief between them is skipped)
      const lod = max(log2(size.w.mul(s.mul(2.0).sub(1.0 / HZ_STEPS)).div(HZ_STEPS).div(size.z)), 0.0).toVar();
      const r = vec4(relief(c.add(dir[0].mul(t)), lod), relief(c.add(dir[1].mul(t)), lod), relief(c.add(dir[2].mul(t)), lod), relief(c.add(dir[3].mul(t)), lod));
      best.assign(max(best, r.sub(r0).div(t)));
    });
    return best.div(sqrt(best.mul(best).add(1.0)));
  });
  const m = new NodeMaterial();
  m.fragmentNode = node();
  m.depthTest = m.depthWrite = false;
  return { quad: new QuadMesh(m), map, size, depth };
}

// ---- A 3D map's horizons: the shader's reads and the bake's pass (the arithmetic is hz3* above) ----

// (each texture's four directions as three vec4s, their x, y and z; a channel with no direction is all zeros, so its
// weight is nothing)
const D3 = Array.from({ length: HZ3_MAPS }, (_, t) => [0, 1, 2].map((a) => { const v = [0, 1, 2, 3].map((k) => hz3Dir(4 * t + k)[a]); return vec4(v[0], v[1], v[2], v[3]); }));
const blank3 = () => { const t = new Data3DTexture(new Uint8Array(4), 1, 1, 1); t.needsUpdate = true; return t; };

/** Self-shadow from a 3D map's horizons H (HZ3_MAPS vec4s) for unit light direction L at a surface of unit normal n
 * (hz3Shadow), times what the marched shadow also applies on a 3D map (tsl/depth.ts, shadowBody): detail finer than
 * a texel casts no shadow in the map, so how far the point lies under the map's smoothed surface (`below`, in
 * texels), by how grazing the light is, stands in for it. Called inside a function (it keeps variables). */
export function hzShadow3(H: N[], L: N, n: N, below: N): N {
  const nl = dot(n, L).toVar(), t = L.sub(n.mul(nl)).toVar(), d = t.div(max(length(t), 1e-6)).toVar();
  const num = float(0.0).toVar(), den = float(0.0).toVar();
  H.forEach((h, i) => {
    const w = max(D3[i][0].mul(d.x).add(D3[i][1].mul(d.y)).add(D3[i][2].mul(d.z)).sub(HZ3_COS), 0.0).toVar();
    num.addAssign(dot(w, h)); den.addAssign(dot(w, vec4(1.0)));
  });
  const lit = float(1.0).sub(clamp(below.mul(2.0).mul(sqrt(max(float(1.0).sub(nl.mul(nl)), 0.0))).div(max(nl, 0.15)), 0.0, 1.0).mul(0.85));
  return select(nl.greaterThan(0.02), smoothstep(-HZ_SOFT, 0.0, nl.sub(num.div(max(den, 1e-6)))), 1.0).mul(lit);
}

/** The depth layer's reads of a 3D map's horizon maps, for one material: the shadow only. The occlusion stays the
 * layer's own (its cavity is worked out at the pixel, finer than a 3D map's texel), so `occlusion` is not read. */
export function horizonShade3(): HorizonShade {
  // (named, the same in every shader built from these functions, each read a copy named again: see horizonShade)
  const maps: N[] = Array.from({ length: HZ3_MAPS }, (_, i) => texture3D(blank3()).setName(`uDpHz${i}`));
  const read = (c: N): N[] => maps.map((m, i) => m.sample(c).level(0).setName(`uDpHz${i}`));
  return {
    shadow: (c, _lod, L, n, below) => hzShadow3(read(c), L, n, below),
    occlusion: () => float(0.0),
    touch: () => read(vec3(0.5)).reduce((s: N, t: N) => s.add(t.x), float(0.0)),
    set(m) { if (m) maps.forEach((x, i) => { x.value = m.textures[i]; }); },
  };
}

/** The bake's pass for a 3D map: one fragment a texel of one slice of one horizon texture. `map` the 3D relief map;
 * size (x, y, z) its box in object units, w the reach; depth (x, y, z) as horizonPass, w which texture (0 to
 * HZ3_MAPS - 1: directions 4 w to 4 w + 3 of hz3Dir); slice the slice's middle along the map's depth (0..1). */
export function horizonPass3() {
  const map: N = texture3D(blank3()).setName('uHzMap3');
  const size = uniform(new Vector4()).setName('uHzSize3'), depth = uniform(new Vector4()).setName('uHzDepth3'), slice = uniform(0.5).setName('uHzSlice3');
  const relief = (c: N): N => {
    const t = map.sample(c).level(0).setName('uHzMap3');
    return t.r.mul(2.0).sub(1.0).mul(depth.x).add(t.g.mul(2.0).sub(1.0).add(t.b.mul(3.0).sub(1.5)).mul(depth.y)).add(t.a.mul(2.8).sub(2.5).mul(depth.z));
  };
  const node = Fn(() => {
    const c = vec3(uv(), slice).toVar(), r0 = relief(c).toVar(), best = vec4(0.0).toVar();
    // (the four directions of this texture, each worked out from its number as hz3Dir does: the block's cell, the
    // middle skipped; whole numbers kept clear of a division's rounding by the half added. As a step in map
    // coordinates per object unit)
    const dir = [0, 1, 2, 3].map((k) => {
      const i = depth.w.mul(4.0).add(k).toVar(), m = i.add(step(12.5, i)).toVar();
      const q = floor(m.add(0.5).div(3.0)).toVar(), z = floor(m.add(0.5).div(9.0)).toVar();
      return normalize(vec3(m.sub(q.mul(3.0)).sub(1.0), q.sub(z.mul(3.0)).sub(1.0), z.sub(1.0))).div(size.xyz).toVar();
    });
    Loop(HZ_STEPS, ({ i }: N) => {
      const s = float(i).add(1.0).div(HZ_STEPS).toVar(), t = size.w.mul(s).mul(s).toVar();
      const r = vec4(relief(c.add(dir[0].mul(t))), relief(c.add(dir[1].mul(t))), relief(c.add(dir[2].mul(t))), relief(c.add(dir[3].mul(t))));
      best.assign(max(best, r.sub(r0).div(t)));
    });
    return best.div(sqrt(best.mul(best).add(1.0)));
  });
  const m = new NodeMaterial();
  m.fragmentNode = node();
  m.depthTest = m.depthWrite = false;
  return { quad: new QuadMesh(m), map, size, depth, slice };
}
