// @natural-textures/core/masonry: laid and packed stone (bricks in bond, setts, flagstones, pebbles, gravel, glazed
// tiles, zellige, mosaic, roof slates). Importing it registers the masonry structure, and its validator, with
// createMaterial: drawn with WebGPU by tsl/masonry.ts through the masonry harness (masonry/node.ts).
import { registerStructure } from '../registry';
import { masonryNode } from './node';
import { validateMasonry } from './params';

registerStructure('masonry', { node: (m, preset, { surface }) => { masonryNode(m, preset, surface.color, surface.roughness); }, validate: validateMasonry });

export { masonryParams, validateMasonry, MASONRY_KINDS, MASONRY_SCALES, MASONRY_LENGTHS, BONDS, type MasonryParams, type MasonryStructure, type MasonryKind } from './params';
