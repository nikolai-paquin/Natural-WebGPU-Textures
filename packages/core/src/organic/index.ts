// @natural-textures/core/organic: leaves, petals, fruit skin and fish scales. Importing it registers those structures
// with createMaterial: leaves, petals and fruit drawn with WebGPU by tsl/organic.ts through the organic harness
// (organic/node.ts), scales by tsl/scales.ts through their own (organic/scales-node.ts), on the shared depth layer.
import { registerStructure } from '../registry';
import type { OrganicStructure } from '../organic';
import { organicNode } from './node';
import { scalesNode } from './scales-node';
import { validateOrganic } from '../organic';

registerStructure(['leaf', 'petal', 'fruit'], { node: (m, preset, { surface }) => { organicNode(m, preset.structure as OrganicStructure, surface.color); }, validate: validateOrganic });
registerStructure('scales', { node: (m, preset) => { scalesNode(m, preset); }, validate: validateOrganic });

export { validateOrganic, ORGANICS, FRUITS } from '../organic';

export { organicParams, scalesParams, validateScales, SCALE_SHAPES, type OrganicParams, type ScalesParams } from './params';
