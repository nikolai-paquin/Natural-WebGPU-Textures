// Light-carrying solids (glass, crystal, wax, ice) in TSL: LUCENT and LUCENT_CUT in ../glsl/lucent.ts, function for
// function, with their comments and citations (test/parity/lucent.parity.ts checks them number for number). The parts
// of the look worked out from position alone; the refraction itself reads the room's light (lcEnv), which lucent/node.ts
// gives the functions that need it. Also used by the gem and liquid families. Written for this project; no third-party
// shader code.
//
// lcThrough(I, n, eta) → the direction a ray leaves a solid after entering it along I at a surface of outward normal n
// and leaving by its far side, refracted at both (Snell's law). The far side is not known in a forward renderer, so the
// solid is taken locally as a sphere touching the surface: its exit normal is the entry normal mirrored about the
// chord's perpendicular. This is the two-interface idea of Wyman, "An Approximate Image-Space Approach for Interactive
// Refraction" (SIGGRAPH 2005), with his back-face render replaced by that sphere assumption, so it costs no extra pass.
// Total internal reflection at the exit reflects instead. A ball of glass so shows the room turned upside down.
//
// lcBubble(q, stretch) → 0..1, a bubble's bright rim: one jittered sphere in about half the cells of a lattice
// stretched along y (bubbles rising in freezing water, or drawn out as glass is blown). One cell only, 1 hash.
//
// lcPlane(p, d, len, n, c) → LcHit { on, h }: on is 1 if the ray from p along d meets the plane dot(x, n) = c within len
// (h is where), else 0 (V1's `out vec3 h` is the struct's second member): a crack or a veil is such a plane, shown only
// where solid noise at h says it reaches, so it has a ragged edge. A ray-plane test is exact and costs no steps.
//
// lcInside(p, d, len, A, B) → (scatter, dark, bright): what the eye meets inside along the refracted ray from p in
// direction d, over len (object units): cloud and bubbles in five samples, two crack planes and three veil planes
// tested exactly. A = (scale, bubbles, cloud, cracks), B = (veils, inclusions, -, -). Scatter is cloudiness (ice's white
// core, veils), lit as a diffuse body; dark is inclusions that take light away; bright is cracks and bubble rims.
// Cost: five steps of up to one vnoise3 and two hash31, then up to five vnoise3 (features at zero are skipped).
//
// lcFacet(n, size) → a flat facet normal for direction n (not normalised): the direction to the nearest cellular feature
// point (Worley, "A Cellular Texture Basis Function", SIGGRAPH 1996) on a sphere of directions of radius size, so all
// directions in one Voronoi cell share one normal, as one face of a cut stone does. One cell3.
import { Fn, Loop, If, float, vec2, vec3, dot, fract, floor, length, normalize, refract, reflect, select, smoothstep, step, abs, max, min, mix, exp, pow, cos, sin, clamp, struct } from 'three/tsl';
import { hash31, vnoise3, cell3 } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' }), V3 = (name: string) => ({ name, type: 'vec3' }), V4 = (name: string) => ({ name, type: 'vec4' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const pow2 = (x: N): N => x.mul(x);

export const lcThrough = Fn(([I, n, eta]: N[]) => {
  const d = refract(I, n, float(1.0).div(eta)).toVar();
  const n2 = n.sub(d.mul(dot(n, d).mul(2.0))).toVar();
  const o = refract(d, n2.negate(), eta).toVar();
  return select(dot(o, o).lessThan(1e-4), reflect(d, n2.negate()), o);
}).setLayout({ name: 'lcThrough', type: 'vec3', inputs: [V3('I'), V3('n'), F('eta')] }) as N;

