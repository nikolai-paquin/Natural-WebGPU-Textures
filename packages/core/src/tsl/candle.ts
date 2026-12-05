// The candle in TSL: CANDLE in ../glsl/noise.ts, line for line, checked against it by the parity harness
// (packages/core/test/parity/surface.parity.ts). A small warm light held near a surface, as at the cursor: its strength
// at a point, falling off with distance. Written for this project; no third-party shader code.
import { Fn, float, vec3, length, normalize, mix, max, min, dot, pow, smoothstep } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** candle(vec3 toLight, float reach) → 0..1, one over one plus the squared distance in units of reach. */
export const candle = Fn(([toLight, reach]: N[]) => {
  const d = length(toLight.xy).div(reach);
  return float(1.0).div(float(1.0).add(d.mul(d)));
}).setLayout({ name: 'candle', type: 'float', inputs: [{ name: 'toLight', type: 'vec3' }, { name: 'reach', type: 'float' }] }) as N;

// Picture mode's light (surface.ts), kept beside its candle: V1's fragment shader from its normal lookup on, as one
// function of the picture's colour and its normal map's texel, so it can be checked against V1 without textures.
// A soft key light from above left, the candle at the pointer, and a gloss on the saturated colours (gilt, wax, glaze):
// Lambert diffuse and a Blinn-Phong highlight (Blinn, "Models of Light Reflection for Computer Synthesized Pictures",
// SIGGRAPH 1977).
/** pictureLight(vec4 colour, vec3 normal texel 0..1, vec2 uv, vec3 light (u, v, strength), gloss, relief, reach) → vec3. */
export const pictureLight = Fn(([c, nt, vUv, uLight, uGloss, uRelief, uReach]: N[]) => {
  const n = nt.mul(2.0).sub(1.0);
  // (the baked map's green runs down the picture; uv runs up)
  const N = normalize(mix(vec3(0.0, 0.0, 1.0), vec3(n.x, n.y.negate(), n.z), uRelief)).toVar();
  const K = normalize(vec3(-0.45, 0.8, 0.55));
  const toL = vec3(uLight.xy.sub(vUv), 0.25).toVar();
  const fall = uLight.z.mul(candle(toL, uReach)).toVar();
  const L = normalize(toL);
  const key = max(dot(N, K), 0.0), lit = max(dot(N, L), 0.0).mul(fall).mul(0.75);
  const V = vec3(0.0, 0.0, 1.0);
  const spec = pow(max(dot(N, normalize(L.add(V))), 0.0), 26.0).mul(fall).add(pow(max(dot(N, normalize(K.add(V))), 0.0), 26.0).mul(0.3));
  const sat = max(c.r, max(c.g, c.b)).sub(min(c.r, min(c.g, c.b)));
  const gloss = float(0.15).add(smoothstep(0.2, 0.55, sat).mul(0.45)).mul(uGloss);
  return c.rgb.mul(key.mul(0.75).add(0.5)).add(c.rgb.mul(vec3(1.0, 0.8, 0.55)).mul(lit).mul(0.95)).add(vec3(1.0, 0.87, 0.68).mul(spec).mul(gloss));
}).setLayout({
  name: 'pictureLight', type: 'vec3',
  inputs: [{ name: 'c', type: 'vec4' }, { name: 'nt', type: 'vec3' }, { name: 'vUv', type: 'vec2' }, { name: 'uLight', type: 'vec3' }, { name: 'uGloss', type: 'float' }, { name: 'uRelief', type: 'float' }, { name: 'uReach', type: 'float' }],
}) as N;
