// The depth layer's side of the joins (a mark, a blend, a layer baked on its own: blend/join.ts says what each member
// of a join asks of the layer). tsl/depth.ts calls these at the places a join touches, and only while a join is on
// the material as a shader is built, so it keeps a hook at each place and none of this code: a page that joins
// nothing (no mark, blend or layers entry) downloads none of it. joinsOf (blend/join.ts) hands it to the layer
// (setJoinCode) the first time a join is wanted, before any join is pushed. With joins, every node here is built
// exactly as the layer built it when this code lived inside it, so the shaders are the same.
import { Fn, float, vec2, vec3, vec4, max, normalGeometry } from 'three/tsl';
import type { DepthJoin } from '../blend/join';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const J4 = { name: 'j', type: 'vec4' };
const IN = [V3('p'), F('px'), F('big'), F('edge'), F('tools')];

/** What the layer lends the join code: its list of joins and the few functions and uniforms the joins' paths read. */
export interface JoinContext {
  J(): DepthJoin[];
  /** The relief's body (tsl/depth.ts reliefOf), given the structure's height s and the joins' context j. */
  reliefOf(p: N, px: N, big: N, edge: N, tools: N, s: N, j?: N): N;
  height(p: N, px: N): N;
  dpReliefB: N;
  dpLod(px: N): N;
  uDepthV: N;
  /** The layer's own object-space normal at the pixel, normalize(vDepthN). */
  nObj(): N;
}

/** The join code for one material's depth functions (made once, the first time a shader is built with a join). Each
 * member returns undefined (or its input) where no join asks for it, and the layer then builds what it builds alone. */