export const lcBubble = Fn(([q, stretch]: N[]) => {
  const c = q.mul(vec3(1.0, float(1.0).div(stretch), 1.0)), i = floor(c), f = fract(c).sub(0.5);
  const h = hash31(i).toVar();
  const o = vec3(h, fract(h.mul(7.13)), fract(h.mul(13.7))).sub(0.5).mul(0.45);
  const r = fract(h.mul(31.1)).mul(0.14).add(0.07).toVar(), l = length(f.sub(o)).toVar();
  const rim = smoothstep(r.mul(0.55), r.mul(0.92), l).mul(float(1.0).sub(smoothstep(r.mul(0.92), r, l)));
  return step(0.5, fract(h.mul(3.7))).mul(rim.add(float(1.0).sub(smoothstep(0.0, r, l)).mul(0.25)));
}).setLayout({ name: 'lcBubble', type: 'float', inputs: [V3('q'), F('stretch')] }) as N;

/** What lcPlane returns: on 1 if the ray meets the plane within its length, h where. */
export const LcHit = struct({ on: 'float', h: 'vec3' }, 'LcHit') as N;

export const lcPlane = Fn(([p, d, len, n, c]: N[]) => {
  const dn = dot(d, n).toVar();
  const t = c.sub(dot(p, n)).div(select(abs(dn).lessThan(1e-4), float(1e-4), dn)).toVar();
  return LcHit(step(0.0, t).mul(step(t, len)), p.add(d.mul(t)));
}).setLayout({ name: 'lcPlane', type: 'LcHit', inputs: [V3('p'), V3('d'), F('len'), V3('n'), F('c')] }) as N;

export const lcInside = Fn(([p, d, len, A, B]: N[]) => {
  const acc = vec3(0.0).toVar();
  const s = A.x, dt = len.div(5.0);
  Loop(5, ({ i }: N) => {
    const q = p.add(d.mul(dt.mul(float(i).add(0.5)))).toVar();
    const core = float(1.0).sub(smoothstep(0.15, 0.95, length(q)));
    If(A.z.greaterThan(0.0), () => { acc.x.addAssign(A.z.mul(core).mul(vnoise3(q.mul(s).mul(1.3)).mul(0.9).add(0.35)).mul(0.42)); });
    If(A.y.greaterThan(0.0), () => { acc.z.addAssign(A.y.mul(0.35).mul(lcBubble(q.mul(s).mul(4.0), 3.0))); });
    If(B.y.greaterThan(0.0), () => { acc.y.addAssign(B.y.mul(0.8).mul(lcBubble(q.mul(s).mul(3.0).add(21.0), 1.0))); });
  });
  If(A.w.greaterThan(0.0), () => {
    // (two cracks through the middle at odd angles, ragged where the noise runs out, brighter near their faces' middles)
    const n1 = normalize(vec3(0.35, 1.0, 0.55)), n2 = normalize(vec3(-0.9, 0.25, 0.4));
    const h1 = lcPlane(p, d, len, n1, 0.12).toVar();
    If(h1.get('on').greaterThan(0.0), () => {
      const h = h1.get('h');
      acc.z.addAssign(A.w.mul(smoothstep(0.42, 0.6, vnoise3(h.mul(s).mul(1.1)))).mul(float(1.0).sub(smoothstep(0.5, 0.95, length(h)))));
    });
    const h2 = lcPlane(p, d, len, n2, -0.2).toVar();
    If(h2.get('on').greaterThan(0.0), () => {
      const h = h2.get('h');
      acc.z.addAssign(A.w.mul(0.8).mul(smoothstep(0.45, 0.62, vnoise3(h.mul(s).mul(1.1).add(7.7)))).mul(float(1.0).sub(smoothstep(0.5, 0.95, length(h)))));
    });
  });
  If(B.x.greaterThan(0.0), () => {
    // (veils: three nearly parallel planes of faint cloud, stacked up the object)
    Loop(3, ({ i: k }: N) => {
      const fk = float(k).toVar();
      const n = normalize(vec3(float(0.25).sub(fk.mul(0.2)), 1.0, fk.mul(0.15).sub(0.1)));
      const hv = lcPlane(p, d, len, n, fk.mul(0.4).add(0.25)).toVar();
      If(hv.get('on').greaterThan(0.0), () => {
        acc.x.addAssign(B.x.mul(0.45).mul(smoothstep(0.35, 0.75, vnoise3(hv.get('h').mul(s).mul(1.3).add(fk.mul(9.1))))));
      });
    });
  });
  return min(acc, vec3(1.0));
}).setLayout({ name: 'lcInside', type: 'vec3', inputs: [V3('p'), V3('d'), F('len'), V4('A'), V4('B')] }) as N;

