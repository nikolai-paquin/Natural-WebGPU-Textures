// The scales harness for node materials (WebGPU): what V1's organic/scales.ts (addScales) did, on a
// MeshPhysicalNodeMaterial, with tsl/scales.ts in place of the GLSL and the shared depth layer's node form
// (depth/node-layer.ts) in place of its shader text. Built as living/node.ts is (its worked example), for a structure
// read in the UVs. The scales' height (tsl/scales.ts: overlapping plates found by a covering search over the lattice)
// is given to the depth layer, read in the UVs, with a tangent frame worked out per pixel from the derivatives of the
// position and the UVs (Schüler, "Normal Mapping without Precomputed Tangents", ShaderX5 2006), so any mesh with UVs
// will do. From it: the plates displace a dense mesh (a scaled ball has a stepped outline), the rest is ray-marched as
// parallax occlusion with a soft self-shadow toward the key light (Tatarchuk, "Practical Parallax Occlusion Mapping
// with Approximate Soft Shadows", 2006), and the overlaps are darkened as hollows. V1's patches into three's shader,
// and what each became:
//  vertex                 the layer's displacement (positionNode, set by the layer); the object's height for
//                         counter-shading: positionGeometry.y, which three passes as a varying itself;
//  after the normal       the frame; march; the scale at the point found (evaluated once there, for the height and the
//                         colour: the shapes); its colour, wear and the layer's wear; the normal from the relief
//                         (normalNode); then the silver of the guanine platelets and their thin-film colour, worked
//                         out from that normal: the colour set in setupDiffuseColor, roughnessNode, metalnessNode;
//  clearcoat normal       the wet film's own surface, smoother than the scales (it fills the overlaps), and the
//                         meniscus along each rim: clearcoatNormalNode;
//  after the material     the film's strength, pooled in the overlaps: clearcoatNode, clearcoatRoughnessNode;
//  lights                 self-shadow toward the key light (a lighting model: three's PhysicalLightingModel with the
//                         key light's colour shadowed) and occlusion in the hollows (aoNode).
// Film colour: Belcour & Barla, "A Practical Extension to Microfacet Theory for the Modeling of Varying Iridescence"
// (SIGGRAPH 2017) is the model approximated: the phase goes as optical thickness times the cosine of the refracted
// angle (guanine n = 1.83), driving the cosine colour wheel iri() rather than their spectral integral, the thickness
// differing per scale and along it. The wet film is a clear coat (three's clearcoat lobe) whose normal is the
// relief's normal pulled halfway back toward the unperturbed surface, flatter still where it pools.
// Cost per pixel: one evaluation of the scales at the marched point (about 700 flops, see tsl/scales.ts), reused by
// the colour; on the high tier the march, its self-shadow and the cavity's ring read the relief baked once into a 2D
// map over the UVs (depth/node-bake.ts, some sixty texels a scale), about 25 taps; on the low tier two evaluations
// more for the slope. Then a speckle cell for the colour. No passes besides the stage's shadow map and the bake.
import { Vector4, Color, PhysicalLightingModel, type BufferGeometry, type Mesh } from 'three/webgpu';
import {
  uniform, float, vec3, vec4, uv, positionGeometry, positionView, positionViewDirection, normalViewGeometry, faceDirection,
  diffuseColor, materialRoughness, materialMetalness, normalize, length, dot, cross, max, min, mix as mix_, clamp, smoothstep, sqrt,
  sin, cos, atan, sign, select, dFdx, dFdy,
} from 'three/tsl';
import type { MaterialPreset } from '../preset';
import type { ScalesStructure } from '../organic';
import { scalesParams, validateScales } from './params';
import { depthLayer } from '../depth/node-layer';
import { scalesFns, type ScUniforms } from '../tsl/scales';
import { iri } from '../tsl/iridescence';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const mix: N = mix_;

