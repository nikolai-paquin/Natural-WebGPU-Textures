// The harness checking itself: each side outputs the grid coordinate it was handed. If either API's picture came
// back flipped, offset by half a sample or scaled, these differ by up to the whole grid (4.0) and fail, so a fault in
// the harness shows here rather than hiding inside a noise case. The second case also checks that a uniform reaches
// both sides with the same value (a number and an array).
import { vec4 } from 'three/tsl';
import type { ParityCase } from './case';

export default [
  { name: 'self-uv', glsl: '', expr: 'vec4(uv, uv.x * uv.y, 1.0)', node: (uv) => vec4(uv, uv.x.mul(uv.y), 1.0) },
  {
    name: 'self-uniforms', glsl: '', uniforms: { k: 0.375, o: [1.5, -2.25, 0.125] },
    expr: 'vec4(uv * k + o.xy, o.z, 1.0)', node: (uv, u) => vec4(uv.mul(u.k).add(u.o.xy), u.o.z, 1.0),
  },
] satisfies ParityCase[];
