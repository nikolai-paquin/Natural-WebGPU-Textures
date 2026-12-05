// @natural-textures/core/norepeat: a three.js material that lays a set of tiling maps (as the studio exports them:
// colour, normal, roughness, and metalness, occlusion and height where there are any) over a large surface without
// the eye finding the same knot or stain in every repeat. The sampling is tsl/norepeat.ts (hex tiling after
// Mikkelsen, JCGT 2022, the blend keeping its contrast after Heitz & Neyret, HPG 2018); this file is the three.js side:
// a MeshStandardNodeMaterial (or MeshPhysicalNodeMaterial) with the maps in its own slots, each slot read through the
// no-repeat functions instead of a plain texture lookup, and its settings in uniforms, so they can change without a
// recompile.
//
// Three modes: 'hex' (random offset and, unless switched off, a random turn per hexagon, three samples blended), for
// stone, metal, plaster, bark, anything without a regular structure; 'variation' (the plain repeat, with a large-scale
// field varying its tone, warmth, roughness and relief depth), for weave, brick, scales, tiles, mail, whose lattice a
// hex tiling would break; and 'plain' (an ordinary repeat, for comparison). Turn rotation off for anything with a
// direction (wood grain, brushed metal): it is then only offset. Registers nothing; not part of the base entry.
//
// The same functions as GLSL text, for another engine, are NOREPEAT (glsl.ts here): the studio's no-repeat kit hands
// them out as norepeat.glsl. Nothing in this library draws with them.
//
// How (noRepeatNode): the shared pieces (the UV's derivatives, the three samples, their weights,
// the variation field) are worked out once a pixel in the material's own setupDiffuseColor, in the fragment's main
// scope before anything branches, and each map's value is handed on through a variable its slot's node reads.
// Cost per pixel in hex mode: per map present, one lookup of its mean and up to three samples (the third and second
// skipped where their weight is under 1e-4), plus up to three of the height (or colour) to sharpen the weights.
import * as THREE from 'three';
import { MeshStandardNodeMaterial, MeshPhysicalNodeMaterial } from 'three/webgpu';
import { uniform, texture, uv, float, vec3, vec4, dFdx, dFdy, clamp, diffuseColor, normalMap, materialReference } from 'three/tsl';
import { NOREPEAT } from './glsl';
import { nrSetup, nrVary, nrSampler } from '../tsl/norepeat';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export { NOREPEAT };

/** The maps, as exported: colour (sRGB) and, where there are any, normal (tangent space, OpenGL +Y up), roughness,
 * metalness, ambient occlusion and height (0.5 the mean surface; used only to decide which sample wins in a blend). */
export interface NoRepeatMaps {
  map: THREE.Texture;
  normalMap?: THREE.Texture | null;
  roughnessMap?: THREE.Texture | null;
  metalnessMap?: THREE.Texture | null;
  aoMap?: THREE.Texture | null;
  heightMap?: THREE.Texture | null;
}

export type NoRepeatMode = 'plain' | 'hex' | 'variation';

export interface NoRepeatOptions {
  /** 'hex' (default), 'variation' (for regular structures) or 'plain'. */
  mode?: NoRepeatMode;
  /** Tiles per unit of the mesh's UV (default 1): the maps repeat this many times across UV 0..1. */
  repeat?: number;
  /** Hex mode: turn each hexagon's sample by a random angle (default true). Off for wood grain, brushed metal, weave. */
  rotation?: boolean;
  /** Hex mode, for a surface with a direction: how many times longer each hexagon is along the grain than across it
   * (default 1, an even lattice). Fewer edges then cross the grain and cut its long features end on. */
  stretch?: number;
  /** Which way the grain runs, in degrees from the tile's u axis toward v (default 90: up the tile). */
  grainAngle?: number;
  /** The share of each hexagon's random offset taken across the grain, 0..1 (default 1). 0 keeps every grain line in
   * its column, so lines run on unbroken across a hexagon's long edges and only where along them the figure falls
   * changes. */
  across?: number;
  /** Hex mode: the lattice's edge, in tiles (default 0.6). Smaller hides more but blends more often. */
  cell?: number;
  /** Hex mode: how sharply the three samples meet, 0 (soft, features ghosted) to 1 (crisp), default 0.6. */
  sharpness?: number;
  /** Hex mode: how much of the blend's lost contrast is restored, 0 to 1 (default 1, Heitz & Neyret's operator). */
  contrast?: number;
  /** The large-scale variation's strength, 0 to 1 (default 0 in hex mode, 0.6 in variation mode). */
  variation?: number;
  /** The variation's feature size, in tiles (default 3.7: not a whole number, so it never lines up with the repeat). */
  variationSize?: number;
  /** Another arrangement of the same settings (a whole number, default 0). */
  seed?: number;
}