export const lcFacet = Fn(([n, size]: N[]) => n.add(cell3(n.mul(size)).get('near').div(size)))
  .setLayout({ name: 'lcFacet', type: 'vec3', inputs: [V3('n'), F('size')] }) as N;

// The cut stones (the crystal on the `gem` and `gem-step` shapes; lucent/cut.ts gives the faces): why a cut stone is
// bright. Light entering the crown meets the pavilion's facets beyond the critical angle and is totally reflected
// (Snell's law and total internal reflection, Hecht, "Optics", 4th ed., 2002, ch. 4), across to the facing pavilion
// facets and back up out of the crown, split into colours by dispersion as it leaves (Hecht ch. 3; the proportions
// that return the most light with fire are Tolkowsky's, "Diamond Design", 1919). Guy & Soler, "Graphics Gems
// Revisited: Fast and Physically-Based Rendering of Gemstones" (SIGGRAPH 2004) follow such paths through the stone's
// real faces; here, without their extra passes, the faces are given to the shader as planes and the view ray is
// followed through them: refracted in at the mesh's flat facet, then to the face it meets first (the exit from a
// convex solid is the nearest of the planes it is heading out of: the two-interface idea of Wyman 2005, with the back
// surface known exactly), where part leaves (Schlick's Fresnel) and the rest reflects on; three meetings at most, then
// what is left is taken to leave along its last direction. What leaves is the room in that direction (lcEnv), once per
// colour when the stone has dispersion; on the way the body colour is absorbed over the whole path (Beer-Lambert).
// Not as V1: V1's lcOutLight added the stage's directional lights where a leaving direction met one (a sharp flash, the
// scintillation). A node graph has no list of the lights to loop over in a function, so lcCut also returns each
// leaving direction (world space) and the share of light it carries, and the harness adds the flash in its lighting
// model, per directional light (lcFlash), the same sum in another place.
// Cost per pixel: the planes once to test the point lies on the cut and three times to follow the ray (about 34 dot
// products each), 4 lookups of the room, 10 with dispersion, and per directional light nine pows.

/** The light that leaves a cut stone, as lcCut gives it: the room's light `c`, the first run inside `len0`, and for each
 * of the three meetings the share `w` that left there and the directions red, green and blue left by (world space;
 * zero where that colour was totally reflected). */
export interface LcCutOut { c: N; len0: N; w: N[]; dirs: N[][] }

/** The cut-stone functions for one material: `planes` a uniformArray of vec4 (outward normal, distance), `count` its
 * length, `env(dir, rough)` the room's light (world space), `dark` (or a function asked when the shader is built) whether the room's dim walls are taken out (V1 did
 * so only when the material had the gallery). */
