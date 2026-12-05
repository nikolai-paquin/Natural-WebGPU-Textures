// The made metals' harness for node materials (WebGPU): what V1's metalwork/material.ts (addMetalwork) did, for
// sheet, plate, wire and worked metal (tsl/metalwork.ts), worked out in the mesh's UVs as paper and leather are
// (sheet/node.ts), so a perforated sheet's holes line up on its two faces and go through it, with the relief and wear
// drawn by the shared depth layer (depth/node-layer.ts). The UVs' frame is worked out per pixel from the derivatives
// (Schüler, "Normal Mapping without Precomputed Tangents", ShaderX5 2006), in the fragment's main scope before anything
// branches. V1's patches into three's shader, and what each is here:
//  vertex                the layer's displacement by the large relief (a corrugation's waves; high tier, dense mesh):
//                        positionNode, set by the layer;
//  after the normal      march the relief; cut the holes at the point found (maskNode, dithered at their edge:
//                        Jimenez's interleaved gradient noise, "Next Generation Post Processing in Call of Duty",
//                        SIGGRAPH 2014); the metal's colour, roughness and metalness there, the layer's wear over them
//                        (the colour set after three's own in setupDiffuseColor: three's shadow pass reads colorNode's
//                        alpha and would build the whole march into the shadow's shader); the normal from the relief:
//                        normalNode; the layer's occlusion: aoNode;
//  shadow pass           the same holes cut at the unmarched point (maskShadowNode), as V1's layer cut its shadow
//                        material, so light falls through them without the march in the shadow's shader;
//  after the material    the highlight stretched along the wire, the groove, the lug, the brushing or the zinc grain
//                        (three's anisotropic GGX, its frame turned per pixel from the pattern's direction in the UVs);
//  lights                a lighting model (three's PhysicalLightingModel): self-shadow toward the key light (the layer).
// The render target V1's material.ts names (the WebGLRenderer handed to prepare, and onBeforeRender calling it) is only
// the depth layer's bake of the relief into a 2D map over the UVs: the stage's prepare() drives it here before each
// frame. V1 wrapped prepare() for the cut kinds because its layer set the march's step count back to 12 on every call;
// here the count is set once, half as many steps again for the deep kinds (wire and rings seen at a slant).
// Cost per pixel as V1, less one evaluation: the pattern evaluated once at the marched point and shared by the height,
// the colour and the cut (2 more for the relief's slope; chainmail's is six rings, engraving's six scrolls), plus the
// spangle's nine-cell search once in the colour; on the high tier the march, its self-shadow and the cavity's ring read
// the baked map, about 25 taps. The shadow pass evaluates the pattern once more where holes are cut. No passes besides
// the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, vec2, vec3, vec4, uv, clamp, normalize, length, dot, max, smoothstep, fract, dFdx, dFdy, diffuseColor, cross, mix,
  anisotropy, anisotropyT, anisotropyB, alphaT, roughness, screenCoordinate,
  positionView, positionViewDirection, normalViewGeometry, normalView, faceDirection,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { metalworkParams, METALWORK_KINDS, type MetalworkStructure } from './params';
import { depthLayer, type NodeHeightSource } from '../depth/node-layer';
import { metalworkFns, type MwUniforms, type MwKind } from '../tsl/metalwork';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);
// (Jimenez's interleaved gradient noise over the pixel grid, 0 to 1: the holes' edges dithered rather than blended)
const dither = (): N => fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));

