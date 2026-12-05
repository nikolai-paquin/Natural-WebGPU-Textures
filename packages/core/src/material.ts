// A preset made into a three.js material for the WebGPU renderer: the surface layer as plain physically based shading
// (three's MeshPhysicalNodeMaterial, so its lights, room reflections and sheen apply), and then the preset's structure,
// if it has one, as nodes set by the family that registered that structure type (registry.ts, `node`). The families'
// code is in their own entries (`@natural-textures/core/fabric`, `/solid`, `/lucent`, `/organic`, `/liquid`, `/fur`),
// so this file stays small.
// A handler registered without a `node` (registry.ts) draws nothing of its own: the preset is then its plain surface,
// marked `userData.unported` (the structure type).
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { validatePreset, type MaterialPreset } from './preset';
import { structureHandler, type StructureContext } from './registry';
import { finishValue, finishApplies, joinFinish, type Finish } from './finish';

export interface MaterialOptions {
  /** The surface's finish, in place of the preset's own `finish`: 'as-made' (the preset as it is), 'matte', 'satin',
   * 'gloss', or 0 (matte) to 1 (gloss); left out or 'as-made', the preset's own. Does nothing to glass, liquids, gems
   * and fur (finish.ts). */
  finish?: Finish;
}

/** The material for a preset. Throws if the preset is invalid, or if its structure's family has not been imported
 * (the message names the import, such as `import '@natural-textures/core/fabric'`). A structure whose handler has no
 * `node` gives the plain surface, with `userData.unported` set to its type. */
export function createMaterial(preset: MaterialPreset, options: MaterialOptions = {}): MeshPhysicalNodeMaterial {
  const errors = validatePreset(preset);
  if (errors.length) throw new Error(`Preset "${(preset as { id?: string })?.id ?? '?'}": ${errors.join('; ')}`);
  // (looked up first, so a missing family fails before anything is made)
  const handler = preset.structure ? structureHandler(preset.structure.type) : null;
  const s = preset.surface;
  const m = new MeshPhysicalNodeMaterial({ color: s.color, roughness: s.roughness, metalness: s.metalness ?? 0 });
  if (s.sheen) { m.sheen = s.sheen; m.sheenRoughness = s.sheenRoughness ?? 0.5; if (s.sheenColor) m.sheenColor.set(s.sheenColor); }
  if (s.clearcoat) { m.clearcoat = s.clearcoat; m.clearcoatRoughness = s.clearcoatRoughness ?? 0.1; }
  if (s.transmission) {
    m.transmission = s.transmission;
    m.thickness = s.thickness ?? 1;
    if (s.attenuationColor) m.attenuationColor.set(s.attenuationColor);
    if (s.attenuationDistance) m.attenuationDistance = s.attenuationDistance;
  }
  if (s.ior) m.ior = s.ior;
  if (s.dispersion) m.dispersion = s.dispersion;
  if (s.iridescence) m.iridescence = s.iridescence;
  if (s.anisotropy) m.anisotropy = s.anisotropy;
  if (s.emissive) { m.emissive.set(s.emissive); m.emissiveIntensity = s.emissiveIntensity ?? 1; }
  if (handler?.node) {
    const context: StructureContext = { surface: s, carryLight: (see, tint) => { m.userData.lucent = { see, tint }; } };
    handler.node(m, preset, context);
  } else if (preset.structure) m.userData.unported = preset.structure.type;
  // (the finish, last, after the family's nodes: nothing is joined for 'as made')
  const f = finishValue(options.finish === undefined || options.finish === 'as-made' ? preset.finish : options.finish);
  if (f !== null && finishApplies(preset)) joinFinish(m, f);
  m.name = preset.id;
  return m;
}
