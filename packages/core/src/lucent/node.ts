// The lucent harness for node materials (WebGPU): what V1's lucent/material.ts (addLucent) did, for glass, crystal,
// wax and ice (tsl/lucent.ts, tsl/glass.ts, tsl/film.ts). As V1, three's own transmission is left off: under WebGPU it
// samples the scene drawn behind the object (a copy of the frame so far, PhysicalLightingModel's backdrop), and on
// this stage there is nothing behind it but a dark room, so refractive things come out as tinted plastic. Instead the
// light through the object is taken straight from the room the stage gives light-carrying materials (a dark gallery
// with soft panels of differing warmth, asked for through the registry's carryLight; stage.ts sets it as the
// material's envMap), along the ray refracted in and out again (lcThrough), once per colour channel when the surface
// has dispersion, so edges split white panels into fringes: environment-mapped refraction with chromatic dispersion as
// in Fernando & Kilgard, "The Cg Tutorial" (2003), ch. 7, with a second interface from Wyman (2005). On the way
// through, light is absorbed by Beer-Lambert's law over the path length (a sphere's chord: thin at the edges, thick
// face-on). What the ray meets inside (cloud, veils, cracks, bubbles, specks) is mixed in, the cloudy part lit as a
// diffuse body by three's own lights; the part reflected (Schlick's Fresnel) is three's specular, unchanged.
// Wax: light carried through the body is the thickness trick of Barré-Brisebois & Bouchard, "Approximating
// Translucency for a Fast, Cheap and Convincing Subsurface Scattering Look" (GDC 2011), thinness taken from the edge
// (1 - N.V); diffuse light wraps past the shadow line (Green, GPU Gems 2004, ch. 16). A clear wax on the card is a cast
// sheet whose polished edges glow with the light piped inside it (Hecht, "Optics", 2002, ch. 4).
// Crystal facets are Worley cells over the normal's direction (lcFacet); fire is dispersion; a thin film is three's
// iridescence. A crystal on a cut stone's shape follows the light through its faces (lucentCutFns). Frost blurs the
// refraction by reading a rougher level of the room.
// Where V1 patched three's shader text, here:
//  colour            the tip's tint, glass's stained pieces, came, rime and the depth layer's wear: set in
//                    setupDiffuseColor (three's shadow pass reads colorNode's alpha); roughnessNode, metalnessNode;
//  normal            the relief's slope and a piece's tilt, facets, waviness: normalNode; occlusion: aoNode;
//  lights            a lighting model (three's PhysicalLightingModel): the relief's self-shadow on the key light; wax's
//                    wrapped diffuse and carried light; the lobes of cracks, dichroic coats and soap films; a cut
//                    stone's flash where its leaving rays meet a directional light;
//  transmission      V1's transmission_fragment: the lighting model's finish, which rewrites the diffuse as V1 did
//                    (the room seen through, the inside, the glow) before three's clear coat and sheen.
// Cost per pixel: 1 room lookup for the light through (3 with dispersion) and 1 for the light caught inside; the
// inside: up to 10 vnoise3 and 10 hash31; facets one cell3; waviness or frost 3 or 4 vnoise3; glass's newer parts an
// 8-cell search or two vnoise3 more, twice (the relief and the colour); a cut stone 4 lookups (10 with dispersion) and
// 3 searches of its 33 or 34 faces. No extra passes besides the relief's bake.
import { Vector3, Vector4, Color, Euler, PhysicalLightingModel } from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { MaterialPreset, Surface } from '../preset';
import type { LucentStructure } from '../lucent';
import { lucentParams } from './params';
import { depthLayer } from '../depth/node-layer';
import { vnoise3, fbm3f } from '../tsl/noise';
import { lcThrough, lcInside, lcFacet, lcSilk, lcJardin, lucentCutFns } from '../tsl/lucent';
import { glassFns, type GlassUniforms } from '../tsl/glass';
import { filmPhase } from '../tsl/film';
import { motionOff } from '../prefs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (TSL's typings do not follow a node through a layout function, so the functions are taken loosely typed)
const {
  Fn, If, uniform, uniformArray, float, vec3, vec4, dot, normalize, length, max, min, mix, clamp, smoothstep, step, pow, exp, log, abs, floor, fract, cos,
  select, refract, reflect, dFdx, dFdy, varying, positionGeometry, positionView, positionViewDirection, normalView, normalViewGeometry, faceDirection,
  modelViewMatrix, modelWorldMatrix, cameraViewMatrix, transformNormalToView, materialColor, materialRoughness, materialEnvIntensity, pmremTexture,
  diffuseColor, diffuseContribution, specularColor, specularF90, roughness, BRDF_Lambert, F_Schlick,
} = TSL as N;
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const pow2 = (x: N): N => x.mul(x);