/** Joins a metalwork structure to a node material made from the preset's surface. */
export function metalworkNode(m: N, preset: MaterialPreset, base: string, rough0: number) {
  const st = preset.structure as MetalworkStructure, depth = preset.depth ?? {};
  const kind: MwKind = METALWORK_KINDS.includes(st.kind) ? st.kind : 'sheet';
  const p = metalworkParams(st, base, rough0);
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const c3 = (c: string) => uniform(new Color(c));
  const u: MwUniforms = {
    uMwA: v4(p.v[0]), uMwB: v4(p.v[1]), uMwC: v4(p.v[2]), uMwD: v4(p.v[3]),
    uMwK0: c3(p.colors[0]), uMwK1: c3(p.colors[1]), uMwK2: c3(p.colors[2]), uMwK3: c3(p.colors[3]),
    uMwT: c3(p.colors[4]), uMwR: c3(p.colors[5]), uMwG: c3(p.colors[6]),
  };
  // (named, so every shader that calls the kind's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const f = metalworkFns(kind, u, { spangle: p.defines.includes('MW_SPANGLE'), smudge: p.defines.includes('MW_SMUDGE') });
  // (the cavity ring's least radius, a fifth of a pattern unit, as V1's DP_RING)
  const src: NodeHeightSource = {
    height: f.metalworkHeight, id: `metalwork:${p.defines.join('')}`, uniforms: u as unknown as Record<string, { value: unknown }>, space: 'uv',
    vpos: vec3(uv(), 0.0), toSpace: (v: N) => normalize(v), fromSpace: (g: N) => g, density: () => p.density, ring: 0.2 / p.v[0][0],
  };
  const layer = depthLayer(m, preset.depth, preset.wear, src);
  const fns = layer.fns;
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.metalwork = { uniforms: u };
  // (the relief's depths are the pattern's own, as a wire's or a ring's thickness: depth.amount 0.5 draws them true)
  const amount = (depth.amount ?? 0.5) * 2, uDepth = (fns.uniforms as N).uDepth.value as Vector4;
  uDepth.x = p.depth[0] * amount * (depth.macro ?? 1);
  uDepth.y = p.depth[1] * amount * (depth.micro ?? 1);
  // (more parallax steps for the deep kinds, wire and rings seen at a slant)
  if (p.cut) uDepth.z *= 1.5;
  m.anisotropy = 1;

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const vP = layer.vDepthP;
  const mwN = normalize(normalViewGeometry).mul(faceDirection).toVar('mwN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  const mwCurv = dot(dFdx(mwN), dx).add(dot(dFdy(mwN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('mwCurv');
  const mwPx = max(length(dFdx(vP.xy)), length(dFdy(vP.xy))).toVar('mwPx');
  // (the UVs' frame in view space, from the derivatives: Schüler 2006. T and B share one scale; toUv takes a view-space
  // direction into the UVs' frame, fromUv takes one back)
  const du1: N = dFdx(vP.xy), du2: N = dFdy(vP.xy);
  const c1 = dy.cross(mwN), c2 = mwN.cross(dx);
  const T = c1.mul(du1.x).add(c2.mul(du2.x)), B = c1.mul(du1.y).add(c2.mul(du2.y));
  const k = max(max(dot(T, T), dot(B, B)), 1e-20).inverseSqrt();
  const Tk = T.mul(k).toVar('mwT'), Bk = B.mul(k).toVar('mwB');
  const toUv = (v: N): N => normalize(vec3(dot(Tk, v), dot(Bk, v), dot(mwN, v)));
  const fromUv = (g: N): N => Tk.mul(g.x).add(Bk.mul(g.y)).add(mwN.mul(g.z));
  const eye = toUv(positionViewDirection).toVar('mwEye');
  // (the pattern evaluated once at the marched point; the height, the colour and the cut all read it)
  const begun = fns.depthBeginWith(vP, vec3(0.0, 0.0, 1.0), mwPx, smoothstep(4.0, 16.0, mwCurv), eye, (q: N) => f.mwShape(q, mwPx), (s: N) => s.get('h'));
  const dps = begun.d;
  const mw = f.metalworkOf(begun.shapes, dps.get('p').xy, mwPx, sat(dps.get('cav')), dps.get('rub')).toVar('mw');
  const worn = fns.depthWear(dps, mw.get('color'), mw.get('rough'), mw.get('metal'));
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = normalize(fromUv(fns.depthNormal(dps, vec3(0.0, 0.0, 1.0))));
  m.aoNode = dps.get('ao').add(layer.touch);
  if (p.cut) {
    // (the holes: at the marched point in the colour pass; in the shadow pass at the mesh's own point, its footprint
    // from its own derivatives, as V1's shadow material; touched, so the shadow pass declares the uniforms it reads)
    m.maskNode = begun.shapes.get('cover').greaterThanEqual(dither());
    const vS = layer.vDepthP.xy, gS = max(length(dFdx(vS)), length(dFdy(vS))).mul(u.uMwA.x);
    m.maskShadowNode = f.mwAt(vS.mul(u.uMwA.x), gS).get('cover').add(layer.touch).greaterThanEqual(dither());
  }

  // The lights: three's physical model, its per-light term given the self-shadow.
  class MetalworkLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, toUv(L)));
      }
      super.direct({ ...data, lightColor: color }, builder);
    }
  }
  // (the highlight along the pattern: three's anisotropic GGX with its frame from the pattern's direction in the UVs,
  // not from tangents the meshes do not carry: three's own anisotropy setup is skipped and the frame set here, as V1
  // did after lights_physical_fragment; three stretches its highlight along anisotropyT)
  const setupVariants = m.setupVariants;
  m.setupVariants = function (this: N, builder: N) {
    this.anisotropy = 0;
    setupVariants.call(this, builder);
    this.anisotropy = 1;
    const a = fromUv(mw.get('dir'));
    const b: N = normalize(a.sub(normalView.mul(dot(a, normalView))).add(1e-5)).toVar();
    anisotropyB.assign(b);
    anisotropyT.assign(cross(normalView, b));
    anisotropy.assign(mw.get('aniso'));
    alphaT.assign(mix(roughness.pow2(), 1.0, mw.get('aniso').pow2()));
  };
  m.setupLightingModel = function (this: N) {
    return new MetalworkLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
