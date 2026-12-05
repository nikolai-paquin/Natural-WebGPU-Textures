// How a mark or a blend joins a node material (WebGPU) that a family's harness has already set up: the contract
// between them and the shared depth layer (depth/node-layer.ts, tsl/depth.ts). V1 patched three's shader text after
// the family's patches; a node material has no text to patch, so the layer itself calls the joined layers at the
// few places V1's patches touched. The layer keeps a list of joins on the material, `m.userData.depth.joins`, and its
// functions read the list in their bodies, which run when a shader is built: a join pushed after createMaterial and
// before the first draw (or with `needsUpdate` after) is built in, and nothing in the family's harness changes.
//
// Until the layer has that list, joinMark and joinBlend on a node material leave it as it was, return false, and warn
// once in development (joinsOf below). What the layer must do for each member is said beside it.
import { setJoinCode } from '../tsl/depth';
import { joinCode } from '../depth/node-join';
/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** One layer joined over a family's relief. Every function is called while a shader is being built and returns nodes;
 * j is the join's own per-pixel context (begin's value), p a point in height space. */
export interface DepthJoin {
  /** Names the join and every choice it was built with: the layer appends it to its bake's id (the map holds the
   * join's height) and to the material's program key (customProgramCacheKey). */
  key: string;
  /** Its named uniform and texture nodes: the layer adds them to touch()'s extras in every stage it builds and to the
   * bake's shaping uniforms (the map is drawn again when they change). */
  uniforms: Record<string, N>;
  /** The structure's height with the join's own added, `(p, px, s) => vec2`, s the family's height at p. The layer
   * calls it on every evaluation of the family's height: dpRelief, dpReliefS (on the shapes' height), dpStructure and
   * dpBake. (blend: its layer grown over the base) */
  height?: (p: N, px: N, s: N) => N;
  /** The join's context for this pixel, at the unmarched point, `(p, px, nObj) => vec4`, nObj the layer's own
   * object-space normal (normalize(vDepthN), the varying, not the family's n). Called once, in depthBegin's caller's
   * scope; its value is handed to every call below and kept in Depth (member `j`). (mark: px, the face's weight,
   * beyond the reach (0 or 1), the depth it adds to the march's reach) */
  begin?: (p: N, px: N, nObj: N) => N;
  /** The join's relief beside the family's, `(p, j, full) => vec2(r, f)`: the layer's relief r_l becomes r_l * f + r.
   * full true in dpRelief and dpReliefS (the marched point, the exact slope: there the layer keeps f and leaves r
   * out, as the slope's own part comes from `slope`), false in dpReliefB (the march, the self-shadow). Never in the
   * bake. The layer also adds j.w to the march's whole depth (total) and half of it to the shadow's normaliser
   * (0.12 * (uDepth.x * big + uDepth.y + j.w / 2)). (mark) */
  relief?: (p: N, j: N, full: boolean, lod?: N) => N;
  /** false: the join's height is left out of the layer's bake, and its key and uniforms out of the bake's (it is baked
   * in a layer of its own: layers/). Its `height` still stands in the full evaluations; its relief in the march comes
   * from `relief` (handed the map's level, lod). Default: baked in. (layers) */
  baked?: false;
  /** The depth the join adds over the relief, `() => float` in object units: added to the march's whole depth, so the
   * ray starts above it. (layers) */
  reach?: () => N;
  /** The height the join's layer adds at p (height space; lod the map's level), `(p, lod) => float` in object units,
   * carried by the mesh where the layer displaces it (as the large relief): added to the displacement. The join
   * leaves it out of its march relief there itself (userData.depth.displace and uDepthV.x say when). (layers) */
  displace?: (p: N, lod: N) => N;
  /** More march steps near a steep wall, `(p, j, span) => float` (1, or more near it): the layer multiplies its step
   * count by it, makes three bisections in place of two when it is over 1, and in the self-shadow takes 10 taps in
   * place of 6 when near(d.p, j, rise * length(shift)) is over 1. span: D * length(shift) in the march. (mark) */
  near?: (p: N, j: N, span: N) => N;
  /** At the marched point, after the relief, `(p, j) => vec4(r0, cav, edge, deep)`: the layer takes r0 (the join's
   * relief there) out of its level (h = sat(0.5 + (r - r0) / tot)) and out of the screen-space slope (dFdx(r - r0),
   * so Depth keeps r0 as member `rj`), maxes cav and edge into its own after the cavity ring, and darkens its
   * occlusion by 0.3 * deep inside the clamp. (mark) */
  shade?: (p: N, j: N) => N;
  /** The join's exact slope at the marched point, `(p, j) => vec3` in height space, added to g before fromSpace in
   * dpNormal, on both of its paths. (mark) */
  slope?: (p: N, j: N) => N;
  /** The join's look, `(d, color, rough, metal) => DpLook`, d the Depth: run first thing in depthWear (before) or
   * after the layer's own wear. The layer keeps in Depth the family's own height at the marched point, before any
   * join's height (member `s`, vec2), for a join that works its field out again there. (mark: before; blend: after) */
  look?: (d: N, color: N, rough: N, metal: N) => N;
  before?: boolean;
}

// (Vite and Vitest set import.meta.env.DEV; a production build leaves it false)
const dev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
const warned = new Set<string>();

/** The material's list of joins, or null (warning once in development) while the depth layer has none. */
export function joinsOf(m: { userData?: Record<string, any> }, who: 'mark' | 'blend'): DepthJoin[] | null {
  const joins = m.userData?.depth?.joins;
  // (the layer's side of the joins handed to it here, before the caller pushes one: see depth/node-join.ts)
  if (Array.isArray(joins)) { setJoinCode(joinCode); return joins as DepthJoin[]; }
  if (dev && !warned.has(who)) {
    warned.add(who);
    console.warn(`@natural-textures/core: the ${who} is not drawn on WebGPU materials yet (the depth layer has no joins hook: see blend/join.ts)`);
  }
  return null;
}
