// The timber harness for node materials (WebGPU): what V1's timber/material.ts (addTimber) did, for charred wood,
// burl, knotty pine, a plywood edge, cork, bark, bamboo and woven cane (tsl/timber.ts), worked out per pixel in the
// object's own coordinates as the solids are (solid/node.ts), the ring kinds on the solids' own wood, with their relief
// and wear drawn by the shared depth layer (depth/node-layer.ts). Where V1 patched three's shader text, here:
//  position              the layer's displacement by the large relief (high tier, dense mesh): positionNode;
//  colour                march the relief, then the surface at the point found, given the pixel's footprint and the
//                        relief's cavity; the layer's wear: the colour set in setupDiffuseColor (three's shadow pass
//                        reads colorNode's alpha), roughnessNode, metalnessNode;
//  normal                tilted by the relief's slope: normalNode; occlusion in the hollows: aoNode;
//  lights                a lighting model (three's PhysicalLightingModel): the relief's self-shadow on the key light;
//  grain                 the highlight stretched across the grain, the culm or the strip (three's anisotropic GGX, its
//                        frame turned per pixel from the surface's direction, as V1 did after lights_physical_fragment).
// The kind's shapes are evaluated once at the marched point (tmEval), in the fragment's main function, and handed to the
// relief and the colour (V1's two-entry cache), through the depth layer's depthBeginWith.
// Cost per pixel: one evaluation of the shapes at the marched point and one for the cavity (tsl/timber.ts lists them),
// the colour the wood's for the ring kinds; on the high tier some 20 taps of the relief baked into a 3D map
// (depth/node-bake.ts). No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec4, transformNormalToView, anisotropy, anisotropyT, anisotropyB, alphaT, roughness, cross, mix, diffuseColor,
  normalize, length, dot, max, clamp, smoothstep, dFdx, dFdy, positionView, positionViewDirection, normalView, normalViewGeometry, faceDirection,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { timberParams, type TimberStructure } from './params';
import { depthLayer } from '../depth/node-layer';
import type { DepthFns } from '../tsl/depth';
import { timberFns, type TimberDefine, type TimberUniforms } from '../tsl/timber';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a timber structure to a node material, with the depth layer. */
export function timberNode(m: N, preset: MaterialPreset, base: string, rough0: number) {
  const st = preset.structure as TimberStructure;
  const p = timberParams(st, base, rough0), w = p.wood;
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: Record<string, N> = {
    uSolidC0: uniform(new Color(w.colors[0])), uSolidC1: uniform(new Color(w.colors[1])),
    uSolidC2: uniform(new Color(w.colors[2])), uSolidC3: uniform(new Color(w.colors[3])),
    uSolidA: v4(w.a), uSolidB: v4(w.b), uSolidD: v4(w.d),
    uTmA: v4(p.v[0]), uTmB: v4(p.v[1]), uTmK0: uniform(new Color(p.colors[0])), uTmK1: uniform(new Color(p.colors[1])),
  };
  // (named, so every shader that calls the timber's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) n.setName(k);
  const ctx: { depth?: DepthFns } = {};
  const def = p.defines[0] as TimberDefine;
  // (the wood's raised grain reads the layer's weathering, uWearE: asked for when the height is built, once the layer is)
  const f = timberFns(def, u as unknown as TimberUniforms, { wearE: () => ctx.depth!.uniforms.uWearE });
  const layer = depthLayer(m, preset.depth, preset.wear, { height: f.timberHeight, id: `timber:${def}`, uniforms: u, space: 'object' });
  const fns = (ctx.depth = layer.fns);
  // (how deep the large and fine relief go against a solid's usual depths, by kind: char, bark and cork are deep)
  const uDepth = (fns.uniforms as N).uDepth.value as Vector4;
  uDepth.x *= p.depth[0]; uDepth.y *= p.depth[1];
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.timber = { uniforms: u };

  m.anisotropy = 1;
  if (w.clearcoat && !m.clearcoat) { m.clearcoat = w.clearcoat; m.clearcoatRoughness = 0.06; }

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const tmN = normalize(normalViewGeometry).mul(face).toVar('tmN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the mesh's own convexity, for chips and rubbed edges: a slab's rounded edge is convex, its face is not)
  const tmCurv = dot(dFdx(tmN), dx).add(dot(dFdy(tmN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('tmCurv');
  const tmPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('tmPx');
  const begun = fns.depthBeginWith(vP, normalize(layer.vDepthN).mul(face), tmPx, smoothstep(4.0, 16.0, tmCurv), positionViewDirection,
    (q: N) => f.tmEval(q, tmPx), f.heightOf);
  const dps = begun.d;
  const crevice = sat(max(dps.get('cav'), float(0.5).sub(tmCurv.mul(0.1))));
  const sd = f.timberOf(begun.shapes, dps.get('p'), tmPx, crevice).toVar('sd');
  const worn = fns.depthWear(dps, sd.get('color'), sd.get('rough'), sd.get('metal')).toVar('tmWorn');
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);

  // The lights: three's physical model, its per-light term given the self-shadow.
  class TimberLight extends PhysicalLightingModel {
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
  // (the grain, the culm, the strip: three's anisotropic GGX with its frame from the surface's direction, not from
  // tangents the meshes do not carry: three's own anisotropy setup is skipped and the frame set here; three stretches
  // its highlight along anisotropyT, across the grain)
  const setupVariants = m.setupVariants;
  m.setupVariants = function (this: N, builder: N) {
    this.anisotropy = 0;
    setupVariants.call(this, builder);
    this.anisotropy = 1;
    const a = normalize(transformNormalToView(sd.get('dir')));
    const b = normalize(a.sub(normalView.mul(dot(a, normalView))).add(1e-5)).toVar();
    anisotropyB.assign(b);
    anisotropyT.assign(cross(normalView, b));
    anisotropy.assign(sd.get('aniso'));
    alphaT.assign(mix(roughness.pow2(), 1.0, sd.get('aniso').pow2()));
  };
  m.setupLightingModel = function (this: N) {
    return new TimberLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
