// The organic harness for node materials (WebGPU): what V1's organic/material.ts (addOrganic) did, for leaves,
// petals and fruit skin (scales have their own, organic/scales-node.ts), on a MeshPhysicalNodeMaterial, with
// tsl/organic.ts in place of the GLSL. Built as living/node.ts is (its worked example). V1's patches into three's
// shader, and what each became:
//  vertex                 the UVs and the object-space position passed on: three's uv() and positionGeometry, which
//                         it passes as varyings itself;
//  after the base colour  ogLeaf, ogPetal or ogFruit, evaluated once in the fragment's main function: the colour set in
//                         setupDiffuseColor (three's shadow pass reads colorNode's alpha, and would build the pattern
//                         into the shadow's shader to get a 1);
//  roughness              scaled by the pattern's (veins and pits are duller than the cuticle between): roughnessNode;
//  after the normal       tilted by the height's screen-space slope (Mikkelsen 2010, solidBump): normalNode; then the
//                         parts that change with the angle of view (velvet, bloom), worked out from that normal in the
//                         colour, the roughness and the sheen (sheenNode);
//  each direct light      and before transmission: a lighting model (three's PhysicalLightingModel, its per-light term
//                         extended) adds the light reaching the far side (sheets) or just past the shadow line (fruit),
//                         through the pattern's `back` and in its `tint`, to the diffuse light, as V1 added it to
//                         totalDiffuse.
// Thin-sheet translucency of leaves and petals follows Habel, Kusternig & Wimmer, "Physically Guided Real-Time
// Leaf Rendering" (Graphite 2007): a thin blade transmits light diffusely, so what a light behind gives the side one
// sees is a Lambert term on the back, max(0, -N.L), times the blade's transmittance; their transmittance comes from
// a measured thickness map, here from the vein pattern (veins are thicker and show dark against a lit blade).
// Fruit's warmth under the skin is wrap lighting's extra band past the terminator (Green, GPU Gems 2004, ch. 16).
// Velvet petals: the conical epidermal cells scatter towards grazing angles and look soft face-on, which is the
// asperity scattering of Koenderink & Pont, "The Secret of Velvety Skin" (2003): three's Charlie sheen (Estevez &
// Kulla 2017) plus a body colour that deepens face-on and lifts towards the silhouette, as the weave's pile does.
// A plum's bloom is a layer of wax rods: pale, rough and brighter towards grazing (the same asperity idea), its cover
// patchy where it has been rubbed off.
// Cost per pixel: the pattern (see tsl/organic.ts: at most 2 two-dimensional Worley searches, or 1 cell3 and an
// fbm3f), a bump from screen-space derivatives, a few arithmetic lines per light. No textures, no extra passes.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec2, vec4, uv, positionGeometry, positionView, positionViewDirection, normalViewGeometry, faceDirection,
  diffuseColor, materialRoughness, materialSheen, normalize, length, dot, max, mix, clamp, dFdx, dFdy,
} from 'three/tsl';
import type { OrganicStructure } from '../organic';
import { organicParams } from './params';
import { ogLeaf, ogPetal, ogFruit } from '../tsl/organic';
import { solidBump } from '../tsl/living';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a leaf, petal or fruit structure to a node material. `base` is the surface's colour. */
export function organicNode(m: N, st: OrganicStructure, base: string) {
  const p = organicParams(st, base);
  const u: Record<string, N> = { uOgA: uniform(new Vector4(...p.a)), uOgB: uniform(new Vector4(...p.b)) };
  p.colors.forEach((c, i) => { u[`uOgC${i}`] = uniform(new Color(c)); });
  for (const [k, n] of Object.entries(u)) n.setName(k);
  // (the studio's inspector updates these as V1's uniforms)
  m.userData.organic = { uniforms: u };
  // (for the opt-in scattering pass, core/scatter: how far light spreads under the surface, in the glow colour, in units
  // of the fitted specimen (radius 1): a 100 mm blade under a millimetre (0.005 to 0.02), a 50 mm fruit's flesh 2 to 5
  // mm (0.08 to 0.2) by the translucency; plain data, read only when that pass runs)
  m.userData.scatter = { width: (p.sheet ? 0.005 + 0.015 * p.a[2] : 0.08 + 0.2 * p.a[2]), tint: p.colors[3] };
  if (p.sheen) { m.sheen = Math.max(m.sheen, p.sheen); m.sheenColor.set(p.sheenColor); m.sheenRoughness = st.type === 'petal' ? 0.35 : 0.8; }
  const fn = { leaf: ogLeaf, petal: ogPetal, fruit: ogFruit }[st.type as 'leaf'];

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the pattern, once.
  const vUv: N = uv(), vP: N = positionGeometry;
  const ogPx = vec2(max(length(dFdx(vUv)), length(dFdy(vUv))), max(length(dFdx(vP)), length(dFdy(vP)))).toVar('ogPx');
  const og = fn(vUv, vP, ogPx, u.uOgA, u.uOgB, u.uOgC0, u.uOgC1, u.uOgC2, u.uOgC3, u.uOgC4).toVar('og');
  // (for the same opt-in pass: a sheet's own thickness, which its mesh does not have, in the same units (the 100 mm
  // blade is 2 long, so 50 mm to the unit). A leaf's lamina 0.25 mm (most species lie between 0.1 and 0.7 mm: Poorter
  // et al., "Causes and consequences of variation in leaf mass per area", New Phytologist 182, 2009), a rose petal
  // 0.12 mm (110 to 120 micrometres in the middle of a Rosa rugosa petal: Sulborska, Weryszko-Chmielewska & Chwil,
  // "Micromorphology of Rosa rugosa Thunb. petal epidermis secreting fragrant substances", Acta Agrobotanica 65(4),
  // 2012; the figure was taken from quotations of the paper, which could not be opened to check it, and a garden
  // rose's petal may be thicker: the same authors found R. x damascena's the thickest of four species). Thicker where
  // the pattern lets less through, up to six times (a midrib is several times its lamina). Plain data, read only when
  // that pass runs)
  if (p.sheet) m.userData.scatter.thick = float(st.type === 'petal' ? 0.0024 : 0.005).mul(u.uOgA.z).div(max(og.get('back'), u.uOgA.z.div(6.0), 1e-4));
  // (the surface's own normal, turned to the side seen, as V1's geometryNormal; then bent by the pattern's height)
  const ogGeo = normalize(normalViewGeometry).mul(faceDirection).toVar('ogGeo');
  const ogN = solidBump(ogGeo, positionView, og.get('height')).toVar('ogN');
  const ogNV = sat(dot(ogN, positionViewDirection));
  const bloom = og.get('bloom');
  // (what changes with the angle of view: a velvet petal deepens face-on and lifts toward the silhouette; a plum's
  // bloom is pale and brighter toward grazing)
  let colour: N = og.get('color');
  if (st.type === 'petal') colour = colour.mul(mix(float(1.0), ogNV.oneMinus().pow2().mul(1.3).add(0.55), bloom));
  else if (st.type === 'fruit') colour = mix(colour, u.uOgC2.mul(ogNV.oneMinus().pow2().mul(0.65).add(0.35)), bloom.mul(0.6));
  const ogColour = colour.toVar('ogColour');
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(ogColour, diffuseColor.a)); };
  const rough = sat(materialRoughness.mul(og.get('rough')));
  m.roughnessNode = st.type === 'fruit' ? mix(rough, 0.7, bloom) : rough;
  m.normalNode = ogN;
  if (st.type === 'fruit' && p.sheen) m.sheenNode = materialSheen.mul(bloom);

  // The lights: three's physical model, each direct light also gathered on the far face (sheets) or in the band just
  // past the shadow line that wrap lighting would add (bodies), and given back through `back` in `tint`.
  const through = og.get('tint').mul(og.get('back')).mul(0.3 / Math.PI);
  class OrganicLight extends PhysicalLightingModel {
    direct(data: N, builder: N) {
      super.direct(data, builder);
      const nl = dot(ogGeo, data.lightDirection);
      const gather = p.sheet ? sat(nl.negate()) : max(sat(nl.add(0.6).div(1.6)).sub(sat(nl)), 0.0);
      data.reflectedLight.directDiffuse.addAssign(data.lightColor.mul(gather).mul(through));
    }
  }
  m.setupLightingModel = function (this: N) {
    return new OrganicLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u };
}