/** The uniforms behind a no-repeat material (material.userData.noRepeat), changed by setNoRepeat. */
export interface NoRepeatUniforms {
  uNrA: THREE.IUniform<THREE.Vector4>;
  uNrB: THREE.IUniform<THREE.Vector4>;
  uNrC: THREE.IUniform<THREE.Vector4>;
  uNrScale: THREE.IUniform<number>;
  nrHeight: THREE.IUniform<THREE.Texture | null>;
}

const MODES: Record<NoRepeatMode, number> = { plain: 0, hex: 1, variation: 2 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Writes `options` into a no-repeat material's uniforms (no recompile). Returns the material. */
export function setNoRepeat<M extends THREE.Material>(m: M, options: NoRepeatOptions = {}): M {
  const u = m.userData.noRepeat as NoRepeatUniforms | undefined;
  if (!u) return m;
  const mode = options.mode ?? 'hex';
  u.uNrA.value.set(MODES[mode] ?? 1, Math.max(0.05, options.cell ?? 0.6), clamp01(options.sharpness ?? 0.6), options.rotation === false ? 0 : 1);
  u.uNrC.value.set(Math.max(1, Math.min(8, options.stretch ?? 1)), ((options.grainAngle ?? 90) * Math.PI) / 180, clamp01(options.across ?? 1), 0);
  u.uNrB.value.set(clamp01(options.contrast ?? 1), clamp01(options.variation ?? (mode === 'variation' ? 0.6 : 0)), Math.max(0.05, options.variationSize ?? 3.7), Math.max(0, Math.round(options.seed ?? 0)));
  u.uNrScale.value = options.repeat ?? 1;
  return m;
}

/**
 * Makes a node material (MeshStandardNodeMaterial or MeshPhysicalNodeMaterial) whose `map` (and any of normalMap,
 * roughnessMap, metalnessMap, aoMap) hold tiling maps read them without visible repetition; `heightMap` (not a
 * three.js slot) only steers the blend. The maps stay in their slots (and multiply as three's own would: colour by
 * `color`, roughness by `roughness`...); their lookups are replaced by colorNode, roughnessNode, metalnessNode, aoNode
 * and normalNode. Sets each map to repeat. Returns the material, its uniforms (uniform nodes) in `userData.noRepeat`.
 */
export function noRepeatNode<M extends THREE.Material>(material: M, options: NoRepeatOptions = {}, heightMap: THREE.Texture | null = null): M {
  const m = material as N;
  const u: N = { uNrA: uniform(new THREE.Vector4()), uNrB: uniform(new THREE.Vector4()), uNrC: uniform(new THREE.Vector4(1, Math.PI / 2, 1, 0)), uNrScale: uniform(1), nrHeight: { value: heightMap } };
  for (const k of ['uNrA', 'uNrB', 'uNrC', 'uNrScale']) u[k].setName(k);
  m.userData.noRepeat = u;
  setNoRepeat(m, options);
  for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, heightMap]) if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; }
  const tex = (t: THREE.Texture) => texture(t) as N, ref = (name: string, type: string): N => materialReference(name, type);
  // (the values handed from the shared step to each slot's node: variables assigned once, in setupDiffuseColor)
  const rough = float(1.0).toVar('nrRough'), metal = float(1.0).toVar('nrMetal'), ao = float(1.0).toVar('nrAO'), nrN = vec3(0.0, 0.0, 1.0).toVar('nrN');
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) {
    setupDiffuse.call(this, builder);
    // (the main scope: derivatives first, then the samples' places and weights, sharpened, and the variation)
    const nuv = uv().mul(u.uNrScale).toVar('nrUv');
    const dx = dFdx(nuv).toVar('nrDx'), dy = dFdy(nuv).toVar('nrDy');
    const set = nrSetup(nuv, u.uNrA, u.uNrB, u.uNrC).toVar('nrSet');
    const at = nrSampler(set, dx, dy, u.uNrB.x);
    const w = set.get('w').toVar('nrW');
    w.assign(at.sharpen(heightMap ? tex(heightMap) : tex(this.map), !heightMap, u.uNrA.z, w));
    const V = nrVary(nuv, u.uNrB).toVar('nrV');
    const c = at.sample(tex(this.map), w).toVar('nrColour');
    const rgb = clamp(c.rgb.mul(V.x.mul(0.22).add(1.0)).mul(vec3(1.0, 0.0, -1.0).mul(V.y.mul(0.07)).add(1.0)), 0.0, 1.0);
    diffuseColor.assign(vec4(ref('color', 'color').mul(rgb), diffuseColor.a.mul(c.a)));
    // (the roughness varies with the field whether or not there is a roughness map)
    rough.assign(clamp(ref('roughness', 'float').mul(this.roughnessMap ? at.sample(tex(this.roughnessMap), w).g : 1.0).add(V.z.mul(0.12)), 0.02, 1.0));
    metal.assign(ref('metalness', 'float').mul(this.metalnessMap ? at.sample(tex(this.metalnessMap), w).b : 1.0));
    if (this.aoMap) ao.assign(at.sample(tex(this.aoMap), w).r.sub(1.0).mul(ref('aoMapIntensity', 'float')).add(1.0));
    if (this.normalMap) { const n = at.normal(tex(this.normalMap), w); nrN.assign(vec3(n.xy.mul(V.w.mul(0.4).add(1.0)), n.z)); }
  };
  m.roughnessNode = rough;
  m.metalnessNode = metal;
  if (m.aoMap) m.aoNode = ao;
  // (three's normalMap node decodes 0..1 and applies normalScale and the frame, from tangents or the derivatives)
  if (m.normalMap) m.normalNode = normalMap(nrN.mul(0.5).add(0.5), ref('normalScale', 'vec2'));
  m.needsUpdate = true;
  return material;
}

