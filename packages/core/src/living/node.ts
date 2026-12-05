// The living harness for node materials (WebGPU): what V1's living/material.ts (addLiving) did, for the 27
// families drawn kind by kind with real relief. A family gives one kind's height and colour as TSL functions, built
// for that kind by a factory (V1's `#define LV_<KIND>` is an argument of the factory), and the same LivingParams as
// V1; the harness joins them to the material and to the shared depth layer (depth/node-layer.ts):
//  position              the layer's displacement by the large relief (high tier, dense mesh): positionNode;
//  colour                march the relief, then the kind's colour, roughness and metal at the point found, the
//                        layer's wear over them: colorNode, roughnessNode, metalnessNode;
//  outline               a kind whose outline is not the mesh's discards outside it (maskNode, which three's shadow
//                        pass honours too, so the shadow has the same holes);
//  normal                tilted by the relief's slope: normalNode;
//  occlusion             the layer's ambient occlusion (aoNode; three applies it to the diffuse and, as specular
//                        occlusion after Lagarde & de Rousiers, "Moving Frostbite to PBR", SIGGRAPH 2014, to the
//                        reflections, as V1's layer did by hand);
//  lights                a lighting model (three's PhysicalLightingModel, its per-light term extended): the layer's
//                        self-shadow on the key light; diffuse light wrapped past the shadow line for the
//                        translucent kinds (Green, "Real-Time Approximations to Subsurface Scattering", GPU Gems 2004,
//                        ch. 16: N.L + w over 1 + w); per-light glints; light carried through a body (glow);
//  fibres                the highlight drawn out along the kind's fibre direction (three's anisotropic GGX, its
//                        frame turned per pixel: aniso);
//  finish                a body one sees into, the room refracted through it (clear); a see-through body's opacity
//                        with what the surface reflects kept (alpha).
// A kind read in the mesh's UVs (`uv`: a leaf's blade, a wing, a card) has its height read at (u, v, 0), and the UVs'
// frame worked out per pixel from the derivatives (Schüler, "Normal Mapping without Precomputed Tangents", ShaderX5
// 2006), in the fragment's main scope before anything branches: view-space directions are taken into the UVs' frame
// before the depth layer's functions are handed them (the march's eye, the shadow's light), and the relief's normal,
// worked out in that frame, is taken back to view space after.
// Cost per pixel as V1: a kind that gives its `shapes` has them evaluated once at the marched point, in the fragment's
// main function, and handed to both its height and its colour (as V1's lvKey, lvLast cache did); a kind that does not
// pays one evaluation more, the colour evaluating them again.
// No passes besides the stage's shadow map and the relief's bake.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, float, vec3, vec4, uv, transformNormalToView, pmremTexture, materialEnvIntensity, cameraViewMatrix, refract, select,
  anisotropy, anisotropyT, anisotropyB, alphaT, roughness, cross, mix, diffuseColor, normalize, length, dot, max, clamp, smoothstep, pow, dFdx, dFdy,
  positionView, positionViewDirection, normalView, normalViewGeometry, faceDirection,
  diffuseContribution, specularColor, specularF90, BRDF_Lambert, F_Schlick,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import type { LivingParams } from './params';
import { depthLayer } from '../depth/node-layer';
import type { DepthFns } from '../tsl/depth';
import type { LvUniforms } from '../tsl/tanned';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** What a kind's colour gives: its Solid, and for the kinds that set them, V1's globals. */
export interface LivingLook {
  solid: N;
  /** glow: the colour and strength of light carried through the body here (V1's lvGlowK). */
  glow?: N;
  /** glint: the facet's normal, object space (in the UVs for a uv kind) (V1's lvGn). */
  gn?: N;
  /** glint: the glint's colour and strength here (V1's lvGlint), handed to flash. */
  glint?: N;
  /** coat: the clear coat's strength as a share of its own, and roughness added (V1's lvCoat). */
  coat?: N;
  /** alpha: how opaque the body is here (V1's lvAlpha). */
  alpha?: N;
  /** clear: the colour light takes on through the body, and how much of it is seen through, 0 to 1 (V1's lvClear). */
  clear?: N;
}

