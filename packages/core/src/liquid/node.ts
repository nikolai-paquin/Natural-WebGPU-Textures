// The liquid harness for node materials (WebGPU): what V1's liquid/material.ts (addLiquid) did, for honey, mercury
// and molten metal in their pool (tsl/liquid.ts; the pool itself is liquid.ts). As V1, all three but mercury ask
// the stage for its gallery of light panels (carryLight), which the stage sets as the material's envMap, and three's
// own transmission is left off (under WebGPU it would sample the dark room drawn behind the pool).
// Honey: the light seen in it is followed down the refracted ray to the dish's paraboloid floor, off its glaze (the
// panels, refracted, and the dish lit as the honey's own body is) and back up, absorbed both ways by Beer-Lambert's law,
// T = exp(ln(attenuationColor) L / attenuationDistance) (Beer 1852): pale gold at the thin rim, dark amber in the
// middle; environment-mapped refraction as in Fernando & Kilgard, "The Cg Tutorial" (2003), ch. 7. Tiny bubbles on the
// way down catch the light. Poured (packages/fluid's pour.ts sets userData.liquid.poured), the path's length is the
// skin's own thickness, its vertex attribute fThick, instead of the depth to the dish's floor.
// Mercury is three's mirror with a faint dull skin in patches. Molten metal glows by its temperature through Planck's
// law (lqPlanck), its crust and the cracks between plates from lqMolten, the heat stirred into it from the pool's heat
// field (the vertex attribute lqHeat).
// Where V1 patched three's shader text, here:
//  colour        molten's crust: setupDiffuseColor (three's shadow pass reads colorNode's alpha);
//  roughness     mercury's dull skin, molten's crust: roughnessNode; molten's metalness: metalnessNode;
//  emissive      molten's glow: emissiveNode (added after the lights, as V1's totalEmissiveRadiance);
//  transmission  honey: the lighting model's finish rewrites the diffuse light as V1's transmission_fragment did,
//                before three's clear coat and sheen.
// Cost per pixel: honey 2 environment lookups and 4 hash31; mercury 1 vnoise3; molten 1 cell3 and 2 vnoise3. No extra
// passes.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Surface } from '../preset';
import type { LiquidStructure } from '../pool';
import { liquidParams, planck } from './params';
import { POOL_DEPTH } from './liquid';
import { vnoise3 } from '../tsl/noise';
import { lqPlanck, lqMolten, lqBubbles } from '../tsl/liquid';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  If, uniform, float, vec3, vec4, dot, normalize, max, mix, smoothstep, exp, log, sqrt, clamp, refract, reflect, varying, attribute,
  positionGeometry, positionViewDirection, normalView, modelWorldMatrix, cameraViewMatrix, materialRoughness, materialMetalness,
  materialEmissive, materialEnvIntensity, pmremTexture, diffuseColor,
} = TSL as N;
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const pow2 = (x: N): N => x.mul(x);

/** The pieces the liquids' harnesses share (fluid-node.ts too): the room's light, and directions between spaces. */
export function liquidKit(m: N) {
  // The room's light in a world direction, as blurred as a roughness: the material's own environment (the gallery the
  // stage gives it), read when the shader is built; none, no light (as V1's lcEnv without an envMap).
  const lcEnv = (dir: N, rough: N): N => (m.envMap ? pmremTexture(m.envMap, dir, rough).rgb.mul(materialEnvIntensity) : vec3(0.0));
  return {
    lcEnv,
    // (V1's `v * mat3(modelMatrix)` and `mat3(modelMatrix) * v`: world to the object's own space and back)
    worldToObj: (v: N): N => vec4(v, 0.0).mul(modelWorldMatrix).xyz,
    objToWorld: (v: N): N => modelWorldMatrix.mul(vec4(v, 0.0)).xyz,
    // (view-space normal and view direction in world space: V1's wN and wI)
    world: () => ({
      wN: vec4(normalView, 0.0).mul(cameraViewMatrix).xyz.toVar('lqWN'),
      wI: vec4(positionViewDirection, 0.0).mul(cameraViewMatrix).xyz.negate().toVar('lqWI'),
    }),
    // (Schlick's Fresnel for a body of index ior, at the view's angle to the normal)
    fresnel: (ior: N): N => {
      const f0 = pow2(ior.sub(1.0).div(ior.add(1.0))), c = float(1.0).sub(sat(dot(normalView, positionViewDirection)));
      return f0.add(f0.oneMinus().mul(pow2(pow2(c))).mul(c));
    },
  };
}