/** Whether this environment can draw WebGL 2 (which three.js needs, and textureGrad with it), or WebGPU. */
const webgl2 = () => typeof WebGL2RenderingContext !== 'undefined' || (typeof navigator !== 'undefined' && !!(navigator as N).gpu);

/**
 * A material that lays `maps` over a surface without visible repetition (see NoRepeatOptions). `params` go to the
 * material as made (`physical: true` for a MeshPhysicalNodeMaterial; a MeshStandardNodeMaterial otherwise, for the
 * WebGPU renderer). Null where WebGL 2 is missing or there is no colour
 * map, so a page without it can fall back; never throws for that.
 */
export function noRepeatMaterial(maps: NoRepeatMaps, options: NoRepeatOptions = {}, params: THREE.MeshPhysicalMaterialParameters & { physical?: boolean } = {}): MeshStandardNodeMaterial | MeshPhysicalNodeMaterial | null {
  if (!webgl2() || !maps?.map) return null;
  const { physical, ...rest } = params;
  // (the colour map holds sRGB colour; a texture loaded without a colour space is taken to be one)
  if (maps.map.colorSpace === THREE.NoColorSpace) maps.map.colorSpace = THREE.SRGBColorSpace;
  const slots = { map: maps.map, normalMap: maps.normalMap ?? null, roughnessMap: maps.roughnessMap ?? null, metalnessMap: maps.metalnessMap ?? null, aoMap: maps.aoMap ?? null };
  const m = physical ? new MeshPhysicalNodeMaterial({ ...slots, ...rest } as N) : new MeshStandardNodeMaterial({ ...slots, ...rest } as N);
  // (a roughness or metalness map multiplies the material's value: 1 unless the caller set one)
  if (slots.roughnessMap && rest.roughness === undefined) m.roughness = 1;
  if (slots.metalnessMap && rest.metalness === undefined) m.metalness = 1;
  return noRepeatNode(m, options, maps.heightMap ?? null);
}

// ---- the lattice in plain numbers, as the shader works it out: for tests, and for anyone porting it ----

/** The three hexagon centres (integer lattice coordinates) whose samples blend at (x, y) in tiles, for a lattice edge
 * of `cell` tiles stretched `stretch` times along y (the grain's frame), and their weights (barycentric in the triangle,
 * summing to 1). Mirrors nrSetup. */
export function hexWeights(x: number, y: number, cell = 0.6, stretch = 1): { v: [number, number][]; w: [number, number, number] } {
  const px = x / cell, py = y / (cell * Math.max(1, stretch)), sx = px - py * 0.57735027, sy = py * 1.15470054;
  const bx = Math.floor(sx), by = Math.floor(sy), fx = sx - bx, fy = sy - by;
  if (fx + fy < 1) return { v: [[bx, by], [bx + 1, by], [bx, by + 1]], w: [1 - fx - fy, fx, fy] };
  return { v: [[bx + 1, by + 1], [bx + 1, by], [bx, by + 1]], w: [fx + fy - 1, 1 - fy, 1 - fx] };
}

/** The weights sharpened and biased toward the higher sample (h: three heights 0..1), summing to 1. Mirrors nrSharpenW. */
export function sharpenWeights(w: readonly number[], h: readonly number[], sharp = 0.6): [number, number, number] {
  const l = w.map((wi, i) => (1 + 7 * sharp) * Math.log(Math.max(wi, 1e-8)) + 5 * sharp * Math.log(h[i] + 0.05));
  const top = Math.max(...l), x = l.map((li) => Math.exp(li - top)), s = x[0] + x[1] + x[2];
  return [x[0] / s, x[1] / s, x[2] / s];
}
