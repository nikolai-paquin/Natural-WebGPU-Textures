// The shared depth and wear layer, in TSL: the same functions as DEPTH_PARS, DEPTH_VERTEX, DEPTH_FRAG and DEPTH_BAKE in
// ../glsl/depth.ts, function for function and under the same names, checked against them number for number by the
// parity harness (packages/core/test/parity/depth.parity.ts, `node scripts/parity.mjs`).
//
// One height field per structure, and everything that follows from it, so relief is shaded, hidden and shadowed
// instead of painted on. A family gives the layer its structure's height as a TSL function `(p: vec3, px: float) =>
// vec2`: the large relief (x: lumps, steps, dimples, a tenth of a unit or more across) and the fine relief (y: grit,
// crystals, grain, tooling), each 0..1 with 0.5 for the mean surface, in object space, with detail finer than the
// footprint px faded to its mean. The layer adds the wear's own relief and makes from the sum:
//  - true displacement of the mesh by the large relief (vertex stage, where the mesh is dense enough);
//  - parallax occlusion mapping of the rest: a ray marched into the height field along the view, after Policarpo,
//    Oliveira & Comba, "Real-Time Relief Mapping on Arbitrary Polygonal Surfaces" (I3D 2005: linear search for the
//    first point under the surface) and Tatarchuk, "Practical Parallax Occlusion Mapping with Approximate Soft
//    Shadows" (ShaderX5 / I3D 2006: fewer steps face-on than at a slant, a secant step between the last two samples,
//    and a soft shadow marched toward the light, its penumbra from how far the blocker rises over the ray). Without
//    UVs, the march runs in the plane tangent to the surface in object space, where the solid texture is defined;
//  - a normal from the height's slope (forward differences, as a surface gradient: Mikkelsen, "Surface Gradient
//    Based Bump Mapping Framework", JCGT 2020);
//  - cavity and edges from the height's Laplacian (the centre against the mean round it): ambient and specular
//    occlusion in the hollows (specular occlusion after Lagarde & de Rousiers, "Moving Frostbite to PBR", SIGGRAPH
//    2014), a little brightening and polish on convex edges and high points;
//  - wear (marks of making and of use), each chosen when the graph is built so a preset pays only for what it uses.
// Written for this project from the papers cited; no third-party shader code.
//
// Baked, not evaluated again and again: the march, its shadow and the cavity's ring read a map of the relief rendered
// once (dpBake writes a texel of it; dpReliefB reads it). The marched point itself is evaluated in full, so detail
// finer than the map is still drawn and shaded at full resolution. The map, RGBA8:
//   r the large relief (structure x), g the fine relief (structure y), each stored as 0.25 + 0.5 v; b the tool
//   marks' relief (scaled by the relief panel's tool mask when read), stored as (v + 1.5) / 3; a every other wear
//   mark's relief in units of the whole relief depth, stored as (v + 2.5) / 2.8.
//
// Cost per pixel, E an evaluation of the height (structure plus the wear the preset uses), as V1:
//   high tier: on a 3D map's solid 1 E at the marched point (its slope from screen-space derivatives) and the cavity
//     1 E of the structure alone; on a 2D map 3 E (relief, slope), in a loop so the shader holds one copy, and the
//     cavity 5 taps; parallax 1 to 18 taps of the map, with two bisections and a secant step; the self-shadow 6 taps
//     toward the key light only (with baked horizons, the relief16 extra, on a 2D map: 2 taps, and 2 for the
//     occlusion). Vertex stage when displacing: 1 tap.
//   low tier: 3 E, no map (the relief is shaded only).
//
// How V1's GLSL maps onto this file:
//  - Each #define is an option of depthFns(), read when the graph is built: only the chosen code reaches the GPU.
//  - V1's globals that carried state between functions (dpEdge, dpTools, dpStruct, dpRub, dpMarch) are parameters
//    and struct members here: a WGSL function cannot see another function's variables. dpMarch, true only in the
//    bake, is a second build of dpWear without the hairline marks (dpWearM).
//  - WGSL rejects derivatives and implicit-level texture reads inside control flow that differs between pixels.
//    Every map read here has an explicit level (textureSampleLevel), as V1's textureLod did, so the march may read it
//    in its loop. depthNormal's screen-space slope takes its four derivatives in the caller's own scope, before any
//    branch, and hands them to the WGSL function dpNormal as plain values.
//  - Not carried over: dpCellWarped's one-entry cache (dpCwAt, dpCw) and dpPxKeep, both for families that reuse the
//    relief's evaluation in their colour; a family wanting that keeps the value itself as a plain node.
import { Vector4, Matrix3, Color, DataTexture, Data3DTexture } from 'three/webgpu';
import {
  Fn, Loop, If, Break, float, int, vec2, vec3, vec4, uniform, texture, texture3D, varying, attribute,
  positionGeometry, normalGeometry, cameraNormalMatrix,
  dot, cross, normalize, length, abs, fract, floor, mix, smoothstep, step, clamp, min, max, pow, sqrt, cos, sin, atan,
  exp, exp2, log2, select, struct, transpose, dFdx, dFdy,
} from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import type { DepthJoin } from '../blend/join';
import type { JoinCode, JoinContext } from '../depth/node-join';
import type { HorizonShade } from './horizon';

/* eslint-disable @typescript-eslint/no-explicit-any */
// (TSL's typings do not follow a node through a layout function, so the nodes here are typed loosely)
type N = any;

// The joins' code (depth/node-join.ts), handed in by joinsOf (blend/join.ts) before any join is pushed, so the depth
// layer every family draws with carries none of it: only a page with a mark, a blend or layers downloads it.
let joinCode: ((c: JoinContext) => JoinCode) | null = null;
export const setJoinCode = (f: (c: JoinContext) => JoinCode) => { joinCode = f; };
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });

const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

// ---- The configuration-free pieces (DEPTH_PARS): usable by any family's height function ----

// A line at every whole number of v, of width w and filter width fw (both in v's units), its average kept as it
// widens, so a line finer than a pixel fades to a faint tone instead of breaking up.
export const dpLine = Fn(([v, w, fw]: N[]) => {
  const d = abs(fract(v.add(0.5)).sub(0.5));
  return float(1.0).sub(smoothstep(0.0, w.add(fw), d)).mul(w).div(w.add(fw));
}).setLayout({ name: 'dpLine', type: 'float', inputs: [F('v'), F('w'), F('fw')] }) as N;

// A cheap Worley (1996) cell: one point per cell, jittered within the middle half of it, searched over the eight
// cells round p (so the nearest is nearly always among them). Returns F1, F2 and random ids for the nearest cell and
// the second nearest (so a boundary can tell whether the two cells on either side of it differ).
// (the ids hashed once the search is done, for the two cells found, rather than for all eight)
export const dpCell4 = Fn(([p]: N[]) => {
  const b = floor(p.sub(0.5)).toVar(), f = p.sub(b).toVar(), q1 = vec3(b).toVar(), q2 = vec3(b).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar();
  // (every fixed loop in this file but the march is written out when the graph is built: see UNROLLED in living.ts)
  for (let k = 0; k < 8; k++) {
    const c = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2)).toVar(), q = b.add(c).toVar();
    const o = c.add(0.25).add(vec3(hash31(q), hash31(q.add(19.3)), hash31(q.add(41.9))).mul(0.5)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); q2.assign(q1); d1.assign(d); q1.assign(q); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); q2.assign(q); });
  }
  return vec4(sqrt(d1), sqrt(d2), hash31(q1.add(73.1)), hash31(q2.add(73.1)));
}).setLayout({ name: 'dpCell4', type: 'vec4', inputs: [V3('p')] }) as N;

export const dpCell = (p: N): N => dpCell4(p).xyz;

// The same cells looked up through a gentle warp, so crystals are irregular, of differing sizes and curved edges
// rather than a mosaic of even polygons. k is cells per unit. (V1 kept its last lookup; see the top of this file.)
export const dpCellWarped = Fn(([p, k]: N[]) => {
  const q = p.mul(k).toVar(), w = q.mul(0.37);
  return dpCell4(q.add(vec3(vnoise3(w), vnoise3(w.add(7.1)), vnoise3(w.add(13.7))).mul(0.55)));
}).setLayout({ name: 'dpCellWarped', type: 'vec4', inputs: [V3('p'), F('k')] }) as N;

// Two and three octaves of value noise, each faded to its mean once finer than the footprint (as fbm3f does): the
// large lumps of a worked or weathered face, about a third of a unit across, and fine grit.
export const dpLumps = Fn(([p, px]: N[]) => {
  const q = p.mul(2.2).toVar();
  const a = vnoise3(q.add(11.0)), b = mix(float(0.5), vnoise3(q.mul(2.7).add(3.0)), float(1.0).sub(smoothstep(0.25, 0.6, px.mul(6.0))));
  return a.mul(0.65).add(b.mul(0.35));
}).setLayout({ name: 'dpLumps', type: 'float', inputs: [V3('p'), F('px')] }) as N;

