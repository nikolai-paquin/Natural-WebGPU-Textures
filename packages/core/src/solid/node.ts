// The solid harness for node materials (WebGPU): what V1's solid/material.ts (addSolid) did, for stone, wood and
// metal (tsl/solid.ts, with stone's newer parts in tsl/earth.ts and metal's in tsl/forge.ts), worked out per pixel from
// the point in the object's own coordinates, so the pattern is fixed to the object, has no seams and needs no UVs, with
// their relief and wear drawn by the shared depth layer (depth/node-layer.ts) from each structure's height:
//  position              the layer's displacement by the large relief (high tier, dense mesh): positionNode;
//  colour                march the relief, then stone(), wood() or metal() at the point found, given the pixel's
//                        footprint and the relief's cavity, the newer metals' parts, and the wear over them: the
//                        colour set in setupDiffuseColor, roughnessNode, metalnessNode;
//  normal                tilted by the relief's slope: normalNode; occlusion in the hollows: aoNode;
//  lights                a lighting model (three's PhysicalLightingModel, its per-light term extended): the layer's
//                        self-shadow on the key light; marble's subsurface softness as wrap lighting (Green,
//                        "Real-Time Approximations to Subsurface Scattering", GPU Gems 2004, ch. 16: the diffuse
//                        term from (N.L + w) / (1 + w) instead of N.L, so light reaches a little past the shadow
//                        line, as it does where it scatters a few millimetres into the stone); a translucent stone's
//                        (jade, alabaster) light let through toward the viewer (Barré-Brisebois & Bouchard,
//                        "Approximating Translucency for a Fast, Cheap and Convincing Subsurface Scattering Look",
//                        GDC 2011: the view against the light bent by the normal, raised to a power, with a constant
//                        thickness);
//  grain, brushing       wood's and metal's highlight drawn out across the grain or the brushing (three's anisotropic
//                        GGX, its frame turned per pixel from the solid's direction).
// The shapes the relief and the colour share (veins' warp, cleft, crystals, dimples, grooves, the newer parts) are
// evaluated once at the marched point, in the fragment's main function, and handed to both (V1's one-entry caches).
// Cost per pixel (an fbm3f is 5 vnoise3, a vnoise3 8 hashes, an 8-cell search 32): the colour, marble 4 fbm3f;
// granite 1 fbm3f and a search; slate 3 fbm3f and a vnoise3; wood 3 fbm3f and 5 vnoise3; metal up to 3 fbm3f,
// 4 vnoise3 and a search; plus the depth layer's evaluation of the shapes at the marched point and, on the high tier,
// the cavity's second look and some 20 taps of the relief baked into a 3D map over the mesh's box (tsl/depth.ts).
// No extra passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec4, transformNormalToView, anisotropy, anisotropyT, anisotropyB, alphaT, roughness, cross, mix, diffuseColor,
  normalize, length, dot, max, clamp, smoothstep, pow, dFdx, dFdy, positionView, positionViewDirection, normalView, normalViewGeometry,
  faceDirection, diffuseContribution, specularColor, specularF90, BRDF_Lambert, F_Schlick,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import type { SolidStructure } from '../solid';
