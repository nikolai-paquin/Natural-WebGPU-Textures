// The weave's harness for node materials (WebGPU): what V1's fabric/material.ts (addWeave) did, registered for
// `structure.type` "weave" by the fabric entry. The cloth's yarns (tsl/weave.ts or tsl/knit.ts) and the cloth around
// them (tsl/cloth.ts) give one height field to the shared depth layer (depth/node-layer.ts, tsl/depth.ts), read in the
// cloth's UVs: the yarns are its fine relief, marched with parallax and self-shadow up close so they stand above the
// gaps and shade each other, darkened in the hollows between them; the creases, pressed folds and hem are its large
// relief, moved into the mesh where it is dense enough (the simulated cloth and the swatch are) so they catch a raking
// light. V1's patches into three's shader, and what each is here:
//  vertex                the layer's displacement, the height read at the UV: positionNode, set by the layer;
//  after the normal      march the relief (high tier), the yarns and marks evaluated once at the point found
//                        (clShapes), their colour, the cloth's and the layer's wear over it (set after three's own
//                        colour in setupDiffuseColor: three's shadow pass reads colorNode's alpha and would build the
//                        whole march into the shadow's shader); the open gaps and the fray cut out (maskNode at the
//                        marched point; maskShadowNode, the unmarched one, for the shadow pass, as V1's layer cut);
//                        the normal tilted by the relief (normalNode); a pile looked straight into darkened;
//  lights                a lighting model (three's PhysicalLightingModel, its per-light term extended): self-shadow
//                        toward the key light (the layer); light through the sheet from behind (translucency);
//  after the material    the anisotropic highlight aimed along the fibres (three's own anisotropy setup skipped and
//                        the frame set from the yarns, as living/node.ts does); the fibres' own specular colour and
//                        F90 (setupSpecular); their sheen and lustre (sheenNode); a pile's clear coat taken away.
// The UVs' frame is worked out per pixel from the derivatives (Schüler, "Normal Mapping without Precomputed Tangents",
// ShaderX5 2006) in the fragment's main scope, as sheet/node.ts does, so any mesh with UVs will do; V1 read three's
// tangent frame, which on a mesh without tangents three also made from the derivatives.
// Velvet's pile follows the inverted, grazing-bright distributions of Ashikhmin, Premoze & Shirley, "A Microfacet-based
// BRDF Generator" (SIGGRAPH 2000), as the "Charlie" sheen of Estevez & Kulla (2017) already in three does; the pile here
// adds the matching darkening of the body colour seen face-on, where the eye looks down between the fibres, and takes
// away the woven ground's specular and Fresnel entirely (a pile has no smooth face to mirror anything).
// Pile and loose fibres also brighten towards the silhouette by asperity scattering: Koenderink & Pont, "The Secret of
// Velvety Skin", Machine Vision and Applications 2003. Brushed velvet leans its pile one way in patches.
// Translucency: a thin sheet lit from behind passes some of the light through, diffused (the thin-slab case of
// Jensen et al.'s subsurface model, "A Practical Model for Subsurface Light Transport", SIGGRAPH 2001, reduced to a
// Lambert term on the back face), so a fold lit from behind glows in the yarn's colour.
// Fading (denim): the ring-dyed indigo rubs off first on the ridges of creases and folds and on the high yarns; folds
// of the hanging cloth are found from the screen-space change of the normal against the change of position.
//
// The render target V1 used is the depth layer's baked relief (a 2D map over the UVs, about eight texels a yarn),
// drawn by the layer's prepare() before the frame (stage.ts asks each material); prepare() here first sets the cloth's
// UV box and cut edges, which the height reads (the fray), so the bake sees them.
// Not as V1 (the shared layer has no option for them; see the report of the row that ported this):
//  - the back face does not see the large relief inverted (V1's DP_MACRO_SIGN clSide): where the mesh carries the
//    large relief (the drape) nothing is marched of it and the difference is only in the cavity's shading;
// Cost per pixel: as V1 less one evaluation of the yarns: the shapes evaluated once at the marched point and shared by
// the height and the colour, 2 more evaluations of clothHeight for the relief's slope; on the high tier the march, its
// self-shadow and the cavity's ring read the baked map, about 25 taps. Then up to 8 vnoise for wear and stray fibres.
// No passes besides the stage's shadow map, the relief's bake (and the fibre halo, fabric/fuzz-node.ts, if added).
import { Vector4, Color, PhysicalLightingModel, type BufferGeometry, type Mesh } from 'three/webgpu';
import {
  uniform, float, vec2, vec3, vec4, uv, clamp, normalize, length, dot, max, min, mix, sqrt, smoothstep, select, cross,
  dFdx, dFdy, fwidth, diffuseColor, screenCoordinate, materialRoughness, materialSheen, materialClearcoat, metalness,
  positionView, positionViewDirection, normalViewGeometry, normalView, faceDirection,
  anisotropy, anisotropyT, anisotropyB, alphaT, roughness, specularColor, specularColorBlended, specularF90,
  diffuseContribution, BRDF_Lambert,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import type { WeaveStructure } from '../weave';
import { weavePattern } from './pattern';
import { depthLayer } from '../depth/node-layer';
import { depthParams } from '../depth/params';
import { clothFns, type ClUniforms, type ClothOptions, type ClothFns } from '../tsl/cloth';
import { vnoise, fbm3f } from '../tsl/noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const KNITS: Record<string, number> = { stockinette: 1, rib: 2, garter: 3 };

/** What another entry adds to the woven cloth (the loom's): its yarns in place of the weave, its holes, its own
 * uniforms (named, so every shader that reads them declares them), and how much deeper the fine relief is than a plain
 * weave's. `id` names what it built (part of the bake's key). */
export interface WeaveNodeExtra {
  id: string;
  yarns?: ClothOptions['yarns'];
  cover?: ClothOptions['cover'];
  uniforms?: Record<string, N>;
  micro?: number;
}

/** The cloth as built for one material, kept on `material.userData.cloth` for the fibre halo (fabric/fuzz-node.ts). */
export interface ClothNode {
  uniforms: ClUniforms;
  fns: ClothFns;
  /** Declares every uniform the cloth's and the layer's functions read, in the stage it is added to. */
  touch: N;
  /** The mesh's position as the layer displaces it (for a second mesh drawn on the same geometry). */
  position: N;
  /** The point in the cloth (the UVs, as vec3(uv, 0)), a varying. */
  vDepthP: N;
}

// (each geometry's UV extent, measured once: where its cut edges are)
const boxes = new WeakMap<BufferGeometry, Vector4>();
function uvBox(g: BufferGeometry) {
  let b = boxes.get(g);
  if (!b) {
    const a = g.attributes.uv, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; a && i < a.count; i++) for (let k = 0; k < 2; k++) { const v = a.getComponent(i, k); lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }
    boxes.set(g, (b = a ? new Vector4(lo[0], lo[1], hi[0], hi[1]) : new Vector4(0, 0, 1, 1)));
  }
  return b;
}

