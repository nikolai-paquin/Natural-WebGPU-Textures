// @natural-textures/core/layers: a blend's growth layer (moss over stone, rust over steel, gold leaf flaking off wood)
// baked as a layer of its own beside the base's relief, and blended over it per pixel, so that changing how far it has
// spread, how soft its edge is, how thick it stands, its lift or its breakup is a uniform write: no new shader, no map
// drawn again. Off unless a page asks for it; nothing of it is in the default path.
//
//   import { useLayers } from '@natural-textures/core/layers';
//   useLayers();                         // before joinBlend; then, any time:
//   setLayer(material, { amount: 0.3 }); // or write material.userData.layers.uBlA.value.x
//
// What it changes (WebGPU node materials that draw the depth layer; on the high tier, where the relief is baked):
//  - without it, a blend's height is part of the base's relief map (depth/node-bake.ts), so the map is drawn again
//    whenever the amount, thickness, scale or breakup changes (each a uniform the map is keyed by);
//  - with it, the base's map holds the base alone (shared with the same material without a blend), the layer's
//    amount-independent field (layers/node.ts) is drawn into a map of its own, from the base's, and the two are joined
//    into a third by the table's uniforms (layers/bake.ts): the base's texel with the layer's thickness stacked on
//    it. The material reads the joined map where it read the base's, so the march, the self-shadow, the cavity's ring
//    and the displacement take one tap a step, as without layers. A uniform changed draws the joined map again (two
//    taps a texel: one pass, or one a slice), never the base's, never the layer's, and compiles nothing. The marched
//    point evaluates the layer in full as the blend does; the look is the blend's own (tsl/blend.ts, blendLook), by
//    the same weight. The thickness is shared between the large and the fine relief and capped as the blend's map
//    holds it (layers/node.ts, lyStack), so the two draw alike.
//  - a mark (mark/apply.ts) is a layer already: its relief and its mask are its distance field, a texture of its own,
//    and its depth, place and size uniforms. With layers on it is kept out of the base's map's key as well, and
//    setMarkLayer writes those uniforms on the material that is there, so changing them draws nothing again.
// A page that builds a new material for every edit (as the studio does) frees the old one's maps and draws them
// again, with layers or without: editLayers takes a preset's edit that touches only a layer's uniforms and writes
// them instead (the studio does this under ?layers=1).
// The parameter table: per layer two named vec4 uniforms, uBlA (amount, thickness in object units, mask scale,
// breakup) and uLyE (edge softness, 1 as made; lift in object units; 1 once the joined map is drawn; unused). Named
// uniforms, not a WGSL array, because the layer's functions are written once per device by name and read them by name.
// Not a layer yet: the wear (its relief is in the base's map, channels b and a, worked out over the base alone).
import { Vector4, Color, type Material, type Mesh } from 'three/webgpu';
import { uniform, vec2, vec4 } from 'three/tsl';
import { depthRelief } from '../depth';
import { blendFns } from '../tsl/blend';
import { joinsOf, type DepthJoin } from '../blend/join';
import { blendParams, hasBlend, BLEND_LAYERS, BLEND_MODES, type BlendBlock } from '../blend/params';
import { setBlendLayers, BLEND_THICK } from '../blend/index';
import { setMarkLayers, MARK_DEPTH } from '../mark/apply';
import { markParams, hasMark, type MarkBlock, type MarkParams } from '../mark/params';
import type { NodeBake } from '../depth/node-bake';
import { layerFns } from './node';
import { layerProgram, layerMap, holdLayer, releaseLayer, joinProgram, joinMap, freeJoin, type LayerMap, type LayerProgram, type JoinMap, type JoinProgram } from './bake';
import { layerKey, joinKey, layerOnly, markScale, type LayerSettings } from './params';

