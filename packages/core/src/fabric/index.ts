// @natural-textures/core/fabric: woven and knitted cloth. Importing it registers the "weave" structure with createMaterial:
// drawn with WebGPU by tsl/weave.ts, tsl/knit.ts and tsl/cloth.ts through the cloth's own harness (fabric/node.ts), its
// relief by the shared depth layer. It also brings the cloth you can take hold of (createCloth) and its physics (the
// Verlet solver, the gathered curtain, self-collision) and the fibre halo (createFuzz).
import { registerStructure } from '../registry';
import { weaveNode } from './node';
import { validateWeave } from '../weave';

registerStructure('weave', { node: (m, preset, { surface }) => { weaveNode(m, preset, surface.color); }, validate: validateWeave });

export { validateWeave, PATTERNS } from '../weave';

export { weavePattern, warpUp } from './pattern';
export { weaveNode, type WeaveNodeExtra, type ClothNode } from './node';
export { createCloth, drapeOf, type Cloth, type ClothOptions } from './cloth';
export { createFuzz, type Fuzz } from './fuzz-node';
export { Verlet, chain, clothGrid, type StepOptions } from './verlet';
export { gatheredCloth, type GatherOptions } from './drape';
