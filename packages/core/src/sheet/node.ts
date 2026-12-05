// The sheets' harness for node materials (WebGPU): what V1's sheet/material.ts (addSheet) did, for paper and
// leather (tsl/sheet.ts), worked out in the mesh's UVs as cloth and scales are, with their relief and wear drawn by the
// shared depth layer (depth/node-layer.ts) from each type's height. The UVs' frame is worked out per pixel from the
// derivatives of the position and the UVs (Schüler, "Normal Mapping without Precomputed Tangents", ShaderX5 2006), in
// the fragment's main scope before anything branches, so any mesh with UVs will do. V1's patches into three's shader,
// and what each is here:
//  vertex                the layer's displacement by the large relief (high tier, dense mesh): positionNode, set by
//                        the layer;
//  after the normal      the deckle's cut: maskNode (three's shadow pass honours it too, so the shadow has the same
//                        ragged edge); march the relief; the sheet's colour, roughness and metalness at the point
//                        found, the layer's wear over them (the colour set after three's own in setupDiffuseColor:
//                        three's shadow pass reads colorNode's alpha and would build the whole march into the
//                        shadow's shader); the normal from the relief: normalNode; the layer's occlusion: aoNode;
//  after the material    a nap (suede, nubuck) takes away the gloss, its fibres scatter the light, they do not mirror
//                        it: the specular colour and its F90 scaled down after three's setupSpecular;
//  lights                a lighting model (three's PhysicalLightingModel, its per-light term extended): self-shadow
//                        toward the key light (the layer); light carried through a thin sheet as diffuse wrap (Green,
//                        "Real-Time Approximations to Subsurface Scattering", GPU Gems 2004, ch. 16: N.L + w over
//                        1 + w), about the mesh's own normal as V1's.
// Patent leather's deep coat is three's clear coat (surface.clearcoat), whose normal is the mesh's own: the lacquer
// fills the grain and lies smooth over it, the grain showing under it.
// The render target V1 used is the depth layer's baked relief (a 2D map over the UVs), drawn by the layer's prepare()
// before the frame (stage.ts asks each material); prepare() here first sets the sheet's box and edges, which the
// height reads, so the bake sees them.
// Cost per pixel as V1, less one evaluation: the shapes evaluated once at the marched point and shared by the height
// and the colour (2 more for the relief's slope); on the high tier the march, its self-shadow and the cavity's ring
// read the baked map, about 25 taps. No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel, type BufferGeometry, type Mesh } from 'three/webgpu';
import {
  uniform, float, vec3, vec4, uv, clamp, normalize, length, dot, max, smoothstep, dFdx, dFdy, diffuseColor,
  positionView, positionViewDirection, normalViewGeometry, normalView, faceDirection, specularColor, specularColorBlended, specularF90,
  diffuseContribution, BRDF_Lambert, F_Schlick,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import type { SheetStructure } from '../sheet';
import { sheetParams } from './params';
import { depthLayer } from '../depth/node-layer';
import { sheetFns, type ShUniforms } from '../tsl/sheet';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

// (the UVs' box of a geometry, kept per geometry: the foil is stamped in its middle, the deckle runs round its edge)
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

/** Joins a paper or leather structure to a node material made from the preset's surface. */
export function sheetNode(m: N, preset: MaterialPreset, base: string, roughness: number) {
  const st = preset.structure as SheetStructure, type = st.type === 'leather' ? 'leather' : 'paper';
  const p = sheetParams(st, base, roughness), leather = type === 'leather';
  const nap = leather && p.b[1] > 0, deckle = !leather && p.c[2] > 0, wrap = p.wrap > 0;
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const box = new Vector4(0, 0, 1, 1), edges = new Vector4();
  const u: ShUniforms = {
    uShA: v4(p.a), uShB: v4(p.b), uShC: v4(p.c), uShD: v4(p.d), uShE: uniform(edges), uShBox: uniform(box),
    ...(Object.fromEntries(p.colors.map((c, i) => [`uShC${i}`, uniform(new Color(c))])) as Record<string, N>),
  } as ShUniforms;
  const uShWrap = uniform(p.wrap);
  // (named, so every shader that calls the type's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  uShWrap.setName('uShWrap');
  const f = sheetFns(type, u);
  const layer = depthLayer(m, preset.depth, preset.wear, {
    height: f.height, id: `sheet:${type}`, uniforms: u as unknown as Record<string, { value: unknown }>, space: 'uv',
    vpos: vec3(uv(), 0.0), toSpace: (v: N) => normalize(v), fromSpace: (g: N) => g, density: () => p.density,
    // (the cavity ring's least radius, about the finest relief's size, as V1's DP_RING)
    ring: p.ring,
  });
  const fns = layer.fns;
  // (the studio's inspector updates these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u, { uShWrap });

  // (the sheet's box, and whether the shape's UVs are a sheet with edges of its own, `userData.sheetEdges` or a cloth's
  // four cut edges: then the deckle runs round it; elsewhere, on a ball or a knot, its UVs' edges are seams. Set before
  // the layer's prepare, which bakes the relief that reads them)
  const prepare = m.userData.depth.prepare as (mesh: Mesh, r?: N) => unknown;
  m.userData.depth.prepare = (mesh: Mesh, r?: N) => {
    const g = mesh.geometry as BufferGeometry;
    if (g?.attributes) {
      box.copy(uvBox(g));
      const cut = g.userData?.clothEdges as number[] | undefined;
      edges.x = g.userData?.sheetEdges || (cut && cut.every((e) => e)) ? 1 : 0;
    }
    return prepare(mesh, r);
  };

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const vP = layer.vDepthP;
  const shN = normalize(normalViewGeometry).mul(faceDirection).toVar('shN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the mesh's own convexity, for rubbed edges: a card's or a panel's rounded rim is convex, its face is not)
  const shCurv = dot(dFdx(shN), dx).add(dot(dFdy(shN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('shCurv');
  const shPx = max(length(dFdx(vP.xy)), length(dFdy(vP.xy))).toVar('shPx');
  // (the UVs' frame in view space, from the derivatives: Schüler 2006. T and B share one scale; toUv takes a view-space
  // direction into the UVs' frame, fromUv takes one back)
  const du1: N = dFdx(vP.xy), du2: N = dFdy(vP.xy);
  const c1 = dy.cross(shN), c2 = shN.cross(dx);
  const T = c1.mul(du1.x).add(c2.mul(du2.x)), B = c1.mul(du1.y).add(c2.mul(du2.y));
  const k = max(max(dot(T, T), dot(B, B)), 1e-20).inverseSqrt();
  const Tk = T.mul(k).toVar('shT'), Bk = B.mul(k).toVar('shB');
  const toUv = (v: N): N => normalize(vec3(dot(Tk, v), dot(Bk, v), dot(shN, v)));
  const fromUv = (g: N): N => Tk.mul(g.x).add(Bk.mul(g.y)).add(shN.mul(g.z));
  const eye = toUv(positionViewDirection).toVar('shEye');
  // (the shapes evaluated once at the marched point; the height and the colour both made from them)
  const begun = fns.depthBeginWith(vP, vec3(0.0, 0.0, 1.0), shPx, smoothstep(4.0, 16.0, shCurv), eye, (q: N) => f.at(q, shPx), (s: N) => s.get('h'));
  const dps = begun.d;
  const sh = f.colourOf(begun.shapes, dps.get('p').xy, shPx, sat(dps.get('cav')), eye).toVar('sh');
  const worn = fns.depthWear(dps, sh.get('color'), sh.get('rough'), sh.get('metal'));
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  m.normalNode = normalize(fromUv(fns.depthNormal(dps, vec3(0.0, 0.0, 1.0))));
  m.aoNode = dps.get('ao').add(layer.touch);
  // (touched: the shadow pass builds the cut too, and must declare the uniforms it reads)
  if (deckle) m.maskNode = f.shDeckle(vP.xy).add(layer.touch).greaterThanEqual(0.0);
  if (nap) {
    const setupSpecular = m.setupSpecular;
    m.setupSpecular = function (this: N, ...args: N[]) {
      setupSpecular.apply(this, args);
      const dry = float(1.0).sub(u.uShB.y.mul(0.9));
      specularColor.assign(specularColor.mul(dry));
      specularColorBlended.assign(specularColorBlended.mul(dry));
      specularF90.assign(specularF90.mul(dry));
    };
  }

  // The lights: three's physical model, its per-light term given the self-shadow and the sheet's wrap.
  class SheetLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, toUv(L)));
      }
      super.direct({ ...data, lightColor: color }, builder);
      if (!wrap) return;
      // (the wrapped diffuse about the mesh's own normal in place of three's N.L: what it lacks, wrap - N.L, added)
      const w = uShWrap, wrapNL = sat(dot(shN, L).add(w).div(w.add(1.0)));
      const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(L.add(positionViewDirection).normalize()).clamp() });
      reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(normalView.dot(L)))).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(F.oneMinus()));
    }
  }
  m.setupLightingModel = function (this: N) {
    return new SheetLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
