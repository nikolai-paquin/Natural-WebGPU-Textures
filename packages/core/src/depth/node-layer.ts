// The shared depth and wear layer for a node material (WebGPU): what V1's depth/layer.ts did, with tsl/depth.ts in
// place of the GLSL chunks. A family that wants relief calls depthLayer() once per material with its height as a TSL
// function; the layer returns the depth functions built for this preset (tsl/depth.ts: depthBegin, depthNormal,
// depthShadow, depthWear) and the varyings, and itself sets the material's positionNode where the mesh is displaced.
// The family then, in its own nodes: `const d = fns.depthBegin(vDepthP, n, px, edge, viewDir)`, its colour at
// d.get('p'), `fns.depthWear(d, colour, rough, metal)`, `normalNode = fns.depthNormal(d, normalView)` (outside any
// branch), `aoNode = d.get('ao')`, and `fns.depthShadow(d, L)` on the key light in its lighting model (living/node.ts
// does all of this for the living kinds).
//
// As V1, decided when the material is made, from depthParams and the tier (depthTier()):
//  - high tier: the relief baked into a map (depth/node-bake.ts) and marched (parallax), the self-shadow read from it;
//    the large relief displaces the mesh (positionNode) when the depth mode allows it, the relief is deep enough to
//    see, and the mesh is dense enough to carry it (uDepthV.x, measured per mesh by prepare()). three's shadow pass
//    follows positionNode, so displaced relief casts its own shadow with no second material (V1 needed one);
//  - low tier: no map, no march, no displacement: the relief is shaded only (its slope, cavity and occlusion).
// With a relief extra set (depthRelief(): relief16, off by default) the maps are 16-bit and a 2D map's self-shadow
// and occlusion read horizons baked over it (ReliefHook below); with none, the graph is exactly as without it.
// Not as V1: the graph is built once for the tier the material was made in. V1 recompiled when the tier changed
// (its program key); here a tier change takes effect for materials made after it (the stage sets the tier before it
// makes any).
import { clamp } from 'three/tsl';
import { Vector4, type BufferGeometry, type InstancedBufferGeometry, type Mesh } from 'three/webgpu';
import { depthTier, depthRelief, type DepthBlock, type WearBlock } from '../depth';
import { depthParams } from './params';
import { meshSpacing } from './spacing';
import { depthFns, type DepthFns, type DenseLayer } from '../tsl/depth';
import type { DepthJoin } from '../blend/join';
import { bake, hold, release, type NodeBake, type HorizonMaps } from './node-bake';
import type { HorizonShade } from '../tsl/horizon';
import type { Texture } from 'three/webgpu';

/** A relief extra (relief16(), `@natural-textures/core/relief16`), set with setDepthRelief or createStage's `relief`
 * and read as each material is made. Passed in, so the layer's default path carries none of its code. */
