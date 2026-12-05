// @natural-textures/core/timber: wood and plant surfaces beyond plain rings (charred wood, burl, knotty pine, a plywood
// edge, cork, bark, bamboo, woven cane). Importing it registers the timber structure, and its validator, with
// createMaterial: drawn with WebGPU by tsl/timber.ts (on tsl/solid.ts's wood) through the timber harness
// (timber/node.ts).
import { registerStructure } from '../registry';
import { timberNode } from './node';
import { validateTimber } from './params';

registerStructure('timber', { node: (m, preset, { surface }) => { timberNode(m, preset, surface.color, surface.roughness); }, validate: validateTimber });

export { timberParams, validateTimber, TIMBER_KINDS, type TimberParams, type TimberStructure, type TimberKind } from './params';
