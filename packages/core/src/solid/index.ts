// @natural-textures/core/solid: stone, wood and metal. Importing it registers those structures with createMaterial:
// drawn with WebGPU by tsl/solid.ts (stone's newer parts tsl/earth.ts, metal's tsl/forge.ts and tsl/smudge.ts) through
// the solid harness (solid/node.ts).
import { registerStructure } from '../registry';
import { solidNode } from './node';
import { validateStoneEx } from './params';
import { validateSolid } from '../solid';

registerStructure(['stone', 'wood', 'metal'], {
  node: (m, preset, { surface }) => { solidNode(m, preset, surface.color, surface.roughness); },
  validate: (s) => [...validateSolid(s), ...validateStoneEx(s)],
});

export { validateSolid, SOLIDS, FINISHES, BRUSHES } from '../solid';
export { solidParams, validateStoneEx, type SolidParams } from './params';
