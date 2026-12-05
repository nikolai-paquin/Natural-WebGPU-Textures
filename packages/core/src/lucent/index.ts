// @natural-textures/core/lucent: glass, crystal, wax and ice. Importing it registers those structures with createMaterial
// (drawn by the node harness, lucent/node.ts); they ask the stage for its gallery of light panels to show through them.
import { registerStructure } from '../registry';
import { lucentNode } from './node';
import { validateGlassEx } from './params';
import { validateLucent } from '../lucent';

registerStructure(['glass', 'crystal', 'wax', 'ice'], { node: (m, preset, { surface, carryLight }) => { lucentNode(m, preset, surface, carryLight); }, validate: (s) => [...validateLucent(s), ...validateGlassEx(s)] });

export { validateLucent, LUCENTS } from '../lucent';
export { lucentParams, validateGlassEx, type LucentParams } from './params';
