// The textile's harness for node materials (WebGPU): what V1's textile/material.ts (addTextile) did, registered for
// `structure.type` "textile" by the textile entry. Corduroy, felt, lace, tulle, sequins, embroidery, quilting and terry
// (tsl/textile.ts), read in the cloth's UVs as the woven cloth is (fabric/node.ts), so the same simulated drape
// (fabric/cloth.ts) hangs them; their relief and wear drawn by the shared depth layer (depth/node-layer.ts,
// tsl/depth.ts). V1's patches into three's shader, and what each is here:
//  vertex                 the layer's displacement (a quilt's pillows, felt's lumps) where the mesh is dense:
//                         positionNode, set by the layer;
//  after the normal       march the relief (high tier), the cloth evaluated once at the point found (txAt, the shapes
//                         the height and the colour share), the layer's wear over it (set after three's own colour in
//                         setupDiffuseColor: three's shadow pass reads colorNode's alpha and would build the whole
//                         march into the shadow's shader); the net's holes cut out (maskNode at the marched point;
//                         maskShadowNode, the unmarched one, for the shadow pass, as V1's layer cut); the normal
//                         tilted by the relief (normalNode); a pile darkened looked straight into, bright at a slant
//                         (as velvet's: Ashikhmin, Premoze & Shirley, SIGGRAPH 2000), loose fibres glowing at the
//                         silhouette (asperity scattering: Koenderink & Pont, "The Secret of Velvety Skin", 2003);
//  roughness, metalness   the cloth's own (sequins are metal), worn by the layer: roughnessNode, metalnessNode;
//  lights                 a lighting model (three's PhysicalLightingModel, its per-light term extended): self-shadow
//                         toward the key light (the layer); light through a thin net lit from behind (the thin-slab
//                         case of Jensen et al., "A Practical Model for Subsurface Light Transport", SIGGRAPH 2001,
//                         reduced to a Lambert term on the back face);
//  after the material     the highlight stretched along the fibres or floss (three's own anisotropy setup skipped and
//                         the frame set from the cloth, as fabric/node.ts does); the fibres' specular colour and F90
//                         (setupSpecular); their sheen (sheenNode).
// The UVs' frame is worked out per pixel from the derivatives (Schüler, "Normal Mapping without Precomputed Tangents",
// ShaderX5 2006) in the fragment's main scope, as fabric/node.ts does; V1 read three's tangent frame, which on a mesh
// without tangents three also made from the derivatives.
// Not as V1 (the shared layer has no option for them, as for the woven cloth; see fabric/node.ts):
//  - the back face does not see the large relief inverted (V1's DP_MACRO_SIGN txSide);
// Cost per pixel: one evaluation of txAt at the marched point shared by the height and the colour (V1 made four), 2
// more of textileHeight for the relief's slope (the costs are in tsl/textile.ts); on the high tier some 25 taps of the
// relief baked into a 2D map over the UVs. No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec2, vec3, vec4, uv, clamp, normalize, length, dot, max, min, mix, sqrt, cross,
  dFdx, dFdy, fwidth, diffuseColor, screenCoordinate, materialRoughness, materialSheen, metalness,
  positionView, positionViewDirection, normalViewGeometry, normalView, faceDirection,
  anisotropy, anisotropyT, anisotropyB, alphaT, roughness, specularColor, specularColorBlended, specularF90,
  diffuseContribution, BRDF_Lambert,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import { depthLayer } from '../depth/node-layer';