/** One kind, built by its family's factory for one material. */
export interface LivingKind {
  /** `(p, px) => vec2`: large and fine relief, each 0..1 about 0.5 (a layout Fn, so it is emitted once). */
  height: (p: N, px: N) => N;
  /** `(p, px, crevice, n, v) => Solid` or a LivingLook: the colour at the marched point. */
  colour: (p: N, px: N, crevice: N, n: N, v: N) => N;
  /** `(p) => float`, negative outside the kind's own outline (only when params.cut). */
  cut?: (p: N) => N;
  /** `(L, V, gn, glint) => vec3`, view space: a glint's lobe for one light (only when params.glint). */
  flash?: (L: N, V: N, gn: N, glint: N) => N;
  /** The shapes the height and colour share (V1's lvKey, lvLast): when given, they are evaluated once at the marched
   * point and handed to both, in place of the colour evaluating them again. `at(p, px)` the shapes (a struct),
   * `height(shapes)` the height from them, `colour(shapes, p, crevice, n, v, px)` the colour from them (as colour; n
   * the normal, v the eye, both in height space; px the pixel's footprint, the same one `at` was handed). */
  shapes?: { at: (p: N, px: N) => N; height: (s: N) => N; colour: (s: N, p: N, crevice: N, n: N, v: N, px: N) => N };
}

/** What a factory is handed: the uniforms (bind them in its functions) and, once made, the depth layer's functions
 * (read them only inside a function's body, which runs when the shader is built: lvContact needs them). */
export interface LivingContext { depth?: DepthFns }

