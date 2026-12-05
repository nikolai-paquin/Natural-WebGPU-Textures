// @natural-textures/core/nature: natural organics (feathers, moss, beetle shell, lichen, coral, seashell, butterfly
// wing, horn, bone, eggshell, citrus flesh, a peacock's train). Importing it registers the nature structure, and its
// validator, with createMaterial: drawn with WebGPU by tsl/nature.ts through its own harness (nature/node.ts).
import { registerStructure } from '../registry';
import { natureNode } from './node';
import { validateNature } from './params';

registerStructure('nature', { node: (m, preset, { surface }) => { natureNode(m, preset, surface.color, surface.roughness); }, validate: validateNature });

export { natureParams, validateNature, NATURE_KINDS, type NatureParams, type NatureStructure, type NatureKind } from './params';
