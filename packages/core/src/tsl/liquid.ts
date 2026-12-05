// Liquids in a pool (honey, mercury, molten metal) in TSL: LIQUID in ../glsl/liquid.ts, function for function, the
// parts of their look worked out from position alone (test/parity/liquid.parity.ts checks them against V1).
//
// lqPlanck(T) → rgb, the light of a black body at T kelvin, by Planck's law sampled at 610, 550 and 465 nm (Planck,
// "On the Law of Distribution of Energy in the Normal Spectrum", 1901), scaled so red at 1500 K is 1: deep red under
// 1000 K, orange at 1500, yellow towards 2000. As planck() in liquid/params.ts.
//
// lqMolten(p, t, P, heat) → (crust 0..1, temperature in kelvin). P = (plates per unit, crust cover, melt temperature,
// -). The crust is a mosaic of plates (Worley cells, "A Cellular Texture Basis Function", SIGGRAPH 1996, drifting
// slowly through a third dimension in time) laid only where a slow noise says the melt is still; between plates the
// cracks show the melt. Stirring heat (0..1) melts the crust away and raises the temperature by up to 350 K. One cell3
// and two vnoise3.
//
// lqBubbles(p, d, len, s, t) → 0..1, tiny bubbles met along the ray from p along d over len: four lcBubble cells, s per
// unit, rising slowly with time t. Four hash31.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, Loop, float, vec2, vec3, pow, exp, max, mix, smoothstep } from 'three/tsl';
import { cell3, vnoise3 } from './noise';
import { lcBubble } from './lucent';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' }), V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' }), V4 = (name: string) => ({ name, type: 'vec4' });

export const lqPlanck = Fn(([T]: N[]) => {
  const l = vec3(0.61, 0.55, 0.465);
  return pow(vec3(0.61).div(l), vec3(5.0)).mul(6.744e6).div(exp(float(14388.0).div(l.mul(max(T, 500.0)))).sub(1.0));
}).setLayout({ name: 'lqPlanck', type: 'vec3', inputs: [F('T')] }) as N;

export const lqMolten = Fn(([p, t, P, heat]: N[]) => {
  const c = cell3(vec3(p.mul(P.x), t.mul(0.04))).get('f').toVar();
  const still = vnoise3(vec3(p.mul(P.x).mul(0.3), t.mul(0.02).add(3.0)));
  const e = c.y.sub(c.x).toVar();
  const cover = smoothstep(0.42, 0.62, still.add(P.y).sub(0.5)).mul(float(1.0).sub(smoothstep(0.08, 0.45, heat))).toVar();
  const melt = P.z.mul(vnoise3(vec3(p.mul(3.0), t.mul(0.3))).mul(0.12).add(0.93)).add(heat.mul(350.0));
  // (a plate is dark from just off the crack, but cools only gradually towards its middle, so its edges glow dull red)
  return vec2(smoothstep(0.015, 0.05, e).mul(cover), mix(melt, c.z.mul(160.0).add(760.0), smoothstep(0.0, 0.3, e).mul(cover)));
}).setLayout({ name: 'lqMolten', type: 'vec2', inputs: [V2('p'), F('t'), V4('P'), F('heat')] }) as N;

export const lqBubbles = Fn(([p, d, len, s, t]: N[]) => {
  const b = float(0.0).toVar();
  Loop(4, ({ i }: N) => {
    b.addAssign(lcBubble(p.add(d.mul(len.mul(float(i).add(0.5)).mul(0.25))).sub(vec3(0.0, t.mul(0.01), 0.0)).mul(s), 1.0));
  });
  return b.mul(0.25);
}).setLayout({ name: 'lqBubbles', type: 'float', inputs: [V3('p'), V3('d'), F('len'), F('s'), F('t')] }) as N;
