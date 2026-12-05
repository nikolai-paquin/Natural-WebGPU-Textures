// The horizon shading (src/tsl/horizon.ts, W4-02) against a GLSL transcription of the same arithmetic written here
// (written for this check): hzShadow and hzOcclusion over horizons and light directions spread across the grid. The
// plain-number version and its CPU reference are tested in test/horizon.test.ts.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { vec3, vec4, fract, normalize, cos, sin } from 'three/tsl';
import { hzShadowFn, hzOcclusionFn, HZ_DIRS, HZ_SOFT } from '../../src/tsl/horizon';
import type { ParityCase } from './case';

const GLSL = `
float hzW(float x, float k) { return max(1.0 - abs(fract((x - k) / ${HZ_DIRS.toFixed(1)} + 0.5) - 0.5) * ${HZ_DIRS.toFixed(1)}, 0.0); }
float hzShadowRef(vec4 A, vec4 B, vec3 L) {
  float x = atan(L.y, L.x) / 0.7853981633974483;
  float h = dot(A, vec4(hzW(x, 0.0), hzW(x, 1.0), hzW(x, 2.0), hzW(x, 3.0))) + dot(B, vec4(hzW(x, 4.0), hzW(x, 5.0), hzW(x, 6.0), hzW(x, 7.0)));
  return L.z > 0.02 ? smoothstep(-${HZ_SOFT}, 0.0, L.z - h) : 1.0;
}
float hzOccRef(vec4 A, vec4 B) { return (dot(A, A) + dot(B, B)) / ${HZ_DIRS.toFixed(1)}; }
vec4 hzA(vec2 uv) { return fract(vec4(uv.x * 1.3, uv.y * 0.7, uv.x + uv.y, uv.x * uv.y) + 7.0) * 0.6; }
vec4 hzB(vec2 uv) { return fract(vec4(uv.y * 1.1, uv.x * 0.9, uv.x - uv.y, uv.y * uv.y) + 7.0) * 0.6; }
vec3 hzL(vec2 uv) { return normalize(vec3(cos(uv.x * 2.7), sin(uv.x * 2.7), uv.y * 0.3 + 0.35)); }
`;
const A = (uv: any) => fract(vec4(uv.x.mul(1.3), uv.y.mul(0.7), uv.x.add(uv.y), uv.x.mul(uv.y)).add(7.0)).mul(0.6);
const B = (uv: any) => fract(vec4(uv.y.mul(1.1), uv.x.mul(0.9), uv.x.sub(uv.y), uv.y.mul(uv.y)).add(7.0)).mul(0.6);
const L = (uv: any) => normalize(vec3(cos(uv.x.mul(2.7)), sin(uv.x.mul(2.7)), uv.y.mul(0.3).add(0.35)));

export default [
  {
    name: 'hzShade', glsl: GLSL,
    expr: 'vec4(hzShadowRef(hzA(uv), hzB(uv), hzL(uv)), hzOccRef(hzA(uv), hzB(uv)), 0.0, 1.0)',
    node: (uv) => vec4(hzShadowFn(A(uv), B(uv), L(uv)), hzOcclusionFn(A(uv), B(uv)), 0.0, 1.0),
  },
] satisfies ParityCase[];
