// The ceramics' harness for node materials (WebGPU): what V1's ceramic/material.ts (addCeramic) did, for fired clay
// and glaze (tsl/ceramic.ts), worked out per pixel in the object's own coordinates as the stones are, with their relief
// and wear drawn by the shared depth layer (depth/node-layer.ts). V1's patches into three's shader, and what each is here:
//  vertex                the layer's displacement by the large relief (high tier, dense mesh): positionNode, set by
//                        the layer;
//  after the base colour march the relief, then the body and the glaze at the point found, given the pixel's
//                        footprint, the relief's cavity and edges (where the glaze pools and breaks thin), the mesh's
//                        convexity and the angle seen (for the lustre's interference colour); the layer's wear. The
//                        colour set after three's own in setupDiffuseColor (three's shadow pass reads colorNode's
//                        alpha and would build the whole march into the shadow's shader);
//  roughness, metalness  the glaze's or the bare clay's, the lustre metallic: roughnessNode, metalnessNode;
//  after the normal      tilted by the relief's slope: normalNode; the layer's occlusion: aoNode;
//  lights                self-shadow toward the key light (the layer), in a lighting model (three's
//                        PhysicalLightingModel, its per-light term extended).
// Cost per pixel: the shapes (Ce) evaluated once at the marched point and shared by the height and the colour (V1's
// ceKey cache), one more for the cavity on the 3D map: 2 octave sums, plus an 8-cell search each for grog, drag
// marks, pinholes and two for crackle where the preset has them; the colour adds about 6 ceF. On the high tier the
// march and the self-shadow read the relief baked into a 3D map (depth/node-bake.ts, drawn before the frame by the
// layer's prepare). No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import { uniform, float, vec2, vec4, clamp, normalize, length, dot, max, smoothstep, dFdx, dFdy, diffuseColor, positionView, positionViewDirection, normalViewGeometry, normalView, faceDirection } from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { ceramicParams, type CeramicStructure } from './params';
import { depthLayer } from '../depth/node-layer';
import { ceramicFns, type CeUniforms } from '../tsl/ceramic';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a clay or glaze structure to a node material made from the preset's surface. */
export function ceramicNode(m: N, preset: MaterialPreset, base: string, roughness: number) {
  const st = preset.structure as CeramicStructure;
  const p = ceramicParams(st, base, roughness);
  const u = Object.fromEntries([
    ...p.v.map((v, i) => [`uCe${'ABCDE'[i]}`, uniform(new Vector4(...v))]),
    ...p.colors.map((c, i) => [`uCeC${i}`, uniform(new Color(c))]),
  ]) as unknown as CeUniforms;
  // (named, so every shader that calls the ceramic's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const f = ceramicFns(p.defines, u);
  const layer = depthLayer(m, preset.depth, preset.wear, {
    height: f.height, id: `ceramic:${st.type}:${p.defines.join('')}`, uniforms: u as unknown as Record<string, { value: unknown }>, space: 'object',
    // (the cavity's blurred second look at the pixel's own footprint, as V1's ceAt under dpPxKeep: the glaze and the
    // clay add nothing to the ring's cavity then, and darken their own hollows in the colour instead)
    ringHeight: (q: N, _blur: N, own: N) => f.height(q, own),
  });
  const fns = layer.fns;
  // (the studio's inspector updates these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const vP = layer.vDepthP;
  const ceN = normalize(normalViewGeometry).mul(faceDirection).toVar('ceN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  const ceCurv = dot(dFdx(ceN), dx).add(dot(dFdy(ceN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('ceCurv');
  const cePx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('cePx');
  const nObj = normalize(layer.vDepthN).mul(faceDirection);
  // (the shapes evaluated once at the marched point; the height and the colour both made from them)
  const begun = fns.depthBeginWith(vP, nObj, cePx, smoothstep(4.0, 16.0, ceCurv), positionViewDirection, (q: N) => f.at(q, cePx), (e: N) => vec2(e.get('mac'), e.get('mic')));
  const dps = begun.d;
  const ce = f.colourOf(begun.shapes, dps.get('p'), cePx, sat(max(dps.get('cav'), float(0.5).sub(ceCurv.mul(0.1)))), dps.get('edge'),
    sat(dot(ceN, positionViewDirection)), dps.get('me')).toVar('ce');
  const worn = fns.depthWear(dps, ce.get('color'), ce.get('rough'), ce.get('metal'));
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);

  // The lights: three's physical model, its per-light term given the self-shadow.
  class CeramicLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = data.lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, data.lightDirection));
      }
      super.direct({ ...data, lightColor: color }, builder);
    }
  }
  m.setupLightingModel = function (this: N) {
    return new CeramicLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