export function lucentCutFns(o: { planes: N; count: number; env: (dir: N, rough: N) => N; dark: boolean | (() => boolean); intensity?: N }) {
  const { planes, count, env } = o;
  const lcCutOut = Fn(([p]: N[]) => {
    const m = float(-9.0).toVar();
    Loop(count, ({ i }: N) => { const pl = planes.element(i); m.assign(max(m, dot(p, pl.xyz).sub(pl.w))); });
    return m;
  }).setLayout({ name: 'lcCutOut', type: 'float', inputs: [V3('p')] }) as N;
  // (the gallery's walls are a dim warm grey, kept so glass shows soft edges against them; a cut stone seen against
  // them turns a smoky beige, where one photographed in a dark field breaks into bright and black facets, so the walls'
  // own level is taken out of what leaves the stone and only the panels stay. The panels' warmth and coolness are taken
  // most of the way to grey, as gems are graded and photographed under lamps balanced to daylight (GIA's colour grading
  // under a daylight-equivalent lamp), so a colourless stone stays colourless and a coloured one takes its colour from
  // its own body alone)
  const lcDark = (L: N): N => {
    // (asked when the shader is built: the room may be given after the material is made)
    if (!(typeof o.dark === 'function' ? o.dark() : o.dark)) return L;
    const y = dot(L, vec3(0.3, 0.55, 0.15));
    return mix(L, vec3(y), 0.8).mul(smoothstep(0.16, 0.8, y.div(max(o.intensity ?? float(1.0), 1e-3)))).mul(1.25);
  };
  // (the room in a direction leaving the stone, object space o taken to the world by toW; the lamps' flash is lcFlash)
  const lcOutLight = (dir: N, toW: N): N => lcDark(env(normalize(toW.mul(dir)), 0.02));
  const lcLeave = (d: N, n: N, ior: N, toW: N): N => {
    const out = refract(d, n.negate(), ior).toVar();
    return select(dot(out, out).lessThan(1e-4), vec3(0.0), lcOutLight(out, toW));
  };
  // (a direction leaving, in the world, or zero where the ray is totally reflected)
  const leaving = (d: N, n: N, ior: N, toW: N): N => {
    const out = refract(d, n.negate(), ior).toVar();
    return select(dot(out, out).lessThan(1e-4), vec3(0.0), normalize(toW.mul(out)));
  };
  /** lcCut(p, d, ior, hs, sig, toW) → the light leaving towards the eye from a ray that has entered at p going d (object
   * space), ior and hs half its spread over the three colours, sig the absorption per unit, toW object to world. The
   * three meetings are written out (no hash in them); the search of the faces is a loop. */
  const lcCut = (p0: N, d0: N, ior: N, hs: N, sig: N, toW: N): LcCutOut => {
    const p = vec3(p0).toVar(), d = vec3(d0).toVar(), acc = vec3(0.0).toVar(), thr = vec3(1.0).toVar();
    const f0 = pow2(ior.sub(1.0).div(ior.add(1.0))).toVar();
    const len0 = float(0.0).toVar();
    const w: N[] = [], dirs: N[][] = [];
    for (let b = 0; b < 3; b++) {
      const tm = float(9.0).toVar(), n = vec3(d).toVar();
      Loop(count, ({ i }: N) => {
        const pl = planes.element(i).toVar();
        const dn = dot(d, pl.xyz).toVar();
        If(dn.greaterThan(1e-4), () => {
          const t = pl.w.sub(dot(p, pl.xyz)).div(dn).toVar();
          If(t.lessThan(tm), () => { tm.assign(t); n.assign(pl.xyz); });
        });
      });
      tm.assign(max(tm, 0.0));
      if (b === 0) len0.assign(tm);
      p.addAssign(d.mul(tm));
      thr.mulAssign(exp(sig.negate().mul(tm)));
      const o2 = refract(d, n.negate(), ior).toVar();
      const wb = vec3(0.0).toVar(`lcW${b}`);
      const gd = vec3(0.0).toVar(`lcG${b}`), rd = vec3(0.0).toVar(`lcR${b}`), bd = vec3(0.0).toVar(`lcB${b}`);
      If(dot(o2, o2).greaterThan(1e-4), () => {
        // (part leaves: Schlick's Fresnel at the angle outside; with dispersion each colour bends its own way)
        const c = float(1.0).sub(sat(dot(o2, n))).toVar();
        const Fr = f0.add(f0.oneMinus().mul(pow2(pow2(c))).mul(c));
        const L = lcOutLight(o2, toW).toVar();
        gd.assign(normalize(toW.mul(o2))); rd.assign(gd); bd.assign(gd);
        If(hs.greaterThan(0.0), () => {
          L.x.assign(lcLeave(d, n, ior.sub(hs), toW).x); L.z.assign(lcLeave(d, n, ior.add(hs), toW).z);
          rd.assign(leaving(d, n, ior.sub(hs), toW)); bd.assign(leaving(d, n, ior.add(hs), toW));
        });
        wb.assign(thr.mul(Fr.oneMinus()));
        acc.addAssign(wb.mul(L));
        thr.mulAssign(Fr);
      });
      w.push(wb); dirs.push([rd, gd, bd]);
      d.assign(reflect(d, n));
    }
    return { c: acc.add(thr.mul(0.5).mul(lcDark(env(normalize(toW.mul(d)), 0.6)))), len0, w, dirs };
  };
  /** The lamps where the cut's leaving directions meet one (V1's lcOutLight's sum over the directional lights): for one
   * directional light of colour `color` and view-space direction `L`, `toView` a world-to-view direction. The flash is
   * sharp, about a degree across, as a small lamp at a distance is: so the colours dispersion parts are parted on the
   * facet too, red and blue each lighting a facet of its own, the fire. */
  const lcFlash = (cut: LcCutOut, color: N, L: N, toView: (v: N) => N): N => {
    const fl = (v: N): N => select(dot(v, v).lessThan(1e-6), float(0.0), pow(sat(dot(normalize(toView(v)), L)), 2400.0).mul(6.0));
    let s: N = vec3(0.0);
    for (let b = 0; b < 3; b++) s = s.add(cut.w[b].mul(vec3(fl(cut.dirs[b][0]), fl(cut.dirs[b][1]), fl(cut.dirs[b][2]))));
    return s.mul(color);
  };
  return { lcCutOut, lcDark, lcOutLight, lcLeave, lcCut, lcFlash };
}

