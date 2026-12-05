// The relief baked into a map for the WebGPU renderer: what V1's depth/bake.ts did (removed since), drawn with three's node materials. The map and its rules are the same: a family reading its height
// in UVs gets a mip-mapped 2D map over the mesh's UV box; one reading it in object space a low-resolution 3D texture
// over the mesh's bounding box, drawn slice by slice. RGBA8, which every WebGPU device can render to and filter; with
// the relief16 extra (a source's `hook`) RGBA16F, which every device can as well, and, on a 2D map, horizon maps too.
//
// Maps are shared and counted: two materials with the same relief on the same mesh use one map. A map is drawn again
// only when something it depends on changes: the height's identity (the family, its kind and the marks compiled in),
// a uniform that is not a colour, the mesh's box. While a slider that changes the relief is being dragged (a new map
// asked for within REDO ms of the last one for the same height and mesh), the map is drawn at half resolution each
// way, and again in full once the edits pause. A lost device loses the maps: each remembers the renderer it was drawn
// with, and one asked for by a new renderer (the stage makes one when the device is lost) is drawn again.
//
// When it runs: before the frame, never inside it. The stage asks each mesh's material to prepare itself
// (`userData.depth.prepare(mesh, renderer)`, stage.ts) before it calls render(), and prepare draws any map that is
// missing. three's WebGPU renderer calls a material's onBeforeRender no more (only the object's), and a render nested
// in a node's updateBefore (as three's ReflectorNode does) was not tried here, so a mesh drawn without the stage is
// shaded without the map (the relief evaluated directly, as the low tier does) until something prepares it.
import { RenderTarget, RenderTarget3D, QuadMesh, NodeMaterial, Vector4, Box2, Box3, Vector2, UnsignedByteType, RGBAFormat, LinearFilter, LinearMipmapLinearFilter, ClampToEdgeWrapping, type BufferGeometry, type Texture } from 'three/webgpu';
import { uniform, uv } from 'three/tsl';
import type { ReliefHook } from './node-layer';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** What a map is made from: the height's texel function, its identity and the uniforms it reads. */
export interface NodeBakeSource {
  /** The texel at a height-space point, `(p, px) => vec4` (tsl/depth.ts's dpBake for one material). */
  texel: (p: N, px: N) => N;
  /** The point for map coordinate uv, `(uv, box, size) => vec3` (tsl/depth.ts's dpBakePoint). */
  point: (uv: N, box: N, size: N) => N;
  /** Added to the texel: declares the uniforms the height reads in the bake's own shader (tsl/depth.ts, touch). */
  touch?: N;
  /** Names the height function and every choice made when its graph was built (kind, marks): two sources with the
   * same id and the same uniform values bake the same map. */
  id: string;
  /** The uniforms that shape the relief, by name (colours and textures among them are skipped). */
  uniforms: Record<string, { value: unknown }>;
  space: 'uv' | 'object';
  /** Texels per unit of height space wanted (capped by cap). */
  density: number;
  /** Largest side in texels (2D) or along the longest axis (3D). */
  cap: number;
  /** Margin round the box, in height-space units. */
  margin: number;
  /** A relief extra (relief16/index.ts; none by default): the maps' texel type and, on a 2D map, horizon maps drawn
   * after it, from `depth` (the relief's depths as the self-shadow reads them, node-layer.ts). */
  hook?: ReliefHook;
  depth?: number[];
}

/** A made map: its texture, and the numbers the shader needs to find a point in it (uDpBox, uDpBoxS). */
export interface NodeBake {
  texture: Texture;
  box: Vector4;
  scale: Vector4;
  /** Bytes on the graphics card, and how long the last drawing of it took on the CPU side (ms). */
  bytes: number;
  ms: number;
  /** The horizon maps drawn after a 2D map, with a relief extra (relief16) only. */
  hz?: HorizonMaps;
}
/** Textures drawn from a relief map by a relief extra, freed with it (dispose); `renderer` the one they were drawn with. */
export interface HorizonMaps { textures: Texture[]; bytes: number; renderer: unknown; dispose(): void }