import { textileFns, type TxKind, type TxUniforms } from '../tsl/textile';
import { textileParams, type TextileStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a textile structure to a node material made from the preset's surface (base: the surface's colour). */
export function textileNode(m: N, preset: MaterialPreset, base: string) {
  const st = preset.structure as TextileStructure, depth = preset.depth ?? {};
  const p = textileParams(st, base);
  const kind: TxKind = p.defines.includes('TX_LACE') ? 'lace' : (({ TX_CORD: 'corduroy', TX_FELT: 'felt', TX_NET: 'tulle', TX_SEQ: 'sequins', TX_EMB: 'embroidery', TX_QUILT: 'quilted', TX_TERRY: 'terry' } as Record<string, TxKind>)[p.defines[0]] ?? 'felt');
  const v4 = (a: number[]) => uniform(new Vector4(...(a as [number, number, number, number])));
  const u = {
    ...Object.fromEntries(p.v.map((v, i) => [`uTx${'ABC'[i]}`, v4(v)])),
    ...Object.fromEntries(p.colors.map((c, i) => [`uTxK${i}`, uniform(new Color(c))])),
  } as unknown as TxUniforms;
  // (named, so every shader that calls the textile's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const fns = textileFns(kind, u), net = fns.net, trans = (st.translucency ?? 0) > 0;
  const layer = depthLayer(m, depth, preset.wear ?? {}, {
    height: fns.textileHeight, id: `textile:${kind}`, uniforms: u as unknown as Record<string, { value: unknown }>, space: 'uv',
    vpos: vec3(uv(), 0.0), toSpace: (x: N) => normalize(x), fromSpace: (g: N) => g, density: () => p.density,
    // (the cavity ring's least radius 0.3 of a feature, as V1's DP_RING)
    ring: float(0.3).div(u.uTxA.x),
  });
  const dfns = layer.fns, du = dfns.uniforms as N;
  Object.assign(m.userData.depth.uniforms, u);
  const amount = (depth.amount ?? 0.5) * 2, uDepth = du.uDepth.value as Vector4;
  uDepth.x = p.depth[0] * amount * (depth.macro ?? 1);
  uDepth.y = p.depth[1] * amount * (depth.micro ?? 1);
  // (more parallax steps than a solid's: the pile and loops are steep, seen at a slant on every fold)
  uDepth.z *= 1.5;

  m.anisotropy = 1;
  if (!m.sheen) { m.sheen = 1; m.sheenColor.set(0x000000); m.sheenRoughness = 0.5; }

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const vP = layer.vDepthP, face = faceDirection;
  const txN = normalize(normalViewGeometry).mul(face).toVar('txN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the footprint's long axis held to three times its short one, as cloth's is, so a fold seen edge-on keeps its detail)
  const txUv = vP.xy, p0 = length(dFdx(txUv)), p1 = length(dFdy(txUv));
  const txPx = min(max(p0, p1), min(p0, p1).mul(3.0)).toVar('txPx');
  // (the UVs' frame in view space: Schüler 2006)
  const du1: N = dFdx(txUv), du2: N = dFdy(txUv);
  const c1 = dy.cross(txN), c2 = txN.cross(dx);
  const Tv = c1.mul(du1.x).add(c2.mul(du2.x)), Bv = c1.mul(du1.y).add(c2.mul(du2.y));
  const kk = max(max(dot(Tv, Tv), dot(Bv, Bv)), 1e-20).inverseSqrt();
  const Tk = Tv.mul(kk).toVar('txT'), Bk = Bv.mul(kk).toVar('txB');
  const toUv = (x: N): N => normalize(vec3(dot(Tk, x), dot(Bk, x), dot(txN, x)));
  const fromUv = (g: N): N => Tk.mul(g.x).add(Bk.mul(g.y)).add(txN.mul(g.z));
  const eye = toUv(positionViewDirection).toVar('txEye');
  // (the cloth evaluated once at the marched point; the height and the colour both made from it)
  const begun = dfns.depthBeginWith(vP, vec3(0.0, 0.0, 1.0), txPx, float(0.0), eye, (q: N) => fns.txAt(q.xy, txPx),
    (t: N) => vec2(t.get('mac').mul(0.5).add(0.5), t.get('h')));
  const dps = begun.d, tx = begun.shapes;
  const rough0 = sqrt(sqrt(materialRoughness.pow(4.0).mul(0.5).add(tx.get('rough').pow(4.0).mul(0.5))));
  const worn = dfns.depthWear(dps, tx.get('color'), rough0, tx.get('metal'));
  const nrm = normalize(fromUv(dfns.depthNormal(dps, vec3(0.0, 0.0, 1.0)))).toVar('txNr');
  const V = positionViewDirection, nv = sat(dot(nrm, V)).toVar('txNV');
  // (a pile: face-on the eye looks down between the fibres, at a slant it sees their lit flanks; V1 skipped this with
  // no pile, and each term is a mix by the pile, so here it is simply worked out)
  const pile = tx.get('pile'), flank = float(1.0).sub(nv).toVar('txFlank');
  let look: N = vec3(worn.get('color')).mul(mix(1.0, flank.mul(flank).mul(1.4).mul(float(1.0).sub(flank.mul(0.35))).add(0.3), pile));
  const glow = mix(1.0, flank.mul(flank).mul(1.6).add(0.15), pile).toVar('txGlow');
  look = look.mul(u.uTxA.z.mul(0.5).mul(flank.mul(flank)).add(1.0)).toVar('txLook');

  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(look, diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = nrm;
  m.aoNode = dps.get('ao').add(layer.touch);
  if (net) {
    // (the net's holes: the eye and the light pass through; the shadow pass cuts them at the unmarched point, as V1's
    // layer did, so it does not build the march)
    const dither = fns.txDither(screenCoordinate.xy);
    m.maskNode = tx.get('cover').add(layer.touch).greaterThanEqual(dither);
    const g: N = fwidth(vP.xy);
    m.maskShadowNode = fns.txCover(vP.xy, max(g.x, g.y)).add(layer.touch).greaterThanEqual(dither);
  }
  // (fibres are matte with a soft sheen unless lustrous; a pile hides the ground's gloss; sequins keep a metal's)
  const lustre = (u.uTxB as N).y, metal = tx.get('metal');
  const setupSpecular = m.setupSpecular;
  m.setupSpecular = function (this: N, ...args: N[]) {
    setupSpecular.apply(this, args);
    const k = float(1.0).sub(pile);
    specularColor.assign(mix(specularColor.mul(lustre.mul(0.6).add(0.5)).mul(k), specularColor, metal));
    specularF90.assign(specularF90.mul(mix(lustre.mul(0.4).add(0.6).mul(k), 1.0, metal)));
    specularColorBlended.assign(mix(specularColor, diffuseColor.rgb, metalness));
  };
  m.sheenNode = materialSheen.add(sqrt(look).mul(u.uTxA.z.mul(0.45)).mul(float(1.0).sub(metal))).mul(max(glow, 0.0));
  // (the highlight stretched along the fibres or floss)
  const setupVariants = m.setupVariants;
  m.setupVariants = function (this: N, builder: N) {
    this.anisotropy = 0;
    setupVariants.call(this, builder);
    this.anisotropy = 1;
    const fib = Tk.mul(tx.get('fibre').x).add(Bk.mul(tx.get('fibre').y));
    const b: N = normalize(fib.sub(normalView.mul(dot(fib, normalView))).add(1e-5)).toVar();
    anisotropyB.assign(b);
    anisotropyT.assign(cross(normalView, b));
    anisotropy.assign(tx.get('aniso'));
    alphaT.assign(mix(roughness.pow2(), 1.0, tx.get('aniso').pow2()));
  };

  // The lights: three's physical model, its per-light term given the self-shadow and the light through the sheet.
  class TextileLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light casting the stage's shadow, or the first one)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(dfns.depthShadow(dps, toUv(L)));
      }
      super.direct({ ...data, lightColor: color }, builder);
      // (each direct light on the far side of the cloth passes a share through, diffused)
      if (trans) reflectedLight.directDiffuse.addAssign(color.mul(u.uTxC.y).mul(sat(dot(normalView, L).negate())).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })));
    }
  }
  m.setupLightingModel = function (this: N) {
    return new TextileLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer, fns };
}