export const dpGrit = Fn(([q, qpx]: N[]) => {
  const s = float(0.0).toVar(), a = float(0.5).toVar(), f = float(1.0).toVar();
  for (let i = 0; i < 3; i++) {
    s.addAssign(a.mul(mix(float(0.5), vnoise3(q.mul(f).add(float(i).mul(7.1))), float(1.0).sub(smoothstep(0.25, 0.6, qpx.mul(f))))));
    f.mulAssign(2.1); a.mulAssign(0.5);
  }
  return s.div(0.875);
}).setLayout({ name: 'dpGrit', type: 'float', inputs: [V3('q'), F('qpx')] }) as N;

// Specular occlusion from ambient occlusion: Lagarde & de Rousiers 2014, eq. for a rough lobe partly inside a hollow.
export const dpSpecOcc = Fn(([nv, ao, rough]: N[]) => dpSat(pow(nv.add(ao), exp2(rough.mul(-16.0).sub(1.0))).sub(1.0).add(ao)))
  .setLayout({ name: 'dpSpecOcc', type: 'float', inputs: [F('nv'), F('ao'), F('rough')] }) as N;

// ---- Structs: V1's `out Marks m`, its globals and its Depth, as returned values ----

/** dpWear's result: r the relief (x fine, y large), and where each mark is, for the shading. */
export const DpWear = struct({ r: 'vec2', tool: 'float', chip: 'float', scratch: 'float', pit: 'float', check: 'float' }, 'DpWear') as N;
/** dpRelief's result: r the relief, s the structure's own part (V1's dpStruct), and the marks. */
export const DpRelief = struct({ r: 'float', s: 'float', hs: 'vec2', tool: 'float', chip: 'float', scratch: 'float', pit: 'float', check: 'float' }, 'DpRelief') as N;
/** depthBegin's result: V1's Depth with its Marks flattened in, and dpEdge (me), dpTools (tools) and dpRub (rub). */
export const Depth = struct({
  p: 'vec3', p0: 'vec3', rb: 'float', baked: 'float', n: 'vec3', t: 'vec3', b: 'vec3', px: 'float', r: 'float',
  top: 'float', d: 'float', h: 'float', cav: 'float', edge: 'float', ao: 'float', big: 'float',
  tool: 'float', chip: 'float', scratch: 'float', pit: 'float', check: 'float', me: 'float', tools: 'float', rub: 'float',
  j: 'vec4', rj: 'float', s: 'vec2',
}, 'Depth') as N;
/** depthBegin's first half (the march), handed to its second: the point, the frame, and what the march decided. */
export const DpMarch = struct({ p: 'vec3', t: 'vec3', b: 'vec3', big: 'float', top: 'float', d: 'float', baked: 'float', ring: 'float' }, 'DpMarch') as N;
/** depthWear's result: V1's inout colour, roughness and metalness. */
export const DpLook = struct({ color: 'vec3', rough: 'float', metal: 'float' }, 'DpLook') as N;

/** Which wear marks are compiled in (V1's DP_TOOL … DP_DENTS). */
export interface WearFlags {
  tool?: boolean; chips?: boolean; scratch?: boolean; edge?: boolean; dust?: boolean;
  stains?: boolean; pits?: boolean; finish?: boolean; checks?: boolean; dents?: boolean;
}

/** How one material's depth layer is built: each field stands for one of V1's #defines. */
export interface DepthOptions {
  /** The structure's height, `(p, px) => vec2` (V1's structureHeight): best a layout Fn, so it is emitted once. */
  height: (p: N, px: N) => N;
  /** 'object': the height in object space, a 3D map (DP_BAKE3). 'uv': in the UVs as vec3(uv, 0), a 2D map. */
  space?: 'object' | 'uv';
  /** The march, cavity ring and self-shadow from the map (DEPTH_POM: the high tier, depth mode auto or parallax). */
  parallax?: boolean;
  /** The mesh carries the large relief (DEPTH_DISPLACE). */
  displace?: boolean;
  wear?: WearFlags;
  /** The relief's slope evaluated exactly, not from screen space (DP_SLOPE_EXACT: smooth, shiny relief). */
  slopeExact?: boolean;
  /** Shadow from the whole relief even when the mesh carries the large part (DP_SHADOW_ALL). */
  shadowAll?: boolean;
  /** The large relief's sign as this face sees it (DP_MACRO_SIGN), a node or number. Default 1. */
  macroSign?: N;
  /** The cavity ring's least radius (DP_RING), a number or a float node. Default 0.01. */
  ring?: N;
  /** The height as the bake should see it (V1's dpMarch, true only in the bake): a second build of the family's height
   * that leaves out what is too fine to cast parallax (gold leaf's seams). Default: height itself. */
  bakeHeight?: (p: N, px: N) => N;
  /** The height for the cavity's blurred second look on a 3D map, `(p, pxBlur, pxOwn) => vec2` (V1's dpPxKeep): a
   * family whose parts V1 kept by the point alone evaluates those at the pixel's own footprint pxOwn, the rest at
   * pxBlur, so the kept parts add nothing to the cavity, as in V1. Default: height(p, pxBlur). */
  ringHeight?: (p: N, pxBlur: N, pxOwn: N) => N;
  /** 'auto': a relief panel's `relief` attribute (levels, cavity, tool mask) read wherever the mesh has it, and handed
   * to depthBegin and depthBeginWith when the caller gives no rel (V1 read it whenever the mesh had it). Default: not read. */
  relief?: 'auto';
  /** Called with each Depth node depthBegin and depthBeginWith make (the layer keeps the height for the unlit view). */
  onBegin?: (d: N) => void;
  /** Layers joined over the relief (a mark, a blend: blend/join.ts), read when the shaders are built. */
  joins?: DepthJoin[];
  /** View space to height space and back for directions (dpToSpace, dpFromSpace). Default: the object's own. */
  toSpace?: (v: N) => N;
  fromSpace?: (g: N) => N;
  /** Reads the map at texture coordinate c (vec3; a 2D map uses c.xy) and level lod, in place of the map itself: for
   * tests, and for a caller that samples its own way. Default: the uDpBake2 / uDpBake3 texture node returned. */
  tap?: (c: N, lod: N) => N;
  /** Baked horizons (tsl/horizon.ts, the relief16 extra), read on a 2D map in place of the marched self-shadow and of
   * the occlusion's shape terms. Default none. */
  horizon?: HorizonShade;
  /** The dense extra (`@natural-textures/core/dense`, with displace): the mesh moved by the height evaluated per vertex,
   * large and fine relief, and the fine part left out of the march where the mesh carries it. Default none. */
  dense?: DenseLayer;
}

/** One material's dense extra (see dense/index.ts), handed to depthFns. */
export interface DenseLayer {
  /** Its uniform (named), declared in each stage through touch's extra. */
  u: N;
  /** The share of the fine relief the march and self-shadow see, given their `big` (1: the whole relief). */
  keep(big: N): N;
  /** The move along the normal at vpos, from `bake(q, px)`, the relief's texel as the bake draws it (dpBake). */
  vertex(bake: N, vpos: N, uDepth: N, uDepthV: N): N;
}

/** Initial values for the layer's uniforms (the next row sets them from depthParams). */
export interface DepthValues {
  depth?: [number, number, number, number];
  depthV?: [number, number, number, number];
  a?: number[]; b?: number[]; c?: number[]; d?: number[]; e?: number[];
  box?: number[]; boxS?: number[]; dust?: string | number; stain?: string | number;
}

