// The masonry harness for node materials (WebGPU): what V1's masonry/material.ts (addMasonry) did, on a
// MeshPhysicalNodeMaterial, with tsl/masonry.ts in place of the GLSL and the shared depth layer's node form
// (depth/node-layer.ts) in place of its shader text. Built as living/node.ts is (its worked example). V1's patches
// into three's shader, and what each became:
//  vertex                 the layer's displacement by the large relief (high tier, dense mesh): positionNode, set by
//                         the layer;
//  after the base colour  march the relief, then the colour and roughness at the point found (the unit evaluated once
//                         there, for the height and the colour, as V1's msKey, msLast cache did), the layer's wear over
//                         them: the colour set in setupDiffuseColor (three's shadow pass reads colorNode's alpha and
//                         would build the whole march into it), roughnessNode, metalnessNode;
//  after the normal       tilted by the relief's slope: normalNode;
//  lights                 self-shadow toward the key light (a lighting model: three's PhysicalLightingModel with the
//                         key light's colour shadowed) and occlusion in the joints (aoNode).
// Cost per pixel as V1: one evaluation of the layout at the marched point (a bond is arithmetic; setts and mosaic
// three hashes; flagstones two 9-cell passes; pebbles one 9-cell pass, gravel two with five planes each) and a few
// vnoise3, the colour reusing it, and one more for the cavity. No passes besides the stage's shadow map and the
// relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import { uniform, float, vec4, diffuseColor, normalize, length, dot, max, clamp, smoothstep, dFdx, dFdy, positionView, positionViewDirection, normalView, normalViewGeometry, faceDirection } from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { masonryParams, MASONRY_KINDS, type MasonryStructure } from './params';
import { depthLayer } from '../depth/node-layer';
import { masonryFns, type MsUniforms } from '../tsl/masonry';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Joins a masonry structure to a node material, with the depth layer. `base` and `rough` are the surface's. */
export function masonryNode(m: N, preset: MaterialPreset, base: string, rough: number) {
  const st = preset.structure as MasonryStructure;
  const kind = MASONRY_KINDS.includes(st.kind) ? st.kind : 'brick';
  const p = masonryParams(st, base, rough);
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const c = (i: number) => uniform(new Color(p.colors[i]));
  const u: MsUniforms = { uMsA: v4(p.v[0]), uMsB: v4(p.v[1]), uMsC: v4(p.v[2]), uMsD: v4(p.v[3]), uMsK0: c(0), uMsK1: c(1), uMsK2: c(2), uMsK3: c(3), uMsJ: c(4) };
  // (named, so every shader that calls the kind's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const f = masonryFns(kind, u);
  const layer = depthLayer(m, preset.depth, preset.wear, { height: f.masonryHeight, id: `masonry:${p.define}`, uniforms: u as unknown as Record<string, { value: unknown }> });
  const fns = layer.fns;
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.masonry = { uniforms: u };

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const msNv = normalize(normalViewGeometry).mul(face).toVar('msNv');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  const msCurv = dot(dFdx(msNv), dx).add(dot(dFdy(msNv), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('msCurv');
  const msPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('msPx');
  const nObj = normalize(layer.vDepthN).mul(face);
  const begun = fns.depthBeginWith(vP, nObj, msPx, smoothstep(4.0, 16.0, msCurv), positionViewDirection, (q: N) => f.msAt(q, msPx), (s: N) => s.get('h'));
  const dps = begun.d;
  const crevice = clamp(max(dps.get('cav'), float(0.5).sub(msCurv.mul(0.1))), 0.0, 1.0);
  const ms = f.masonryColourOf(begun.shapes, dps.get('p'), msPx, crevice).toVar('ms');
  const worn = fns.depthWear(dps, ms.rgb, ms.a, float(0.0));
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);

  // The lights: three's physical model, the key light shadowed by the relief.
  class MasonryLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one, as V1)
      const light = data.lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, data.lightDirection));
      }
      super.direct({ ...data, lightColor: color }, builder);
    }
  }
  m.setupLightingModel = function (this: N) {
    return new MasonryLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