const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins one kind to a node material, with the depth layer. `name` and params.define name the height for the bake. */
export function livingNode(m: N, preset: MaterialPreset, p: LivingParams, name: string, make: (u: LvUniforms, ctx: LivingContext) => LivingKind) {
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: LvUniforms = {
    uLvA: v4(p.v[0]), uLvB: v4(p.v[1]), uLvC: v4(p.v[2]), uLvD: v4(p.v[3]),
    uLvK0: uniform(new Color(p.colors[0])), uLvK1: uniform(new Color(p.colors[1])), uLvK2: uniform(new Color(p.colors[2])), uLvK3: uniform(new Color(p.colors[3])),
  };
  // (named, so every shader that calls the kind's functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const ctx: LivingContext = {};
  const kind = make(u, ctx);
  // (in the UVs, the layer is handed directions already in the UVs' frame: see toUv below)
  const inUv = p.uv ? { space: 'uv' as const, vpos: vec3(uv(), 0.0), toSpace: (v: N) => normalize(v), fromSpace: (g: N) => g } : {};
  const layer = depthLayer(m, preset.depth, preset.wear, { height: kind.height, id: `${name}:${p.define}`, uniforms: u as unknown as Record<string, { value: unknown }>, ...inUv });
  const fns = (ctx.depth = layer.fns);
  // (the studio's inspector and the pool update these as V1's uniforms)
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.living = { uniforms: u };

  if (p.clearcoat && !m.clearcoat) { m.clearcoat = p.clearcoat; m.clearcoatRoughness = 0.08; }
  if (p.sheen && !m.sheen) { m.sheen = p.sheen; m.sheenColor.set(p.sheenColor); m.sheenRoughness = 0.45; }
  if (p.alpha) m.transparent = true;
  if (p.aniso) m.anisotropy = 1;
  const coat = !!p.coat && m.clearcoat > 0;

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const face = faceDirection, vP = layer.vDepthP;
  const lvN = normalize(normalViewGeometry).mul(face).toVar('lvN');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  const lvCurv = dot(dFdx(lvN), dx).add(dot(dFdy(lvN), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('lvCurv');
  const lvPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('lvPx');
  // (the UVs' frame in view space, from the derivatives: Schüler 2006. T and B share one scale, so a direction taken
  // into the frame and back keeps its angle to the surface; toUv takes a view-space direction into the UVs' frame,
  // fromUv takes one back)
  let toUv = (v: N): N => v, fromUv = (g: N): N => g;
  if (p.uv) {
    const du1: N = dFdx(vP.xy), du2: N = dFdy(vP.xy);
    const c1 = dy.cross(lvN), c2 = lvN.cross(dx);
    const T = c1.mul(du1.x).add(c2.mul(du2.x)), B = c1.mul(du1.y).add(c2.mul(du2.y));
    const k = max(max(dot(T, T), dot(B, B)), 1e-20).inverseSqrt();
    const Tk = T.mul(k).toVar('lvT'), Bk = B.mul(k).toVar('lvB');
    toUv = (v: N): N => normalize(vec3(dot(Tk, v), dot(Bk, v), dot(lvN, v)));
    fromUv = (g: N): N => Tk.mul(g.x).add(Bk.mul(g.y)).add(lvN.mul(g.z));
  }
  const toSpace = p.uv ? toUv : fns.dpToObject;
  const nObj = p.uv ? vec3(0.0, 0.0, 1.0) : normalize(layer.vDepthN).mul(face), edge = smoothstep(4.0, 16.0, lvCurv), sh = kind.shapes;
  const eye = p.uv ? toUv(positionViewDirection).toVar('lvEye') : positionViewDirection;
  const begun = sh ? fns.depthBeginWith(vP, nObj, lvPx, edge, eye, (q: N) => sh.at(q, lvPx), sh.height) : null;
  const dps = begun ? begun.d : fns.depthBegin(vP, nObj, lvPx, edge, eye);
  const crevice = sat(max(dps.get('cav'), float(0.5).sub(lvCurv.mul(0.1))));
  const eyeH = toSpace(positionViewDirection);
  const out = begun ? sh!.colour(begun.shapes, dps.get('p'), crevice, dps.get('n'), eyeH, lvPx) : kind.colour(dps.get('p'), lvPx, crevice, dps.get('n'), eyeH);
  const look: LivingLook = out && typeof out === 'object' && 'solid' in out ? out : { solid: out };
  const lv = look.solid.toVar('lv');
  const worn = fns.depthWear(dps, lv.get('color'), lv.get('rough'), lv.get('metal'));
  // (the colour is set after three's own, not as colorNode: three's shadow pass reads colorNode's alpha, and would
  // build the whole march and colour into the shadow's shader to get a 1)
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(worn.get('color'), diffuseColor.a)); };
  m.roughnessNode = worn.get('rough');
  m.metalnessNode = worn.get('metal');
  // (in the UVs: the relief's normal worked out in the UVs' frame, about its own up, and taken back to view space)
  m.normalNode = p.uv ? normalize(fromUv(fns.depthNormal(dps, vec3(0.0, 0.0, 1.0)))) : fns.depthNormal(dps, normalView);
  m.aoNode = dps.get('ao').add(layer.touch);
  // (touched: the shadow pass builds the cut too, and must declare the uniforms it reads)
  if (p.cut && kind.cut) m.maskNode = kind.cut(vP).add(layer.touch).greaterThanEqual(0.0);
  const alpha = p.alpha && look.alpha ? look.alpha.toVar('lvAlpha') : null;
  const clear = p.clear && look.clear ? look.clear.toVar('lvClear') : null;
  if (coat && look.coat) {
    m.clearcoatNode = float(m.clearcoat).mul(look.coat.x);
    m.clearcoatRoughnessNode = clamp(float(m.clearcoatRoughness).add(look.coat.y), 0.0525, 1.0);
  }
  const glow = p.glow && look.glow ? look.glow.toVar('lvGlowK') : null;
  // (the facet's normal from the object's space to the view's, as V1's normalMatrix * lvGn)
  const gn = p.glint && look.gn ? normalize(p.uv ? fromUv(look.gn) : transformNormalToView(look.gn)).toVar('lvGn') : null;
  const glintK = gn && look.glint ? look.glint.toVar('lvGlint') : vec3(1.0);
  // (fibres: the kind's direction, object space or the UVs', into view space, on the shading plane)
  const along = p.aniso ? lv.get('dir') : null;
  const wrap = p.wrap > 0;
  // (for the opt-in scattering pass, core/scatter: a translucent kind spreads light under its surface as far as its
  // translucency says, in its body colour, in units of the fitted specimen (radius 1, a 60 mm swatch): skin's 1 to 3 mm
  // at 0.2, a jelly's 4 or 5 mm at 0.5; plain data, read only when that pass runs)
  if (wrap) m.userData.scatter = { width: 0.3 * p.wrap, tint: p.colors[0] };

  // The lights: three's physical model, its per-light term given the self-shadow and the kind's own terms.
  class LivingLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, p.uv ? toUv(L) : L));
      }
      super.direct({ ...data, lightColor: color }, builder);
      if (!wrap && !glow && !gn) return;
      const nl = normalView.dot(L), w = u.uLvC.y;
      const wrapNL = sat(nl.add(w).div(w.add(1.0))).toVar();
      if (wrap) {
        // (the wrapped diffuse in place of three's N.L: what it lacks, wrapNL - N.L, added)
        const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(L.add(positionViewDirection).normalize()).clamp() });
        reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(nl))).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(F.oneMinus()));
      }
      if (gn && kind.flash) reflectedLight.directSpecular.addAssign(color.mul(sat(nl.mul(4.0))).mul(kind.flash(L, positionViewDirection, gn, glintK)));
      if (glow) {
        // (light carried through a translucent body: what comes out toward the eye from light that went in on the far
        // side, pow(V . -(L + N d), p), after Barre-Brisebois & Bouchard, "Approximating Translucency for a Fast,
        // Cheap and Convincing Subsurface Scattering Look", GDC 2011; and what went in on the lit side and came out
        // a little way off, the wrapped diffuse, tinted by the body it crossed)
        const thru = pow(sat(positionViewDirection.dot(L.add(normalView.mul(0.4)).normalize().negate())), 3.0);
        reflectedLight.directDiffuse.addAssign(color.mul(glow).mul(thru.add(wrapNL.mul(wrapNL).mul(0.6))));
      }
    }
    finish(builder: N) {
      const { reflectedLight, outgoingLight } = builder.context;
      if (clear) {
        // (a body seen into: the room seen through it, refracted in at the front and out at a back taken to be a
        // sphere touching the surface (Wyman, "An Approximate Image-Space Approach for Interactive Refraction",
        // SIGGRAPH 2005, two interfaces), blurred by the scattering inside and tinted by the body, laid over the lit
        // body as far as the kind says it is clear; the glow and the reflections stay. One lookup in the room's map)
        const wN = vec4(normalView, 0.0).mul(cameraViewMatrix).xyz, wI = vec4(positionViewDirection, 0.0).mul(cameraViewMatrix).xyz.negate();
        const d = refract(wI, wN, 0.65).toVar(), n2 = wN.sub(d.mul(dot(wN, d).mul(2.0))), o = refract(d, n2.negate(), 1.55).toVar();
        const dir = select(dot(o, o).lessThan(1e-4), d.reflect(n2.negate()), o);
        // (the room: the material's own (the stage's gallery of light panels, for a light-carrying one), else the
        // scene's, as V1's lcEnv read three's envMap, which was the scene's environment when the material had none)
        const env = m.envMap ?? builder.environmentNode?.value ?? null;
        const seen = env ? pmremTexture(env, dir, clear.a.oneMinus().mul(0.35).add(0.12)).rgb.mul(materialEnvIntensity) : vec3(0.0);
        const diffuse = reflectedLight.directDiffuse.add(reflectedLight.indirectDiffuse);
        outgoingLight.addAssign(seen.mul(clear.rgb).mul(clear.a).sub(diffuse.mul(clear.a.mul(0.7))));
      }
      super.finish(builder);
      // (a see-through body: its own opacity, with what the surface reflects kept, as a thin clear film's would be)
      if (alpha) diffuseColor.a.assign(sat(alpha.add(dot(reflectedLight.directSpecular.add(reflectedLight.indirectSpecular), vec3(1 / 3)))));
    }
  }
  // (fibres: three's anisotropic GGX with its frame from the kind, not from tangents the meshes do not carry: three's
  // own anisotropy setup is skipped and the frame set here, as V1 did after lights_physical_fragment)
  if (along) {
    const setupVariants = m.setupVariants;
    m.setupVariants = function (this: N, builder: N) {
      this.anisotropy = 0;
      setupVariants.call(this, builder);
      this.anisotropy = 1;
      // (a kind read in the UVs on a part whose UVs are one point (a tulip's middle) has no frame there: its direction
      // comes out zero and would normalise to NaN, drawn black; it falls back to the view's x, any direction off the
      // normal serving where the fibres have none)
      const ok = (v: N): N => select(dot(v, v).lessThan(1e-12), vec3(1.0, 0.0, 0.0), v);
      const raw = (p.uv ? fromUv(along) : transformNormalToView(ok(along))).toVar(), a = ok(raw);
      const b: N = normalize(a.sub(normalView.mul(dot(a, normalView))).add(1e-5)).toVar();
      anisotropyB.assign(b);
      anisotropyT.assign(cross(normalView, b));
      anisotropy.assign(lv.get('aniso'));
      alphaT.assign(mix(roughness.pow2(), 1.0, lv.get('aniso').pow2()));
    };
  }
  m.setupLightingModel = function (this: N) {
    return new LivingLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}