/** Joins a glass, crystal, wax or ice structure to a node material. */
export function lucentNode(m: N, preset: MaterialPreset, s: Surface, carryLight: (see: number, tint: string) => void) {
  const st = preset.structure as LucentStructure;
  const p = lucentParams(st, s.color, s.attenuationColor ?? s.color, !!preset.depth, preset.specimen);
  const cut = p.cut, ex = p.ex, defs = ex?.defines ?? [], has = (d: string) => defs.includes(d);
  const wax = st.type === 'wax';
  // (a clear wax on the card is a cast sheet, its face as shapes/index.ts card() turns it)
  const sheet = wax && preset.specimen === 'card' ? new Vector3(0, 0, 1).applyEuler(new Euler(-0.22, -0.5, 0, 'XYZ')) : null;
  const clarity = p.d[2] * (s.transmission ?? 1), abs0 = new Color(s.attenuationColor ?? '#ffffff');
  const v4 = (v: number[]) => uniform(new Vector4(...(v as [number, number, number, number])));
  const u: Record<string, N> = {
    uLcA: v4(p.a), uLcB: v4(p.b), uLcC: v4(p.c), uLcD: v4([p.d[0], p.d[1], clarity, 0]), uLcTint: uniform(new Color(p.tint)),
    uLcAbs: v4([abs0.r, abs0.g, abs0.b, s.attenuationDistance ?? 1e4]), uLcOpt: v4([s.ior ?? 1.5, s.dispersion ?? 0, s.thickness ?? 1, 0]),
  };
  if (sheet) u.uLcSheet = uniform(sheet);
  // (the cut: half the spread of index over the three colours, as three and glTF's dispersion take it, (ior - 1) / 20
  // times dispersion across C to F; silk and zoning; the stone's axis)
  if (cut) {
    u.uLcQ = v4([((s.ior ?? 1.5) - 1) * 0.025 * (s.dispersion ?? 0), cut.silk, cut.zoning, 0]);
    u.uLcAx = uniform(new Vector3(...cut.axis));
  }
  if (ex) {
    'EFGH'.split('').forEach((k, i) => { u[`uLc${k}`] = v4(ex.v[i]); });
    ex.colors.forEach((c, i) => { u[`uLcK${i}`] = uniform(new Color(c)); });
  }
  // (named, so every shader that calls the functions names them alike: see touch in tsl/depth.ts)
  for (const [k, n] of Object.entries(u)) n.setName(k);
  const planes = cut ? uniformArray(cut.planes.map((v) => new Vector4(...v)), 'vec4') : null;
  const g = ex ? glassFns(defs, u as GlassUniforms) : null;
  const layer = g ? depthLayer(m, preset.depth, preset.wear, { height: g.glassHeight, id: `lucent:glass-${defs.join('')}`, uniforms: u, space: 'object', smooth: true }) : null;
  const fns = layer?.fns;
  if (layer) Object.assign(m.userData.depth.uniforms, u);
  m.userData.lucentNode = { uniforms: u };

  m.transmission = 0;
  m.dispersion = 0;
  if (p.film) { m.iridescence = Math.max(m.iridescence, p.film); m.iridescenceIOR = 1.7; m.iridescenceThicknessRange = [250, 600]; }
  if (p.bloom) { m.sheen = Math.max(m.sheen, p.bloom); m.sheenColor.set(s.color); m.sheenRoughness = 0.85; }
  // (for the stage: how much light gets through, to lighten the floor shadow, and the colour of the bright patch)
  carryLight(wax ? Math.max(clarity * 0.8, p.d[0] * 0.3) : clarity * (1 - 0.4 * p.c[0]) * (1 - 0.3 * (ex?.v[1][0] ?? 0)), wax ? p.tint : s.attenuationColor ?? s.color);
  // (for the opt-in scattering pass, core/scatter: how far light spreads under wax, in its glow colour, in units of the
  // fitted specimen (radius 1, taken as a 100 mm piece): paraffin carries light about a centimetre, 0.2, at full wrap;
  // plain data, read only when that pass runs)
  if (wax) m.userData.scatter = { width: 0.24 * p.d[1], tint: p.tint };
  // (a soap film's clock: on while the material is drawn and motion is allowed, at most a twentieth of a second a
  // frame, so it stands still off screen and under reduced motion and does not jump when it comes back)
  if (has('LC_SOAP')) {
    let last = 0;
    u.uLcH.onRenderUpdate(() => {
      const now = performance.now();
      if (last && !motionOff()) u.uLcH.value.w += Math.min(0.05, (now - last) / 1000);
      last = now;
    });
  }

  // The room's light in a world direction, as blurred as a roughness: the material's own environment (the gallery the
  // stage gives it), read when the shader is built; none, no light (as V1's lcEnv without an envMap).
  const lcEnv = (dir: N, rough: N): N => (m.envMap ? pmremTexture(m.envMap, dir, rough).rgb.mul(materialEnvIntensity) : vec3(0.0));
  const toView = (v: N): N => modelViewMatrix.mul(vec4(v, 0.0)).xyz, toObj = (v: N): N => vec4(v, 0.0).mul(modelViewMatrix).xyz;
  const worldToObj = (v: N): N => vec4(v, 0.0).mul(modelWorldMatrix).xyz;
  const toW: N = { mul: (v: N) => modelWorldMatrix.mul(vec4(v, 0.0)).xyz };
  const cf = planes ? lucentCutFns({ planes, count: cut!.planes.length, env: lcEnv, dark: () => !!m.envMap, intensity: materialEnvIntensity }) : null;
  // (every uniform read in a layout function, touched once in the fragment: see touch in tsl/depth.ts)
  const touch: N = Object.values(u).reduce((a: N, n: N) => a.add(dot(n, n).mul(0.0)), float(0.0)).add(planes ? planes.element(0).x.mul(0.0) : 0.0);

  // The fragment's own scope: derivatives first, then the colour, the frost, the relief.
  const vLcP = varying(positionGeometry, 'vLcP');
  const lcTip = u.uLcC.z.mul(smoothstep(0.6, 2.0, length(vLcP))).toVar('lcTip');
  const tinted = mix(materialColor, u.uLcTint, lcTip.mul(0.6));
  const lcFrost = Fn(() => {
    const f = float(u.uLcC.x).toVar();
    If(u.uLcC.w.greaterThan(0.0), () => { f.assign(max(f, u.uLcC.w.mul(smoothstep(0.42, 0.62, vnoise3(vLcP.mul(u.uLcA.x).mul(0.8).add(5.0)))))); });
    return f;
  })().toVar('lcFrost');
  const silkPx = cut ? max(length(dFdx(vLcP)), length(dFdy(vLcP))).toVar('lcSilkPx') : null;
  let colour: N = tinted, rough: N = max(materialRoughness, lcFrost.mul(0.6)), metal: N = null, normal: N = normalView;
  // (glass's newer parts: what they leave for the lights and the light through)
  const gx: Record<string, N> = { piece: vec3(1.0), came: float(0.0), ck: float(0.0), ckN: vec3(0.0, 0.0, 1.0), dk: float(1.0), ri: float(0.0), mist: float(0.0), soapNd: float(0.0) };
  let dps: N = null;
  if (layer && fns && g) {
    const face = faceDirection, vP = layer.vDepthP;
    const lcGn = normalize(normalViewGeometry).mul(face).toVar('lcGn');
    const dx = dFdx(positionView), dy = dFdy(positionView);
    const lcCurv = dot(dFdx(lcGn), dx).add(dot(dFdy(lcGn), dy)).div(max(dot(dx, dx).add(dot(dy, dy)), 1e-10)).toVar('lcCurv');
    const lcPx = max(length(dFdx(vP)), length(dFdy(vP))).toVar('lcPx');
    dps = fns.depthBegin(vP, normalize(layer.vDepthN).mul(face), lcPx, smoothstep(4.0, 16.0, lcCurv), positionViewDirection);
    const at = dps.get('p');
    let col: N = tinted, r: N = materialRoughness, mt: N = float(0.0), tilt: N = vec3(0.0);
    if (has('LC_STAIN')) {
      // (the piece: its colour from the palette, its own tone and tilt; the came: dull lead, opaque)
      const c = g.lcStainAt(at).get('c').toVar('lcStain');
      const w = vnoise3(at.mul(9.0)).mul(0.006).add(0.022), i = floor(c.y.mul(4.0));
      gx.came = u.uLcF.x.mul(float(1.0).sub(smoothstep(w.mul(0.8), w.mul(1.02).add(lcPx), c.x))).toVar('lcCame');
      const pal = select(i.lessThan(1.0), u.uLcK0, select(i.lessThan(2.0), u.uLcK1, select(i.lessThan(3.0), u.uLcK2, u.uLcK3)));
      gx.piece = pal.mul(fract(c.y.mul(7.31)).mul(0.5).add(0.75)).mul(vnoise3(at.mul(vec3(2.0, 8.0, 2.0)).add(c.y.mul(40.0))).mul(0.2).add(0.9)).toVar('lcPiece');
      tilt = fract(c.y.mul(vec3(17.1, 31.3, 7.7))).sub(0.5).mul(0.16).mul(u.uLcF.x);
      col = mix(col, u.uLcK4.mul(vnoise3(at.mul(30.0)).mul(0.5).add(0.75)), gx.came);
      r = mix(r, 0.42, gx.came); mt = gx.came.mul(0.75);
    }
    if (has('LC_CRACK')) {
      const c = g.lcCrackAt(at).toVar('lcCrack'), cc = c.get('c');
      gx.ck = u.uLcE.z.mul(float(1.0).sub(smoothstep(0.0, lcPx.mul(1.5).add(0.0025), cc.x))).toVar('lcCk');
      gx.ckN = normalize(transformNormalToView(c.get('dir'))).toVar('lcCkN');
      tilt = tilt.add(fract(cc.y.mul(vec3(17.1, 31.3, 7.7))).sub(0.5).mul(0.08).mul(u.uLcE.z));
    }
    if (has('LC_DICHRO')) gx.dk = fbm3f(at.mul(u.uLcA.x).add(3.0), lcPx.mul(u.uLcA.x)).mul(0.3).add(0.85).toVar('lcDk');
    if (has('LC_DROPS')) gx.mist = g.lcDrops(at, lcPx).y.toVar('lcMist');
    if (has('LC_RIME')) {
      gx.ri = g.lcRime(at, lcPx).toVar('lcRi');
      col = mix(col, vec3(0.92, 0.95, 0.98), gx.ri); r = mix(r, 0.6, gx.ri);
    }
    if (has('LC_SOAP')) {
      // (the film drains: thin at the top, thicker below, stirred into swirls that drift and turn with its clock)
      const t = u.uLcH.w;
      const q0 = vLcP.mul(2.2).add(vec3(0.0, t.mul(-0.04), 0.0)).toVar();
      const q8 = q0.mul(0.8);
      const q = q0.add(vec3(vnoise3(q8.add(vec3(0.0, 0.0, t.mul(0.02)))), vnoise3(q8.add(9.0)), vnoise3(q8.add(17.0))).mul(0.7));
      const sw = fbm3f(q, lcPx.mul(2.2)), y = float(0.5).sub(normalize(vLcP).y.mul(0.5)).toVar();
      gx.soapNd = u.uLcH.z.mul(1.33).mul(smoothstep(0.0, 0.12, y).mul(y.mul(0.7).add(0.3))).mul(sw.mul(0.8).add(0.6)).mul(cos(t.mul(0.07)).mul(0.12).add(0.88)).toVar('lcSoapNd');
    }
    const worn = fns.depthWear(dps, col, r, mt).toVar('lcWorn');
    colour = worn.get('color');
    // (drops' mist scatters as frost does; wear that dulls the face, dust and scratches, scatters light as frost does)
    let frost: N = lcFrost;
    if (has('LC_DROPS')) frost = max(frost, gx.mist.mul(0.6));
    frost = max(frost, sat(worn.get('rough').sub(materialRoughness).mul(1.5)).mul(gx.came.oneMinus())).toVar('lcFrostW');
    gx.frost = frost;
    rough = max(worn.get('rough'), frost.mul(0.6));
    metal = worn.get('metal');
    normal = normalize(fns.depthNormal(dps, normalView).add(toView(tilt)));
  }
  const frost: N = gx.frost ?? lcFrost;
  // (cells over direction and, more weakly, position: a smooth shape is cut into faces, and a flat face shows several,
  // as one sees other faces reflected inside a cut stone; then hand-blown waviness, a frosted or tumbled surface pitted
  // finer)
  const n0 = normal;
  normal = Fn(() => {
    const n = vec3(n0).toVar();
    If(u.uLcB.z.greaterThan(0.0), () => {
      const on = normalize(toObj(n));
      const f = lcFacet(on.add(vLcP.mul(0.35)), u.uLcB.w).sub(vLcP.mul(0.35));
      n.assign(normalize(mix(n, normalize(toView(normalize(f))), u.uLcB.z)));
    });
    const wave = u.uLcC.y.add(frost.mul(0.3)).toVar();
    If(wave.greaterThan(0.0), () => {
      const q = vLcP.mul(u.uLcA.x).mul(frost.mul(5.0).add(1.0)).toVar();
      const gv = toView(vec3(vnoise3(q), vnoise3(q.add(17.3)), vnoise3(q.add(41.1))).sub(0.5)).toVar();
      n.assign(normalize(n.add(gv.sub(n.mul(dot(n, gv))).mul(wave.mul(0.7)))));
    });
    return n;
  })();
  const setupDiffuse = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { setupDiffuse.call(this, builder); diffuseColor.assign(vec4(colour, diffuseColor.a)); };
  m.roughnessNode = rough.add(touch);
  if (metal) m.metalnessNode = metal;
  m.normalNode = normal;
  if (layer && dps) m.aoNode = dps.get('ao').add(layer.touch);

  // (a dichroic coat's reflectance at the cosine ci, three wavelengths: a stack of thin layers of index about 2; a
  // soap film's: one film of index 1.33, both faces)
  const lcDichro = (ci: N, k: N): N => { const r = filmPhase(u.uLcF.w.mul(k), ci, 4.0); return min(r.mul(r).mul(1.8).mul(u.uLcF.z), vec3(0.95)); };
  const lcSoap = (ci: N): N => filmPhase(gx.soapNd, ci, 1.77).mul(0.3).mul(u.uLcH.y);
  const glints = !!layer && (has('LC_CRACK') || has('LC_DICHRO') || has('LC_SOAP'));

  class LucentLight extends PhysicalLightingModel {
    keyed = false;
    glow: N; dl: N; flash: N; cutOut: N; lcOn: N; seen: N; lenV: N;
    // (three's start builds the lights (direct, per light) and the room's light, so what they add to is made first)
    start(builder: N) {
      this.glow = vec3(0.0).toVar('lcGlow');
      if (sheet) this.dl = vec3(0.0).toVar('lcDl');
      if (cf && u.uLcQ) {
        // (the cut stone, worked out before the lights so each directional light can add its flash: the body's
        // absorption per unit, deeper and paler in bands across the stone (colour zoning), as read where the first run
        // inside crosses them; then the light followed through the faces)
        const V = positionViewDirection, wN = vec4(normalView, 0.0).mul(cameraViewMatrix).xyz, wI = vec4(V, 0.0).mul(cameraViewMatrix).xyz.negate();
        const ior = u.uLcOpt.x, lcD = refract(wI, wN, float(1.0).div(ior)).toVar('lcD');
        const lcD0 = normalize(worldToObj(lcD)).toVar('lcD0');
        this.lcOn = step(cf.lcCutOut(vLcP), 0.06).toVar('lcOn');
        this.lenV = u.uLcOpt.z.mul(max(dot(wN, lcD).negate(), 0.08)).toVar('lcLen');
        this.seen = vec3(0.0).toVar('lcSeen');
        const w = [0, 1, 2].map((b) => vec3(0.0).toVar(`lcCw${b}`));
        const dirs = [0, 1, 2].map((b) => [0, 1, 2].map((c) => vec3(0.0).toVar(`lcCd${b}${c}`)));
        this.cutOut = { w, dirs };
        If(this.lcOn.greaterThan(0.5), () => {
          const sig = log(max(u.uLcAbs.rgb, vec3(1e-3))).negate().div(u.uLcAbs.w).toVar();
          const zq = vLcP.add(lcD0.mul(0.4)).toVar();
          const zb = float(0.5).add(float(0.5).mul(TSL.sin(dot(zq, normalize(TSL.cross(u.uLcAx, vec3(1.0, 0.0, 0.0)))).mul(11.0).add(vnoise3(zq.mul(2.0)).mul(2.5)))));
          sig.mulAssign(float(1.0).add(u.uLcQ.z.mul(smoothstep(0.2, 0.8, zb).mul(1.4).sub(0.7))));
          const c = cf.lcCut(vLcP, lcD0, ior, u.uLcQ.x, sig, toW);
          this.seen.assign(c.c); this.lenV.assign(c.len0);
          for (let b = 0; b < 3; b++) { w[b].assign(c.w[b]); for (let k = 0; k < 3; k++) dirs[b][k].assign(c.dirs[b][k]); }
        });
      }
      super.start(builder);
    }
    direct(data: N, builder: N) {
      const { lightDirection: L, lightNode, reflectedLight } = data;
      let color = data.lightColor;
      const light = lightNode?.light;
      if (layer?.parallax && fns && dps && light?.isDirectionalLight && (light.castShadow || !this.keyed)) {
        this.keyed = true;
        color = color.mul(fns.depthShadow(dps, L));
      }
      super.direct({ ...data, lightColor: color }, builder);
      const N0 = normalView, V = positionViewDirection, nl = dot(N0, L);
      if (this.cutOut && light?.isDirectionalLight) {
        const flash = cf!.lcFlash(this.cutOut, color, L, (v: N) => cameraViewMatrix.mul(vec4(v, 0.0)).xyz);
        this.seen.addAssign(flash.mul(this.lcOn));
      }
      if (sheet && light?.isDirectionalLight) this.dl.addAssign(color);
      if (wax) {
        // (light carried through the body: seen through it, round the rim turned to the light, and re-emerging deeper
        // in colour all over the lit side)
        const lt = L.add(N0.mul(0.45)), edge = float(1.0).sub(sat(dot(N0, V)));
        const through = pow(sat(dot(V, lt.negate())), 3.0), side = pow2(sat(nl.mul(0.5).add(0.5)));
        let k: N;
        if (sheet) {
          // (a frosted sheet scatters forward: a light behind it shows through as a soft bright patch where the lamp
          // stands behind it, the lobe of light transmitted through a rough face (Walter et al. 2007), fading away
          // from it; little comes back from a light in front)
          const fw = sat(dot(V, L.negate()));
          k = pow(fw, 4.0).mul(0.35).add(pow(fw, 40.0).mul(3.0)).add(side.mul(0.1));
        } else k = edge.mul(edge).mul(0.9).add(0.1).mul(through.mul(4.0).add(side.mul(edge).mul(1.2)).add(0.1)).add(side.mul(0.3));
        this.glow.addAssign(color.mul(u.uLcTint).mul(u.uLcD.x).mul(k));
        // (the wrapped diffuse in place of three's N.L: what it lacks, wrap - N.L, added)
        const wrapNL = sat(nl.add(u.uLcD.y).div(u.uLcD.y.add(1.0)));
        const F: N = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: V.dot(L.add(V).normalize()).clamp() });
        reflectedLight.directDiffuse.addAssign(color.mul(wrapNL.sub(sat(nl))).mul(BRDF_Lambert({ diffuseColor: diffuseContribution })).mul(F.oneMinus()));
      }
      if (glints) {
        const H = normalize(L.add(V)), irr = color.mul(sat(nl)), hl = sat(dot(H, L)), hn = sat(dot(N0, H));
        const e = min(float(2.0).div(max(pow2(pow2(roughness)), 1e-4)).sub(2.0), 4000.0);
        // (a crack is a mirror inside the glass: it flashes when the light stands at its angle)
        if (has('LC_CRACK')) reflectedLight.directSpecular.addAssign(color.mul(gx.ck).mul(pow(abs(dot(gx.ckN, H)), 24.0)).mul(3.0));
        if (has('LC_SOAP')) reflectedLight.directSpecular.addAssign(irr.mul(lcSoap(hl)).mul(pow(hn, e)).mul(e.add(2.0)).mul(0.125));
        if (has('LC_DICHRO')) reflectedLight.directSpecular.addAssign(irr.mul(lcDichro(hl, gx.dk)).mul(pow(hn, e)).mul(e.add(2.0)).mul(0.125));
      }
    }
    finish(builder: N) {
      const { reflectedLight, outgoingLight } = builder.context;
      const V = positionViewDirection, nrm = normalView;
      const lcNV = sat(dot(nrm, V)), ior = u.uLcOpt.x, spread = ior.sub(1.0).mul(0.15).mul(u.uLcOpt.y);
      const wN = vec4(nrm, 0.0).mul(cameraViewMatrix).xyz.toVar('lcWN'), wI = vec4(V, 0.0).mul(cameraViewMatrix).xyz.negate().toVar('lcWI');
      const blur = max(roughness, frost.mul(0.75));
      let seen: N;
      if (cut) seen = this.seen;
      else {
        const s0 = sheet ? lcEnv(wI, 0.3) : lcEnv(lcThrough(wI, wN, ior), blur);
        seen = (sheet ? s0.mul(smoothstep(0.2, 0.9, dot(s0, vec3(0.3, 0.55, 0.15)).div(max(materialEnvIntensity, 1e-3)))) : s0).toVar('lcSeen');
        If(spread.greaterThan(0.0), () => {
          seen.x.assign(lcEnv(lcThrough(wI, wN, ior.sub(spread)), blur).x);
          seen.z.assign(lcEnv(lcThrough(wI, wN, ior.add(spread)), blur).z);
        });
      }
      const lcD = refract(wI, wN, float(1.0).div(ior)).toVar('lcDf');
      const lenV = cut ? this.lenV : u.uLcOpt.z.mul(max(dot(wN, lcD).negate(), 0.08)).toVar('lcLenf');
      const att = mix(u.uLcAbs.rgb, u.uLcTint, lcTip);
      const T = (cut ? select(this.lcOn.greaterThan(0.5), vec3(1.0), exp(log(max(att, vec3(1e-3))).mul(lenV).div(u.uLcAbs.w))) : exp(log(max(att, vec3(1e-3))).mul(lenV).div(u.uLcAbs.w))).toVar('lcT');
      if (cut) seen = select(this.lcOn.greaterThan(0.5), seen, lcEnv(lcThrough(wI, wN, ior), blur));
      let spec: N = reflectedLight.directSpecular.add(reflectedLight.indirectSpecular);
      if (layer) {
        T.mulAssign(pow(gx.piece, vec3(lenV.mul(0.5).add(1.0))));
        if (has('LC_DICHRO')) {
          // (the coat reflects its colour and passes the rest)
          const dr = lcDichro(lcNV, gx.dk).toVar();
          T.mulAssign(dr.oneMinus());
          spec = spec.add(dr.mul(lcEnv(reflect(wI, wN), roughness)));
        }
        if (has('LC_SOAP')) {
          const sr = lcSoap(lcNV).toVar();
          T.mulAssign(sr.oneMinus());
          spec = spec.add(sr.mul(lcEnv(reflect(wI, wN), 0.02)).mul(2.0));
        }
      }
      const dObj = normalize(worldToObj(lcD));
      const lcIn = lcInside(vLcP, dObj, lenV, cut ? vec4(u.uLcA.xyz, 0.0) : u.uLcA, cut ? vec4(0.0, u.uLcB.yzw) : u.uLcB).toVar('lcIn');
      let jardin: N = null;
      if (cut) {
        // (a cut stone's feathers and veils are its own small ones, at depth (lcJardin), not the two large crack planes
        // and three veil planes a rough crystal has; a feather mirrors the room. Silk: a soft sheen of needles, lit as
        // the cloud is, and bright where they catch the light)
        const lcD0 = normalize(worldToObj(lcD));
        jardin = lcJardin(vLcP, lcD0, lenV, u.uLcA.x, u.uLcA.w, u.uLcB.x).toVar('lcJ');
        lcIn.x.addAssign(jardin.get('r').x.mul(this.lcOn));
        If(u.uLcQ.y.greaterThan(0.0), () => {
          const sk = lcSilk(vLcP, lcD0, lenV, u.uLcAx, silkPx);
          lcIn.x.addAssign(this.lcOn.mul(u.uLcQ.y).mul(0.06));
          lcIn.z.addAssign(this.lcOn.mul(u.uLcQ.y).mul(0.35).mul(sk));
        });
      }
      const f0 = pow2(ior.sub(1.0).div(ior.add(1.0))), c5 = lcNV.oneMinus(), lcF = f0.add(f0.oneMinus().mul(pow2(pow2(c5))).mul(c5)).toVar('lcF');
      let scatter: N = sat(lcIn.x.add(frost.mul(0.2)).add(1.0).sub(u.uLcD.z));
      if (layer) {
        scatter = max(scatter, gx.came);
        // (an etched face scatters as much as it passes: milky, lit by the lamps as well as the room behind)
        if (has('LC_FROST')) scatter = max(scatter, u.uLcC.x.mul(0.45));
        // (fern frost is white ice; a mist of fine drops scatters as a frosted face does)
        scatter = max(scatter, max(gx.ri.mul(0.92), gx.mist.mul(0.6)));
      }
      scatter = scatter.toVar('lcScatter');
      const lit = reflectedLight.directDiffuse.add(reflectedLight.indirectDiffuse).toVar('lcLit');
      let diffuse: N = mix(seen.mul(T).mul(lcF.oneMinus()).mul(float(1.0).sub(lcIn.y.mul(0.85))), lit, scatter).mul(float(1.0).sub(lcIn.y.mul(0.6).mul(scatter)))
        .add(lcIn.z.mul(lit.add(lcEnv(wN, 1.0))).mul(1.5)).add(this.glow.mul(T));
      if (cut && cf) {
        // (the feather's mirror, the light it sends up crossing the coloured body there and back; the room mirrored in
        // the crown's faces, as crisp as the faces are, toned down by half, as a stone is photographed with its lamps
        // kept small and off the table)
        const lcD0 = normalize(worldToObj(lcD));
        diffuse = diffuse.add(jardin.get('r').y.mul(this.lcOn).mul(u.uLcA.w).mul(cf.lcOutLight(reflect(lcD0, jardin.get('n')), toW))
          .mul(exp(log(max(att, vec3(1e-3))).mul(2.0).mul(lenV).div(u.uLcAbs.w))).mul(0.4));
        spec = spec.add(this.lcOn.mul(lcF.mul(0.5).mul(cf.lcDark(lcEnv(reflect(wI, wN), roughness))).sub(reflectedLight.indirectSpecular)));
      }
      if (sheet) {
        // (the edges: the light the sheet takes in on both faces, from the room and the lamps, piped out at its rim)
        const ax = normalize(modelWorldMatrix.mul(vec4(u.uLcSheet, 0.0)).xyz), on = normalize(worldToObj(wN));
        const edge = smoothstep(0.55, 0.9, float(1.0).sub(abs(dot(on, u.uLcSheet))));
        diffuse = diffuse.add(edge.mul(u.uLcTint).mul(u.uLcD.x).mul(2.5).mul(lcEnv(ax, 1.0).add(lcEnv(ax.negate(), 1.0)).add(this.dl.mul(0.15))));
      }
      // (the cracks: the room mirrored in their planes)
      if (layer && has('LC_CRACK')) diffuse = diffuse.add(gx.ck.mul(lcEnv(reflect(wI, vec4(gx.ckN, 0.0).mul(cameraViewMatrix).xyz), 0.15)).mul(0.8));
      outgoingLight.assign(diffuse.add(spec));
      super.finish(builder);
    }
  }
  m.setupLightingModel = function (this: N) {
    return new LucentLight(this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, false, false, this.useRetroreflection, this.useDiffuseRoughness);
  };
  return { uniforms: u, layer };
}