/** The depth layer's functions for one configuration, and the uniforms they read (set `.value` on them). */
export function depthFns(o: DepthOptions, values: DepthValues = {}) {
  const object = (o.space ?? 'object') === 'object', pom = !!o.parallax, displace = !!o.displace;
  const w = o.wear ?? {}, height = o.height, sign = o.macroSign ?? float(1.0), RING = o.ring ?? 0.01;
  // (the horizons, when the relief16 extra hands them in, and a point's place in them: a 2D map's, or a 3D map's)
  const hz = o.horizon, hzAt = (p: N): N => (object ? p.sub(uDpBox.xyz).mul(uDpBoxS.xyz) : p.xy.sub(uDpBox.xy).mul(uDpBoxS.xy));
  // (the joins, read while a shader is built: a join pushed before the first draw is built in; with none, every
  // function below builds exactly the graph it built before joins existed. Their code is depth/node-join.ts, X()
  // below, made for this material the first time a shader is built with a join; with none it is undefined)
  const J = (): DepthJoin[] => o.joins ?? [];
  let jc: JoinCode | undefined;
  const X = (): JoinCode | undefined => (J().length ? (jc ??= joinCode!({ J, reliefOf, height, dpReliefB, dpLod, uDepthV, nObj: () => normalize(vDepthNVar()) })) : undefined);
  // (the family's height with each join's own added: blend grows its layer over the base; in the bake, bake true, a
  // join baked in a layer of its own is left out)
  const withJoins = (p: N, px: N, s: N, bake?: boolean): N => X()?.height(p, px, s, bake) ?? s;
  // (the fine relief as the march sees it: all of it, unless the dense extra's mesh carries it)
  const fine = (g: N, big: N): N => (o.dense ? g.mul(o.dense.keep(big)) : g);
  const v4 = (a?: number[], d = [0, 0, 0, 0]) => uniform(new Vector4(...((a ?? d) as [number, number, number, number])));
  // The uniforms, named as V1's (see glsl/depth.ts for what each component holds).
  const uDepth = v4(values.depth, [0, 0, 12, 1]), uDepthV = v4(values.depthV, [0, 1, 0, 0]);
  const uWearA = v4(values.a), uWearB = v4(values.b), uWearC = v4(values.c, [0, 24, 0, 1]);
  const uWearD = v4(values.d, [1, 0, 0.5, 60]), uWearE = v4(values.e);
  const uWearDust: N = uniform(new Color(values.dust ?? '#d9d3c7')), uWearStain: N = uniform(new Color(values.stain ?? '#3b3128'));
  const uDpBox = v4(values.box), uDpBoxS = v4(values.boxS, [1, 1, 1, 1]);
  // (always 1: the exact slope's loop counts to a multiple of it, so the compiler keeps one copy of the height)
  const uDpOne = uniform(1, 'int');
  // (the baked map: made only when no tap stands in for it; its .value is set when the bake is ready)
  // (the stand-in until a bake is ready is one real texel: an empty 3D texture is given three's 2D default on the GPU,
  // which a 3D binding refuses, and then nothing of the mesh is drawn; a mesh never baked, as on the low tier, keeps it)
  const blank3 = new Data3DTexture(new Uint8Array(4), 1, 1, 1);
  blank3.needsUpdate = true;
  const uDpBake3: N = !o.tap && object ? texture3D(blank3) : null;
  // (made with a coordinate, so its copies read no texture matrix: it would be an unnamed uniform inside the layout functions that read the map)
  const uDpBake2: N = !o.tap && !object ? texture(new DataTexture(), vec2(0.0)) : null;
  // (named, and every name the same in each shader built from these functions: see `touch` below)
  const named: [string, N][] = [['uDepth', uDepth], ['uDepthV', uDepthV], ['uWearA', uWearA], ['uWearB', uWearB], ['uWearC', uWearC],
    ['uWearD', uWearD], ['uWearE', uWearE], ['uWearDust', uWearDust], ['uWearStain', uWearStain], ['uDpBox', uDpBox], ['uDpBoxS', uDpBoxS], ['uDpOne', uDpOne]];
  for (const [k, n] of named) n.setName(k);
  uDpBake3?.setName('uDpBake3'); uDpBake2?.setName('uDpBake2');
  // (each read is a copy of the texture node, which does not keep the name: named again)
  const readMap = (c: N, lod: N): N => (object ? uDpBake3.sample(c).level(0).setName('uDpBake3') : uDpBake2.sample(c.xy).level(lod).setName('uDpBake2'));
  const sampleAt = o.tap ?? readMap;
  // From view space to the object's own (rotation and uniform scale undone; directions only), and back.
  // (the object's normal matrix as a uniform of the layer's own, named: three's modelNormalMatrix has no name, so a
  // function with a layout that read it kept whatever number its first shader gave it (nodeUniform6), and a second
  // shader built from the same functions, the material on another target or mesh, named it otherwise and failed)
  const uDpNormalM: N = uniform(new Matrix3()).onObjectUpdate(({ object }: N, self: N) => self.value.getNormalMatrix(object.matrixWorld)).setName('uDpNormalM');
  const normalMat = (): any => (cameraNormalMatrix as N).mul(uDpNormalM);
  const dpToObject = (v: N): N => normalize((transpose as N)(normalMat()).mul(v));
  const toSpace = o.toSpace ?? dpToObject, fromSpace = o.fromSpace ?? ((g: N) => normalMat().mul(g));

  // Tool marks, as stone carvers and modellers leave them; u runs across the strokes, v along them, both in strokes.
  const dpTool = Fn(([p, px]: N[]) => {
    const k = uWearC.y, fw = px.mul(k).toVar(), keep = float(1.0).sub(smoothstep(0.35, 1.0, fw));
    const al = vec3(uWearC.z, uWearC.w, 0.0), ac = vec3(uWearC.w.negate(), uWearC.z, 0.0);
    const u = dot(p, ac).mul(k).toVar(), v = dot(p, al).mul(k).toVar(), r = float(0.0).toVar();
    If(uWearC.x.lessThan(0.5), () => {
      // chisel (a point, a drove or a boaster): rows of short strokes, each a narrow cut deepest where the blow landed
      // and running out along the stroke, shifted a little sideways and turned a little from its neighbours; a second
      // row half a stroke over overlaps the first, the deeper cut winning
      for (let j = 0; j < 2; j++) {
        const fj = float(j).toVar(), col = floor(u.add(fj.mul(0.5))).toVar();
        const len = float(2.5).add(hash31(vec3(col, 7.0, fj)).mul(3.0)).toVar();
        const sv = v.div(len).add(hash31(vec3(col, 9.0, fj)).mul(5.0)).toVar(), seg = floor(sv), t = fract(sv).toVar();
        const h = hash31(vec3(col, seg, fj)).toVar();
        const uj = u.add(fj.mul(0.5)).add(hash31(vec3(col, seg, fj.add(5.0))).sub(0.5).mul(0.32)).add(h.sub(0.5).mul(0.08).mul(t).mul(len));
        const f = fract(uj).sub(0.5);
        const run = smoothstep(0.0, 0.2, t).mul(pow(float(1.0).sub(t), 0.7));
        r.assign(min(r, h.mul(0.55).add(0.45).mul(run).mul(pow(dpSat(float(1.0).sub(abs(f).div(fw.add(0.34)))), 1.4)).negate()));
      }
    }).ElseIf(uWearC.x.lessThan(1.5), () => {
      // claw: each stroke a band of five fine teeth, the stroke a little turned from the next
      const id = floor(u.mul(0.5)), h = hash31(vec3(id, 2.0, 5.0)).toVar();
      const ut = u.add(v.mul(0.12).mul(h.sub(0.5))).mul(5.0);
      const teeth = cos(ut.mul(6.2832)).mul(0.5).add(0.5);
      const s = fract(v.mul(0.06).add(h.mul(5.0))).toVar(), run = smoothstep(0.0, 0.1, s).mul(smoothstep(1.0, 0.7, s)).toVar();
      r.assign(teeth.negate().mul(run).mul(h.mul(0.5).add(0.5)).mul(float(1.0).sub(smoothstep(0.3, 1.0, fw.mul(5.0)))).sub(run.mul(0.25)));
    }).ElseIf(uWearC.x.lessThan(2.5), () => {
      // bush-hammer: dense round pits from the hammer's pyramid teeth, crushed grit between
      const c = dpCell(p.mul(k).mul(1.6)).toVar();
      r.assign(smoothstep(0.42, 0.12, c.x).mul(c.z.mul(0.45).add(0.55)).negate().sub(vnoise3(p.mul(k).mul(6.0)).mul(0.25)));
    }).ElseIf(uWearC.x.lessThan(3.5), () => {
      // rasp: short, sharp scratches, many, mostly along the stroke
      const n = vnoise3(vec3(u.mul(4.0), v.mul(0.35), dot(p, vec3(0.0, 0.0, k.mul(4.0)))));
      const m = vnoise3(vec3(u.mul(3.0).add(v.mul(0.8)), v.mul(0.3), p.z.mul(k).mul(3.0)).add(9.0));
      r.assign(smoothstep(0.62, 0.85, n).negate().sub(smoothstep(0.66, 0.9, m).mul(0.6)));
    }).Else(() => {
      // smear: broad soft strokes of a thumb or a wet tool on clay, each with a low ridge where it ended
      const s = fbm3f(vec3(u.mul(0.22), v.mul(0.035), p.z.mul(k).mul(0.22)).add(3.0), fw.mul(0.22)).toVar();
      r.assign(s.sub(0.5).mul(1.6).add(dpLine(s.mul(5.0), 0.06, fw.mul(1.2)).mul(0.5)));
    });
    return r.mul(keep);
  }).setLayout({ name: 'dpTool', type: 'float', inputs: [V3('p'), F('px')] }) as N;

  // Scratches: three sets of fine straight lines, each set turned from the main direction by up to spread x 60
  // degrees, sparse and in runs of their own length: the first set long and few, the others shorter and more.
  const dpScratch = Fn(([p, px]: N[]) => {
    const s = float(0.0).toVar(), a0 = atan(uWearD.y, uWearD.x).toVar();
    // (a WGSL loop, not written out: each set's turn is a hash of constants, which written out the compiler works out
    // ahead with other rounding, and a hash magnifies that into other lines than V1's)
    Loop(3, ({ i: j }: N) => {
      const fj: N = float(j).toVar(), a: N = a0.add(uWearD.z.mul(2.1).mul(hash31(vec3(fj, 2.0, 9.0)).sub(0.5))).toVar();
      const al = vec3(cos(a), sin(a), 0.0), ac = vec3(sin(a).negate(), cos(a), 0.0);
      const dens = fj.mul(9.0).add(7.0).toVar(), u = dot(p, ac).mul(dens).add(vnoise3(p.mul(1.7).add(fj)).mul(0.25)).toVar(), v = dot(p, al);
      const id: N = floor(u).toVar(), len = float(0.5).sub(fj.mul(0.13)).mul(hash31(vec3(id, fj, 2.0)).mul(0.6).add(0.4));
      const t = fract(v.div(max(len.mul(2.0), 0.05)).add(hash31(vec3(id, fj, 3.0)))).toVar();
      const run = step(float(0.72).sub(fj.mul(0.06)), hash31(vec3(id, fj, 1.0))).mul(smoothstep(0.0, 0.1, t)).mul(smoothstep(0.5, 0.4, t));
      s.assign(max(s, run.mul(dpLine(u, dens.mul(0.0012), px.mul(dens))).mul(hash31(vec3(id, fj, 4.0)).mul(0.4).add(0.6))));
    });
    return s;
  }).setLayout({ name: 'dpScratch', type: 'float', inputs: [V3('p'), F('px')] }) as N;

  // The wear's relief at p: x fine, y large, in the same 0.5-centred units as the structure's height (negative cuts
  // in). hm is the structure's own large height there (chips favour high points); edge the mesh's own convexity
  // (V1's dpEdge), tools where tool marks may fall (V1's dpTools). With march (V1's dpMarch, the bake), the hairline
  // marks, too thin to show parallax, are left out.
  const makeWear = (march: boolean) => Fn(([p, px, hm, edge, tools]: N[]) => {
    const rx = float(0.0).toVar(), ry = float(0.0).toVar();
    const tool = float(0.0).toVar(), chip = float(0.0).toVar(), scratch = float(0.0).toVar(), pit = float(0.0).toVar(), check = float(0.0).toVar();
    if (w.tool) {
      tool.assign(dpTool(p, px).mul(tools));
      rx.addAssign(uWearA.x.mul(0.9).mul(tool));
    }
    if (w.chips) {
      // chips: whole flakes gone from edges and high points: cells of a warped Voronoi field, so each is an uneven
      // polygon with a crisp rim, scooped deeper toward its middle (conchoidal)
      const p7 = p.mul(7.0);
      const q = p.mul(11.0).add(vec3(vnoise3(p7), vnoise3(p7.add(5.2)), vnoise3(p7.add(9.7))).mul(0.6));
      const c = dpCell(q).toVar();
      const where = dpSat(edge.mul(1.6).add(hm.sub(0.68).mul(3.5)));
      const gone = step(c.z, uWearA.y.mul(where).mul(0.8));
      chip.assign(gone.mul(smoothstep(0.02, 0.07, c.y.sub(c.x))));
      ry.subAssign(chip.mul(dpSat(float(1.0).sub(c.x.mul(1.6))).mul(0.3).add(0.2)).mul(uWearA.y));
    }
    if (w.scratch && !march) {
      scratch.assign(dpScratch(p, px).mul(uWearA.z));
      rx.subAssign(scratch.mul(0.45));
    }
    if (w.pits) {
      // pits: pores and corrosion pits, round and steep-sided, of many sizes: two fields (one coarser and sparser),
      // the lookup warped so they do not fall in rows
      const k = uWearD.w, keep = float(1.0).sub(smoothstep(0.3, 0.9, px.mul(k))).toVar(), pk = p.mul(k).mul(0.31);
      const q = p.mul(k).add(vec3(vnoise3(pk), vnoise3(pk.add(7.7)), vnoise3(pk.add(3.3))).mul(0.45)).toVar();
      const c = dpCell(q).toVar(), e = dpCell(q.mul(0.43).add(17.0)).toVar();
      const a1 = fract(c.z.mul(7.3)).mul(0.2).add(0.08).toVar(), a2 = fract(e.z.mul(5.1)).mul(0.22).add(0.1).toVar();
      const p1 = smoothstep(a1, a1.mul(0.5), c.x).mul(step(c.z, uWearB.z.mul(0.5).add(0.12))).toVar();
      const p2 = smoothstep(a2, a2.mul(0.55), e.x).mul(step(e.z, uWearB.z.mul(0.3).add(0.05))).toVar();
      pit.assign(max(p1, p2).mul(keep));
      rx.subAssign(p1.mul(fract(c.z.mul(3.1)).mul(0.7).add(0.5)).add(p2.mul(1.1)).mul(keep).mul(uWearB.z.mul(0.5).add(0.5)));
    }
    if (w.checks) {
      // checks: long cracks along the grain (up the object), wandering, opening and closing along their length
      const wf = fbm3f(vec3(p.x.mul(3.0), p.y.mul(0.5), p.z.mul(3.0)).add(17.0), px.mul(3.0));
      const u = p.x.add(p.z.mul(0.7)).mul(6.0).add(wf.mul(1.2)).toVar(), id = floor(u).toVar();
      const open = smoothstep(0.55, 0.85, vnoise3(vec3(id.mul(3.1), p.y.mul(1.3), 0.0))).mul(step(hash31(vec3(id, 4.0, 4.0)), uWearE.y.mul(0.6).add(0.3))).toVar();
      check.assign(open.mul(dpLine(u, open.mul(0.03).add(0.012), px.mul(6.0))));
      rx.subAssign(check.mul(2.0).mul(uWearE.y));
    }
    if (w.dents) {
      // dents: soft round hollows from knocks, few
      const c = dpCell(p.mul(4.5)).toVar();
      const d = dpSat(float(1.0).sub(c.x.div(0.38))).toVar();
      ry.subAssign(d.mul(d).mul(step(c.z, uWearE.z.mul(0.5).add(0.15))).mul(0.35).mul(uWearE.z));
    }
    return DpWear(vec2(rx, ry), tool, chip, scratch, pit, check);
  }).setLayout({ name: march ? 'dpWearM' : 'dpWear', type: 'DpWear', inputs: [V3('p'), F('px'), F('hm'), F('edge'), F('tools')] }) as N;
  const dpWear = makeWear(false);
  let wearM: N = null;
  const dpWearM = () => (wearM ??= makeWear(true));

  // The relief at p in object units (0 the mean surface, out positive), the large part counted only when big is 1;
  // s the structure's own relief without the wear (for the cavity).
  // (the body, given the structure's height s at p: dpRelief evaluates it, dpReliefS is handed it)
  const reliefOf = (p: N, px: N, big: N, edge: N, tools: N, s0: N, j?: N): N => {
    const s = withJoins(p, px, s0);
    const wr = dpWear(p, px, s.x, edge, tools).toVar(), wv = wr.get('r').toVar();
    const st = s.x.sub(0.5).mul(uDepth.x).add(s.y.sub(0.5).mul(uDepth.y));
    // (the wear's large relief, chips and dents, is never carried by the mesh, so it is always marched)
    const r0 = s.x.sub(0.5).mul(uDepth.x).mul(big).add(wv.y.mul(uDepth.x)).add(s.y.sub(0.5).add(wv.x).mul(uDepth.y));
    const r = (j && X()?.reliefJoin(p, j, r0, true)) || r0;
    return DpRelief(r, st, s0, wr.get('tool'), wr.get('chip'), wr.get('scratch'), wr.get('pit'), wr.get('check'));
  };
  const dpRelief = Fn(([p, px, big, edge, tools]: N[]) => reliefOf(p, px, big, edge, tools, vec2(height(p, px)).toVar()))
    .setLayout({ name: 'dpRelief', type: 'DpRelief', inputs: [V3('p'), F('px'), F('big'), F('edge'), F('tools')] }) as N;
  const dpReliefS = Fn(([p, px, big, edge, tools, s]: N[]) => reliefOf(p, px, big, edge, tools, s))
    .setLayout({ name: 'dpReliefS', type: 'DpRelief', inputs: [V3('p'), F('px'), F('big'), F('edge'), F('tools'), { name: 's', type: 'vec2' }] }) as N;
  // (the same with the joins' context j, for a material with joins: dpReliefJ, depth/node-join.ts)
  const J4 = { name: 'j', type: 'vec4' };
  const reliefAt = (p: N, px: N, big: N, edge: N, tools: N, j: N): N => (X()?.reliefJ()(p, px, big, edge, tools, j) ?? dpRelief(p, px, big, edge, tools));

  // The structure's relief alone, without the wear, filtered to a footprint px (for the cavity on a 3D map).
  const dpStructure = Fn(([p, px]: N[]) => {
    const s = withJoins(p, px, vec2(height(p, px)).toVar());
    return s.x.sub(0.5).mul(uDepth.x).add(s.y.sub(0.5).mul(uDepth.y));
  }).setLayout({ name: 'dpStructure', type: 'float', inputs: [V3('p'), F('px')] }) as N;
  // (the cavity's look, V1's dpStructure under dpPxKeep: the family's ringHeight given both footprints)
  const ringHeight = o.ringHeight;
  const dpStructureK: N = ringHeight ? Fn(([p, px, own]: N[]) => {
    const s = withJoins(p, px, vec2(ringHeight(p, px, own)).toVar());
    return s.x.sub(0.5).mul(uDepth.x).add(s.y.sub(0.5).mul(uDepth.y));
  }).setLayout({ name: 'dpStructureK', type: 'float', inputs: [V3('p'), F('px'), F('own')] }) : null;

  // The baked map at p (height space: object space, or the UVs as vec3(uv, 0)), at a mip level (the 3D map has none).
  // (always an explicit level: WGSL allows that inside the march's loop, where an implicit one is rejected)
  const dpBakeTap = Fn(([p, lod]: N[]) => (object
    ? sampleAt(p.sub(uDpBox.xyz).mul(uDpBoxS.xyz), float(0.0))
    : sampleAt(vec3(p.xy.sub(uDpBox.xy).mul(uDpBoxS.xy), 0.0), lod)))
    .setLayout({ name: 'dpBakeTap', type: 'vec4', inputs: [V3('p'), F('lod')] }) as N;
  // (the mip level for a footprint px)
  const dpLod = (px: N): N => max(log2(px.mul(uDpBoxS.w)), 0.0);

  // The relief from the map, as dpRelief (the hairline marks, which stay out of the march, are not in it); and the
  // structure's own part alone, as dpStructure.
  const dpReliefB = Fn(([p, lod, big, tools]: N[]) => {
    const t = dpBakeTap(p, lod).toVar();
    return t.r.mul(2.0).sub(1.0).mul(sign).mul(uDepth.x).mul(big)
      .add(fine(t.g.mul(2.0).sub(1.0), big).add(t.b.mul(3.0).sub(1.5).mul(tools)).mul(uDepth.y))
      .add(t.a.mul(2.8).sub(2.5).mul(uDepth.x.add(uDepth.y)));
  }).setLayout({ name: 'dpReliefB', type: 'float', inputs: [V3('p'), F('lod'), F('big'), F('tools')] }) as N;
  // (with a join's relief beside it: dpReliefBJ, depth/node-join.ts)
  const reliefBAt = (p: N, lod: N, big: N, tools: N, j: N): N => X()?.reliefB(p, lod, big, tools, j) ?? dpReliefB(p, lod, big, tools);
  const dpStructB = Fn(([p, lod]: N[]) => {
    const t = dpBakeTap(p, lod).toVar();
    return t.r.mul(2.0).sub(1.0).mul(sign).mul(uDepth.x).add(t.g.mul(2.0).sub(1.0).mul(uDepth.y));
  }).setLayout({ name: 'dpStructB', type: 'float', inputs: [V3('p'), F('lod')] }) as N;

  // Everything the shading needs at this pixel: p the point on the mesh in height space, n its normal there (facing the
  // viewer), px the pixel's footprint, edge the mesh's own convexity (0 to 1), rel a relief panel's per-vertex level,
  // cavity and tool mask (vDpRel; (0, 0, 0, 1) on any other mesh: no level, no cavity, tool marks everywhere).
  // (in two halves, the march and the rest, so a family can evaluate its shapes once at the marched point between
  // them and hand the height on: depthBeginWith below)
  const marchPart = (p: N, n: N, px: N, viewDir: N, rel: N, j: N) => {
    const tools = rel.w;
    const t = normalize(cross(n, select(abs(n.y).lessThan(0.95), vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0)))).toVar();
    const b = cross(n, t).toVar();
    // (when the mesh carries the large relief itself, only the fine part is marched)
    const big = (displace ? float(1.0).sub(uDepthV.x) : float(1.0)).toVar();
    // (with joins, their depth added: see depth/node-join.ts)
    const total0 = uDepth.x.mul(big).add(fine(uDepth.y, big)), total = X()?.total(total0, j) ?? total0;
    const top = total.mul(0.5).add(uDepth.y.mul(0.002)).toVar(), dd = float(0.0).toVar();
    const dp = vec3(p).toVar();
    const baked = float(0.0).toVar();
    if (pom) {
      baked.assign(select(uDepthV.w.greaterThan(0.5), 1.0, 0.0));
      If(baked.greaterThan(0.5), () => {
        const V = toSpace(viewDir).toVar();
        const nv = dot(n, V).toVar();
        // (depth to march: the whole relief, faded out where it is under a pixel or two deep and at grazing angles,
        // where parallax would smear and stair-step)
        const D0 = top.mul(2.0).add(uDepth.x.mul(0.3).mul(float(1.0).sub(big))).toVar();
        const D = D0.mul(smoothstep(0.6, 2.5, D0.div(px))).mul(smoothstep(0.1, 0.35, nv)).toVar();
        If(D.greaterThan(1e-5), () => {
          const shift = V.sub(n.mul(nv)).negate().div(max(nv, 0.25)).toVar();  // tangential move per unit of depth
          // (steps where they show: as many as the relief is pixels deep, fewer face-on, at most uDepth.z)
          const lod = dpLod(px).toVar();
          // (a join's wall near the ray asks for more steps, and a third bisection)
          const nearK: N = X()?.near(p, j, D.mul(length(shift)))?.toVar();
          const most: N = min(mix(uDepth.z, uDepth.z.mul(0.4), nv), D.div(px).add(1.0));
          const steps = int(clamp(nearK ? most.mul(nearK) : most, 1.0, 32.0)).toVar();
          const dz = D.div(float(steps)).toVar(), z = float(0.0).toVar(), zPrev = float(0.0).toVar();
          const gap = top.sub(reliefBAt(p, lod, big, tools, j)).toVar(), gapPrev = float(gap).toVar();
          Loop(32, ({ i }: N) => {
            If(i.greaterThanEqual(steps).or(gap.lessThanEqual(z)), () => { Break(); });
            zPrev.assign(z); gapPrev.assign(gap);
            z.addAssign(dz);
            gap.assign(top.sub(reliefBAt(p.add(shift.mul(z)), lod, big, tools, j)));
          });
          If(gap.lessThanEqual(z), () => {
            // (two bisections of the last step, then a secant between the bracketing samples)
            const bisect = () => {
              const zm = z.add(zPrev).mul(0.5).toVar(), gm = top.sub(reliefBAt(p.add(shift.mul(zm)), lod, big, tools, j)).toVar();
              If(gm.lessThanEqual(zm), () => { z.assign(zm); gap.assign(gm); }).Else(() => { zPrev.assign(zm); gapPrev.assign(gm); });
            };
            bisect(); bisect();
            if (nearK) If(nearK.greaterThan(1.0), bisect);
            const a = gap.sub(z).toVar(), bb = gapPrev.sub(zPrev), tt = a.div(min(a.sub(bb), -1e-6));
            z.assign(clamp(mix(z, zPrev, tt), 0.0, D));
          });
          dp.assign(p.add(shift.mul(z))); dd.assign(z);
        });
      });
    }
    // (the cavity's blurred look at the structure, on a 3D map: taken before the marched point, as V1 does)
    const ring3 = float(0.0).toVar();
    if (pom && object) If(baked.greaterThan(0.5), () => { ring3.assign((dpStructureK ? dpStructureK(dp, max(px.mul(3.0), RING), px) : dpStructure(dp, max(px.mul(3.0), RING))).mul(4.0)); });
    return { t, b, big, top, dd, dp, baked, ring3 };
  };
  const finishPart = (p: N, n: N, px: N, edge: N, rel: N, m: N, rr: N, j: N): N => {
    const tools = rel.w, { t, b, big, top, dd, dp, baked, ring3 } = m;
    const r = rr.get('r').toVar(), centre = rr.get('s').toVar(), tot = uDepth.x.add(uDepth.y).add(1e-6);
    // (a join's own relief, cavity, edge and depth at the marched point: its level kept out of the layer's)
    const sh: N = X()?.shade(dp, j);
    const rj = sh ? sh.x : float(0.0);
    const h = dpSat((sh ? r.sub(rj) : r).div(tot).add(0.5)).toVar();
    const cav = dpSat(float(0.5).sub(h).mul(2.2)).toVar(), dEdge = dpSat(h.sub(0.62).mul(2.5)).toVar();
    if (pom) {
      If(baked.greaterThan(0.5), () => {
        // (cavity and edge: the structure's height here against its mean round it, a few pixels or about a crystal or a
        // third of a yarn across; the wear's pits, chips and cracks darken by their own masks. A 2D map holds a ring of
        // four samples that far out; on a 3D map the mean is the structure evaluated once more with its detail finer
        // than the ring faded out, an unsharp mask)
        const R = max(px.mul(3.0), RING).toVar(), ring = float(0.0).toVar();
        if (object) ring.assign(ring3);
        else {
          const lod = dpLod(R.mul(0.5)).toVar();
          centre.assign(dpStructB(dp, lod));
          // (V1's loop of four, written out: each is one call of dpStructB, so the program holds one copy either way)
          ring.assign(dpStructB(dp.sub(t.mul(R)), lod).add(dpStructB(dp.add(t.mul(R)), lod))
            .add(dpStructB(dp.sub(b.mul(R)), lod)).add(dpStructB(dp.add(b.mul(R)), lod)));
        }
        // (as a slope across the ring, so a polished face with shallow relief has shallow cavities, not saturated ones)
        const lap = ring.mul(0.25).sub(centre).div(R).toVar();
        cav.assign(dpSat(lap.mul(5.0))); dEdge.assign(dpSat(lap.mul(-5.0)));
      });
    }
    if (sh) { cav.assign(max(cav, sh.y)); dEdge.assign(max(dEdge, sh.z)); }
    const rb = float(r).toVar();
    if (pom && object) If(baked.greaterThan(0.5), () => { rb.assign(reliefBAt(dp, 0.0, 1.0, tools, j)); });
    const check = rr.get('check').toVar(), pit = rr.get('pit').toVar();
    cav.assign(max(max(cav, check), rel.y.mul(rel.z)));
    // (ambient occlusion: hollows, and how far below the mean the point lies; on a relief panel its high forms are
    // the high points that are rubbed)
    const rub = float(0.0).toVar();
    if (w.edge) {
      // (only when the preset rubs its edges: uWearA.w is 0 otherwise)
      const rubNoise = vnoise3(dp.mul(9.0)).mul(0.6).add(vnoise3(dp.mul(47.0)).mul(0.4)), hr = mix(h, rel.x.mul(0.38).add(0.3), rel.z);
      rub.assign(smoothstep(0.35, 0.8, dpSat(edge.mul(0.65).add(dEdge.mul(1.8)).add(hr.sub(0.56).mul(2.2))).mul(rubNoise.mul(1.6).add(0.1))).mul(uWearA.w));
    }
    // (with baked horizons, once the map is ready, the occlusion of the sky they hide in place of cavity and depth;
    // on a 2D map only: a 3D map's texel is coarser than the cavity worked out here)
    const ao0 = hz && !object
      ? float(1.0).sub(select(baked.greaterThan(0.5), hz.occlusion(hzAt(dp), dpLod(px)), cav.mul(0.55).add(dpSat(float(0.5).sub(h)).mul(0.5)))).sub(pit.mul(0.25)).sub(check.mul(0.5))
      : float(1.0).sub(cav.mul(0.55)).sub(dpSat(float(0.5).sub(h)).mul(0.5)).sub(pit.mul(0.25)).sub(check.mul(0.5));
    const ao = clamp(sh ? ao0.sub(sh.w.mul(0.3)) : ao0, 0.25, 1.0);
    return Depth(dp, p, rb, baked, n, t, b, px, r, top, dd, h, cav, dEdge, ao, big,
      rr.get('tool'), rr.get('chip'), rr.get('scratch'), pit, check, edge, tools, rub, j, rj, rr.get('hs'));
  };
  const REL = { name: 'rel', type: 'vec4' };
  const depthBeginFn = Fn(([p, n, px, edge, viewDir, rel, j]: N[]) => {
    const m = marchPart(p, n, px, viewDir, rel, j);
    // (the marched point in full: the exact relief and the wear's marks, detail finer than the map included)
    return finishPart(p, n, px, edge, rel, m, reliefAt(m.dp, px, 1.0, edge, rel.w, j).toVar(), j);
  }).setLayout({ name: 'depthBegin', type: 'Depth', inputs: [V3('p'), V3('n'), F('px'), F('edge'), V3('viewDir'), REL, J4] }) as N;
  // (the joins' context for this pixel, in the caller's scope at the unmarched point: the first join that has one)
  // (an inline Fn: its body runs when the shader is built, after any join was pushed, not when the family's harness
  // calls depthBegin as the material is made)
  const jOf = (p: N, px: N): N => (Fn(() => X()?.begin(p, px) ?? vec4(0.0)) as N)().toVar();
  // (the panel's levels when the caller gives none: see the relief option. Chosen per mesh when its shader is built,
  // from whether its geometry has the attribute: three keys its programs by the geometry's attributes, so a panel and
  // a plain mesh drawn with one material each get their own. One varying, made once)
  let relAuto: N = null, vDepthNv: N = null;
  const vDepthNVar = (): N => (vDepthNv ??= varying(normalGeometry, 'vDepthN'));
  const relAutoVar = (): N => (relAuto ??= varying((Fn((builder: N) => (builder.geometry?.hasAttribute?.('relief')
    ? attribute('relief', 'vec4') : vec4(0.0, 0.0, 0.0, 1.0))) as N)(), 'vDpRel'));
  const relOf = (rel: N): N => rel ?? (o.relief === 'auto' ? relAutoVar() : vec4(0.0, 0.0, 0.0, 1.0));
  const depthBegin = (p: N, n: N, px: N, edge: N, viewDir: N, rel?: N): N => {
    const d = depthBeginFn(p, n, px, edge, viewDir, relOf(rel), jOf(p, px)).toVar();
    o.onBegin?.(d);
    return d;
  };
  const depthMarchFn = Fn(([p, n, px, viewDir, rel, j]: N[]) => {
    const m = marchPart(p, n, px, viewDir, rel, j);
    return DpMarch(m.dp, m.t, m.b, m.big, m.top, m.dd, m.baked, m.ring3);
  }).setLayout({ name: 'depthMarch', type: 'DpMarch', inputs: [V3('p'), V3('n'), F('px'), V3('viewDir'), REL, J4] }) as N;
  const depthFinishFn = Fn(([p, n, px, edge, rel, mk, s, j]: N[]) => {
    const m = { dp: mk.get('p'), t: mk.get('t'), b: mk.get('b'), big: mk.get('big'), top: mk.get('top'), dd: mk.get('d'), baked: mk.get('baked'), ring3: mk.get('ring') };
    const rr = X()?.reliefSJ()(m.dp, px, 1.0, edge, rel.w, s, j) ?? dpReliefS(m.dp, px, 1.0, edge, rel.w, s);
    return finishPart(p, n, px, edge, rel, m, rr.toVar(), j);
  }).setLayout({ name: 'depthFinish', type: 'Depth', inputs: [V3('p'), V3('n'), F('px'), F('edge'), REL, { name: 'm', type: 'DpMarch' }, { name: 's', type: 'vec2' }, J4] }) as N;
  /** depthBegin for a family whose colour reads the same shapes as its height (V1's lvKey, lvLast): march, then
   * `at(point)` evaluates the shapes once in the caller's main function, `height(shapes)` gives the structure's height
   * from them, and the rest of depthBegin uses that height instead of evaluating it again. The same numbers as
   * depthBegin; one evaluation of the shapes fewer when the colour reuses them. Returns { d (Depth), shapes }. */
  const depthBeginWith = (p: N, n: N, px: N, edge: N, viewDir: N, at: (q: N) => N, heightOf: (shapes: N) => N, rel0?: N) => {
    const rel = relOf(rel0), j = jOf(p, px);
    const mk = depthMarchFn(p, n, px, viewDir, rel, j).toVar();
    const shapes = at(mk.get('p')).toVar();
    const d = depthFinishFn(p, n, px, edge, rel, mk, vec2(heightOf(shapes)), j).toVar();
    o.onBegin?.(d);
    return { d, shapes };
  };

  // The shading normal (view space) tilted by the relief's slope at the marched point. On a 3D map's solid: the relief's
  // change across the pixel's neighbours in screen space, against the point's own change there, Mikkelsen's bump
  // mapping without UVs or tangents ("Bump Mapping Unparametrized Surfaces on the GPU", JGT 2010), written in height
  // space. Elsewhere (a 2D map, the low tier, before the map is baked, a smooth relief): forward differences of the
  // full relief, two more evaluations, in a loop so they are compiled once.
  // (dx, dy: the screen-space derivatives of the unmarched point; dr those of the relief, taken by depthNormal below)
  const screenSlope = object && !o.slopeExact;
  const normalBody = ([p, t, b, n, px, r, baked, edge, tools, normal, dx, dy, dr, j]: N[]) => {
    const g = vec3(0.0).toVar();
    const exact = () => {
      const e = max(px.mul(0.75), 1.5e-4).toVar();
      Loop({ start: int(0), end: uDpOne.mul(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const dir = select(i.equal(0), t, b).toVar();
        g.addAssign((j ? reliefAt(p.add(dir.mul(e)), px, 1.0, edge, tools, j) : dpRelief(p.add(dir.mul(e)), px, 1.0, edge, tools)).get('r').sub(r).mul(dir));
      });
      g.divAssign(e);
    };
    if (screenSlope) {
      const r1 = cross(dy, n), r2 = cross(n, dx), det = dot(dx, r1).toVar();
      const gs = r1.mul(dr.x).add(r2.mul(dr.y)).div(select(abs(det).greaterThan(1e-14), det, 1e-14)).toVar();
      // (a step, where the march jumps from one ridge to another behind it, is not a slope: held to about 75 degrees)
      If(baked.greaterThan(0.5), () => { g.assign(gs.mul(min(1.0, float(4.0).div(max(length(gs), 1e-6))))); }).Else(exact);
    } else exact();
    // (each join's exact slope, added on both paths)
    if (j) X()?.slope(g, p, j);
    const gv = vec3(fromSpace(g)).toVar();
    return normalize(normal.sub(gv.sub(normal.mul(dot(normal, gv)))));
  };
  const NORMAL_IN = [V3('p'), V3('t'), V3('b'), V3('n'), F('px'), F('r'), F('baked'), F('edge'), F('tools'), V3('normal'), V3('dx'), V3('dy'), { name: 'dr', type: 'vec2' }];
  // (always with the joins' context, so a join pushed after this is called is still built in: see jOf)
  let normalJ: N = null;
  const dpNormalJ = (): N => (normalJ ??= Fn(normalBody).setLayout({ name: 'dpNormalJ', type: 'vec3', inputs: [...NORMAL_IN, J4] }));
  /** Call in the fragment's own scope, outside any branch or loop: it takes screen-space derivatives (WGSL's rule). */
  const depthNormal = (d: N, normal: N): N => {
    const p0 = d.get('p0'), r = d.get('r');
    // (a join's own level kept out of the screen-space slope: its exact slope is added instead. Chosen as the shader is
    // built: see jOf)
    const rs = (Fn(() => X()?.slopeR(r, d) ?? r) as N)();
    const dx = screenSlope ? dFdx(p0) : vec3(0.0), dy = screenSlope ? dFdy(p0) : vec3(0.0);
    const dr = screenSlope ? vec2(dFdx(rs), dFdy(rs)) : vec2(0.0);
    return dpNormalJ()(d.get('p'), d.get('t'), d.get('b'), d.get('n'), d.get('px'), r, d.get('baked'), d.get('me'), d.get('tools'), normal, dx, dy, dr, d.get('j'));
  };

  // Self-shadow toward a light (view-space direction L) from the marched point, 0 shadowed to 1 lit: Tatarchuk's soft
  // shadow, the largest rise of the height over the ray, nearer blockers counting for more, read from the map.
  const shadowBody = ([p, n, px, dBig, dTop, rb, r, tools, L, j]: N[]) => {
    const out = float(1.0).toVar();
    If(uDepth.w.greaterThanEqual(0.5).and(uDepthV.w.greaterThanEqual(0.5)), () => {
      const Lo = toSpace(L).toVar();
      // (baked horizons, unless a join adds relief of its own the map does not hold: Max 1988, see tsl/horizon.ts)
      // (on a 3D map it is also handed the normal and how far the point lies under the map's surface, in texels)
      if (hz && !X()?.joined('relief')) { out.assign(hz.shadow(hzAt(p), dpLod(px), Lo, n, object ? rb.sub(r).mul(uDpBoxS.w) : undefined)); return; }
      // (measured against the relief the march sees: without the large part when the mesh carries it, unless the
      // family asks to shadow from the whole relief anyway)
      const big = o.shadowAll ? float(1.0) : dBig;
      const top = o.shadowAll ? uDepth.x.add(uDepth.y).add(X()?.reach() ?? 0.0).mul(0.5).add(uDepth.y.mul(0.002)) : dTop;
      const relB = (q: N): N => (j ? reliefBAt(q, lod, big, tools, j) : dpReliefB(q, lod, big, tools));
      const lod = dpLod(px).toVar(), r0 = relB(p).toVar();
      const nl = dot(n, Lo).toVar(), rise = top.sub(r0).toVar(), lit = float(1.0).toVar();
      if (object) {
        // (detail finer than a 3D map's texel casts no shadow in the map: how far the point lies below the map's
        // smoothed surface, over a texel, by how grazing the light is, stands in for it, a one-sample horizon test)
        const below = rb.sub(r);
        lit.assign(float(1.0).sub(dpSat(below.mul(uDpBoxS.w).mul(2.0).mul(sqrt(max(float(1.0).sub(nl.mul(nl)), 0.0))).div(max(nl, 0.15))).mul(0.85)));
      }
      out.assign(lit);
      If(nl.greaterThan(0.02).and(rise.greaterThanEqual(px.mul(0.25))), () => {
        const shift = Lo.sub(n.mul(nl)).div(max(nl, 0.12)).toVar();
        const occl = float(0.0).toVar();
        const taps = (k: number) => {
          for (let i = 1; i <= k; i++) {
            const f = float(i).div(k).toVar(), z = rise.mul(f);
            const over = relB(p.add(shift.mul(z))).sub(r0.add(z));
            occl.assign(max(occl, over.mul(float(1.0).sub(f.mul(0.7)))));
          }
        };
        // (ten taps in place of six near a join's steep wall)
        const nearJ = j && X()?.near(p, j, rise.mul(length(shift)));
        if (nearJ) If(nearJ.greaterThan(1.0), () => taps(10)).Else(() => taps(6));
        else taps(6);
        const norm = uDepth.x.mul(big).add(fine(uDepth.y, big));
        out.assign(lit.mul(float(1.0).sub(dpSat(occl.div((j && X()?.joined('begin') ? norm.add(j.w.mul(0.5)) : norm).mul(0.12).add(1e-6))))));
      });
    });
    return out;
  };
  // (the self-shadow given the whole Depth: with the joins' context, which the body reads as the shader is built)
  const DEPTH_IN = { name: 'd', type: 'Depth' };
  const dpShadowD = Fn(([d, L]: N[]) => shadowBody([d.get('p'), d.get('n'), d.get('px'), d.get('big'), d.get('top'), d.get('rb'), d.get('r'), d.get('tools'), L, d.get('j')]))
    .setLayout({ name: 'depthShadowD', type: 'float', inputs: [DEPTH_IN, V3('L')] }) as N;
  const depthShadow = (d: N, L: N): N => (pom ? dpShadowD(d, L) : float(1.0));

  // The wear's looks and the uneven finish, laid on a colour, roughness and metalness at the marched point.
  const dpLook = Fn(([p, px, n, h, cav, edge, rub, chip, scratch, pit, check, tool, color0, rough0, metal0]: N[]) => {
    const color = vec3(color0).toVar(), rough = float(rough0).toVar(), metal = float(metal0).toVar();
    // (cavity and edges: hollows a little darker, matte and dusty; edges and high points lighter and polished)
    color.mulAssign(float(1.0).sub(cav.mul(0.25)).mul(edge.mul(0.12).add(1.0)));
    rough.assign(clamp(rough.add(cav.mul(0.18)).sub(edge.mul(0.12).mul(rough)), 0.02, 1.0));
    if (w.finish) {
      // uneven finish: soft patches of more and less polish, and fine grit
      const blotch = fbm3f(p.mul(1.3).add(5.0), px.mul(1.3)).toVar(), grit = mix(float(0.5), vnoise3(p.mul(260.0)), float(1.0).sub(smoothstep(0.2, 0.7, px.mul(260.0))));
      rough.assign(clamp(rough.mul(uWearB.w.mul(blotch.sub(0.5).mul(1.1).add(grit.sub(0.5).mul(0.5))).add(1.0)).add(uWearB.w.mul(0.08).mul(smoothstep(0.55, 0.8, blotch))), 0.02, 1.0));
    }
    if (w.edge) {
      // edge wear: rubbed bright and polished where hands and cloths reach (convex places and high points)
      rough.assign(mix(rough, rough.mul(mix(0.6, 0.3, metal)), rub));
      color.mulAssign(rub.mul(mix(0.12, 0.45, metal)).add(1.0));
    }
    if (w.scratch) {
      // (scratches: fresh metal, bright and smooth, on metal; crushed, pale and rough on stone)
      color.assign(mix(color, mix(min(color.mul(1.6).add(0.04), vec3(1.0)), color.mul(1.5).add(0.03), metal), scratch.mul(0.8)));
      rough.assign(mix(rough, mix(min(rough.add(0.25), 1.0), rough.mul(0.7), metal), scratch));
    }
    if (w.chips) {
      // (chips: the fresh inside of a flake, paler and rougher, a crisp shadow line along its rim)
      color.assign(mix(color, min(color.mul(1.35).add(0.05), vec3(1.0)), chip));
      rough.assign(mix(rough, min(rough.add(0.2), 1.0), chip));
    }
    if (w.pits) {
      color.mulAssign(float(1.0).sub(pit.mul(0.18)));
      rough.assign(mix(rough, 1.0, pit.mul(0.5)));
    }
    if (w.checks) color.mulAssign(float(1.0).sub(check.mul(0.7)));
    if (w.tool) {
      // (tool marks: the bottoms of the cuts a shade darker and matter, the crests a shade lighter)
      color.mulAssign(uWearA.x.mul(0.1).mul(tool.add(0.4)).add(1.0));
      rough.assign(clamp(rough.sub(uWearA.x.mul(0.08).mul(tool)), 0.02, 1.0));
    }
    if (w.stains) {
      // stains: soft darker blotches, and runs that start somewhere and fade as they run down
      const blot = smoothstep(0.52, 0.78, fbm3f(p.mul(1.4).add(31.0), px.mul(1.4)));
      const u = p.x.mul(26.0).add(p.z.mul(19.0)).add(vnoise3(vec3(p.x.mul(3.0), p.y.mul(2.0), p.z.mul(3.0))).mul(0.6)).toVar(), id = floor(u).toVar();
      const start = hash31(vec3(id, 8.0, 1.0)).mul(1.4).sub(0.6), below = start.sub(p.y).toVar();
      const drip = step(0.6, hash31(vec3(id, 8.0, 2.0))).mul(step(0.0, below)).mul(exp(below.negate().mul(hash31(vec3(id, 8.0, 3.0)).mul(3.0).add(1.5)))).toVar();
      drip.mulAssign(smoothstep(0.5, 0.1, abs(fract(u).sub(0.5))));
      // (its streakiness only where there is a run)
      If(drip.greaterThan(0.0), () => { drip.mulAssign(vnoise3(p.mul(vec3(20.0, 4.0, 20.0))).mul(0.3).add(0.7)); });
      const m = dpSat(blot.mul(0.7).add(drip)).mul(uWearB.y).toVar();
      color.assign(mix(color, uWearStain.mul(color.mul(0.8).add(0.6)), m.mul(0.75)));
      rough.assign(mix(rough, min(rough.add(0.1), 1.0), m));
    }
    if (w.dust) {
      // dust: a pale matte deposit settled in hollows and on surfaces that faced up as the object stood
      const lie = cav.mul(0.9).add(dpSat(float(0.5).sub(h)).mul(0.7).mul(2.0)).add(dpSat(n.y).mul(0.55)).toVar();
      // (the noise only where it can matter: at most 1.4 times lie reaches the threshold, so under 0.25 there is none)
      const m = float(0.0).toVar();
      If(lie.greaterThan(0.25), () => { m.assign(smoothstep(0.35, 0.9, lie.mul(fbm3f(p.mul(6.0).add(2.0), px.mul(6.0)).mul(0.8).add(0.6))).mul(uWearB.x)); });
      color.assign(mix(color, uWearDust, m));
      rough.assign(mix(rough, 0.95, m));
      metal.mulAssign(float(1.0).sub(m));
    }
    return DpLook(color, rough, metal);
  }).setLayout({ name: 'depthWear', type: 'DpLook', inputs: [V3('p'), F('px'), V3('n'), F('h'), F('cav'), F('edge'), F('rub'), F('chip'), F('scratch'), F('pit'), F('check'), F('tool'), V3('color'), F('rough'), F('metal')] }) as N;
  /** V1's inout parameters as a returned DpLook { color, rough, metal }. */
  // (with the joins' looks, before and after the layer's own: read as the shader is built)
  const dpLookD = Fn(([d, color, rough, metal]: N[]) => {
    const own = (c: N, r: N, mt: N): N => dpLook(d.get('p'), d.get('px'), d.get('n'), d.get('h'), d.get('cav'),
      d.get('edge'), d.get('rub'), d.get('chip'), d.get('scratch'), d.get('pit'), d.get('check'), d.get('tool'), c, r, mt).toVar();
    return X()?.look(d, color, rough, metal, own) ?? own(color, rough, metal);
  }).setLayout({ name: 'depthWearD', type: 'DpLook', inputs: [DEPTH_IN, V3('color'), F('rough'), F('metal')] }) as N;
  const depthWear = (d: N, color: N, rough: N, metal: N): N => dpLookD(d, color, rough, metal).toVar();

  // ---- DEPTH_VERTEX: the varyings the fragment stage reads, and the displacement ----
  /** vpos: where the height is read (default the object-space position; cloth gives vec3(uv, 0), V1's DP_VPOS).
   * relief: the mesh has a relief panel's `relief` attribute (V1 chose with uDepthV.z at run time; a missing attribute
   * cannot be read in WGSL, so here it is chosen when the graph is built). Returns the varyings and, displacing, the
   * moved position for positionNode (the large relief only, read from the map filtered to the mesh's spacing; nothing
   * moves until the map is ready). */
  const depthVertex = ({ vpos = positionGeometry, relief = false }: { vpos?: N; relief?: boolean | 'auto' } = {}) => {
    // ('auto': chosen per mesh when its shader is built, from whether its geometry has the attribute; three keys its
    // programs by the geometry's attributes, so a panel and a plain mesh drawn with one material each get their own)
    const NONE = vec4(0.0, 0.0, 0.0, 1.0);
    const rel = relief ? select(uDepthV.z.greaterThan(0.5), attribute('relief', 'vec4'), NONE) : NONE;
    // (with the dense extra: its own move, from the relief as the bake sees it evaluated here)
    const position0 = displace && o.dense
      ? positionGeometry.add(normalGeometry.mul(o.dense.vertex(dpBake, vpos, uDepth, uDepthV)))
      : displace
      ? positionGeometry.add(normalGeometry.mul(dpBakeTap(vpos, dpLod(uDepthV.y.mul(2.0))).r.mul(2.0).sub(1.0).mul(uDepth.x).mul(uDepthV.x).mul(uDepthV.w)))
      : positionGeometry;
    // (a join's own layer carried by the mesh as well, `displace`: chosen as the shader is built, see jOf; with none,
    // the position above as it is)
    const position = displace ? (Fn(() => X()?.displace(position0, vpos) ?? position0) as N)() : position0;
    return { vDepthP: varying(vpos, 'vDepthP'), vDepthN: vDepthNVar(), vDpRel: relief === 'auto' ? relAutoVar() : relief ? varying(rel, 'vDpRel') : rel, position };
  };

  // ---- DEPTH_BAKE: one texel of the relief map read by dpReliefB (see the top of this file for its channels) ----
  /** The texel at height-space point p, the height filtered to footprint px (the texel's size). As the march sees the
   * relief: the hairline marks left out, no mesh edge, tool marks everywhere. */
  const dpBake = Fn(([p, px]: N[]) => {
    const s: N = withJoins(p, px, vec2((o.bakeHeight ?? height)(p, px)).toVar(), true), wr = dpWearM()(p, px, s.x, 0.0, 1.0).toVar(), wv = wr.get('r').toVar();
    const tool: N = (w.tool ? uWearA.x.mul(0.9).mul(wr.get('tool')) : float(0.0)).toVar();
    const wear = wv.y.mul(uDepth.x).add(wv.x.sub(tool).mul(uDepth.y)).div(uDepth.x.add(uDepth.y).add(1e-6));
    return vec4(s.mul(0.5).add(0.25), tool.add(1.5).div(3.0), wear.add(2.5).div(2.8));
  }).setLayout({ name: 'dpBake', type: 'vec4', inputs: [V3('p'), F('px')] }) as N;
  /** The bake's point for map coordinate uv (0..1): box and size as V1's uBakeBox and uBakeSize (2D: box the least
   * u, v and greatest u, v; 3D: box the least corner and the slice's z, size the box's size). */
  const dpBakePoint = (uv: N, box: N, size: N): N => (object
    ? box.xyz.add(vec3(uv, box.w).mul(size.xyz))
    : vec3((mix as N)(box.xy, box.zw, uv), 0.0));

  // Why `touch`: three (0.187) writes the code of a function with a layout once per device and keeps it, and declares
  // a uniform or a texture only in the shader, and the stage, where it was first built. These functions read the
  // material's uniforms and map inside their bodies, so a second shader that calls them (the vertex stage after the
  // fragment, the shadow pass, the bake) would call code naming uniforms it never declared. So every uniform here has
  // a fixed name, and each stage that calls these functions adds `touch()` to one of its own nodes: every uniform read
  // once in that stage's main function, times nothing, so each is declared there under its name. A few multiply-adds
  // and, with the map, one texel; `touch(false)` leaves the map out (the bake, which draws into it).
  // (map false, the bake: a join baked on its own is left out; a 3D or array texture read as one)
  const touchJoins = (map: boolean): N => (Fn(() => X()?.touch(map) ?? float(0.0)) as N)();
  const touch = (map = true, extra: N[] = []): N => {
    let t: N = touchJoins(map);
    for (const [, n] of named) t = t.add(n.isColor || n.value?.isColor ? n.r : n.value?.isVector4 ? n.x : float(n));
    for (const n of extra) t = t.add(n.value?.isColor ? n.r : n.value?.isVector4 ? n.x : float(n));
    t = t.add(normalMat().mul(vec3(1.0)).x);
    if (map && !o.tap) t = t.add(readMap(vec3(0.5), 0.0).x);
    if (map && hz) t = t.add(hz.touch());
    return t.mul(0.0);
  };

  return {
    touch,
    uniforms: { uDepth, uDepthV, uWearA, uWearB, uWearC, uWearD, uWearE, uWearDust, uWearStain, uDpBox, uDpBoxS, uDpOne, uDpBake2, uDpBake3 },
    dpTool, dpScratch, dpWear, dpRelief, dpStructure, dpBakeTap, dpLod, dpReliefB, dpStructB, dpToObject,
    depthBegin, depthBeginWith, depthNormal, depthShadow, depthWear, depthVertex, dpBake, dpBakePoint,
  };
}
export type DepthFns = ReturnType<typeof depthFns>;
