// The shared TSL building blocks (noise, depth and wear, the living harness's pieces, candle, film, iridescence, no-repeat, crack, ground, lithic, food, made, smudge) on their own, for any three.js WebGPU project (`three/tsl`), with no engine in between. The successor of
// version 1's `@natural-textures/core/glsl`.
//
// Where these came from: each file in this folder was ported function for function from version 1's GLSL, and its
// header still says so ("the same functions as X in ../glsl/x.ts, checked against them by the parity harness
// (test/parity/x.parity.ts)"). That GLSL (`src/glsl/`), the harnesses that patched it into three's shaders
// (`<family>/material.ts`) and those parity cases were removed once the owner had accepted the WebGPU pictures (W3-07);
// they are in the repository's history. The headers are kept as the record of what each function was ported from and
// checked against.
export * from './noise';
export * from './depth';
export * from './living';
export * from './candle';
export * from './film';
export * from './iridescence';
export * from './norepeat';
export * from './crack';
export * from './ground';
export * from './lithic';
export * from './food';
export * from './made';
export * from './smudge';
// (the liquids' crust and glow, lqMolten and lqPlanck: the pour's GPU surface, packages/fluid/src/gpu-surface.ts, reads them from here)
export * from './liquid';
