// The coating harness for node materials (WebGPU): what V1's coating/material.ts (addCoating) did, on a
// MeshPhysicalNodeMaterial, with tsl/coating.ts in place of the GLSL and the shared depth layer's node form
// (depth/node-layer.ts) in place of its shader text. Built as living/node.ts is (its worked example), for the coatings'
// own uniforms and terms. V1's patches into three's shader, and what each became:
//  vertex                 the layer's displacement by the large relief (high tier, dense mesh): positionNode, set by
//                         the layer;
//  after the base colour  march the relief, then the colour, roughness and metal at the point found (the shapes
//                         evaluated once there, for the height and the colour, as V1's coKey, coLast cache did), the
//                         layer's wear over them: the colour set in setupDiffuseColor (three's shadow pass reads
//                         colorNode's alpha and would build the whole march into it), roughnessNode, metalnessNode;
//                         the glint's facet turned into view space;
//  after the normal       tilted by the relief's slope: normalNode (a clear coat keeps three's own, level normal);
//  occlusion              the layer's ambient occlusion: aoNode;
//  lights                 a lighting model (three's PhysicalLightingModel, its per-light term extended): the layer's
//                         self-shadow on the key light; diffuse light wrapped past the shadow line for the scattering
//                         kinds (snow, limewash, soft plastic, neoprene: Green, "Real-Time Approximations to Subsurface
//                         Scattering", GPU Gems 2004, ch. 16: N.L + w over 1 + w); for the glinting kinds (snow's
//                         grains, lacquer's flakes, the metal under clear enamel) a sharp lobe per light about the
//                         facet's normal, after three's own specular, so glints move with the light;
//  after the material     carbon fibre's highlight drawn out along each tow: three's anisotropic GGX with its frame
//                         set per pixel from the tow's direction (setupVariants), not from tangents.
// Cost per pixel as V1: one evaluation of the kind's shapes at the marched point and one for the cavity (impasto: 18
// strokes; the others an 8-cell search or two and a few vnoise3), the colour reusing the first; snow, lacquer and
// enamel one more cell search for the glint. No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec4, transformNormalToView, anisotropy, anisotropyT, anisotropyB, alphaT, roughness, cross, mix,
  diffuseColor, normalize, length, dot, max, clamp, smoothstep, dFdx, dFdy, fwidth,
  positionView, positionViewDirection, normalView, normalViewGeometry, faceDirection,
  diffuseContribution, specularColor, specularF90, BRDF_Lambert, F_Schlick,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { coatingParams, COATING_KINDS, type CoatingStructure } from './params';
import { depthLayer } from '../depth/node-layer';
import { coatingFns, type CoUniforms } from '../tsl/coating';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a coating structure to a node material, with the depth layer. `base` and `rough` are the surface's. */
export function coatingNode(m: N, preset: MaterialPreset, base: string, rough: number) {
  const st = preset.structure as CoatingStructure;
  const kind = COATING_KINDS.includes(st.kind) ? st.kind : 'impasto';
  const p = coatingParams(st, base, rough);
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: CoUniforms = {
    uCoA: v4(p.v[0]), uCoB: v4(p.v[1]), uCoC: v4(p.v[2]),
    uCoK0: uniform(new Color(p.colors[0])), uCoK1: uniform(new Color(p.colors[1])), uCoK2: uniform(new Color(p.colors[2])),
  };
  // (named, so every shader that calls the kind's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const f = coatingFns(kind, u);
  const layer = depthLayer(m, preset.depth, preset.wear, { height: f.coatingHeight, id: `coating:${p.define}`, uniforms: u as unknown as Record<string, { value: unknown }> });
  const fns = layer.fns;
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.coating = { uniforms: u };

  if (p.clearcoat && !m.clearcoat) { m.clearcoat = p.clearcoat; m.clearcoatRoughness = 0.04; }
  if (p.sheen && !m.sheen) { m.sheen = p.sheen; m.sheenColor.set(base).lerp(new Color(1, 1, 1), 0.3); m.sheenRoughness = 0.55; }
  const carbon = kind === 'carbon';
  if (carbon) m.anisotropy = 1;
  const lit = p.glint || p.v[2][3] > 0;

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const coN = normalize(normalViewGeometry).mul(face).toVar('coN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  const coCurv = dot(dFdx(coN), dx).add(dot(dFdy(coN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('coCurv');
  const coPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('coPx');
  const nObj = normalize(layer.vDepthN).mul(face);
  const begun = fns.depthBeginWith(vP, nObj, coPx, smoothstep(4.0, 16.0, coCurv), positionViewDirection, (q: N) => f.coAt(q, coPx), (c: N) => c.get('h'));
  const dps = begun.d, shapes = begun.shapes;
  // (enamel's rings: their width on screen, taken here in the main scope, not in the colour's function)
  const fw = kind === 'enamel' ? fwidth(shapes.get('a')) : float(0.0);
  const crevice = sat(max(dps.get('cav'), float(0.5).sub(coCurv.mul(0.1))));
  const co = f.coatingColourOf(shapes, dps.get('p'), coPx, crevice, dps.get('n'), fns.dpToObject(positionViewDirection), dps.get('rub'), dps.get('me'), fw).toVar('co');
  const worn = fns.depthWear(dps, co.get('color'), co.get('rough'), co.get('metal'));
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);
  // (the facet's normal from the object's space to the view's, as V1's normalMatrix * coGn)
  const gn = p.glint ? normalize(transformNormalToView(co.get('gn'))).toVar('coGn') : null;

  // The lights: three's physical model, its per-light term given the self-shadow and the coating's own terms.
  class CoatingLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one, as V1)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, L));
      }
      super.direct({ ...data, lightColor: color }, builder);
      if (!lit) return;
      const nl = normalView.dot(L), w = u.uCoC.w;
      // (the wrapped diffuse in place of three's N.L: what it lacks, wrapNL - N.L, added)
      const wrapNL = sat(nl.add(w).div(w.add(1.0)));
      const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(L.add(positionViewDirection).normalize()).clamp() });
      reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(nl))).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(F.oneMinus()));
      if (gn) reflectedLight.directSpecular.addAssign(color.mul(sat(nl.mul(4.0))).mul(f.coFlash(L, positionViewDirection, gn, co.get('gc'), co.get('glint'))));
    }
  }
  // (carbon fibre: three's anisotropic GGX with its frame from the tow, not from tangents the meshes do not carry:
  // three's own anisotropy setup is skipped and the frame set here, as V1 did after lights_physical_fragment)
  if (carbon) {
    const setupVariants = m.setupVariants;
    m.setupVariants = function (this: N, builder: N) {
      this.anisotropy = 0;
      setupVariants.call(this, builder);
      this.anisotropy = 1;
      const a = normalize(transformNormalToView(co.get('dir')));
      const b = normalize(a.sub(normalView.mul(dot(a, normalView))).add(1e-5)).toVar();
      anisotropyB.assign(b);
      anisotropyT.assign(cross(normalView, b));
      anisotropy.assign(co.get('aniso'));
      alphaT.assign(mix(roughness.pow2(), 1.0, co.get('aniso').pow2()));
    };
  }
  m.setupLightingModel = function (this: N) {
    return new CoatingLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