/** Joins a scales structure to a node material, with the depth layer. */
export function scalesNode(m: N, preset: MaterialPreset) {
  const st = preset.structure as ScalesStructure;
  const errors = validateScales(st as unknown as Record<string, unknown>);
  if (errors.length) throw new Error(`Preset "${preset.id}": ${errors.join('; ')}`);
  const p = scalesParams(st, preset.surface.color), depth = preset.depth ?? {};
  const wet = p.e[0] > 0 || p.g[0] > 0, marked = p.g[2] > 0 || p.g[3] > 0, plated = p.i[0] > 0;
  const opts = {
    shape: p.shape, plates: plated, taper: p.h[0] !== 0, belly: p.h[1] > 0, stretch: p.h[2] > 0, scars: p.h[3] > 0,
    tilt: p.i[3] > 0, disloc: p.j[0] > 0, grade: p.j[1] !== 0, mottle: p.j[2] > 0, marks: marked,
  };
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const c = (s: string) => uniform(new Color(s));
  const u: ScUniforms = {
    uScA: v4(p.a), uScB: v4(p.b), uScC: v4(p.c), uScD: v4(p.d), uScE: v4(p.e), uScF: v4(p.f), uScG: v4(p.g), uScS: v4(p.s),
    uScH: v4(p.h), uScI: v4(p.i), uScJ: v4(p.j),
    uScC0: c(p.colors[0]), uScC1: c(p.colors[1]), uScC2: c(p.colors[2]), uScC3: c(p.colors[3]), uScC4: c(p.colors[4]), uScC5: c(p.colors[5]), uScC6: c(p.mark),
  };
  // (named, so every shader that calls the scales' functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const f = scalesFns(opts, u);
  const key = `${p.shape}${Object.entries(opts).filter(([k, v]) => k !== 'shape' && v).map(([k]) => k[0] + k[1]).join('')}`;
  // (the baked map: some sixty texels across a scale, so its free edge is a crisp step the march finds up close; the
  // scales made smaller by taper or belly get fewer, as they are smaller on screen too)
  const layer = depthLayer(m, preset.depth, preset.wear, {
    height: f.scalesHeight, id: `scales:${key}`, uniforms: u as unknown as Record<string, { value: unknown }>,
    space: 'uv', vpos: vec3(uv(), 0.0), toSpace: (v: N) => normalize(v), fromSpace: (g: N) => g, density: () => 60 * p.a[0],
    // (as V1: DP_RING 0.1 / scales per unit, and DP_SHADOW_ALL, the self-shadow from the whole relief even where the
    // mesh carries the plates, whose free edges are steps the mesh cannot follow)
    ring: float(0.1).div(u.uScA.x), shadowAll: true,
  });
  const fns = layer.fns;
  Object.assign(m.userData.depth.uniforms, u);
  m.userData.scales = { uniforms: u };
  // The relief's depths in UV units (about world units on the studio's shapes), in proportion to the scales' size:
  // a free edge stands about a seventh of a scale over the one behind it at the depth block's default amount.
  const amount = (depth.amount ?? 0.5) * 2, uDepth = (fns.uniforms as N).uDepth.value as Vector4;
  uDepth.x = (0.7 / p.a[0]) * amount * (depth.macro ?? 1);
  uDepth.y = (0.035 / p.a[0]) * amount * (depth.micro ?? 1);
  // (more parallax steps than stone's: the free edges are steep)
  uDepth.z *= 1.5;
  // (belly needs the body's girth along v and where v starts, and grade the v it pivots on, three quarters of the
  // way round (on the studio's fish, the middle of the near flank): measured from the mesh's UVs, once per geometry)
  const prepare = m.userData.depth.prepare as (mesh: Mesh, r?: N) => unknown;
  const uScI = u.uScI.value as Vector4, uScJ = u.uScJ.value as Vector4;
  m.userData.depth.prepare = (mesh: Mesh, r?: N) => {
    if (p.h[1] > 0) { const [lo, hi] = vRange(mesh.geometry); uScI.y = Math.max(hi - lo, 1e-3); uScI.z = lo; }
    if (p.j[1] !== 0) { const [lo, hi] = vRange(mesh.geometry); uScJ.w = lo + 0.75 * (hi - lo); }
    return prepare(mesh, r);
  };
  if (wet) { m.clearcoat = 1; m.clearcoatRoughness = 0.04; }

  // The fragment's own scope: derivatives first (WGSL allows them only here), then the march, the colour, the wear.
  const vP = layer.vDepthP;
  const scFlat = normalize(normalViewGeometry).mul(faceDirection).toVar('scFlat');
  const dx = dFdx(positionView), dy = dFdy(positionView);
  // (the UVs' frame in view space, from the derivatives: Schüler 2006; toUv takes a view-space direction into it,
  // fromUv takes one back)
  const du1: N = dFdx(vP.xy), du2: N = dFdy(vP.xy);
  const c1 = cross(dy, scFlat), c2 = cross(scFlat, dx);
  const T = c1.mul(du1.x).add(c2.mul(du2.x)), B = c1.mul(du1.y).add(c2.mul(du2.y));
  const k = max(max(dot(T, T), dot(B, B)), 1e-20).inverseSqrt();
  const Tk = T.mul(k).toVar('scT'), Bk = B.mul(k).toVar('scB');
  const toUv = (v: N): N => normalize(vec3(dot(Tk, v), dot(Bk, v), dot(scFlat, v)));
  const fromUv = (g: N): N => Tk.mul(g.x).add(Bk.mul(g.y)).add(scFlat.mul(g.z));
  const scPx = max(length(du1), length(du2)).toVar('scPx');
  const eye = toUv(positionViewDirection).toVar('scEye');
  const begun = fns.depthBeginWith(vec3(vP.xy, 0.0), vec3(0.0, 0.0, 1.0), scPx, float(0.0), eye, (q: N) => f.scFind(q.xy, scPx), f.scHeightOf);
  const dps = begun.d, sc = begun.shapes;
  const scL = f.scLook(sc, dps.get('cav'), materialRoughness, positionGeometry.y).toVar('scL');
  const worn = fns.depthWear(dps, scL.get('color'), scL.get('rough'), materialMetalness).toVar('scWorn');
  // (the relief's normal worked out in the UVs' frame, about its own up, and taken back to view space)
  const scN = normalize(fromUv(fns.depthNormal(dps, vec3(0.0, 0.0, 1.0)))).toVar('scN');
  // (the silver mirror of the guanine platelets, its film colour shifting with the angle and from scale to scale)
  const silver = scL.get('silver');
  const nv = sat(dot(scN, positionViewDirection));
  const ct = sqrt(float(1.0).sub(float(1.0).sub(nv.mul(nv)).div(3.35)));
  const fire = iri(sc.get('id').mul(0.5).add(1.6).mul(ct).sub(1.1).add(sc.get('t').mul(0.3)));
  const mirror = mix(vec3(0.95), fire.mul(1.2), u.uScD.z.mul(0.5));
  const wc = worn.get('color'), wr = worn.get('rough');
  const scColour = mix(wc, mirror.mul(min(wc.mul(1.2), vec3(1.0))), silver).toVar('scColour');
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(scColour, diffuseColor.a)); };
  m.roughnessNode = mix(wr, wr.mul(0.55), silver);
  m.metalnessNode = max(worn.get('metal'), silver.mul(0.92));
  m.normalNode = scN;
  m.aoNode = dps.get('ao').add(layer.touch);

  if (wet) {
    // (the wet film's surface: the scales' relief softened, flatter where it pools; but along each free edge the water
    // clings as a thin meniscus, a bead rounding over the rim, so with wetness each rim catches the light along the part
    // of its arc that faces it: the row of sharp glints a wet fish shows. Across the rim band the bead's normal turns from
    // the surface's about 70 degrees each way, inward to outward; outward is the slope of the scale's radius s on the
    // surface, Mikkelsen's (2010) surface gradient from its screen-space derivatives)
    const scGlint = scL.get('rim').mul(smoothstep(0.2, 0.8, u.uScE.x)).toVar('scGlint');
    const film = normalize(mix(scN, scFlat, scL.get('pool').mul(0.5).add(0.25)));
    const s = sc.get('s'), l = sc.get('l');
    const R1 = cross(dy, scFlat), R2 = cross(scFlat, dx);
    const g = sign(dot(dx, R1)).mul(R1.mul(dFdx(s)).add(R2.mul(dFdy(s))));
    const ov = g.sub(scFlat.mul(dot(scFlat, g))).toVar('scOv');
    // (and the water beads on the rim's crenulations: each bead turns its normal round the surface's a little each way,
    // so a rim that does not face the light still has a glint on every bead that does)
    const th = clamp(s.sub(0.93).div(0.07), -1.0, 1.0).mul(1.2);
    const tw = sin(atan(l.y, l.x).mul(7.0).add(sc.get('id').mul(6.0)).mul(6.2832)).mul(0.9);
    const on = normalize(ov), d = on.mul(cos(tw)).add(cross(scFlat, on).mul(sin(tw)));
    const bead = normalize(mix(film, scFlat.mul(cos(th)).add(d.mul(sin(th))), scGlint));
    m.clearcoatNormalNode = select(dot(ov, ov).greaterThan(1e-20), bead, film);
    // (the meniscus is a full coat even where the film is thin; its lobe a little wider than the film's, so the glint
    // along a rim is a line a pixel or two wide rather than a sparkle finer than a pixel)
    const coat = scL.get('coat');
    m.clearcoatNode = max(coat, scGlint);
    m.clearcoatRoughnessNode = mix(sat(float(1.0).sub(coat).mul(0.08).add(0.05)), 0.14, scGlint);
  }

  // The lights: three's physical model, the key light shadowed by the relief.
  class ScalesLight extends PhysicalLightingModel {
    keyed = false;
    direct(data: N, builder: N) {
      let color = data.lightColor;
      // (self-shadow toward the key light only, the directional light that casts the stage's shadow, or the first
      // directional one; the fills are not shadowed by the relief, to keep the cost down, as V1)
      const light = data.lightNode?.light;
      if (layer.parallax && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, toUv(data.lightDirection)));
      }
      super.direct({ ...data, lightColor: color }, builder);
    }
  }
  m.setupLightingModel = function (this: N) {
    return new ScalesLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, this.useTransmission, this.useDispersion, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}

// (the least and greatest v of a geometry's UVs, measured once; or the range a geometry states as `userData.vRange`:
// a flat surface's tiles all state one, so the belly and the grade run on across them rather than starting again on
// each tile, which drew a seam at every join)
const vRanges = new WeakMap<BufferGeometry, [number, number]>();
function vRange(g: BufferGeometry): [number, number] {
  let r = (g.userData.vRange as [number, number] | undefined) ?? vRanges.get(g);
  if (!r) {
    const uvs = g.attributes.uv;
    r = [0, 1];
    if (uvs && uvs.count) { r = [Infinity, -Infinity]; for (let i = 0; i < uvs.count; i++) { const y = uvs.getY(i); r[0] = Math.min(r[0], y); r[1] = Math.max(r[1], y); } }
    vRanges.set(g, r);
  }
  return r;
}
