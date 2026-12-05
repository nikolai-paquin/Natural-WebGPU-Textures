// A growth layer's two maps, both over the same box and at the same size as the base's relief map (depth/node-bake.ts),
// so one coordinate finds a point in all three:
//  - the layer's map: its field (layers/node.ts, lyField) and its own fine relief, drawn once. The base's height there
//    is read from the base's own map, texel for texel, rather than worked out again. Half floats, so the field's level
//    is not cut into steps where the amount's edge crosses it (in 8 bits a soft edge showed up to a fifth of the
//    layer's thickness a step). Never filtered to a smaller size: it is read only texel for texel, by the joined map's
//    drawing, so it has no mip levels;
//  - the joined map: the base's texel with the layer's thickness stacked on it by the parameter table's uniforms
//    (layers/node.ts, lyJoin), in the base's own channels and texel type. It stands in the base's place in the
//    material (its uDpBake2 or uDpBake3), so the march, the self-shadow, the cavity's ring and the displacement read
//    one map, one tap a step, as without layers. It is drawn again when a layer's uniform changes: two taps and a
//    little arithmetic a texel, in one pass (a 2D map, and three's mip levels after it) or one a slice (a 3D map);
//    never the base's bake, never the layer's field, never a new shader. Its mip levels are made as the base's are
//    (by three, level from level), so a level of it holds what the same level of a blend's own map holds.
//  - a 3D map (a solid, read in object space): RenderTarget3Ds the size of the base's, drawn slice by slice;
//  - a 2D map (read in the UVs): RenderTargets the size of the base's.
// The layer's map is kept and counted as the base's maps are: shared by every material with the same layer over the
// same base map, drawn again only when the base's map is drawn again (its texture or the time it was drawn changes),
// the layer's kind, mode or scale changes, or the device is lost. Never for the amount, edge, thickness, lift or
// breakup: those are uniforms, and changing one draws the joined map alone. The joined map is one material's own.
import { RenderTarget, RenderTarget3D, QuadMesh, NodeMaterial, Vector4, Data3DTexture, DataTexture, UnsignedByteType, HalfFloatType, RGBAFormat, LinearFilter, LinearMipmapLinearFilter, ClampToEdgeWrapping, type Texture } from 'three/webgpu';
import { Fn, uniform, uv, vec3, vec4, mix, texture, texture3D, int, float } from 'three/tsl';
import type { NodeBake } from '../depth/node-bake';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** A layer's map. */
export interface LayerMap { key: string; texture: Texture; users: number; renderer: unknown; bytes: number; ms: number; made: number; target: RenderTarget | RenderTarget3D }
/** A material's joined map on one mesh: the base with the layer on it, as drawn for `key`. */
export interface JoinMap { key: string; texture: Texture; renderer: unknown; bytes: number; ms: number; target: RenderTarget | RenderTarget3D }

/** How many layer maps (bakes) and joined maps (joins) have been drawn since the page loaded: for the proof that a
 * uniform write draws no layer's map, and one joined map. */
export const layerStats = { bakes: 0, joins: 0 };

const maps = new Map<string, LayerMap>();
const joined = new Set<JoinMap>();

/** The drawing program for one material's layer: its field's texel over the base's map. */
export interface LayerProgram { quad: QuadMesh; box: N; size: N; base: N; object: boolean }
/** The drawing program for one material's joined map: the layer's texel and the base's, joined. */
export interface JoinProgram { quad: QuadMesh; slice: N; base: N; layer: N; object: boolean }

const blankOf = (object: boolean) => {
  const t = object ? new Data3DTexture(new Uint8Array(4), 1, 1, 1) : new DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
};
const quadOf = (fragment: N) => {
  const m = new NodeMaterial();
  m.fragmentNode = fragment;
  m.depthTest = m.depthWrite = false;
  return new QuadMesh(m);
};

/** The layer's program: `texel(p, px, s)` the layer's field at p over the base's height s (vec4); `touch` its named
 * uniforms read once in this shader (see touch in tsl/depth.ts). */