export interface ReliefHook {
  /** Names it in the bake's key. */
  key: string;
  /** The maps' texel type (three's HalfFloatType). */
  type: number;
  /** Draws a map's horizon maps (size the map's box, depth its relief's depths as the self-shadow reads them),
   * reusing or freeing `old`; space says whether the map is 2D ('uv') or 3D ('object'). Undefined: none for it. */
  horizon?(renderer: N, map: Texture, d: number[], size: number[], depth: number[], old?: HorizonMaps, space?: 'uv' | 'object'): HorizonMaps | undefined;
  /** The shader's reads of them, one per material, for a map of that kind (undefined: none). */
  shade?(space?: 'uv' | 'object'): HorizonShade | undefined;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** The dense extra (`@natural-textures/core/dense`), set with setDepthDense and read as each displacing material is
 * made: one DenseLayer per material, told each mesh's spacing before it is drawn. */
export interface DenseHook { make(): DenseLayer & { set(spacing: number): void } }
let denseHook: DenseHook | null = null;
export const setDepthDense = (h: DenseHook | null) => { denseHook = h; };

/** The family's height for the layer, and what else it needs. */
export interface NodeHeightSource {
  /** `(p, px) => vec2`, large and fine relief, each 0..1 about 0.5: best a layout Fn, so it is emitted once. */
  height: (p: N, px: N) => N;
  /** Names the height and every choice made when it was built (family, kind): part of the bake's key. */
  id: string;
  /** The family's own uniforms that shape the relief (part of the bake's key, colours skipped). */
  uniforms?: Record<string, { value: unknown }>;
  /** 'object' (a 3D map over the bounding box) or 'uv' (the UVs as vec3(uv, 0), a 2D map). Default object. */
  space?: 'object' | 'uv';
  /** View space to height space and back (directions): needed for 'uv', where the frame is the UVs' own. */
  toSpace?: (v: N) => N;
  fromSpace?: (g: N) => N;
  /** Where the height is read in the vertex stage (default the object-space position). */
  vpos?: N;
  /** Texels per unit of height space the map wants; the tier's largest map caps it. Default: the cap. */
  density?: () => number;
  /** A smooth, shiny relief: its slope evaluated exactly, not from screen space. */
  smooth?: boolean;
  /** The cavity ring's least radius (V1's DP_RING), a number or a float node. Default 0.01. */
  ring?: N;
  /** Self-shadow from the whole relief even where the mesh carries the large part (V1's DP_SHADOW_ALL). */
  shadowAll?: boolean;
  /** The height as the bake sees it (V1's dpMarch): what is too fine to cast parallax left out. Default: height. */
  bakeHeight?: (p: N, px: N) => N;
  /** The cavity's blurred look, `(p, pxBlur, pxOwn) => vec2` (V1's dpPxKeep): parts V1 kept by the point evaluated at
   * pxOwn, the rest at pxBlur. Default: height(p, pxBlur). */
  ringHeight?: (p: N, pxBlur: N, pxOwn: N) => N;
}

/** What the family builds its nodes from. */
export interface NodeDepthLayer {
  fns: DepthFns;
  /** The point (height space), the object-space normal and a relief panel's levels, as varyings. */
  vDepthP: N;
  vDepthN: N;
  vDpRel: N;
  /** Add to one fragment node: declares the map's binding in that stage (see above). */
  touch: N;
  high: boolean;
  displace: boolean;
  parallax: boolean;
}

// (a mesh coarser than this, in object units, is not displaced; the largest map on the high tier, as V1)
const DENSE = 0.045;
const CAP_2D = 2048, CAP_3D = 128;

/** The layer for one node material, from the preset's depth and wear blocks and the structure's height. */
export function depthLayer(m: N, depth: DepthBlock | undefined, wear: WearBlock | undefined, src: NodeHeightSource): NodeDepthLayer {
  const p = depthParams(depth, wear), space = src.space ?? 'object';
  const high = depthTier() === 'high';
  const displace = high && (p.mode === 'auto' || p.mode === 'displace') && p.relief[0] > 0;
  const parallax = high && (p.mode === 'auto' || p.mode === 'parallax');
  const flags = {
    tool: p.a[0] > 0, chips: p.a[1] > 0, scratch: p.a[2] > 0, edge: p.a[3] > 0,
    dust: p.b[0] > 0, stains: p.b[1] > 0, pits: p.b[2] > 0, finish: p.b[3] > 0, checks: p.e[1] > 0, dents: p.e[2] > 0,
  };
  // (the marched height, 0 to 1 about 0.5, and the occlusion, kept for the unlit view's channels: userData.depth)
  const keep = (d: N) => {
    const t = fns.uniforms.uDepth as N;
    Object.assign(m.userData.depth ?? (m.userData.depth = {}), { height: clamp(d.get('r').div(t.x.add(t.y).add(1e-6)).add(0.5), 0.0, 1.0), ao: d.get('ao') });
  };
  // (the layers joined over this relief, a mark or a blend: blend/join.ts. Read by the depth functions as the shaders
  // are built, so a join pushed before the first draw is built in)
  const joins: DepthJoin[] = [];
  const joinKey = () => joins.map((x) => x.key).join('+');
  // (the relief extra, if a page set one: its horizons read by maps that march; see ReliefHook)
  const hook = depthRelief(), hz = parallax ? hook?.shade?.(space) : undefined;
  const dl = displace ? denseHook?.make() : undefined;
  const fns: DepthFns = depthFns({ joins, horizon: hz, dense: dl,
    height: src.height, space, parallax, displace, wear: flags, slopeExact: !!src.smooth, toSpace: src.toSpace, fromSpace: src.fromSpace,
    ring: src.ring, shadowAll: src.shadowAll, bakeHeight: src.bakeHeight, ringHeight: src.ringHeight, relief: 'auto', onBegin: keep,
  }, {
    depth: [p.relief[0], p.relief[1], high ? 12 : 0, 1], depthV: [0, 1, 0, 0],
    a: p.a, b: p.b, c: p.c, d: p.d, e: p.e, dust: p.dust, stain: p.stain,
  });
  const u = fns.uniforms as N;
  const vx = fns.depthVertex({ vpos: src.vpos, relief: 'auto' });
  // (every uniform the depth functions read declared in each stage that calls them: see touch in tsl/depth.ts. The
  // family's own uniforms, which its height reads, are named by it and given here)
  const extra = [...Object.values(src.uniforms ?? {}), ...(dl ? [dl.u] : [])] as N[];
  const touch: N = fns.touch(true, extra);
  // (each join's key in the program's: a material with a mark is another program than one without)
  const key0 = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `${key0 ? key0() : ''}|${joinKey()}`;
  if (displace) m.positionNode = vx.position.add(fns.touch(true, dl && extra));

  // The baked relief, one map per mesh this material is drawn on, held until the material is disposed.
  const held = new Map<BufferGeometry, NodeBake>();
  const marks = Object.values(flags).map((on) => (on ? 1 : 0)).join('');
  const shaping = { uDepth: u.uDepth, uWearA: u.uWearA, uWearB: u.uWearB, uWearC: u.uWearC, uWearD: u.uWearD, uWearE: u.uWearE, ...(src.uniforms ?? {}) };
  // (with the extra: the relief's depths as the self-shadow sees them, the large part without what the mesh carries)
  const reach = () => {
    const d = u.uDepth.value as Vector4, big = displace && !src.shadowAll ? 1 - (u.uDepthV.value as Vector4).x : 1;
    return [d.x * big, d.y, d.x + d.y];
  };
  // (a join baked in a layer of its own, layers/, is not in this map: neither its key nor its uniforms, so changing
  // them draws this map again no more)
  const inMap = () => joins.filter((x) => x.baked !== false);
  const source = () => ({
    texel: fns.dpBake, point: fns.dpBakePoint, touch: fns.touch(false, extra), id: `${src.id}|${marks}|${inMap().map((x) => x.key).join('+')}${hook ? `|${hook.key}${reach()}` : ''}`,
    uniforms: { ...shaping, ...Object.assign({}, ...inMap().map((x) => x.uniforms ?? {})) }, space,
    cap: space === 'uv' ? CAP_2D : CAP_3D, density: src.density?.() ?? Infinity,
    margin: space === 'uv' ? 0 : 1.5 * (p.relief[0] + p.relief[1]) + 0.02, hook: hook ?? undefined, depth: hook ? reach() : undefined,
  });
  // Asked by the stage before each frame, for each mesh drawn with this material: measures the mesh (is it dense
  // enough to displace?) and, on the high tier, bakes the relief for it if the map is missing or stale.
  const prepare = (mesh: Mesh, renderer?: N) => {
    const g = mesh.geometry as BufferGeometry;
    const s = g && !(g as InstancedBufferGeometry).isInstancedBufferGeometry ? meshSpacing(g) : 1;
    const v = u.uDepthV.value as Vector4;
    v.x = s <= DENSE ? 1 : 0; v.y = s; v.z = g?.attributes?.relief ? 1 : 0;
    dl?.set(s);
    if (g && renderer && (parallax || displace)) {
      const b = bake(renderer, source(), g, `${src.id}-${g.uuid}`), was = held.get(g);
      if (b !== was) { hold(b); if (was) release(was); held.set(g, b); }
      m.userData.depth.bake = b;
    }
    const b = g && held.get(g);
    v.w = b ? 1 : 0;
    if (b) {
      (space === 'uv' ? u.uDpBake2 : u.uDpBake3).value = b.texture;
      (u.uDpBox.value as Vector4).copy(b.box);
      (u.uDpBoxS.value as Vector4).copy(b.scale);
      hz?.set(b.hz);
    }
    // (no shadow material of its own: three's shadow pass follows positionNode)
    return undefined;
  };
  m.userData.depth = { ...m.userData.depth, prepare, uniforms: u, h: '', joins, space, displace };
  m.addEventListener('dispose', () => { for (const b of held.values()) release(b); held.clear(); });
  return { fns, touch, vDepthP: vx.vDepthP, vDepthN: vx.vDepthN, vDpRel: vx.vDpRel, high, displace, parallax };
}