/** lcSilk(p, d, len, ax, px) → 0..1, silk: short needles of rutile in three directions 60 degrees apart, lying across
 * the stone's axis ax, seen at two depths along the first run (Hughes, "Ruby & Sapphire: A Gemologist's Guide", 2017);
 * each needle as wide as a pixel at least, dimmed as it widens, so it does not shimmer. Loops over runtime indices,
 * the needle's hash seeded by them in the shader. */
export const lcSilk = Fn(([p, d, len, ax, px]: N[]) => {
  const u = normalize(vec3(ax).cross(vec3(1.0, 0.0, 0.0))).toVar(), w = vec3(ax).cross(u).toVar();
  const s = float(0.0).toVar(), hw = max(0.002, px.mul(0.8)).toVar(), dim = float(0.002).div(hw).toVar();
  // (named loops: two nested Loop calls would both name their index i, the inner hiding the outer)
  (Loop as N)({ start: 0, end: 2, type: 'int', name: 'j' }, ({ j }: N) => {
    const q = p.add(d.mul(len).mul(float(j).mul(0.35).add(0.2))).toVar();
    const b = vec2(dot(q, u), dot(q, w)).toVar();
    (Loop as N)({ start: 0, end: 3, type: 'int', name: 'i' }, ({ i }: N) => {
      const a = float(i).mul(1.0472).add(0.3).add(float(j).mul(0.5)).toVar();
      const r = vec2(dot(b, vec2(cos(a), sin(a))), dot(b, vec2(sin(a).negate(), cos(a)))).mul(vec2(7.0, 28.0)).toVar();
      const c = floor(r);
      const h = hash31(vec3(c, float(i.add(j.mul(3))))).toVar();
      const x = fract(r.x), len2 = fract(h.mul(7.3)).mul(0.35).add(0.15).toVar(), x0 = fract(h.mul(3.1)).mul(len2.oneMinus()).toVar();
      const on = step(fract(h.mul(13.7)), 0.12).mul(step(x0, x)).mul(step(x, x0.add(len2)));
      s.addAssign(on.mul(float(1.0).sub(smoothstep(hw.mul(0.5), hw, abs(fract(r.y).sub(0.5)).div(28.0)))).mul(dim));
    });
  });
  return min(s, 1.0);
}).setLayout({ name: 'lcSilk', type: 'float', inputs: [V3('p'), V3('d'), F('len'), V3('ax'), F('px')] }) as N;