export function layerProgram(object: boolean, texel: (p: N, px: N, s: N) => N, touch: N): LayerProgram {
  const box = uniform(new Vector4()), size = uniform(new Vector4()), blank = blankOf(object);
  const base: N = object ? texture3D(blank as Data3DTexture) : texture(blank, uv());
  // (the point as the base's bake took it: depth/node-bake.ts and dpBakePoint in tsl/depth.ts)
  const at = object ? vec3(uv(), box.w) : vec3(uv(), 0.0);
  const p = object ? box.xyz.add(at.mul(size.xyz)) : vec3((mix as N)(box.xy, box.zw, uv()), 0.0);
  const t: N = (object ? base.sample(at) : base.sample(uv())).level(0);
  const f = texel(p, size.w, t.xy.sub(0.25).mul(2.0)).toVar();
  // (the driver stored as the base's channels are, 0.25 + 0.5 g, as it may run past 0..1; the noise, cracks and the
  // layer's fine relief at the map's footprint as they are)
  return { quad: quadOf(vec4(f.x.mul(0.5).add(0.25), f.y, f.z, f.w).add(touch)), box, size, base, object };
}

/** The joined map's program: `texel(t, tb)` the joined texel from the layer's and the base's (layers/node.ts, lyJoin);
 * `touch` its named uniforms read once in this shader. */
export function joinProgram(object: boolean, texel: (t: N, tb: N) => N, touch: N): JoinProgram {
  const slice = uniform(0.5), b0 = blankOf(object), b1 = blankOf(object);
  const base: N = object ? texture3D(b0 as Data3DTexture) : texture(b0, uv());
  const layer: N = object ? texture3D(b1 as Data3DTexture) : texture(b1, uv());
  // (texel for texel: the three maps are of one size, and the quad's coordinate is each texel's middle)
  const at = vec3(uv(), slice);
  const read = (t: N): N => (object ? t.sample(at) : t.sample(uv())).level(0);
  // (in a function: the texel's arithmetic assigns to variables of its own)
  return { quad: quadOf((Fn(() => texel(read(layer).toVar(), read(base).toVar()).add(touch)) as N)()), slice, base, layer, object };
}

interface Renderer { getRenderTarget(): unknown; getActiveCubeFace(): number; getActiveMipmapLevel(): number; setRenderTarget(t: unknown, face?: number, mip?: number): void; autoClear: boolean }

// Draws a quad into a target, once (2D) or once a slice (3D, each(z) before it), the renderer's target put back after.
function drawInto(renderer: Renderer, quad: QuadMesh, target: RenderTarget | RenderTarget3D, slices: number, each: (z: number) => void) {
  const rt = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(), auto = renderer.autoClear;
  renderer.autoClear = false;
  if (slices) for (let z = 0; z < slices; z++) { each(z); renderer.setRenderTarget(target, z); quad.render(renderer as N); }
  else { renderer.setRenderTarget(target); quad.render(renderer as N); }
  renderer.setRenderTarget(rt, face, mip);
  renderer.autoClear = auto;
}

// A target of d texels: 3D, or 2D with or without mip levels.
function targetOf(object: boolean, d: number[], type: number, mips: boolean) {
  const opts = { type: type as typeof UnsignedByteType, format: RGBAFormat, depthBuffer: false, magFilter: LinearFilter } as const;
  const t = object
    ? new RenderTarget3D(d[0], d[1], d[2], { ...opts, minFilter: LinearFilter, generateMipmaps: false })
    : new RenderTarget(d[0], d[1], { ...opts, minFilter: mips ? LinearMipmapLinearFilter : LinearFilter, generateMipmaps: mips });
  t.texture.wrapS = t.texture.wrapT = (t.texture as N).wrapR = ClampToEdgeWrapping;
  return t;
}
const dimsOf = (b: NodeBake, object: boolean) => {
  const img = b.texture.image as { width: number; height: number; depth?: number };
  return [img.width, img.height, object ? img.depth ?? 1 : 1];
};

/** The layer's map over base map `b`, under `key` (layers/params.ts, layerKey), drawn now if missing; the caller holds
 * it until it calls releaseLayer(). */
