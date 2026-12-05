// @natural-textures/core/metalwork: made metal (a plain rolled sheet, tread plate, corrugated sheet, perforated sheet,
// woven wire mesh, chainmail, diamond knurling, engraved scrollwork, mokume-gane, with spangle, brushing, tarnish, rust
// and fingerprints over them). Importing it registers the metalwork structure, and its validator, with createMaterial:
// drawn with WebGPU by tsl/metalwork.ts through the made metals' own harness (metalwork/node.ts).
import { registerStructure } from '../registry';
import { metalworkNode } from './node';
import { validateMetalwork } from './params';

registerStructure('metalwork', { node: (m, preset, { surface }) => { metalworkNode(m, preset, surface.color, surface.roughness); }, validate: validateMetalwork });

export { metalworkParams, validateMetalwork, METALWORK_KINDS, METALWORK_SCALES, type MetalworkParams, type MetalworkStructure, type MetalworkKind } from './params';
