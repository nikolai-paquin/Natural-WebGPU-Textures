// @natural-textures/core/gem: gems and shell (mother of pearl, abalone, pearl, opal, labradorite, tiger's eye,
// malachite, agate). Importing it registers the gem structure, and its validator, with createMaterial: drawn with
// WebGPU by tsl/gem.ts through the gem harness (gem/node.ts).
import { registerStructure } from '../registry';
import { gemNode } from './node';
import { validateGem } from './params';

registerStructure('gem', { node: (m, preset, { surface }) => { gemNode(m, preset, surface.color, surface.roughness); }, validate: validateGem });

export { gemParams, validateGem, GEM_KINDS, type GemParams, type GemStructure } from './params';