export function layerMap(renderer: Renderer, prog: LayerProgram, b: NodeBake, key: string): LayerMap {
  let e = maps.get(key);
  if (e && e.renderer === renderer) return e;
  // (a map from a lost device is made anew)
  if (e) { e.target.dispose(); maps.delete(key); }
  const d = dimsOf(b, prog.object);
  const size = [1 / b.scale.x, 1 / b.scale.y, 1 / b.scale.z], texel = 1 / b.scale.w, lo = b.box;
  const t0 = performance.now();
  const target = targetOf(prog.object, d, HalfFloatType, false);
  prog.base.value = b.texture;
  if (prog.object) prog.size.value.set(size[0], size[1], size[2], texel);
  else { prog.box.value.set(lo.x, lo.y, lo.x + size[0], lo.y + size[1]); prog.size.value.set(size[0], size[1], 1, texel); }
  drawInto(renderer, prog.quad, target, prog.object ? d[2] : 0, (z) => prog.box.value.set(lo.x, lo.y, lo.z, (z + 0.5) / d[2]));
  layerStats.bakes++;
  e = { key, target, texture: target.texture, users: 0, renderer, bytes: d[0] * d[1] * d[2] * 8, ms: performance.now() - t0, made: performance.now() };
  maps.set(key, e);
  return e;
}

/** Holds a layer's map; releaseLayer() lets it go, and the last to let go frees it. */
export function holdLayer(e: LayerMap) { e.users++; }
export function releaseLayer(e: LayerMap) {
  if (--e.users > 0) return;
  e.target.dispose();
  if (maps.get(e.key) === e) maps.delete(e.key);
}

/** The joined map of base map `b` and the layer's `layer`, for `key` (layers/params.ts, joinKey: the two maps and the
 * table's values). `old` is the one this material holds for the mesh: returned as it is when it was drawn for this
 * key, drawn again into the same target when only the key differs, freed and made anew when the size, the texel type
 * (the base's: half floats with the relief16 extra) or the device does. The caller frees the last with freeJoin(). */
export function joinMap(renderer: Renderer, prog: JoinProgram, b: NodeBake, layer: LayerMap, key: string, old?: JoinMap, type: number = UnsignedByteType): JoinMap {
  if (old && old.key === key && old.renderer === renderer) return old;
  const d = dimsOf(b, prog.object), o = old?.target as (RenderTarget3D & { depth: number }) | undefined;
  const keep = !!o && old!.renderer === renderer && o.width === d[0] && o.height === d[1] && (!prog.object || o.depth === d[2]) && o.texture.type === type;
  if (old && !keep) freeJoin(old);
  const t0 = performance.now(), target = keep ? old!.target : targetOf(prog.object, d, type, true);
  prog.base.value = b.texture; prog.layer.value = layer.texture;
  drawInto(renderer, prog.quad, target, prog.object ? d[2] : 0, (z) => { prog.slice.value = (z + 0.5) / d[2]; });
  layerStats.joins++;
  const bytes = d[0] * d[1] * d[2] * 4 * (prog.object ? 1 : 4 / 3) * (type === UnsignedByteType ? 1 : 2);
  const e: JoinMap = keep ? Object.assign(old!, { key, ms: performance.now() - t0 }) : { key, target, texture: target.texture, renderer, bytes, ms: performance.now() - t0 };
  joined.add(e);
  return e;
}
/** Frees a joined map. */
export function freeJoin(e: JoinMap) { e.target.dispose(); joined.delete(e); }

/** Every layer map held now, and every joined map: for reporting memory. */
export function layerMaps(): readonly LayerMap[] { return [...maps.values()]; }
export function joinMaps(): readonly JoinMap[] { return [...joined]; }

/** For checking a 2D map's mip chain: the mean of each channel (0..1) of `tex` at mip `level` (layer 0 or more: that
 * layer of an array texture), sampled on an n by n grid. A check, not drawing: the map, then a small target read back. */
export async function layerMean(renderer: N, tex: Texture, layer: number, level: number, n = 32): Promise<number[]> {
  const t = new RenderTarget(n, n, { depthBuffer: false });
  const m = new NodeMaterial();
  m.fragmentNode = layer < 0 ? (texture(tex, uv()) as N).level(float(level)) : (texture(tex, uv()) as N).depth(int(layer)).level(float(level));
  const q = new QuadMesh(m), rt = renderer.getRenderTarget();
  renderer.setRenderTarget(t); q.render(renderer); renderer.setRenderTarget(rt);
  const px = await renderer.readRenderTargetPixelsAsync(t, 0, 0, n, n);
  t.dispose(); m.dispose();
  const out = [0, 0, 0, 0];
  for (let i = 0; i < px.length; i++) out[i % 4] += px[i] / 255;
  return out.map((v) => v / (n * n));
}
