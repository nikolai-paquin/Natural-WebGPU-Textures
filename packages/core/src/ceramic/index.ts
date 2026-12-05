// @natural-textures/core/ceramic: fired clay and glaze (terracotta, brick, porcelain, celadon, crackle, raku).
// Importing it registers those structures, and their validator, with createMaterial: drawn with WebGPU by
// tsl/ceramic.ts through the ceramics' own harness (ceramic/node.ts).
import { registerStructure } from '../registry';
import { ceramicNode } from './node';
import { validateCeramic } from './params';

registerStructure(['clay', 'glaze'], { node: (m, preset, { surface }) => { ceramicNode(m, preset, surface.color, surface.roughness); }, validate: validateCeramic });

export { ceramicParams, validateCeramic, CERAMICS, type CeramicParams, type CeramicStructure, type ClayStructure, type GlazeStructure } from './params';