/** Joins a honey, mercury or molten structure to a node material. */
export function liquidNode(m: N, st: LiquidStructure, s: Surface, carryLight: (see: number, tint: string) => void) {
  const p = liquidParams(st);
  const c = new Color(s.attenuationColor ?? s.color);
  const u: Record<string, N> = {
    uLqA: uniform(new Vector4(...p)),
    uLqAbs: uniform(new Vector4(c.r, c.g, c.b, s.attenuationDistance ?? 0.3)),
    uLqOpt: uniform(new Vector4(s.ior ?? 1.5, POOL_DEPTH, s.emissiveIntensity ?? 1, 0)),
    uLqTime: uniform(0),
  };
  for (const [k, n] of Object.entries(u)) n.setName(k);
  // (the pool and the pour keep the clock: time.value, as V1's uniform)
  m.userData.liquid = { time: u.uLqTime, glow: st.type === 'molten' ? planck(p[2]).map((x) => x * p[3] * 0.25) : undefined, uniforms: u, poured: false };
  // (mercury mirrors the plain room, whose bright ceiling panels it catches at this angle; the others the gallery)
  if (st.type !== 'mercury') carryLight(0, s.color);
  m.transmission = 0;
  const vLqP = varying(positionGeometry, 'vLqP');

  if (st.type === 'mercury') m.roughnessNode = mix(materialRoughness, 0.3, u.uLqA.y.mul(smoothstep(0.5, 0.75, vnoise3(vLqP.mul(u.uLqA.x)))));
  if (st.type === 'molten') {
    const lqM = lqMolten(vLqP.xz, u.uLqTime, u.uLqA, varying(attribute('lqHeat', 'float'), 'vLqHeat')).toVar('lqM');
    const setupDiffuse = m.setupDiffuseColor;
    m.setupDiffuseColor = function (this: N, builder: N) {
      setupDiffuse.call(this, builder);
      diffuseColor.assign(vec4(mix(diffuseColor.rgb, vec3(0.045, 0.04, 0.038), lqM.x), diffuseColor.a));
    };
    m.roughnessNode = mix(materialRoughness, 0.8, lqM.x);
    m.metalnessNode = materialMetalness.mul(lqM.x.oneMinus());
    m.emissiveNode = materialEmissive.add(lqPlanck(lqM.y).mul(u.uLqOpt.z));
  }
  if (st.type !== 'honey') return { uniforms: u };

  const kit = liquidKit(m);
  class HoneyLight extends PhysicalLightingModel {
    finish(builder: N) {
      const { reflectedLight, outgoingLight } = builder.context;
      const { wN, wI } = kit.world();
      const D = u.uLqOpt.y, ior = u.uLqOpt.x, F = kit.fresnel(ior).toVar('lqF');
      const d = normalize(kit.worldToObj(refract(wI, wN, float(1.0).div(ior)))).toVar('lqD');
      // (how far the light goes down: to the dish's floor under this point, or poured, the skin's own thickness)
      const down = (m.userData.liquid.poured
        ? varying(attribute('fThick', 'float'), 'vFThick').mul(0.5)
        : max(D.mul(float(1.0).sub(dot(vLqP.xz, vLqP.xz))).add(vLqP.y), 0.0).add(0.03).div(max(d.y.negate(), 0.3))).toVar('lqDown');
      const f = vLqP.add(d.mul(down)), up = reflect(d, normalize(vec3(D.mul(-2.0).mul(f.x), 1.0, D.mul(-2.0).mul(f.z))));
      const T = exp(log(max(u.uLqAbs.rgb, vec3(1e-3))).mul(2.0).mul(down).div(u.uLqAbs.w)).toVar('lqT');
      const total = reflectedLight.directDiffuse.add(reflectedLight.indirectDiffuse).toVar('lqTotal');
      const lit = total.div(max(diffuseColor.rgb, vec3(0.03))).toVar('lqLit');
      const b = float(0.0).toVar('lqB');
      If(u.uLqA.y.greaterThan(0.0), () => { b.assign(u.uLqA.y.mul(lqBubbles(vLqP, d, down, u.uLqA.x, u.uLqTime))); });
      const diffuse = lit.mul(0.45).add(kit.lcEnv(normalize(kit.objToWorld(up)), 0.12).mul(0.6)).mul(T)
        .add(b.mul(lit.add(kit.lcEnv(wN, 0.6))).mul(sqrt(T)).mul(1.5)).mul(F.oneMinus())
        .add(total.mul(0.12).mul(float(1.0).sub(T.z)));
      outgoingLight.assign(diffuse.add(reflectedLight.directSpecular).add(reflectedLight.indirectSpecular));
      super.finish(builder);
    }
  }
  m.setupLightingModel = function (this: N) {
    return new HoneyLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, false, false, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u };
}
