// The nature harness for node materials (WebGPU): what V1's nature/material.ts (addNature) did, for feathers,
// moss, beetle shell, lichen, coral, seashell, butterfly wing, horn, bone, eggshell, citrus flesh and a peacock's
// train (tsl/nature.ts), worked out per pixel in the object's own coordinates, their relief and wear drawn by the
// shared depth layer (depth/node-layer.ts). Built as living/node.ts is (the living harness was modelled on V1's
// nature harness); what differs is nature's own uniforms (uNaA to uNaD, three colours), its clear coat and sheen, and
// its per-light structural colour:
//  position              the layer's displacement by the large relief (high tier, dense mesh): positionNode;
//  colour                march the relief, then the kind's colour, roughness and metal at the point found, the
//                        layer's wear over them: set after three's own colour, roughnessNode, metalnessNode;
//  normal                tilted by the relief's slope: normalNode; occlusion the layer's (aoNode);
//  lights                a lighting model (three's PhysicalLightingModel, its per-light term extended): the layer's
//                        self-shadow on the key light; diffuse light wrapped past the shadow line for the translucent
//                        kinds (moss, horn, egg, citrus: Green, "Real-Time Approximations to Subsurface Scattering",
//                        GPU Gems 2004, ch. 16: N.L + w over 1 + w); for the structurally coloured kinds (feather,
//                        peacock, beetle, wing, nacre on a worn shell) each direct light adds a lobe whose colour is
//                        the multilayer's reflection at that light's half angle, so the colour moves with the light;
//  fibres                a feather's barbs and a horn's streaks draw the highlight out across them (three's
//                        anisotropic GGX, its frame turned per pixel).
// Cost per pixel as V1: the kind's shapes evaluated once at the marched point, in the fragment's main function, and
// handed to both the height and the colour (V1's naKey, naLast cache). No passes besides the stage's shadow map and
// the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec4, transformNormalToView, anisotropy, anisotropyT, anisotropyB, alphaT, roughness, cross, mix, diffuseColor,
  normalize, length, dot, max, clamp, smoothstep, dFdx, dFdy, positionView, positionViewDirection, normalView, normalViewGeometry,
  faceDirection, diffuseContribution, specularColor, specularF90, BRDF_Lambert, F_Schlick,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { natureParams, NATURE_KINDS, type NatureStructure } from './params';
import { depthLayer } from '../depth/node-layer';
import { natureFns, type NaUniforms } from '../tsl/nature';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins one nature structure to a node material, with the depth layer. `base` and `rough` are the surface's. */
export function natureNode(m: N, preset: MaterialPreset, base: string, rough: number) {
  const st = preset.structure as NatureStructure;
  const kind = NATURE_KINDS.includes(st.kind) ? st.kind : 'feather';
  const p = natureParams(st, base, rough);
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: NaUniforms = {
    uNaA: v4(p.v[0]), uNaB: v4(p.v[1]), uNaC: v4(p.v[2]), uNaD: v4(p.v[3]),
    uNaK0: uniform(new Color(p.colors[0])), uNaK1: uniform(new Color(p.colors[1])), uNaK2: uniform(new Color(p.colors[2])),
  };
  // (named, so every shader that calls the kind's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const f = natureFns(kind, u);
  const layer = depthLayer(m, preset.depth, preset.wear, { height: f.natureHeight, id: `nature:${p.define}`, uniforms: u as unknown as Record<string, { value: unknown }> });
  const fns = layer.fns;
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.nature = { uniforms: u };

  if (p.clearcoat && !m.clearcoat) { m.clearcoat = p.clearcoat; m.clearcoatRoughness = 0.06; }
  if (p.sheen && !m.sheen) { m.sheen = p.sheen; m.sheenColor.set(base).lerp(new Color(1, 1, 1), 0.3); m.sheenRoughness = 0.5; }
  if (p.aniso) m.anisotropy = 1;

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const naN = normalize(normalViewGeometry).mul(face).toVar('naN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  const naCurv = dot(dFdx(naN), dx).add(dot(dFdy(naN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('naCurv');
  const naPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('naPx');
  const nObj = normalize(layer.vDepthN).mul(face), edge = smoothstep(4.0, 16.0, naCurv);
  // (the shapes evaluated once at the marched point, handed to the height and the colour)
  const begun = fns.depthBeginWith(vP, nObj, naPx, edge, positionViewDirection, (q: N) => f.naAt(q, naPx), (c: N) => c.get('h'));
  const dps = begun.d;
  const crevice = sat(max(dps.get('cav'), float(0.5).sub(naCurv.mul(0.1))));
  const na = f.natureColourOf(begun.shapes, dps.get('p'), naPx, crevice, dps.get('n'), fns.dpToObject(positionViewDirection), dps.get('rub')).toVar('na');
  const worn = fns.depthWear(dps, na.get('color'), na.get('rough'), na.get('metal'));
  // (the colour is set after three's own, not as colorNode: three's shadow pass reads colorNode's alpha, and would
  // build the whole march and colour into the shadow's shader to get a 1)
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);
  // (the structural colour's normal, the relief's, from the object's space to the view's, as V1's normalMatrix * naGn)
  const lobe = p.lobe ? { gn: normalize(transformNormalToView(dps.get('n'))).toVar('naGn'), nd: na.get('nd'), glint: na.get('glint') } : null;
  const wrap = p.v[2][3] > 0;

  // The lights: three's physical model, its per-light term given the self-shadow and the kind's own terms.
  class NatureLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, L));
      }
      super.direct({ ...data, lightColor: color }, builder);
      if (!wrap && !lobe) return;
      const nl = normalView.dot(L);
      if (wrap) {
        // (the wrapped diffuse in place of three's N.L: what it lacks, wrapNL - N.L, added)
        const w = u.uNaC.w, wrapNL = sat(nl.add(w).div(w.add(1.0)));
        const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(L.add(positionViewDirection).normalize()).clamp() });
        reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(nl))).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(F.oneMinus()));
      }
      if (lobe) reflectedLight.directSpecular.addAssign(color.mul(sat(nl.mul(4.0))).mul(f.naFlash(L, positionViewDirection, lobe.gn, lobe.nd, lobe.glint)));
    }
  }
  // (fibres: three's anisotropic GGX with its frame from the kind, not from tangents the meshes do not carry: three's
  // own anisotropy setup is skipped and the frame set here, as V1 did after lights_physical_fragment)
  if (p.aniso) {
    const setupVariants = m.setupVariants;
    m.setupVariants = function (this: N, builder: N) {
      this.anisotropy = 0;
      setupVariants.call(this, builder);
      this.anisotropy = 1;
      const a = normalize(transformNormalToView(na.get('dir')));
      const b = normalize(a.sub(normalView.mul(dot(a, normalView))).add(1e-5)).toVar();
      anisotropyB.assign(b);
      anisotropyT.assign(cross(normalView, b));
      anisotropy.assign(na.get('aniso'));
      alphaT.assign(mix(roughness.pow2(), 1.0, na.get('aniso').pow2()));
    };
  }
  m.setupLightingModel = function (this: N) {
    return new NatureLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
