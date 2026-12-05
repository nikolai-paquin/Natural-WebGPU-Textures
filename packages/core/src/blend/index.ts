// @natural-textures/core/blend: one material creeping over another by an amount: rust over steel, moss over stone,
// frost over glass, gold leaf flaking off wood, paint peeling off plaster. A preset's optional `blend` block
// (params.ts) names the layer, how far it has spread, where it starts and how thick it is. Registers nothing: a page
// showing a blended preset imports this entry and joins the layer to the material createMaterial made:
//
//   import { joinBlend } from '@natural-textures/core/blend';
//   const m = createMaterial(preset);
//   joinBlend(m, preset.blend);
//
// The <natural-texture> element does this by itself. The layer becomes part of the material's height (tsl/blend.ts),
// so it needs a material that draws the shared depth layer (stone, wood, metal, glass, ceramic, gem, timber, paper,
// leather, cloth, coatings, organics): on any other (a liquid, fur, a plain or picture material) joinBlend leaves the
// material as it was and returns false. Its thickness is carried in the depth layer's relief map, which holds up to
// about the base's own relief depth again in its large channel (the rest goes to the fine one): over a nearly flat
// base a thick layer is drawn thinner than asked.
import * as THREE from 'three';
import { Vector4, Color } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { blendFns } from '../tsl/blend';
import { joinsOf, type DepthJoin } from './join';

/* eslint-disable @typescript-eslint/no-explicit-any */
import { blendParams, hasBlend, BLEND_LAYERS, BLEND_MODES, type BlendBlock } from './params';

export { blendParams, validateBlend, hasBlend, BLEND_LAYERS, BLEND_MODES, BLEND_DEFAULTS, type BlendBlock, type BlendParams, type BlendLayer, type BlendMode } from './params';
export { blendFns, blV, blF, BlField, type BlendFns, type BlUniforms } from '../tsl/blend';
export { joinsOf, type DepthJoin } from './join';

/** How thick a layer of thickness 1 stands, in object units (a specimen is about 2 across): a drift of snow. */
export const BLEND_THICK = 0.04;

// (the layers entry's way in, layers/index.ts: useLayers() sets it, and joinBlend on a node material then grows the
// blend as a layer baked on its own; null from it, or none set, joins it as below)
type Layered = (m: THREE.Material, block: BlendBlock) => boolean | null;
let layered: Layered | null = null;
/** Sets (or, null, clears) what joins a blend as a layer of its own on node materials: useLayers() in `@natural-textures/core/layers`. */
export function setBlendLayers(fn: Layered | null) { layered = fn; }

/** Joins a blend to a material made by createMaterial, if it draws the depth layer (returns false and leaves it as it
 * was if not, or if the block names no layer). Call it before the material is first drawn. The layer's functions
 * (tsl/blend.ts) are joined to the depth layer through its list of joins (blend/join.ts): its height in place of the
 * family's wherever the layer evaluates it (the march, the marched point, the bake), its look after the layer's own
 * wear. Not done: a see-through material's transmission held back where the layer lies, which needs the layer's cover
 * at the marched point outside the colour. */
export function joinBlend(m: THREE.Material, block: BlendBlock | undefined | null): boolean {
  const depth = m.userData?.depth as { uniforms?: Record<string, any> } | undefined;
  if (!hasBlend(block) || !depth?.uniforms?.uDepth) return false;
  const lay = layered?.(m, block);
  if (lay != null) return lay;
  const joins = joinsOf(m, 'blend');
  if (!joins) return false;
  const p = blendParams(block), kind = BLEND_LAYERS.indexOf(p.layer), mode = BLEND_MODES.indexOf(p.mode);
  const uBlA = uniform(new Vector4(p.amount, p.thickness * BLEND_THICK, p.scale, p.breakup)).setName('uBlA');
  const uBlC = uniform(new Color(p.color)).setName('uBlC');
  // (one set of functions per material: two in one shader would write each function twice)
  const f = blendFns(kind, mode, { uBlA, uBlC }, depth.uniforms.uDepth);
  const join: DepthJoin = {
    key: `blend${kind}${mode}`, uniforms: { uBlA, uBlC },
    height: (q, px, s) => f.blH(q, px, s).get('s'),
    // (the field worked out again at the marched point, from the family's own height there)
    look: (d, color, rough, metal) => f.look(f.blH(d.get('p'), d.get('px'), d.get('s')).toVar(), color, rough, metal),
  };
  joins.push(join);
  // (the inspector and the pool update them with the layer's own)
  Object.assign(depth.uniforms, { uBlA, uBlC });
  m.userData.blend = { uBlA, uBlC };
  m.needsUpdate = true;
  return true;
}
