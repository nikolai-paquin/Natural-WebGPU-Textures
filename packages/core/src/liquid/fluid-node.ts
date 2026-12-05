// The fluid harness for node materials (WebGPU): what V1's liquid/fluid.ts (addFluid) did, for water, milk, oil on
// water, chocolate, ink in water and lava in the pool (tsl/fluid.ts, tsl/liquid.ts, tsl/film.ts; their sources are
// cited there). The fields, checks and shader numbers are fluid.ts's, unchanged. As V1, three's own transmission is
// left off and the room is the gallery the stage gives the material (carryLight) as its envMap.
// Where V1 patched three's shader text, here:
//  normal        the ripples' slope on the stirred surface (water, ink, oil, milk), or the crust's or folds' tilting
//                the normal by their screen-space slope (lava, chocolate: Mikkelsen's solidBump): normalNode;
//  colour        lava's crust and glow: setupDiffuseColor; its roughness: roughnessNode; its glow: emissiveNode;
//  lights        a lighting model: milk and chocolate, diffuse light wrapped past the shadow line (what the wrap adds
//                over three's N.L); oil, the film's colour as a lobe per lamp;
//  transmission  the lighting model's finish, as V1's transmission_fragment: water, ink and oil the floor down the
//                refracted view, with its caustics, through the water (ink: the plumes on the way, a ray march of 4
//                steps); milk the dish at the thin rim; chocolate a little darker at grazing angles.
// Cost per pixel: the ripples 6 sines and 6 vnoise3 (and as many again for caustics); ink 3 x 3 vnoise3 for each of 4
// steps; oil 1 fbm3f and 3 vnoise3; lava 1 cell3 and 2 vnoise3; 1 or 2 environment lookups. No extra passes.
import { Vector4, Color, PhysicalLightingModel } from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Surface } from '../preset';
import { fluidParams, type FluidStructure } from './fluid';
import { liquidKit } from './node';
import { vnoise3, fbm3f } from '../tsl/noise';
import { lqPlanck } from '../tsl/liquid';
import { fluidFns } from '../tsl/fluid';
import { filmPhase } from '../tsl/film';
import { solidBump } from '../tsl/living';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  Loop, uniform, float, vec2, vec3, vec4, dot, normalize, max, mix, smoothstep, pow, exp, log, clamp, refract, reflect, varying,
  positionGeometry, positionView, positionViewDirection, normalView, normalViewGeometry, faceDirection, modelViewMatrix,
  materialRoughness, materialEmissive, diffuseColor, diffuseContribution, specularColor, specularF90, BRDF_Lambert, F_Schlick,
} = TSL as N;
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** Joins a fluid structure (water, milk, oil, chocolate, ink, lava) to a node material. */
export function fluidNode(m: N, st: FluidStructure, s: Surface, carryLight: (see: number, tint: string) => void) {
  const p = fluidParams(st, s);
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: Record<string, N> = { uFlA: v4(p.a), uFlB: v4(p.b), uFlC: v4(p.c), uFlT: uniform(0) };
  p.colors.forEach((c, i) => { u[`uFlK${i}`] = uniform(new Color(c)); });
  for (const [k, n] of Object.entries(u)) n.setName(k);
  const kind = p.define.slice(3), lava = kind === 'LAVA', see = /WATER|INK|OIL/.test(kind), opaque = /MILK|CHOC/.test(kind);
  const melt = lava ? new Color(1, 0.3, 0.05).multiplyScalar(0.12 * (s.emissiveIntensity ?? 1)) : null;
  m.userData.liquid = { time: u.uFlT, glow: melt ? [melt.r, melt.g, melt.b] : undefined, uniforms: u };
  carryLight(0, s.color);
  m.transmission = 0;
  const fns = fluidFns(u as { uFlA: N }), A = u.uFlA, t = u.uFlT, kit = liquidKit(m);
  // (every uniform read in a layout function, touched once in the fragment: see touch in tsl/depth.ts)
  const touch = dot(A, A).mul(0.0);

  // The fragment's own scope: the point in the pool, the surface's own normal turned to the side seen (V1's normal
  // before its patch), then the kind's shapes, once.
  const vFlP = varying(positionGeometry, 'vFlP');
  const geo = normalize(normalViewGeometry).mul(faceDirection).toVar('flGeo');
  const toView = (v: N): N => modelViewMatrix.mul(vec4(v, 0.0)).xyz;
  let normal: N, flLv: N = null;
  if (lava) {
    flLv = fns.flLava(vFlP.xz, t).toVar('flLv');
    normal = solidBump(geo, positionView, flLv.x.mul(0.045));
  } else if (kind === 'CHOC') {
    const q = vFlP.xz.mul(A.x);
    const flFold = A.z.mul(vnoise3(vec3(q.mul(vec2(0.7, 2.2)), 1.0)).add(vnoise3(vec3(q, 4.0)).mul(0.6)).sub(0.5));
    normal = solidBump(geo, positionView, flFold.mul(0.03));
  } else {
    // (the stirred surface's own slope, softened: a thin liquid's grid of ripples otherwise rings in a lattice the
    // grid's size; then the waves' own)
    const n = normalize(mix(geo, normalize(toView(vec3(0.0, 1.0, 0.0))), 0.7));
    const w = fns.flWaves(vFlP.xz, t).toVar('flWv');
    normal = normalize(n.sub(toView(vec3(w.y, 0.0, w.z))));
  }
  m.normalNode = normal.toVar('flN');
  let flThick: N = float(0.0), flOil: N = float(0.0);
  if (kind === 'OIL') {
    // (the film's thickness: swirls drifting slowly; where it runs out, the slick's ragged edge)
    const q0 = vec3(vFlP.xz.mul(A.x), t.mul(0.02)).toVar('flQ0');
    const q = vec3(q0.xy.add(vec2(vnoise3(q0.mul(0.7)), vnoise3(q0.mul(0.7).add(9.0))).mul(0.8)), q0.z).toVar('flQ');
    const th = fbm3f(q, 0.01).toVar('flTh');
    flOil = smoothstep(A.z.oneMinus(), A.z.oneMinus().add(0.12), vnoise3(q.mul(0.35).add(4.0)).mul(0.6).add(th.mul(0.4)).add(0.2)).toVar('flOil');
    flThick = A.w.mul(th.mul(1.3).add(0.35)).toVar('flThick');
  }
  // (the oil film's reflectance at the cosine ci: a single film of index 1.47 on water, both faces about 4%)
  const flFilm = (ci: N): N => filmPhase(flThick, ci, 2.16).mul(0.22).mul(flOil);

  if (lava) {
    const setupDiffuse = m.setupDiffuseColor;
    m.setupDiffuseColor = function (this: N, builder: N) {
      setupDiffuse.call(this, builder);
      diffuseColor.assign(vec4(mix(vec3(0.6, 0.2, 0.05), diffuseColor.rgb.mul(flLv.x.mul(0.5).add(0.7)), smoothstep(0.0, 0.3, flLv.x)), diffuseColor.a));
    };
    m.roughnessNode = mix(float(0.3), materialRoughness, smoothstep(0.0, 0.3, flLv.x)).add(touch);
    m.emissiveNode = materialEmissive.add(lqPlanck(mix(780.0, A.w, flLv.y)).mul(flLv.y).mul(u.uFlC.z));
    return { uniforms: u };
  }
  m.roughnessNode = materialRoughness.add(touch);

  class FluidLight extends PhysicalLightingModel {
    direct(data: N, builder: N) {
      super.direct(data, builder);
      const { lightDirection: L, lightColor: color, reflectedLight } = data;
      const N0 = normalView, V = positionViewDirection, nl = dot(N0, L);
      if (opaque) {
        // (the wrapped diffuse in place of three's N.L: what it lacks, wrap - N.L, added)
        const flWrap = sat(nl.add(0.5).div(1.5));
        const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: V.dot(L.add(V).normalize()).clamp() });
        reflectedLight.directDiffuse.addAssign(color.mul(flWrap.sub(sat(nl))).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(F.oneMinus()));
      }
      if (kind === 'OIL') {
        const H = normalize(L.add(V));
        reflectedLight.directSpecular.addAssign(color.mul(sat(nl)).mul(flFilm(sat(dot(H, L)))).mul(pow(sat(dot(N0, H)), 400.0)).mul(50.0));
      }
    }
    finish(builder: N) {
      const { reflectedLight, outgoingLight } = builder.context;
      const V = positionViewDirection, D = u.uFlC.y, ior = u.uFlC.x;
      const c = float(1.0).sub(sat(dot(normalView, V))), F = kit.fresnel(ior).toVar('flF');
      const under = max(D.mul(float(1.0).sub(dot(vFlP.xz, vFlP.xz))).add(vFlP.y), 0.0).toVar('flUnder');
      const total = reflectedLight.directDiffuse.add(reflectedLight.indirectDiffuse).toVar('flTotal');
      let diffuse: N;
      if (kind === 'MILK') {
        // (the dish shows through only where the milk is thinnest, bluish there)
        const thin = exp(under.negate().div(0.012));
        diffuse = mix(total, mix(total.mul(vec3(0.8, 0.88, 1.0)), vec3(0.03), thin.mul(0.6)), thin);
      } else if (kind === 'CHOC') diffuse = total.mul(float(1.0).sub(c.mul(0.15)));
      else {
        const { wN, wI } = kit.world();
        const lit = total.div(max(diffuseColor.rgb, vec3(0.03))).toVar('flLit');
        const d = normalize(kit.worldToObj(refract(wI, wN, float(1.0).div(ior)))).toVar('flD');
        const down = under.add(0.01).div(max(d.y.negate(), 0.3)).toVar('flDown');
        const fp = vFlP.add(d.mul(down)).toVar('flFp');
        const T = exp(log(max(u.uFlB.rgb, vec3(1e-3))).mul(2.0).mul(down).div(u.uFlB.w));
        // (the basin's floor: pale, a little uneven, lit through the surface by the lamps, gathered into caustics)
        const floorC = u.uFlK1.mul(vnoise3(vec3(fp.xz.mul(6.0), 2.0)).mul(0.3).add(0.85));
        const caus = fns.flCaustic(fp.xz, t, under.add(0.02)).toVar('flCaus');
        let seen: N = floorC.mul(lit.mul(0.5).mul(caus.mul(caus).mul(0.3).add(0.7)).add(kit.lcEnv(vec3(0.0, 1.0, 0.0), 0.8).mul(0.35))).toVar('flSeen');
        if (kind === 'INK') {
          // (the ink on the way down: absorbed by its colour, some light scattered back by it)
          const tau = float(0.0).toVar('flTau'), back = vec3(0.0).toVar('flBack');
          Loop(4, ({ i }: N) => {
            const at = vFlP.add(d.mul(down).mul(float(i).add(0.5)).div(4.0));
            const rho = fns.flInk(at, t).mul(down).div(4.0).mul(9.0).toVar();
            back.addAssign(exp(tau.mul(-1.5)).mul(rho).mul(lit.mul(0.3).add(0.12)));
            tau.addAssign(rho);
          });
          const inkT = exp(tau.negate().mul(u.uFlK2.oneMinus()).mul(2.2));
          seen = seen.mul(inkT).add(back.mul(mix(u.uFlK2, vec3(0.5, 0.6, 0.9), 0.35)).mul(0.7));
        }
        diffuse = seen.mul(T).mul(F.oneMinus());
        if (kind === 'OIL') {
          // (the film in the room's light: the slick's colours; bare water only the surface's own reflection)
          const R = reflect(wI, wN);
          diffuse = mix(diffuse, diffuse.mul(0.4), flOil).add(flFilm(sat(dot(normalView, V))).mul(kit.lcEnv(R, 0.05).mul(4.0).add(0.06)));
        }
      }
      outgoingLight.assign(diffuse.add(reflectedLight.directSpecular).add(reflectedLight.indirectSpecular));
      super.finish(builder);
    }
  }
  if (see || opaque) m.setupLightingModel = function (this: N) {
    return new FluidLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, false, false, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u };
}
