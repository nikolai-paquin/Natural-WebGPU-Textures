// @natural-textures/core/liquid: honey, mercury, molten metal, water, milk, oil, chocolate, ink and lava in a pool you can stir. Importing it registers those
// structures with createMaterial (drawn by the node harnesses, liquid/node.ts and fluid-node.ts), and brings the pool
// (createLiquid, liquid.ts) and its ripple and heat fields.
import { registerStructure } from '../registry';
import type { LiquidStructure } from '../pool';
import { liquidNode } from './node';
import { fluidNode } from './fluid-node';
import { validateFluid, type FluidStructure } from './fluid';
import { validateLiquid } from '../pool';

registerStructure(['honey', 'mercury', 'molten'], { node: (m, preset, { surface, carryLight }) => { liquidNode(m, preset.structure as LiquidStructure, surface, carryLight); }, validate: validateLiquid });
registerStructure('fluid', { node: (m, preset, { surface, carryLight }) => { fluidNode(m, preset.structure as FluidStructure, surface, carryLight); }, validate: validateFluid });

export { validateLiquid, LIQUIDS } from '../pool';
export { liquidParams, liquidMotion, planck } from './params';
export { createLiquid, POOL_DEPTH, type Liquid, type LiquidOptions } from './liquid';
export { HeightField, HeatField, type WaveOptions } from './waves';
export { fluidParams, validateFluid, FLUID_KINDS, type FluidStructure } from './fluid';