import { solidParams } from './params';
import { depthLayer } from '../depth/node-layer';
import type { DepthFns } from '../tsl/depth';
import { solidFns, type SolidUniforms } from '../tsl/solid';
import * as earth from '../tsl/earth';
import * as forge from '../tsl/forge';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a stone, wood or metal structure to a node material, with the depth layer. */
export function solidNode(m: N, preset: MaterialPreset, base: string, rough0: number) {
  const st = preset.structure as SolidStructure, type = st.type;
  const p = solidParams(st, base, rough0);
  const ex = p.ex, exDefs = (ex?.defines ?? []).filter((d) => d !== 'ST_X'), mx = p.mx, mxDefs = (mx?.defines ?? []).filter((d) => d !== 'MT_X');
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: Record<string, N> = {
    uSolidC0: uniform(new Color(p.colors[0])), uSolidC1: uniform(new Color(p.colors[1])),
    uSolidC2: uniform(new Color(p.colors[2])), uSolidC3: uniform(new Color(p.colors[3])),
    uSolidA: v4(p.a), uSolidB: v4(p.b), uSolidD: v4(p.d), uSolidWrap: uniform(p.wrap),
  };
  if (ex) {
    'EFGHIJ'.split('').forEach((k, i) => { u[`uSt${k}`] = v4(ex.v[i]); });
    ex.colors.forEach((c, i) => { u[`uStK${i}`] = uniform(new Color(c)); });
  }
  if (mx) {
    'EFGH'.split('').forEach((k, i) => { u[`uMt${k}`] = v4(mx.v[i]); });
    u.uMtK0 = uniform(new Color(mx.colors[0]));
  }
  // (named, so every shader that calls the solid's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) n.setName(k);
  const ctx: { depth?: DepthFns } = {};
  // (wood's raised grain reads the layer's weathering, uWearE: asked for when the height is built, once the layer is)
  const f = solidFns(type, u as unknown as SolidUniforms, { ex: exDefs, mx: mxDefs, parts: { earth, forge }, wearE: () => ctx.depth!.uniforms.uWearE });
  // (hammered metal still mostly bare: its bright dimples show a screen-space slope's blocks, so it pays for the exact
  // one; under a matte patina they do not show; a mirror-polished metal, chrome, and gold leaf's fine seams and creases
  // show them too)
  const hm = st as { hammer?: number; patina?: number; leaf?: number };
  const smooth = type === 'metal' && (((hm.hammer ?? 0) > 0 && (hm.patina ?? 0) < 0.5) || rough0 < 0.12 || (hm.leaf ?? 0) > 0);
  const id = `solid:${type}${exDefs.length ? `-${exDefs.join('')}` : ''}${mxDefs.length ? `-${mxDefs.join('')}` : ''}`;
  const layer = depthLayer(m, preset.depth, preset.wear, { height: f.height, ringHeight: f.ringHeight, id, uniforms: u, space: 'object', smooth });
  const fns = (ctx.depth = layer.fns);
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.solid = { uniforms: u };

  const aniso = type !== 'stone';
  if (aniso) m.anisotropy = 1;
  if (p.clearcoat && !m.clearcoat) { m.clearcoat = p.clearcoat; m.clearcoatRoughness = 0.06; }

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const sdN = normalize(normalViewGeometry).mul(face).toVar('sdN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the mesh's own convexity, for chips and rubbed edges: a slab's rounded edge is convex, its face is not)
  const sdCurv = dot(dFdx(sdN), dx).add(dot(dFdy(sdN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('sdCurv');
  const sdPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('sdPx');
  const nObj = normalize(layer.vDepthN).mul(face), edge = smoothstep(4.0, 16.0, sdCurv);
  // (a relief panel's levels, cavity and tool mask, the mesh's `relief` attribute: the layer reads it itself, per mesh,
  // where the mesh has it, as V1 did)
  const begun = fns.depthBeginWith(vP, nObj, sdPx, edge, positionViewDirection, (q: N) => f.at(q, sdPx), f.heightOf);
  const dps = begun.d;
  const crevice = sat(max(dps.get('cav'), float(0.5).sub(sdCurv.mul(0.1)))).toVar('sdCrevice');
  const nv = sat(dot(sdN, positionViewDirection));
  const sd = f.colourOf(begun.shapes, dps.get('p'), sdPx, crevice, nv, dps.get('rub')).toVar('sd');
  const worn = fns.depthWear(dps, sd.get('color'), sd.get('rough'), sd.get('metal'));
  // (the colour is set after three's own, not as colorNode: three's shadow pass reads colorNode's alpha, and would
  // build the whole march and colour into the shadow's shader to get a 1)
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);

  const wrap = p.wrap > 0, glowK = ex?.translucency ? ex.translucency * 4 : 0;
  // (for the opt-in scattering pass, core/scatter: a translucent stone (jade) spreads light some 5 mm on a 50 mm piece)
  if (glowK) m.userData.scatter = { width: 0.25 * ex!.translucency, tint: base };
  // The lights: three's physical model, its per-light term given the self-shadow and the solid's wrap and glow.
  class SolidLight extends PhysicalLightingModel {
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
      if (!wrap) return;
      // (the wrapped diffuse in place of three's N.L: what it lacks, wrap - N.L, added)
      const nl = normalView.dot(L), w = u.uSolidWrap;
      const wrapNL = sat(nl.add(w).div(w.add(1.0)));
      const brdf = BRDF_Lambert({ diffuseColor: diffuseContribution });
      const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(L.add(positionViewDirection).normalize()).clamp() });
      reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(nl))).mul(brdf).mul(F.oneMinus()));
      if (glowK) {
        const thru = pow(sat(positionViewDirection.dot(L.add(normalView.mul(0.5)).normalize().negate())), 3.0);
        reflectedLight.directDiffuse.addAssign(color.mul(brdf).mul(glowK).mul(thru));
      }
    }
  }
  // (grain and brushing: three's anisotropic GGX with its frame from the solid's direction, not from tangents the
  // meshes do not carry: three's own anisotropy setup is skipped and the frame set here, as V1 did after
  // lights_physical_fragment; three stretches its highlight along anisotropyT, across the grain or the brushing)
  if (aniso) {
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
  }
  m.setupLightingModel = function (this: N) {
    return new SolidLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