export { layerLevel, layerWeight, layerField, layerTexel, encodeDriver, decodeDriver, layerKey, joinKey, layerOnly, markScale, LAYER_FIELDS, type LayerSettings } from './params';
export { layerStats, layerMaps, joinMaps, layerMean, type LayerMap, type JoinMap } from './bake';
export { layerFns, LyCover, type LyUniforms, type LayerFns } from './node';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Turns layered blends on (or off) for blends joined from now on (joinBlend, the element, the studio's ?layers=1). */
export function useLayers(on = true) { setBlendLayers(on ? joinLayer : null); setMarkLayers(on); }

/** Joins a blend to a node material as a layer of its own (what joinBlend does once useLayers() is on). False when
 * the material draws no depth layer or has no list of joins; null (join it the usual way) for a non-node material. */
export function joinLayer(m: Material, block: BlendBlock): boolean | null {
  if (!(m as { isNodeMaterial?: boolean }).isNodeMaterial) return null;
  const depth = m.userData?.depth as { uniforms?: Record<string, N>; space?: 'object' | 'uv'; displace?: boolean; prepare(mesh: Mesh, r?: unknown): unknown; bake?: NodeBake } | undefined;
  if (!depth?.uniforms?.uDepth) return false;
  const joins = joinsOf(m, 'blend');
  if (!joins) return false;
  const p = blendParams(block), kind = BLEND_LAYERS.indexOf(p.layer), mode = BLEND_MODES.indexOf(p.mode), object = depth.space !== 'uv';
  const du = depth.uniforms;
  const uBlA = uniform(new Vector4(p.amount, p.thickness * BLEND_THICK, p.scale, p.breakup)).setName('uBlA');
  const uBlC = uniform(new Color(p.color)).setName('uBlC');
  const uLyE = uniform(new Vector4(1, 0, 0, 0)).setName('uLyE');
  const f = layerFns(kind, mode, { uBlA, uLyE, uDepth: du.uDepth });
  const look = blendFns(kind, mode, { uBlA, uBlC }, du.uDepth);
  const join: DepthJoin = {
    key: `layer${kind}${mode}`, uniforms: { uBlA, uBlC, uLyE }, baked: false,
    height: (q, px, s) => f.lyH(q, px, s).get('s'),
    // (nothing beside the structure's relief: in full evaluations its height is in the structure's already, and in
    // the march it is in the joined map the layer reads in the base's place. Kept as a member all the same, so the
    // layer knows this join adds relief the base's own map does not hold: baked horizons, the relief16 extra, are
    // drawn from the base's map, and are left unread here, as they are for a mark)
    relief: () => vec2(0.0, 1.0),
    look: (d, color, rough, metal) => look.look(f.lyH(d.get('p'), d.get('px'), d.get('s')).toVar(), color, rough, metal),
  };
  joins.push(join);
  // (as the blend: the inspector and the pool update them with the layer's own)
  Object.assign(du, { uBlA, uBlC });
  m.userData.blend = { uBlA, uBlC };

  // The layer's map for each mesh, drawn (or found) after the base's, and the joined map, drawn again when a value
  // its texel reads has changed: each frame the stage prepares the mesh, before it is drawn.
  let prog: LayerProgram | null = null, jprog: JoinProgram | null = null;
  const held = new Map<unknown, LayerMap>(), joined = new Map<unknown, JoinMap>();
  const prepare = depth.prepare;
  depth.prepare = (mesh, r) => {
    const out = prepare(mesh, r);
    const g = mesh?.geometry, b = depth.bake, ready = (du.uDepthV.value as Vector4).w > 0.5;
    const e = uLyE.value as Vector4, a = uBlA.value as Vector4, d = du.uDepth.value as Vector4;
    if (r && g && b && ready) {
      // (each program's named uniforms read once in its own shader: see touch in tsl/depth.ts)
      prog ??= layerProgram(object, (q, px, s) => vec4(f.lyField(q, px, s).xyz, f.lyFine(q, px)), uBlA.x.add(du.uDepth.x).mul(0.0));
      const map = layerMap(r as N, prog, b, layerKey(b.texture.uuid, (b as { made?: number }).made ?? 0, kind, mode, a.z));
      const was = held.get(g);
      if (map !== was) { holdLayer(map); if (was) releaseLayer(was); held.set(g, map); }
      jprog ??= joinProgram(object, f.lyJoin, uBlA.x.add(uLyE.x).add(du.uDepth.x).mul(0.0));
      const j = joinMap(r as N, jprog, b, map, joinKey(map.key, map.made, [a.x, a.y, a.w, e.x, e.y, d.x, d.y]), joined.get(g), depthRelief()?.type);
      joined.set(g, j);
      // (in the base's place, set after the layer's own prepare put the base's there)
      (object ? du.uDpBake3 : du.uDpBake2).value = j.texture;
      e.z = 1;
    } else e.z = 0;
    return out;
  };
  m.addEventListener('dispose', () => {
    for (const x of held.values()) releaseLayer(x);
    for (const x of joined.values()) freeJoin(x);
    held.clear(); joined.clear();
    (prog?.quad.material as Material | undefined)?.dispose();
    (jprog?.quad.material as Material | undefined)?.dispose();
  });
  m.userData.layers = { uBlA, uBlC, uLyE, maps: held, joined };
  m.needsUpdate = true;
  return true;
}

/** Sets a layered blend's run-time settings (any of them): uniform writes only, but for `scale`, which draws the
 * layer's own map again on the next frame (never the base's). False if the material has no layered blend. */
export function setLayer(m: Material, s: LayerSettings): boolean {
  const l = m.userData?.layers as { uBlA: { value: Vector4 }; uLyE: { value: Vector4 } } | undefined;
  if (!l) return false;
  const a = l.uBlA.value, e = l.uLyE.value;
  if (s.amount !== undefined) a.x = Math.min(1, Math.max(0, s.amount));
  if (s.thickness !== undefined) a.y = Math.max(0, s.thickness);
  if (s.scale !== undefined) a.z = Math.min(20, Math.max(0.5, s.scale));
  if (s.breakup !== undefined) a.w = Math.min(1, Math.max(0, s.breakup));
  if (s.softness !== undefined) e.x = Math.max(0.05, s.softness);
  if (s.offset !== undefined) e.y = s.offset;
  return true;
}

/** Sets a layered mark's depth, place and size on the material that is there (any of them; `bevel` keeps its share
 * of the letters' height): uniform writes only, the same numbers joinMark makes for a new material. False if the
 * material has no mark joined as a layer (joined before useLayers(), or not drawn yet). */
export function setMarkLayer(m: Material, s: { depth?: number; x?: number; y?: number; size?: number }): boolean {
  const k = m.userData?.markLayer as { p: MarkParams; field: { width: number; height: number; cw: number; ch: number } } | undefined;
  const u = m.userData?.mark as Record<'uMkA' | 'uMkO' | 'uMkB', { value: Vector4 }> | undefined;
  if (!k || !u) return false;
  // (the block's own limits, mark/params.ts; the place is read from p by the mark's prepare, for each mesh's middle)
  const p = Object.assign(k.p, markParams({ ...k.p, ...s }));
  const n = markScale(k.field, p.size, p.bevel, p.depth, MARK_DEPTH), a = u.uMkA.value, o = u.uMkO.value, b = u.uMkB.value;
  o.x += p.x - a.x; o.y += p.y - a.y;
  a.set(p.x, p.y, n.inv[0], n.inv[1]);
  b.x = n.depth; b.y = n.bevel; b.w = n.unit;
  return true;
}

/** A preset's edit taken as uniform writes, where it can be: `paths` the fields that changed (dotted), `preset` the
 * preset after. True when every one is a layer's uniform (layers/params.ts, LAYER_FIELDS) and the material holds the
 * layers they belong to: the values are then written and nothing needs building; the caller draws a frame. False,
 * and nothing written, when the edit needs a new material (another field, a blend or a mark added or taken away, a
 * material made without layers). */
export function editLayers(m: Material, paths: readonly string[], preset: { blend?: BlendBlock; mark?: MarkBlock }): boolean {
  if (!layerOnly(paths)) return false;
  const blend = paths.some((p) => p.startsWith('blend.')), mark = paths.some((p) => p.startsWith('mark.'));
  if (blend && !(m.userData?.layers && preset.blend && hasBlend(preset.blend))) return false;
  if (mark && !(m.userData?.markLayer && hasMark(preset.mark))) return false;
  if (blend) {
    const p = blendParams(preset.blend!);
    setLayer(m, { amount: p.amount, thickness: p.thickness * BLEND_THICK, breakup: p.breakup, scale: p.scale });
    (m.userData.layers.uBlC.value as Color).set(p.color);
  }
  if (mark) { const p = markParams(preset.mark); setMarkLayer(m, { depth: p.depth, x: p.x, y: p.y, size: p.size }); }
  return true;
}