interface Renderer { getRenderTarget(): unknown; getActiveCubeFace(): number; getActiveMipmapLevel(): number; setRenderTarget(t: unknown, face?: number, mip?: number): void; autoClear: boolean }
interface Entry extends NodeBake { key: string; target: RenderTarget | RenderTarget3D; users: number; draft: boolean; made: number; renderer: unknown }
// (one quad material per source function: the box and size are its own uniforms, set per drawing and per slice)
interface Program { quad: QuadMesh; box: N; size: N }

const REDO = 180;
const maps = new Map<string, Entry>();
const lastFor = new Map<string, number>();
const programs = new WeakMap<NodeBakeSource['texel'], Program>();

const uvBoxes = new WeakMap<BufferGeometry, Box2>();
function uvBox(g: BufferGeometry): Box2 {
  let b = uvBoxes.get(g);
  if (!b) {
    b = new Box2(new Vector2(0, 0), new Vector2(1, 1));
    const a = g.attributes.uv;
    if (a && a.count) { b.makeEmpty(); const v = new Vector2(); for (let i = 0; i < a.count; i++) b.expandByPoint(v.set(a.getX(i), a.getY(i))); }
    uvBoxes.set(g, b);
  }
  return b;
}
function objectBox(g: BufferGeometry): Box3 {
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox!;
}

// (the uniforms' values that shape the relief, as text: everything but colours and textures)
function valuesOf(u: Record<string, { value: unknown }>): string {
  const out: string[] = [];
  for (const k of Object.keys(u).sort()) {
    const v = u[k]?.value as N;
    if (v == null || v.isColor || v.isTexture) continue;
    if (typeof v === 'number') out.push(`${k}${v}`);
    else if (typeof v.toArray === 'function') out.push(`${k}${v.toArray().join(',')}`);
  }
  return out.join(';');
}

function program(src: NodeBakeSource): Program {
  let p = programs.get(src.texel);
  if (!p) {
    const box = uniform(new Vector4()), size = uniform(new Vector4());
    const m = new NodeMaterial();
    m.fragmentNode = src.texel(src.point(uv(), box, size), size.w).add(src.touch ?? 0.0);
    m.depthTest = m.depthWrite = false;
    p = { quad: new QuadMesh(m), box, size };
    programs.set(src.texel, p);
  }
  return p;
}

/** The map for a source on a geometry, drawn now (before the frame) if it is missing or stale. `slot` names the
 * height and the mesh (for spotting a dragged slider); the caller holds the returned map until it calls release(). */
