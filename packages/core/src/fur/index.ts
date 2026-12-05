// @natural-textures/core/fur: fur you can brush. Importing it registers the "fur" structure with createMaterial (the skin
// under the coat is plain physical shading, so its node does nothing; the hairs are createFur's shells over it), and
// brings the comb field. createFur is fur-node.ts, its shading tsl/fur.ts.
import { registerStructure } from '../registry';
import { validateFur } from '../fur';

registerStructure('fur', { node: () => {}, validate: validateFur });

export { validateFur } from '../fur';

export { furParams, type Fur, type FurOptions } from './fur';
export { createFur } from './fur-node';
export { CombField, type CombOptions } from './comb';