export function joinCode(c: JoinContext) {
  const { J } = c;
  const joined = (k: keyof DepthJoin) => J().some((x) => x[k] !== undefined);
  // (the joins' relief beside the layer's: r_l * f + r, or, full, r_l * f alone; lod the map's level, in the march)
  const reliefJoin = (p: N, j: N, r: N, full: boolean, lod?: N): N => J().reduce((acc: N, x) => {
    if (!x.relief) return acc;
    const rf = vec2(x.relief(p, j, full, lod)).toVar();
    return full ? acc.mul(rf.y) : acc.mul(rf.y).add(rf.x);
  }, r);
  // (the depth the joins' own layers add over the relief, `reach`: the march starts above them)
  const reachOf = (): N => J().reduce((acc: N, x) => (x.reach ? acc.add(x.reach()) : acc), float(0.0) as N);
  // (the most any join's `near` asks for, at least 1)
  const nearOf = (p: N, j: N, span: N): N => J().reduce((acc: N, x) => (x.near ? max(acc, x.near(p, j, span)) : acc), float(1.0) as N);
  let reliefJ: N = null, reliefSJ: N = null, reliefBJ: N = null;
  return {
    joined,
    /** The family's height with each join's own added (blend grows its layer over the base); in the bake, bake true,
     * a join baked in a layer of its own, `baked: false`, is left out. */
    height: (p: N, px: N, s: N, bake = false): N => J().reduce((acc: N, x) => (x.height && !(bake && x.baked === false) ? vec2(x.height(p, px, acc)).toVar() : acc), s),
    reliefJoin,
    /** dpRelief and dpReliefS with the joins' context j. */
    reliefJ: (): N => (reliefJ ??= Fn(([p, px, big, edge, tools, j]: N[]) => c.reliefOf(p, px, big, edge, tools, vec2(c.height(p, px)).toVar(), j))
      .setLayout({ name: 'dpReliefJ', type: 'DpRelief', inputs: [...IN, J4] })),
    reliefSJ: (): N => (reliefSJ ??= Fn(([p, px, big, edge, tools, s, j]: N[]) => c.reliefOf(p, px, big, edge, tools, s, j))
      .setLayout({ name: 'dpReliefSJ', type: 'DpRelief', inputs: [...IN, { name: 's', type: 'vec2' }, J4] })),
    /** dpReliefB with the joins' relief beside it, or undefined when no join has relief. */
    reliefB: (p: N, lod: N, big: N, tools: N, j: N): N => (joined('relief') ? (reliefBJ ??= Fn(([p, lod, big, tools, j]: N[]) => reliefJoin(p, j, c.dpReliefB(p, lod, big, tools), false, lod))
      .setLayout({ name: 'dpReliefBJ', type: 'float', inputs: [V3('p'), F('lod'), F('big'), F('tools'), J4] }))(p, lod, big, tools, j) : undefined),
    /** The march's whole depth with the joins' (begin's j.w, and their reach). */
    total: (t: N, j: N): N => {
      const t0 = joined('begin') ? t.add(j.w) : t;
      return joined('reach') ? t0.add(reachOf()) : t0;
    },
    /** The reach alone, or undefined. */
    reach: (): N => (joined('reach') ? reachOf() : undefined),
    /** More march steps near a join's steep wall, or undefined. */
    near: (p: N, j: N, span: N): N => (joined('near') ? nearOf(p, j, span) : undefined),
    /** At the marched point: the last join's shade (r0, cav, edge, deep), or null. */
    shade: (p: N, j: N): N => J().reduce((acc: N, x) => (x.shade ? vec4(x.shade(p, j)).toVar() : acc), null),
    /** The joins' context at the unmarched point: the first join that has one, or undefined. */
    begin: (p: N, px: N): N => {
      const x = J().find((y) => y.begin);
      return x ? vec4(x.begin!(p, px, c.nObj())) : undefined;
    },
    /** The relief for the screen-space slope, a join's own level kept out, or undefined. */
    slopeR: (r: N, d: N): N => (joined('shade') ? r.sub(d.get('rj')) : undefined),
    /** Each join's exact slope added to g. */
    slope: (g: N, p: N, j: N) => { for (const x of J()) if (x.slope) g.addAssign(x.slope(p, j)); },
    /** depthWear with the joins' looks, before and after the layer's own (own(color, rough, metal)). */
    look: (d: N, color: N, rough: N, metal: N, own: (c: N, r: N, m: N) => N): N => {
      let cl: N = color, r: N = rough, mt: N = metal;
      for (const x of J()) if (x.look && x.before) { const l = x.look(d, cl, r, mt).toVar(); cl = l.get('color'); r = l.get('rough'); mt = l.get('metal'); }
      let out: N = own(cl, r, mt);
      for (const x of J()) if (x.look && !x.before) out = x.look(d, out.get('color'), out.get('rough'), out.get('metal')).toVar();
      return out;
    },
    /** The position with the joins' displaced layers added, or undefined. */
    displace: (position: N, vpos: N): N => (joined('displace')
      ? position.add(normalGeometry.mul(J().reduce((acc: N, x) => (x.displace ? acc.add(x.displace(vpos, c.dpLod(c.uDepthV.y.mul(2.0)))) : acc), float(0.0) as N)).mul(c.uDepthV.x).mul(c.uDepthV.w))
      : undefined),
    /** Each join's uniforms read once, times nothing (see touch in tsl/depth.ts); map false, the bake: a join baked
     * on its own is left out; a 3D or array texture read as one. */
    touch: (map: boolean): N => {
      let t: N = float(0.0);
      for (const x of J()) for (const n of (map || x.baked !== false ? Object.values(x.uniforms ?? {}) : []) as N[]) {
        // (each read a copy, named again as the texture is: the layer's functions read it by that name)
        const tap = (): N => (n.isTexture3DNode ? n.sample(vec3(0.5)) : n.value?.isArrayTexture || n.value?.isDataArrayTexture ? n.sample(vec2(0.5)).depth(0) : n.sample(vec2(0.5))).level(0).setName(n.name).x;
        t = t.add(n.isTextureNode ? tap() : n.value?.isColor ? n.r : n.value?.isVector4 ? n.x : float(n));
      }
      return t;
    },
  };
}
export type JoinCode = ReturnType<typeof joinCode>;