export function bake(renderer: Renderer, src: NodeBakeSource, g: BufferGeometry, slot: string): NodeBake {
  let lo: number[], size: number[], dims: number[];
  if (src.space === 'uv') {
    const b = uvBox(g);
    lo = [b.min.x - src.margin, b.min.y - src.margin, 0];
    size = [b.max.x - b.min.x + 2 * src.margin, b.max.y - b.min.y + 2 * src.margin, 1];
    const k = Math.min(src.density, src.cap / Math.max(size[0], size[1]));
    dims = [Math.max(8, Math.ceil(size[0] * k)), Math.max(8, Math.ceil(size[1] * k)), 1];
  } else {
    const b = objectBox(g);
    lo = [b.min.x - src.margin, b.min.y - src.margin, b.min.z - src.margin];
    size = [b.max.x - b.min.x + 2 * src.margin, b.max.y - b.min.y + 2 * src.margin, b.max.z - b.min.z + 2 * src.margin];
    const k = Math.min(src.density, src.cap / Math.max(...size));
    dims = size.map((s) => Math.max(4, Math.ceil(s * k)));
  }
  const key = `${src.space}|${src.id}|${valuesOf(src.uniforms)}|${lo.map((x) => x.toFixed(4))}|${dims}`;
  const now = performance.now();
  let e = maps.get(key);
  if (e && e.renderer === renderer && !(e.draft && now - (lastFor.get(slot) ?? 0) > REDO)) return e;
  // (dragged: a cheap draft now, the full map once the edits pause)
  const draft = !e && now - (lastFor.get(slot) ?? -1e9) < REDO;
  const d = draft ? dims.map((n) => Math.max(4, Math.ceil(n / 2))) : dims.slice();
  if (src.space === 'uv') d[2] = 1;
  // (a map from a lost device, or of another size, is made anew)
  if (e && (e.renderer !== renderer || e.target.width !== d[0] || e.target.height !== d[1] || e.draft !== draft)) { e.target.dispose(); }
  const keep = e && e.renderer === renderer && e.target.width === d[0] && e.target.height === d[1] && e.draft === draft;
  const t0 = performance.now();
  const target = keep ? e!.target : makeTarget(src.space, d, src.hook?.type);
  draw(renderer, src, target, lo, size, d);
  const hz = src.hook?.horizon ? src.hook.horizon(renderer, target.texture, d, size, src.depth!, e?.hz, src.space) : undefined;
  const ms = performance.now() - t0;
  const texel = Math.max(...size.slice(0, src.space === 'uv' ? 2 : 3).map((s, i) => s / d[i]));
  const bytes = d[0] * d[1] * d[2] * 4 * (src.space === 'uv' ? 4 / 3 : 1) * (src.hook ? 2 : 1) + (hz?.bytes ?? 0);
  const scale = new Vector4(1 / size[0], 1 / size[1], 1 / size[2], 1 / texel);
  if (e) Object.assign(e, { target, texture: target.texture, ms, bytes, draft, made: now, renderer, scale, hz });
  else {
    e = { key, target, texture: target.texture, users: 0, draft, made: now, renderer, ms, bytes, box: new Vector4(lo[0], lo[1], lo[2], 0), scale, hz };
    maps.set(key, e);
  }
  lastFor.set(slot, now);
  return e;
}

/** Holds a map (a material using it); release() lets it go, and the last to let go frees it. */
export function hold(b: NodeBake) { (b as Entry).users++; }
export function release(b: NodeBake) {
  const e = b as Entry;
  if (--e.users > 0) return;
  e.target.dispose(); e.hz?.dispose();
  if (maps.get(e.key) === e) maps.delete(e.key);
}

function makeTarget(space: 'uv' | 'object', d: number[], type: number = UnsignedByteType) {
  const opts = { type: type as typeof UnsignedByteType, format: RGBAFormat, depthBuffer: false, magFilter: LinearFilter } as const;
  if (space === 'uv') {
    const t = new RenderTarget(d[0], d[1], { ...opts, minFilter: LinearMipmapLinearFilter, generateMipmaps: true });
    t.texture.wrapS = t.texture.wrapT = ClampToEdgeWrapping;
    return t;
  }
  const t = new RenderTarget3D(d[0], d[1], d[2], { ...opts, minFilter: LinearFilter, generateMipmaps: false });
  t.texture.wrapS = t.texture.wrapT = (t.texture as N).wrapR = ClampToEdgeWrapping;
  return t;
}

// Draws the map: the quad once (2D) or once per slice (3D), the renderer's target put back after.
function draw(renderer: Renderer, src: NodeBakeSource, target: RenderTarget | RenderTarget3D, lo: number[], size: number[], d: number[]) {
  const { quad, box, size: sz } = program(src);
  const texel = Math.max(...size.slice(0, src.space === 'uv' ? 2 : 3).map((s, i) => s / d[i]));
  const rt = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(), auto = renderer.autoClear;
  renderer.autoClear = false;
  if (src.space === 'uv') {
    box.value.set(lo[0], lo[1], lo[0] + size[0], lo[1] + size[1]); sz.value.set(size[0], size[1], 1, texel);
    renderer.setRenderTarget(target);
    quad.render(renderer as N);
  } else {
    sz.value.set(size[0], size[1], size[2], texel);
    for (let z = 0; z < d[2]; z++) {
      box.value.set(lo[0], lo[1], lo[2], (z + 0.5) / d[2]);
      renderer.setRenderTarget(target, z);
      quad.render(renderer as N);
    }
  }
  renderer.setRenderTarget(rt, face, mip);
  renderer.autoClear = auto;
}

/** Every map held now: for reporting memory and bake times. */
export function bakes(): readonly NodeBake[] { return [...maps.values()]; }