/** Joins a weave structure to a node material made from the preset's surface (base: the surface's colour). */
export function weaveNode(m: N, preset: MaterialPreset, base: string, extra?: WeaveNodeExtra) {
  const w = preset.structure as WeaveStructure, wear = preset.wear ?? {}, depth = preset.depth ?? {};
  const warp = new Color(w.warpColor ?? base), weft = new Color(w.weftColor ?? w.warpColor ?? base);
  const knit = KNITS[w.pattern] ?? 0, T = w.threadsPerUnit, fading = Math.max(wear.fading ?? 0, w.wear ?? 0);
  const v = (x: number | undefined) => x ?? 0;
  // (what is built: only what the preset uses, as V1's defines)
  const o: ClothOptions = {
    knit, crumple: !!w.crumple, pressed: !!w.pressed, open: !!w.openness && !knit, fray: !!(w.fray || w.hem) && !knit,
    pill: !!wear.pilling, pull: !!wear.threadPulls, yarns: extra?.yarns, cover: extra?.cover,
  };
  const fade = !!fading, trans = !!w.translucency, stray = !!(w.fuzz && w.fuzzLength), cuts = !!(o.open || o.fray || extra?.cover);
  const v4 = (a: number[]) => uniform(new Vector4(...(a as [number, number, number, number])));
  const u: ClUniforms = {
    uWeavePattern: v4(knit ? [1, 1, 0, 1] : weavePattern(w)),
    uWeaveThreads: uniform(T),
    uWeaveWarp: uniform(warp),
    uWeaveWeft: uniform(weft),
    uWeaveFleck: uniform(new Color(w.fleckColor ?? w.weftColor ?? w.warpColor ?? base)),
    // (open cloth: the yarns as narrow as the holes between them, tsl/cloth.ts's clCover)
    uWeaveShape: v4([w.relief ?? 0.5, Math.max(w.gap ?? 0, 0.8 * v(w.openness)), v(w.irregularity), v(w.twist)]),
    uWeaveFibre: v4([v(w.fuzz), v(w.variation), v(w.lustre), v(w.pile)]),
    uCloth: v4([v(w.crumple), v(w.pressed), v(w.openness), v(w.translucency)]),
    uClothEdge: v4([v(w.fray), v(w.hem), v(w.fuzzLength), 0]),
    uClothBox: v4([0, 0, 1, 1]),
    uClothSides: v4([0, 0, 0, 0]),
    uClothWear: v4([fading, v(wear.pilling), v(wear.threadPulls), 0]),
  };
  // (named, so every shader that calls the cloth's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const fns = clothFns(o, u);
  const flags = `${knit}${['crumple', 'pressed', 'open', 'fray', 'pill', 'pull'].map((k) => (o[k as keyof ClothOptions] ? 1 : 0)).join('')}`;
  const own = { ...u, ...(extra?.uniforms ?? {}) } as Record<string, { value: unknown }>;
  // (the baked map: about eight texels across each yarn, so the march sees the yarns' crowns and the gaps between)
  const layer = depthLayer(m, depth, wear, {
    height: fns.clothHeight, id: `weave:${flags}${extra ? `:${extra.id}` : ''}`, uniforms: own, space: 'uv',
    vpos: vec3(uv(), 0.0), toSpace: (x: N) => normalize(x), fromSpace: (g: N) => g, density: () => 8 * T,
    // (the cavity ring's least radius a third of a yarn, as V1's DP_RING)
    ring: float(0.3).div(u.uWeaveThreads),
  });
  const dfns = layer.fns, du = dfns.uniforms as N;
  Object.assign(m.userData.depth.uniforms, own);
  // The relief's depths, in units of cloth: creases up to about 4 cm, yarns about half a yarn's width (at the depth
  // block's default amount; its macro and micro scale each); more parallax steps than stone's (yarns are steep, and
  // seen at a slant on every fold).
  const amount = (depth.amount ?? 0.5) * 2, uDepth = du.uDepth.value as Vector4;
  uDepth.x = 0.04 * amount * (depth.macro ?? 1);
  uDepth.y = ((knit ? 0.6 : 0.55) / T) * (0.1 + 0.9 * (w.relief ?? 0.5)) * amount * (depth.micro ?? 1) * (extra?.micro ?? 1);
  uDepth.z *= 1.5;
  // (the cut edges: the geometry's UV extent, and which of its edges are cut, from geometry.userData.clothEdges; set
  // before the layer's prepare, which bakes the relief that reads them)
  const prepare = m.userData.depth.prepare as (mesh: Mesh, r?: N) => unknown;
  m.userData.depth.prepare = (mesh: Mesh, r?: N) => {
    const g = mesh.geometry as BufferGeometry, sides = g?.userData?.clothEdges as number[] | undefined;
    if (g?.attributes) (u.uClothBox.value as Vector4).copy(uvBox(g));
    (u.uClothSides.value as Vector4).fromArray(sides ?? [0, 0, 0, 0]);
    return prepare(mesh, r);
  };

  // (anisotropy on makes three build the anisotropic highlight; its frame and strength are set per pixel below)
  m.anisotropy = 1;
  // (sheen always on, so loose fibres can add to it; a preset without sheen starts from none)
  if (!m.sheen) { m.sheen = 1; m.sheenColor.set(0x000000); m.sheenRoughness = 0.5; }

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const vP = layer.vDepthP, face = faceDirection;
  const clN = normalize(normalViewGeometry).mul(face).toVar('clN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the pixel's footprint in the cloth, its long axis held to at most three times its short one, as a GPU's anisotropic
  // texture filter holds its ratio: on a sharp fold seen edge-on the footprint is long across the fold only, and the
  // longest axis alone would fade the yarns and their relief to a flat, pale mean along the crease, a seam line)
  const clUv = vP.xy, clFw = fwidth(clUv).mul(u.uWeaveThreads).toVar('clFw');
  const px0 = length(dFdx(clUv)), px1 = length(dFdy(clUv));
  const clPx = min(max(px0, px1), min(px0, px1).mul(3.0)).toVar('clPx');
  const clFoot = min(max(clFw.x, clFw.y), min(clFw.x, clFw.y).mul(3.0)).toVar('clFoot');
  const clDiagW = fwidth(clUv.y.sub(clUv.x.mul(u.uWeavePattern.y)).mul(u.uWeaveThreads)).toVar('clDiagW');
  // (the UVs' frame in view space: Schüler 2006. toUv takes a view-space direction into it, fromUv takes one back)
  const du1: N = dFdx(clUv), du2: N = dFdy(clUv);
  const c1 = dy.cross(clN), c2 = clN.cross(dx);
  const Tv = c1.mul(du1.x).add(c2.mul(du2.x)), Bv = c1.mul(du1.y).add(c2.mul(du2.y));
  const kk = max(max(dot(Tv, Tv), dot(Bv, Bv)), 1e-20).inverseSqrt();
  const Tk = Tv.mul(kk).toVar('clT'), Bk = Bv.mul(kk).toVar('clB');
  const toUv = (x: N): N => normalize(vec3(dot(Tk, x), dot(Bk, x), dot(clN, x)));
  const fromUv = (g: N): N => Tk.mul(g.x).add(Bk.mul(g.y)).add(clN.mul(g.z));
  // (fading: how sharply the hanging cloth folds here, from the screen-space change of its normal)
  const curv = fade ? dot(dFdx(clN), dx).add(dot(dFdy(clN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).mul(face).toVar('clCurv') : null;
  const eye = toUv(positionViewDirection).toVar('clEye');
  // (the shapes evaluated once at the marched point; the height and the colour both made from them)
  const begun = dfns.depthBeginWith(vP, vec3(0.0, 0.0, 1.0), clPx, float(0.0), eye, (q: N) => fns.clShapes(q, clPx, clDiagW), (s: N) => s.get('hgt'));
  const dps = begun.d, sh = begun.shapes, clP = dps.get('p').xy;
  // (each step a new value, not an assignment: these nodes are built outside any function, where TSL has no stack)
  let col: N = vec3(sh.get('color')).toVar('clCol');
  if (o.fray) {
    // (the fringe: the crossing yarns hanging free, each a round thread; the hem's stitches a lighter thread)
    const fr = sh.get('fray');
    const th = select(fns.clEdge(clP).y.greaterThan(0.5), u.uWeaveWarp, u.uWeaveWeft);
    col = mix(col, th.mul(sqrt(max(float(1.0).sub(fr.z.mul(fr.z)), 0.0)).mul(0.5).add(0.5)), fr.x).toVar('clColF');
    col = mix(col, min(u.uWeaveWarp.mul(1.15).add(0.04), vec3(1.0)), sh.get('stitch')).toVar('clColH');
  }
  // (stray fibres lying across the yarns, catching the light)
  if (stray) col = mix(col, min(col.mul(1.4).add(0.05), vec3(1.0)), fns.clStray(clP.mul(u.uWeaveThreads), clFoot).mul(0.8)).toVar('clColS');
  if (o.pill) col = mix(col, u.uWeaveWarp.add(u.uWeaveWeft).mul(0.55).add(0.04), sh.get('pill').mul(0.6)).toVar('clColP');
  if (o.pull) col = col.mul(sh.get('pull').mul(0.25).add(1.0)).toVar('clColU');
  if (fade) {
    // Fading: pale on the creases' ridges and the folds' edges, on the high yarns, and in streaks along the warp.
    let ridge: N = (smoothstep as N)(6.0, 20.0, curv).add(smoothstep(0.55, 0.85, dps.get('h')).mul(0.7));
    if (o.crumple) ridge = ridge.add(smoothstep(0.15, 0.6, face.mul(u.uCloth.x).mul(sh.get('crumple'))).mul(1.4));
    const k = sat(u.uClothWear.x.mul(ridge).mul(vnoise(clP.mul(vec2(9.0, 30.0))).mul(0.9).add(0.45)));
    col = mix(col, mix(col, vec3(dot(col, vec3(0.3, 0.45, 0.25))), 0.3).mul(1.75).add(0.03), k).toVar('clColD');
  }
  const rough0 = sqrt(sqrt(materialRoughness.mul(materialRoughness).pow2().add(sh.get('spread'))));
  const worn = dfns.depthWear(dps, col, rough0, float(0.0));
  let look: N = vec3(worn.get('color')).toVar('clLook');
  if (depthParams(depth, wear).b[3] > 0) {
    // (a dry, chalky face: paler, greyer, matte patches rather than an even sheen)
    look = mix(look, vec3(dot(look, vec3(0.33))).mul(1.12).add(0.02), du.uWearB.w.mul(0.35).mul(smoothstep(0.4, 0.75, fbm3f(vec3(clP.mul(2.3), 1.0), clPx.mul(2.3))))).toVar('clLookF');
  }
  // The normal from the relief, in the UVs' frame, taken back to view space.
  const nRelief = normalize(fromUv(dfns.depthNormal(dps, vec3(0.0, 0.0, 1.0)))).toVar('clNr');
  // (V1 skips the pile's terms when there is none; each is a mix by the pile, so with none they leave everything as
  // it was, and here they are simply worked out: two vnoise)
  const pile = u.uWeaveFibre.w, V = positionViewDirection;
  // (brushed: the pile leans one way in patches tens of centimetres across, and stands up between them)
  const wvUv = vP.xy.mul(1.6);
  const lean = vec2(vnoise(wvUv), vnoise(wvUv.add(19.7))).sub(0.5).mul(2.0).toVar('wvLean');
  const nrm = normalize(nRelief.add(Tk.mul(lean.x).add(Bk.mul(lean.y)).mul(pile.mul(0.35)))).toVar('wvN');
  const nv = sat(dot(nrm, V)).toVar('wvNV');
  // Face-on the eye looks down between the fibres (nearly black); at a slant it sees their lit flanks; the pile leaning
  // towards the eye shows its flanks sooner.
  const ln = dot(lean, vec2(dot(Tk, V), dot(Bk, V))).toVar('wvLn');
  const flank = sat(float(1.0).sub(nv).add(ln.mul(0.3))).toVar('wvFlank');
  look = look.mul(mix(1.0, flank.mul(flank).mul(1.4).mul(float(1.0).sub(flank.mul(0.35))).add(0.22), pile).mul(pile.mul(0.5).mul(ln).add(1.0)));
  // (the pile's sheen too: the fibres' flanks scatter it, so it is held back face-on and in the patches leaning away)
  const glow = mix(1.0, flank.mul(flank).mul(1.6).add(0.1).mul(ln.mul(0.5).add(1.0)), pile).toVar('wvGlow');
  // (asperity scattering of loose fibres: a soft glow at the silhouette, in the fibres' own colour)
  const g2 = float(1.0).sub(nv).mul(float(1.0).sub(nv));
  look = look.mul(u.uWeaveFibre.x.mul(0.5).mul(g2).add(1.0));
  // Shot silk: warp and weft of two colours. Face-on the long warp floats hide the weft; towards grazing the floats'
  // sides turn away and the weft between them takes over (Irawan & Marschner 2012's yarn visibility, as a blend).
  look = mix(look, u.uWeaveWeft, u.uWeaveFibre.z.mul(u.uWeaveFibre.z).mul(1.8).mul(g2)).toVar('wvLook');

  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(look, diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = nrm;
  m.aoNode = dps.get('ao').add(layer.touch);
  if (cuts) {
    // (the open gaps and the frayed edge: holes the eye and the light pass through; the shadow pass cuts them at the
    // unmarched point, as V1's layer did, so it does not build the march)
    const dither = fns.clDither(screenCoordinate.xy);
    m.maskNode = fns.clCover(clP, clFoot).add(layer.touch).greaterThanEqual(dither);
    const gs = fwidth(vP.xy).mul(u.uWeaveThreads);
    m.maskShadowNode = fns.clCover(vP.xy, max(gs.x, gs.y)).add(layer.touch).greaterThanEqual(dither);
  }
  // (a pile hides the woven ground's own gloss)
  if (m.clearcoat > 0) m.clearcoatNode = materialClearcoat.mul(float(1.0).sub(pile));
  // Natural fibres are matte with a soft sheen: their own gloss is weak unless they are lustrous (silk), and light comes
  // back from several fibre layers, a little of it taking the fibres' colour (Irawan & Marschner's volume-scattering
  // term, reduced here to a tint on the specular colour).
  const lustre = u.uWeaveFibre.z;
  const setupSpecular = m.setupSpecular;
  m.setupSpecular = function (this: N, ...args: N[]) {
    setupSpecular.apply(this, args);
    const tint = diffuseColor.rgb.div(max(max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b), 1e-3));
    specularColor.assign(min(specularColor.mul(lustre.mul(0.6).add(0.5)).add(tint.mul(lustre).mul(0.3)), vec3(1.0)).mul(float(1.0).sub(pile)));
    specularF90.assign(specularF90.mul(lustre.mul(0.4).add(0.6)).mul(float(1.0).sub(pile)));
    specularColorBlended.assign(mix(specularColor, diffuseColor.rgb, metalness));
  };
  // Loose fibres: a soft grazing glow in the yarn's own colour (the Charlie sheen, fed per pixel).
  m.sheenNode = materialSheen.add(sqrt(look).mul(u.uWeaveFibre.x.mul(0.45))).mul(max(glow, 0.0));
  // (three's highlight is stretched along anisotropyT: across the fibres, as a cylinder spreads light across itself)
  const setupVariants = m.setupVariants;
  m.setupVariants = function (this: N, builder: N) {
    this.anisotropy = 0;
    setupVariants.call(this, builder);
    this.anisotropy = 1;
    const fib = Tk.mul(sh.get('fibre').x).add(Bk.mul(sh.get('fibre').y));
    const b: N = normalize(fib.sub(normalView.mul(dot(fib, normalView))).add(1e-5)).toVar();
    anisotropyB.assign(b);
    anisotropyT.assign(cross(normalView, b));
    anisotropy.assign(sh.get('aniso'));
    alphaT.assign(mix(roughness.pow2(), 1.0, sh.get('aniso').pow2()));
  };

  // The lights: three's physical model, its per-light term given the self-shadow and the light through the sheet.
  class ClothLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(dfns.depthShadow(dps, toUv(L)));
      }
      super.direct({ ...data, lightColor: color }, builder);
      // (each direct light on the far side of the cloth passes a share through, diffused)
      if (trans) reflectedLight.directDiffuse.addAssign(color.mul(u.uCloth.w).mul(sat(dot(normalView, L).negate())).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })));
    }
  }
  m.setupLightingModel = function (this: N) {
    return new ClothLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  const shared: ClothNode = { uniforms: u, fns, touch: layer.touch, position: m.positionNode ?? null, vDepthP: vP };
  m.userData.cloth = shared;
  return { uniforms: u, layer, fns };
}
