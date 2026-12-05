// @natural-textures/fluid: liquid that pours. A small particle liquid (position based fluids), the skin that draws it as
// one continuous surface, and the studio's pour specimen (a jug pouring into the pool's dish).
export { Fluid, type FluidOptions } from './solver';
export { Surface } from './surface';
export { createPour, type Pour, type PourOptions, type PourEngine, type PourEngineMaker } from './pour';
// (the GPU liquid, opt-in: its own entry, `@natural-textures/fluid/gpu`, also loadable from here only when asked for)
export const loadGpuFluid = () => import('./gpu-pour');
