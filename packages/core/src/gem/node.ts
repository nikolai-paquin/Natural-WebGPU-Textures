// The gem harness for node materials (WebGPU): what V1's gem/material.ts (addGem) did, for gems and shell
// (tsl/gem.ts), worked out per pixel in the object's own coordinates as the stones are, with their relief and wear
// drawn by the shared depth layer (depth/node-layer.ts). Where V1 patched three's shader text, here:
//  position              the layer's displacement by the large relief (high tier, dense mesh): positionNode;
//  colour                march the relief, then the body colour and the optics at the point found (the layers' or
//                        lattice's normal, the fibres' direction, the film's thickness), turned into view space; the
//                        layer's wear: the colour set in setupDiffuseColor (three's shadow pass reads colorNode's
//                        alpha), roughnessNode (the polished face's, roughened where the face is natural);
//  normal                tilted by the relief's slope: normalNode; occlusion in the hollows: aoNode;
//  lights                a lighting model (three's PhysicalLightingModel): each direct light adds the kind's flash
//                        (gmFlash) as a specular term, after three's own, so it moves with the light; diffuse light
//                        wraps past the shadow line and glows through thin parts for translucent kinds (Green,
//                        GPU Gems 2004, ch. 16; Barre-Brisebois & Bouchard, GDC 2011, as for jade); the room's light
//                        adds the flash once more along the mirror direction, so the stone is not dead between lamps
//                        (V1's lights_fragment_maps patch: here in the indirect specular, before the occlusion, as
//                        V1's came before aomap_fragment); the relief's self-shadow on the key light.
// The bands and cells the relief and the colour share are evaluated once at the marched point (gmAt), in the fragment's
// main function, and handed to both (V1's one-entry cache), through the depth layer's depthBeginWith.
// Cost per pixel: one evaluation of the relief at the marched point and one for the cavity (2 octave sums and, for
// opal, labradorite and malachite, an 8-cell search), the colour one more search and up to 3 fbm3f (opal and
// labradorite look again a little way inside: one more evaluation of the bands); then per light a pow and a few dot
// products (opal: 7 exps), and one lookup of the room. On the high tier the march and the self-shadow read the relief
// baked into a 3D map (depth/node-bake.ts). No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { gemParams, type GemStructure } from './params';
import { depthLayer } from '../depth/node-layer';
import { gemFns, type GemKind, type GemUniforms } from '../tsl/gem';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (TSL's typings do not follow a node through a layout function, so the functions are taken loosely typed)
const {
  uniform, float, vec4, normalize, length, dot, max, mix, clamp, smoothstep, pow, reflect, dFdx, dFdy, positionView, positionViewDirection,
  normalView, normalViewGeometry, faceDirection, transformNormalToView, diffuseColor, diffuseContribution, specularColor, specularF90,
  BRDF_Lambert, F_Schlick, pmremTexture, materialEnvIntensity, cameraViewMatrix,
} = TSL as N;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a gem structure to a node material, with the depth layer. */
export function gemNode(m: N, preset: MaterialPreset, base: string, rough0: number) {
  const st = preset.structure as GemStructure;
  const p = gemParams(st, base, rough0);
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: Record<string, N> = {
    uGmA: v4(p.v[0]), uGmB: v4(p.v[1]), uGmC: v4(p.v[2]), uGmD: v4(p.v[3]),
    uGmC0: uniform(new Color(p.colors[0])), uGmC1: uniform(new Color(p.colors[1])), uGmC2: uniform(new Color(p.colors[2])),
  };
  // (named, so every shader that calls the gem's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) n.setName(k);
  const f = gemFns(p.define as GemKind, u as unknown as GemUniforms);
  const layer = depthLayer(m, preset.depth, preset.wear, { height: f.gemHeight, id: `gem:${p.define}`, uniforms: u, space: 'object' });
  const fns = layer.fns;
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.gem = { uniforms: u };

  m.metalness = 0;
  if (p.sheen) { m.sheen = Math.max(m.sheen, p.sheen); m.sheenColor.set(p.colors[1]); m.sheenRoughness = 0.5; }

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const gmN = normalize(normalViewGeometry).mul(face).toVar('gmN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the mesh's own convexity, for chips and rubbed edges, and for the crevice on a natural face)
  const gmCurv = dot(dFdx(gmN), dx).add(dot(dFdy(gmN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('gmCurv');
  const gmPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('gmPx');
  const begun = fns.depthBeginWith(vP, normalize(layer.vDepthN).mul(face), gmPx, smoothstep(4.0, 16.0, gmCurv), positionViewDirection,
    (q: N) => f.gmAt(q, gmPx), (s: N) => s.get('h'));
  const dps = begun.d;
  const crevice = sat(max(dps.get('cav'), float(0.5).sub(gmCurv.mul(0.1))));
  const gm = f.gemColourOf(begun.shapes, dps.get('p'), gmPx, crevice, dps.get('n'), fns.dpToObject(positionViewDirection)).toVar('gm');
  // (the optics into view space, where three's lights are)
  const gmLn = normalize(transformNormalToView(gm.get('ln'))).toVar('gmLn');
  const gmT = normalize(transformNormalToView(gm.get('t'))).toVar('gmT');
  // (V1 handed the wear a metalness of its own and dropped it: the stone stays a dielectric)
  const worn = fns.depthWear(dps, gm.get('color'), gm.get('rough'), float(0.0)).toVar('gmWorn');
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);

  const flash = (L: N, V: N): N => f.gmFlash(L, V, gmLn, gmT, gm.get('tint'), gm.get('nd'), gm.get('play'));
  const C = u.uGmC, A = u.uGmA;
  class GemLight extends PhysicalLightingModel {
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
      const V = positionViewDirection, N0 = normalView, nl = N0.dot(L);
      // (the wrapped diffuse in place of three's N.L: what it lacks, wrap - N.L, added; then the light carried through
      // thin parts, seen against the light)
      const w = C.x.mul(0.7), wrapNL = sat(nl.add(w).div(w.add(1.0)));
      const brdf = BRDF_Lambert({ diffuseColor: diffuseContribution });
      const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: V.dot(L.add(V).normalize()).clamp() });
      reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(nl))).mul(brdf).mul(F.oneMinus()));
      reflectedLight.directDiffuse.addAssign(color.mul(brdf).mul(C.x.mul(2.1)).mul(pow(sat(dot(V, normalize(L.add(N0.mul(0.5))).negate())), 3.0)));
      // (the kind's flash, the lamp's colour times the lobe, faded in just past the shadow line)
      reflectedLight.directSpecular.addAssign(color.mul(sat(nl.mul(4.0))).mul(flash(L, V)));
    }
    indirectSpecular(builder: N) {
      super.indirectSpecular(builder);
      // (the room's light, from the mirror direction: the flash a soft panel behind the viewer would give. As three's
      // getIBLRadiance at roughness 0.4: the mirror direction bent a little toward the normal, read in the world)
      const env = m.envMap ?? builder.environmentNode?.value ?? null;
      if (!env) return;
      const V = positionViewDirection, N0 = normalView;
      const R = reflect(V.negate(), N0).toVar('gmR');
      const dir = vec4(normalize(mix(R, N0, 0.0256)), 0.0).mul(cameraViewMatrix).xyz;
      const room = pmremTexture(env, dir, float(0.4)).rgb.mul(materialEnvIntensity);
      builder.context.reflectedLight.indirectSpecular.addAssign(flash(R, V).mul(room).mul(0.25).div(A.z.mul(0.016).add(0.05)));
    }
  }
  m.setupLightingModel = function (this: N) {
    return new GemLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
