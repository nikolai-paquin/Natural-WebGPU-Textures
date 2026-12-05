// @natural-textures/core/coating: paint, weather and made surfaces (oil paint impasto, lacquer, vitreous enamel, snow,
// drying mud, peeling paint, rust bloom, limewash, soft-touch plastic, rubber, carbon fibre, neoprene). Importing it
// registers the coating structure, and its validator, with createMaterial: drawn with WebGPU by tsl/coating.ts through
// the coating harness (coating/node.ts).
import { registerStructure } from '../registry';
import { coatingNode } from './node';
import { validateCoating } from './params';

registerStructure('coating', { node: (m, preset, { surface }) => { coatingNode(m, preset, surface.color, surface.roughness); }, validate: validateCoating });

export { coatingParams, validateCoating, COATING_KINDS, type CoatingStructure, type CoatingKind, type CoatingParams } from './params';