/** What lcJardin returns: r = (veil scatter, feather mirror weight), n the feathers' mean normal (V1's `out vec3 n`). */
export const LcJardin = struct({ r: 'vec2', n: 'vec3' }, 'LcJardin') as N;

// (what a cut stone holds inside, seen along the first run from p going d over len, at two depths so it lies under
// the table and slides as the stone turns. Feathers: small flat fractures, each a ragged disc in a cell of its own
// lattice turned its own way; the ray meets its plane exactly (as lcPlane), and the thin air gap mirrors the room,
// so a feather is near invisible until it catches a panel or a lamp, then flashes (Hughes 2017 and Gübelin &
// Koivula, "Photoatlas of Inclusions in Gemstones", 1986, on feathers). Veils (an emerald's jardin): fine wisps of
// fluid and fracture, drawn as thin ridges of noise, faint and only partly there, scattering a little.
// 2 hash31, 3 vnoise3 a depth at most.)
export const lcJardin = Fn(([p, d, len, s, fe, ve]: N[]) => {
  const r = vec2(0.0).toVar(), n = vec3(0.0, 1.0, 0.0).toVar();
  Loop(2, ({ i: j }: N) => {
    const fj = float(j).toVar();
    const q = p.add(d.mul(len).mul(fj.mul(0.4).add(0.25))).toVar();
    If(fe.greaterThan(0.0), () => {
      const c = floor(q.mul(s).mul(1.6).add(fj.mul(0.37))).toVar();
      const h = hash31(c.add(fj.mul(11.0))).toVar();
      If(fract(h.mul(5.7)).lessThan(fe.mul(0.35).add(0.1)), () => {
        const ce = c.add(0.5).add(fract(h.mul(vec3(13.1, 27.3, 41.9))).sub(0.5).mul(0.3)).sub(fj.mul(0.37)).div(s.mul(1.6)).toVar();
        const nf = (normalize((fract(h.mul(vec3(71.3, 17.9, 53.1))) as N).sub(0.5)) as N).toVar();
        const dn = (dot(d, nf) as N).toVar();
        const t = (dot((ce as N).sub(p), nf) as N).div(select(abs(dn).lessThan(1e-3), float(1e-3), dn) as N).toVar();
        const x = p.add(d.mul(t)).toVar();
        const rad = fract(h.mul(3.3)).mul(0.14).add(0.18).div(s).mul(vnoise3(x.mul(s).mul(9.0)).mul(0.6).add(0.7));
        const on = step(0.0, t).mul(step(t, len)).mul(float(1.0).sub(smoothstep(rad.mul(0.8), rad, length(x.sub(ce))))).toVar();
        If(on.greaterThan(r.y), () => { r.y.assign(on); n.assign(nf); });
      });
    });
    If(ve.greaterThan(0.0), () => {
      const wv = abs(vnoise3(q.mul(s).mul(vec3(2.0, 5.0, 2.0)).add(fj.mul(13.0))).sub(0.5));
      r.x.addAssign(ve.mul(0.5).mul(float(1.0).sub(smoothstep(0.0, 0.07, wv))).mul(smoothstep(0.5, 0.75, vnoise3(q.mul(s).mul(0.9).add(7.0).add(fj.mul(5.0))))));
    });
  });
  return LcJardin(min(r, vec2(1.0)), n);
}).setLayout({ name: 'lcJardin', type: 'LcJardin', inputs: [V3('p'), V3('d'), F('len'), F('s'), F('fe'), F('ve')] }) as N;

