// What a parity case is: a TSL function and a reference for it written out as plain GLSL, evaluated by
// scripts/parity.mjs over the same 256 × 256 grid (uv from -2 to 2 on both axes, so negative inputs are always
// covered) and compared sample by sample. See docs/AGENTS.md, "Checking a shader against a reference".
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface ParityCase {
  /** Unique; `node scripts/parity.mjs <name>` runs this case alone. */
  name: string;
  /** The reference's GLSL source (functions only), written in the case file. */
  glsl: string;
  /** A GLSL expression of `vec2 uv` (and the uniforms by name) giving the vec4 compared. */
  expr: string;
  /** The same in TSL: uv is a vec2 node, u holds one uniform() node per uniform. Returns a vec4 node. */
  node: (uv: any, u: Record<string, any>) => any;
  /** Numbers (float) or arrays of 2 to 4 numbers (vec2..vec4), given to both sides under these names. */
  uniforms?: Record<string, number | number[]>;
  /** Wider bounds than 99.9% within 2/255 and none over 8/255, in 1/255 units, with the reason. */
  tolerance?: { p999: number; max: number; reason: string };
}
