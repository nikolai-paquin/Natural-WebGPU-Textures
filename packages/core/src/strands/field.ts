// A field of strands over a mesh, for WebGPU: the machinery fur as strands (node.ts) is built on, open to anything else
// that grows fibres on a surface (W4-07: a cloth's stray fibres and pile, grass, a feather's barbs). The caller gives
// the roots' mesh, how many, how long and wide, how they lean, and how to colour them; the field scatters the roots,
// simulates the guides and draws the hairs.
//
//  roots     scattered over the mesh by area on the CPU (roots.ts scatterRoots), each with its point, normal, tangent,
//            the grain (the way the strands lie) and its UV; found again each frame on a mesh that moves (`follow`, a
//            cloth: roots.ts rootsAt), half of them on its back face if asked (`bothSides`);
//  guides    the first of them (evenly spread) are guide strands, chains of STRAND_POINTS points simulated in a compute
//            pass, one thread a guide: Müller, Kim & Chentanez, "Fast Simulation of Inextensible Hair and Fur"
//            (VRIPHYS 2012), Follow-The-Leader with its velocity correction (roots.ts ftlStep is the same step on the
//            CPU), pulled toward a rest shape bent by the grain and an optional lay texture (a comb: strandRest), with
//            gravity, a breeze, and the specimen's turning (a point keeps its place in the world for a step and is then
//            pulled along, so the strands trail when the specimen is spun);
//  strands   every root a drawn strand following its nearest guide (roots.ts nearestGuides): the guide's shape (taken
//            between its points, so a drawn strand can have more points than its guide) from its own root, scaled to
//            its own length, tilted a little up or down its own way, its offset from the guide turned about the normal
//            as it rises and drawn in (a lock twisted and gathered: `curl`, `clump`), crimped in a small helix about its
//            own direction; drawn as a ribbon facing the camera, expanded in the vertex stage, tapering to its tip. A
//            ribbon is never drawn under one pixel wide: where it would be, it is drawn one pixel wide and that much of
//            it is kept (roots.ts subPixel), so a far or fine strand fades instead of widening. Kept how: by default as a
//            dither of the pixels, no blending (a coat stays opaque and sorted by the depth buffer); with `haze`, blended
//            at that strength over what is behind and left out of the depth buffer, as the cloth's shell halo is
//            (fabric/fuzz-node.ts), so fibres far finer than a pixel read as a haze, not as scattered single pixels;
//  fewer     where fewer strands are drawn than the field stands for (`stands`: a cloth has far more stray fibres than
//            can be drawn one by one; a software adapter draws fewer still), `cover` keeps that many times more of
//            each strand drawn wider than it is (roots.ts coverBoost, subPixel), so from far off the field covers
//            what the full count would; `spread` draws such strands across more than one pixel, softer;
//  nap       `layAt` gives the guides' lean from the surface's UVs (a brushed pile: strands/cloth.ts);
//  canopy    `canopy` darkens each strand toward its root by the field's own density (grass, turf, a pile);
//  surface   `tint` reads a colour and whether to grow at all from the surface under each root, `grainAt` the way the
//            strands lie there (a feather's barbs), each once per strand in a compute pass;
//  shading   tsl/strands.ts strandLight per light with the strand's own direction at each point (Marschner et al.
//            2003's R, TT and TRT simplified, normalised as d'Eon et al. 2011), the caller's colour, and a self-shadow
//            by depth along the strand (root darker: there is no deep shadow map).
//
// Cost: compute, per frame, a thread per guide looping its points twice a step (up to eight steps owed, one lay lookup);
// SETTLE steps once, in one dispatch, on a new renderer. Vertex: per point of a ribbon, three evaluations of the
// strand's curve (seven storage reads), one of the caller's colour. Pixel: one hash (the dither), strandLight per light.
// No texture lookups outside the solver; one draw for all the strands; no extra render pass.
import * as THREE from 'three';
import { MeshStandardNodeMaterial, PhysicalLightingModel } from 'three/webgpu';
import {
  Fn, Loop, If, uniform, texture, varying, instanceIndex, int, float, vec2, vec3, vec4, cross, normalize, mix, pow, select, max, min, sin, cos, floor, fract,
  dot, length, clamp, smoothstep, abs, atan, step, exp, instancedArray, positionGeometry, cameraPosition, cameraProjectionMatrix, screenSize, screenCoordinate,
  modelWorldMatrixInverse, modelViewMatrix, transformNormalToView, positionViewDirection,
} from 'three/tsl';
import { motionOff } from '../prefs';
import { hash21 } from '../tsl/noise';
import { strandRest, strandLight, ribbonSide } from '../tsl/strands';
import { scatterRoots, nearestGuides, rootsAt, coverBoost, BOOST_CAP, FAR, NEAR, BACK, STRAND_POINTS } from './roots';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const H = 1 / 60;
/** Steps a field is settled for before it is first drawn (a still stage draws only that). */
export const SETTLE = 90;
const P = STRAND_POINTS;

/** What the caller's colour function is given, per point of a strand, as nodes in the vertex stage. */
export interface StrandPoint {
  /** The root's UV. */
  uv: N;
  /** How far along the strand, 0 the root to 1 the tip. */
  t: N;
  /** Two random numbers of the strand's own, 0 to 1. */
  r1: N;
  r2: N;
  /** 1 for a guard (longest) strand, else 0. */
  guard: N;
  /** What `mark` gave at the root (0 without one). */
  mark: N;
  /** What `tint` gave at the root (a vec4; white and 1 without one). */
  tint: N;
}

export interface StrandFieldOptions {
  /** The mesh the strands grow on: indexed, with normals and UVs (tangents are made if missing). With `follow`, the
   * mesh whose geometry (the same triangles, its points moving) is read again each frame. */
  source: THREE.Mesh | THREE.BufferGeometry;
  /** How many strands (a power of two); `soft` on a software adapter (default an eighth, at least 512). */
  hairs: number;
  soft?: number;
  /** The longest strand and its width at the root, in the mesh's units. */
  length: number;
  width: number;
  /** The strand's colour at a point (a vec3 node, linear). */
  colour: (p: StrandPoint) => N;
  /** A number per strand, read once at its root from its UV (a float node, run once in a compute pass): a marking. */
  mark?: (uv: N) => N;
  /** How far the strands lean down the grain at rest (0 standing, default 0.5), and how far each strand's own lean
   * strays from that (default 0.3). */
  lean?: number;
  variety?: number;
  /** How far each strand turns its own way about the normal from its guide's lean, as a share of a full turn (0 to 1,
   * default 0: a combed coat; a cloth's stray fibres wander every way). */
  wander?: number;
  /** 0 limp to 1 stiff (default 0.5): how far gravity bends them and how fast they spring back. */
  stiffness?: number;
  /** Tips drawn to their guide (0 to 1), locks turned and crimped (0 to 1). */
  clump?: number;
  curl?: number;
  /** Share of guard strands (full length; default 0), and the others' lengths as shares of the longest (default 0.62 to 0.92). */
  guard?: number;
  lengths?: [number, number];
  /** The breeze's reach, as a share of the length (default 0.1 times how limp). */
  breeze?: number;
  /** How lit a strand's root is, deep in the field (default 0.2). */
  rootLight?: number;
  roughness?: number;
  /** Down the grain, in the mesh's space (default -y). */
  down?: [number, number, number];
  /** A lay texture (x, y in red and green, 0.5 for none) over the UVs spanning `span`: a comb. */
  lay?: { texture: THREE.Texture; span: THREE.Vector2 };
  /** Half the roots on the back face (a cloth seen from both sides). */
  bothSides?: boolean;
  /** The mesh moves (a cloth): its roots are found again on it before each frame that is stepped. */
  follow?: boolean;
  /** Points drawn along each strand (default STRAND_POINTS; more for a crimped strand). */
  points?: number;
  seed?: number;
  /** The strength of the fibre's highlights (the R, TT and TRT lobes of tsl/strands.ts strandLight) as a multiple of
   * the physical one. Default 1: what one fibre reflects (tested against Marschner's A_R, test/strands.test.ts). The
   * shells' fur draws its lobe about six times a fibre's by the same arithmetic. */
  gloss?: number;
  /** Strands under a pixel wide blended over what is behind them at the share they cover, and not written to the
   * depth buffer, instead of dithered: for a thin field of fibres finer than a pixel over a surface (a cloth's halo,
   * a pile, loose barbs), which then reads as a haze. Not for a coat: blended strands are not sorted. Default false. */
  haze?: boolean;
  /** How many strands the field stands for (default `hairs`), and, when fewer are drawn (a software adapter, or
   * `hairs` under `stands`), by up to how many times its share a strand finer than it is drawn is kept, to cover what
   * the full count would (roots.ts coverBoost and subPixel, which holds it to a soft mark). Default 1: no more. */
  stands?: number;
  cover?: number;
  /** How many pixels wide a strand far finer than a pixel is drawn (default 1): 4 spreads it over four at a quarter
   * the strength each, a softer mark for the same light (a haze); less as it nears a pixel's width (roots.ts subPixel). */
  spread?: number;
  /** How a strand narrows to its tip: its width at t is 1 - taper t^taperPower of its root's (roots.ts taperAt).
   * Defaults 1 and 1: a straight taper to a point. A blade: taperPower 3. A cut, blunt tip: taper 0.6. */
  taper?: number;
  taperPower?: number;
  /** A colour and whether to grow, read once per strand from the surface at its root (p its point and n its normal
   * in the mesh's space, uv its UV; a vec4 node, run in a compute pass): rgb is handed to `colour` as `tint`, and a
   * strand whose a is under 0.5 is not drawn (a root in a feather's split). */
  tint?: (p: N, n: N, uv: N) => N;
  /** The way the strands lie at a point of the surface (p, n as for `tint`; a vec3 node in the mesh's space, in the
   * surface's plane, length 0 to 1, run in a compute pass): in place of `down` for the guides, and each strand is
   * turned about its normal from its guide's way to its own (a feather's barbs, each side of the rachis its own way). */
  grainAt?: (p: N, n: N) => N;
  /** The way the strands lie by the surface's UVs (a vec2 node from the root's UV: x along the tangent, y along the
   * bitangent, each -1 to 1; run once per guide in a compute pass): a nap brushed this way and that, as a velvet's
   * shading has it. In place of `down` for the guides; a strand leans as its guide does (the nap changes over many
   * guides' spacing). Scaled by `lean` like the grain. */
  layAt?: (uv: N) => N;
  /** The field as a canopy that shades itself: the optical depth of the whole field looked through from above
   * (roots.ts canopyDepth). The light reaching a strand at t is then exp(-canopy (1 - t)) (roots.ts canopyLight), in
   * place of `rootLight`'s fixed curve: a blade's lower part sits among its neighbours. Default: none. */
  canopy?: number;
  /** How much of a strand's light is seen by the angle it is looked at from: a float node from `flank`, 0 looked
   * straight down the strand's length to 1 seen square from the side (1 - |t . v|, t the strand's own direction at
   * the pixel). For a strand that stands for a bundle of fibres (a pile's tuft): looked down, the eye sees between
   * the fibres' ends. Default: none, a strand is as bright from every side. */
  seen?: (flank: N) => N;
  /** When fewer strands are drawn than `hairs` (a software adapter), each is drawn wider by the square root of how
   * many it stands for (never over three times), so strands a pixel or more wide cover what the full count would
   * (`cover` does it for strands finer than a pixel). Default false. */
  widen?: boolean;
  /** The strands take the stage's shadow (the key light's map), as the surface they grow on does: for strands that
   * are the surface's own face (a pile), which lit inside a fold's shadow would glow there. They never cast one.
   * Default false: a coat's own depth shades it (`rootLight`, the body's side). */
  shadowed?: boolean;
  /** Strands whose root faces away from the eye by more than about 17 degrees (roots.ts BACK) are not drawn: for
   * short strands lying on a closed or one-faced surface (a pile, loose barbs), which are behind it then. Not for a
   * coat, whose long hairs show past the outline from roots well round the back. Default false. */
  hideBack?: boolean;
}

export interface StrandField {
  /** The strands, one instanced draw: add it where the source mesh stands (or as its child). */
  readonly mesh: THREE.Mesh;
  /** The breeze's clock, in seconds (the caller moves it on, or not, in reduced motion). */
  time: number;
  /** The steps owed to the solver, run before the next frame (fixed steps of 1/60 s, at most eight at a time). */
  owe(steps: number): void;
  /** The strands drawn now (fewer than asked on a software adapter, once it is found). */
  readonly count: number;
  dispose(): void;
}

// (whether a renderer's device is a software one: SwiftShader, or any adapter the browser calls a fallback)
export const softwareAdapter = (renderer: N) => {
  const info = renderer?.backend?.device?.adapterInfo ?? {};
  return !!info.isFallbackAdapter || /swiftshader|software|llvmpipe/i.test(`${info.vendor ?? ''} ${info.architecture ?? ''} ${info.description ?? ''}`);
};

/** A geometry as the field reads it: a copy, indexed, with tangents. */
export function prepared(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const base = g.clone();
  if (!base.index) base.setIndex(Array.from({ length: base.getAttribute('position').count }, (_, i) => i));
  if (!base.getAttribute('tangent') && base.getAttribute('uv') && base.getAttribute('normal')) base.computeTangents();
  if (!base.getAttribute('tangent')) base.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(base.getAttribute('position').count * 4).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0)), 4));
  base.computeBoundingBox(); base.computeBoundingSphere();
  return base;
}

/** Grows a field of strands over a mesh (see the top of this file). */
export function createStrandField(o: StrandFieldOptions): StrandField {
  const live = (o.source as THREE.Mesh).isMesh ? (o.source as THREE.Mesh) : null;
  const base = prepared(live ? live.geometry : (o.source as THREE.BufferGeometry));
  const len = o.length, stiff = o.stiffness ?? 0.5, soft = 1 - stiff, lean = o.lean ?? 0.5, D = Math.max(2, o.points ?? P);
  const [l0, l1] = o.lengths ?? [0.62, 0.92];
  const u = {
    // (the solver: x the step, y steps this dispatch, z 1 to carry the specimen's turn this dispatch, w the breeze's time at its end)
    uStrandStep: uniform(new THREE.Vector4(H, 0, 0, 0)), uStrandDown: uniform(new THREE.Vector3(0, -1, 0)), uStrandTurn: uniform(new THREE.Matrix4()),
    // (the strand: x root width, y length, z clump, w curl)
    uStrandShape: uniform(new THREE.Vector4(o.width, len, o.clump ?? 0, o.curl ?? 0)),
    uStrandSpan: uniform(o.lay?.span ?? new THREE.Vector2(1, 1)),
    uStrandGloss: uniform(o.gloss ?? 1), uStrandCover: uniform(1),
  };
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);
  const lay = o.lay?.texture ?? new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
  if (!o.lay) lay.needsUpdate = true;
  const surface = {
    position: base.getAttribute('position').array, normal: base.getAttribute('normal').array, tangent: base.getAttribute('tangent').array,
    uv: base.getAttribute('uv')?.array ?? new Float32Array(base.getAttribute('position').count * 2), index: base.index!.array,
  };

  function build(hairs: number) {
    const guides = Math.max(16, hairs / 16);
    // (fewer strands than asked: more of each kept, if the caller allows, so the field covers as much)
    u.uStrandCover.value = coverBoost(o.stands ?? o.hairs, hairs, o.cover ?? 1);
    u.uStrandShape.value.x = o.width * (o.widen ? Math.min(3, Math.sqrt(Math.max(1, o.hairs / hairs))) : 1);
    const roots = scatterRoots(surface, hairs, o.seed ?? 7, o.down ?? [0, -1, 0]), guideOf = nearestGuides(roots.position, hairs, guides);
    const rand = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    // (on both faces: every other root turned to the back, the strands it carries too; guides among them as well)
    const side = new Float32Array(hairs).map((_, i) => (o.bothSides && rand(i, 9) < 0.5 ? -1 : 1));
    if (o.bothSides) for (let i = 0; i < hairs; i++) if (side[i] < 0) for (const a of [roots.normal, roots.grain]) for (let k = 0; k < 3; k++) a[i * 3 + k] *= -1;
    const gA = new Float32Array(guides * 4), gB = new Float32Array(guides * 4), gC = new Float32Array(guides * 4), gD = new Float32Array(guides * 4);
    const gPos0 = new Float32Array(guides * P * 4);
    for (let g = 0; g < guides; g++) {
      const r = [0, 1, 2].map((k) => roots.position[g * 3 + k]), n = [0, 1, 2].map((k) => roots.normal[g * 3 + k]);
      const t = [0, 1, 2, 3].map((k) => roots.tangent[g * 4 + k]), gr = [0, 1, 2].map((k) => roots.grain[g * 3 + k]);
      gA.set([...r, roots.uv[g * 2]], g * 4); gB.set([...n, roots.uv[g * 2 + 1]], g * 4); gC.set(t, g * 4); gD.set([...gr, 0], g * 4);
      // (the rest shape, unlaid, as each guide starts: the settling steps add gravity)
      for (let k = 0; k < P; k++) {
        const h = k / (P - 1), b = gr.map((x) => x * lean), bb = Math.min(b[0] ** 2 + b[1] ** 2 + b[2] ** 2, 1.5);
        gPos0.set([0, 1, 2].map((j) => r[j] + (n[j] * (1 - bb * 0.45 * h) + b[j] * h) * len * h), (g * P + k) * 4);
      }
    }
    const hA = new Float32Array(hairs * 4), hB = new Float32Array(hairs * 4), hC = new Float32Array(hairs * 4);
    for (let i = 0; i < hairs; i++) {
      const guard = rand(i, 3) > 1 - (o.guard ?? 0);
      hA.set([roots.position[i * 3], roots.position[i * 3 + 1], roots.position[i * 3 + 2], guideOf[i]], i * 4);
      hB.set([roots.normal[i * 3], roots.normal[i * 3 + 1], roots.normal[i * 3 + 2], guard ? 1 : l0 + (l1 - l0) * rand(i, 1)], i * 4);
      hC.set([roots.uv[i * 2], roots.uv[i * 2 + 1], rand(i, 4), rand(i, 2)], i * 4);
    }
    const buf = {
      gA: instancedArray(gA, 'vec4'), gB: instancedArray(gB, 'vec4'), gC: instancedArray(gC, 'vec4'), gD: instancedArray(gD, 'vec4'),
      gPos: instancedArray(gPos0, 'vec4'), gVel: instancedArray(new Float32Array(guides * P * 4), 'vec4'),
      hA: instancedArray(hA, 'vec4'), hB: instancedArray(hB, 'vec4'), hC: instancedArray(hC, 'vec4'), hMark: instancedArray(hairs, 'float'),
    } as Record<string, N>;
    if (o.tint) buf.hTint = instancedArray(hairs, 'vec4');
    if (o.grainAt) buf.hTurn = instancedArray(hairs, 'float');
    for (const [k, n] of Object.entries(buf)) n.setName(`strand_${k}`);
    const hTint: N = buf.hTint, hTurn: N = buf.hTurn;
    const { gA: A, gB: B, gC: C, gD: G, gPos, gVel, hA: HA, hB: HB, hC: HC, hMark } = buf;
    // (a moving mesh: the roots found again on it, the guides' and the strands' points and normals sent up again)
    const follow = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute('position').array, nrm = g.getAttribute('normal').array, idx = g.index?.array ?? base.index!.array;
      rootsAt(pos, nrm, idx, roots, hA, hB, side);
      gA.set(hA.subarray(0, guides * 4)); gB.set(hB.subarray(0, guides * 4));
      for (let k = 0; k < guides; k++) { gA[k * 4 + 3] = roots.uv[k * 2]; gB[k * 4 + 3] = roots.uv[k * 2 + 1]; }
      for (const k of ['gA', 'gB', 'hA', 'hB']) buf[k].value.needsUpdate = true;
    };
    // (rootsAt leaves the fourth numbers as they are: the guide index and length share, set above)

    // The solver: one thread a guide, the frame's steps in a loop (see ftlStep in roots.ts for the step itself).
    const K = 40 + 160 * stiff; // (the pull to the rest shape, 1/s²: a stiffer field springs back faster)
    const breezeAmp = (o.breeze ?? 0.1 * soft) * len;
    const sim = Fn(() => {
      const g = int(instanceIndex), at = g.mul(P);
      const a = A.element(g), b = B.element(g), c = C.element(g);
      const root: N = a.xyz.toVar(), n: N = normalize(b.xyz).toVar(), tu: N = c.xyz.toVar(), tw = cross(n, tu).mul(c.w).toVar(), grain = G.element(g).xyz.mul(lean / 0.5).toVar();
      const lay2 = texture(lay, vec2(a.w, b.w).div(u.uStrandSpan)).level(float(0)).xy.mul(2.0).sub(1.0).toVar();
      const dt = u.uStrandStep.x, steps = int(u.uStrandStep.y), keep = float(Math.exp(-2 * H));
      const down = u.uStrandDown.mul(K * len * 0.6 * soft);
      Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, ({ i: s }: N) => {
        // (the breeze of the shells' furShell, at this step's time, as a shift of the rest shape)
        const tm = u.uStrandStep.w.sub(float(steps.sub(s).sub(1)).mul(dt));
        const breeze = tu.mul(sin(tm.mul(0.9).add(root.y.mul(4.0)))).add(tw.mul(cos(tm.mul(1.1).add(root.x.mul(3.0)))))
          .mul(sin(tm.mul(1.7).add(dot(root, vec3(3.1, 2.3, 1.7)))).mul(breezeAmp)).toVar();
        const turn = u.uStrandStep.z.mul(select(s.equal(0), float(1.0), float(0.0)));
        // (predict: each point carried by its velocity and pulled by the forces; the turned old point kept for the velocity)
        Loop({ start: int(1), end: int(P), type: 'int', condition: '<' }, ({ i: k }: N) => {
          const h = float(k).div(P - 1);
          const x = gPos.element(at.add(k)).xyz, v = gVel.element(at.add(k)).xyz;
          const xr = mix(x, u.uStrandTurn.mul(vec4(x, 1.0)).xyz, turn).toVar();
          const rest = strandRest(root, n, tu, tw, grain, lay2, float(len), h).add(breeze.mul(h));
          const acc = rest.sub(xr).mul(K).add(down);
          gPos.element(at.add(k)).assign(vec4(xr.add(v.mul(dt)).add(acc.mul(dt.mul(dt))), 0.0));
          gVel.element(at.add(k)).assign(vec4(xr, 0.0));
        });
        // (follow the leader: each point put back one segment from the one before; the velocity of the one before,
        // now that its follower's correction is known)
        const prev = root.toVar();
        Loop({ start: int(1), end: int(P), type: 'int', condition: '<' }, ({ i: k }: N) => {
          const q = gPos.element(at.add(k)).xyz.toVar();
          const pn = prev.add(normalize(q.sub(prev)).mul(len / (P - 1))).toVar();
          const corr = pn.sub(q);
          If(k.greaterThan(1), () => {
            const j = at.add(k).sub(1);
            gVel.element(j).assign(vec4(prev.sub(gVel.element(j).xyz).div(dt).sub(corr.mul(0.9).div(dt)).mul(keep), 0.0));
          });
          gPos.element(at.add(k)).assign(vec4(pn, 0.0));
          prev.assign(pn);
        });
        const last = at.add(P - 1);
        gVel.element(last).assign(vec4(prev.sub(gVel.element(last).xyz).div(dt).mul(keep), 0.0));
        // (the root itself: where the mesh holds it now, for the strands drawn from it)
        gPos.element(at).assign(vec4(root, 0.0));
      });
    })().compute(guides);
    const mark = o.mark ? Fn(() => {
      const i = int(instanceIndex);
      hMark.element(i).assign(o.mark!(HC.element(i).xy));
    })().compute(hairs) : null;

    // What each strand reads from the surface under its root, once: its tint, and the turn about its normal from its
    // guide's grain to its own (the angle from one to the other: roots.ts turnAbout is the same arithmetic). And the
    // guides' own grain, in place of the one the scatter gave them.
    const own = o.tint || o.grainAt ? Fn(() => {
      const i = int(instanceIndex), a: N = HA.element(i), n: N = normalize(HB.element(i).xyz).toVar();
      if (o.tint) hTint.element(i).assign(o.tint(a.xyz, n, HC.element(i).xy));
      if (o.grainAt) {
        const gi = int(a.w);
        const gs: N = o.grainAt(a.xyz, n).toVar(), gg: N = o.grainAt(A.element(gi).xyz, normalize(B.element(gi).xyz)).toVar();
        const y: N = dot(n, cross(gg, gs)).toVar(), x: N = dot(gg, gs).toVar();
        hTurn.element(i).assign(select(abs(x).add(abs(y)).lessThan(1e-9), float(0.0), atan(y, x)));
      }
    })().compute(hairs) : null;
    // (or the nap by the UVs: so much along the guide's tangent and so much along its bitangent)
    const grainPass = o.grainAt || o.layAt ? Fn(() => {
      const gi = int(instanceIndex), a: N = A.element(gi), b: N = B.element(gi), c: N = C.element(gi);
      if (o.grainAt) G.element(gi).assign(vec4(o.grainAt(a.xyz, normalize(b.xyz)), 0.0));
      else {
        const l: N = o.layAt!(vec2(a.w, b.w)).toVar();
        const n: N = normalize(b.xyz), tu: N = c.xyz;
        G.element(gi).assign(vec4(tu.mul(l.x).add((cross as N)(n, tu).mul(c.w).mul(l.y)), 0.0));
      }
    })().compute(guides) : null;

    // The ribbons: a strip of D pairs of points (position.x the point along the strand, position.y the side, -1 or 1).
    const g = new THREE.InstancedBufferGeometry();
    const corners = new Float32Array(D * 2 * 3), index: number[] = [];
    for (let k = 0; k < D; k++) { corners.set([k, -1, 0], k * 6); corners.set([k, 1, 0], k * 6 + 3); }
    for (let k = 0; k < D - 1; k++) index.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
    g.setAttribute('position', new THREE.BufferAttribute(corners, 3));
    g.setIndex(index);
    g.instanceCount = hairs;
    // (the field's own bounds, not the strip's corners: a stage frames its specimen by them)
    g.boundingBox = base.boundingBox!.clone().expandByScalar(len * 0.5);
    g.boundingSphere = base.boundingSphere!.clone();
    g.boundingSphere.radius += len * 1.5;

    const hid: N = int(instanceIndex), ha: N = HA.element(hid), hb: N = HB.element(hid), hc: N = HC.element(hid);
    const gat: N = int(ha.w).mul(P), nrm: N = normalize(hb.xyz).toVar('strandN');
    const g0: N = gPos.element(gat).xyz.toVar('strandG0'), d0: N = ha.xyz.sub(g0).toVar('strandD0');
    const lf: N = hb.w, guard: N = select(lf.greaterThan(0.99), float(1.0), float(0.0));
    const shape = u.uStrandShape, curl: N = shape.w, clump: N = shape.z;
    const jit: N = hc.z.sub(0.5).mul(o.variety ?? 0.3).toVar('strandJit');
    // The strand's curve at s (0 to P - 1 along its guide): the guide between its points, from this strand's root,
    // scaled to its length, tilted its own way, its offset from the guide turned about the normal and drawn in as it
    // rises (a twisted lock), and crimped in a small helix about its own way up.
    const curve = (s: N): N => {
      const k0: N = (min as N)(int(floor(s)), int(P - 2)), f: N = s.sub(float(k0));
      const gs: N = mix(gPos.element(gat.add(k0)).xyz, gPos.element(gat.add(k0).add(1)).xyz, f);
      const t: N = s.div(P - 1);
      const off0: N = gs.sub(g0).mul(lf);
      // (the strand's own way: its offset turned about the normal by its own angle, Rodrigues' formula)
      // (and, where the surface gives the grain, from its guide's way to its own)
      const wa: N = o.grainAt ? hc.w.sub(0.5).mul((o.wander ?? 0) * 6.2832).add(hTurn.element(hid)) : hc.w.sub(0.5).mul((o.wander ?? 0) * 6.2832), cw: N = cos(wa), sw: N = sin(wa);
      const off: N = o.wander || o.grainAt ? off0.mul(cw).add(cross(nrm, off0).mul(sw)).add(nrm.mul(dot(nrm, off0)).mul(cw.oneMinus())) : off0;
      const ang: N = curl.mul(t).mul(3.0), ca: N = cos(ang), sa: N = sin(ang);
      // (d0 turned about the normal by ang: Rodrigues' formula, d0 lying in the surface's plane)
      const turned: N = d0.mul(ca).add(cross(nrm, d0).mul(sa)).mul(float(1.0).sub(clump.mul(0.8).mul(t)));
      const up: N = nrm.mul(jit.mul(len)).mul(t);
      const dir: N = normalize(off.add(nrm.mul(len * 0.01)));
      const ax: N = normalize(cross(dir, nrm).add(vec3(1e-5, 0, 0))), ay: N = cross(dir, ax);
      const ph: N = hc.z.mul(6.283).add(t.mul(curl.mul(2.0).add(1.0)).mul(6.283));
      const crimp: N = ax.mul(cos(ph)).add(ay.mul(sin(ph))).mul(curl.mul(len * 0.05)).mul(smoothstep(0.0, 0.2, t));
      return g0.add(off).add(turned).add(up).add(crimp);
    };
    const s: N = positionGeometry.x.mul((P - 1) / (D - 1)).toVar('strandS'), t: N = s.div(P - 1).toVar('strandT');
    const ds = 0.5 * (P - 1) / (D - 1);
    const at: N = curve(s).toVar('strandAt');
    const tg: N = normalize(curve((min as N)(s.add(ds), float(P - 1))).sub(curve((max as N)(s.sub(ds), float(0.0))))).toVar('strandTg');
    // (the ribbon's width: tapering to the tip, never under a pixel; the share of a pixel it would cover kept as `fade`)
    const eye: N = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz;
    const scale: N = length(modelViewMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0)).xyz);
    const depth: N = modelViewMatrix.mul(vec4(at, 1.0)).z.negate();
    const pixel: N = depth.mul(2.0).div((cameraProjectionMatrix as N).element(int(1)).y.mul(screenSize.y)).div(scale);
    // (the taper: straight to a point unless asked otherwise, roots.ts taperAt; no width where the surface said not to grow)
    const tp = o.taper ?? 1, tpw = o.taperPower ?? 1;
    const share: N = tp === 1 && tpw === 1 ? max(float(1.0).sub(t), 0.04) : max(float(1.0).sub(pow(t, float(tpw)).mul(tp)), 0.04);
    const tintN: N = o.tint ? hTint.element(hid) : vec4(1.0);
    const w0: N = shape.x.mul(share).mul(guard.mul(0.15).add(1.0));
    const w: N = o.tint ? w0.mul(step(0.5, tintN.w)) : w0;
    // (roots.ts subPixel, the same arithmetic: a strand far finer than a pixel may be spread over several and stand
    // for several, less so as it nears a pixel's width; with neither asked, as it always was: a pixel wide, its share kept)
    const plain = (o.spread ?? 1) === 1 && (o.cover ?? 1) === 1;
    const near: N = smoothstep(FAR, NEAR, w.div(pixel));
    const drawn: N = (plain ? max(w, pixel) : max(w, pixel.mul(mix(float(o.spread ?? 1), float(1.0), near)))).toVar('strandW');
    const ownShare: N = clamp(w.div(drawn), 0.0, 1.0);
    const fade: N = varying(plain ? ownShare : max(ownShare, min(ownShare.mul(mix(u.uStrandCover, float(1.0), near)), BOOST_CAP)), 'vStrandFade');
    const vC: N = varying(o.colour({ uv: hc.xy, t, r1: hc.z, r2: hc.w, guard, mark: o.mark ? hMark.element(hid) : float(0.0), tint: tintN }), 'vStrandC');
    // (the strand's self-shadow: a fixed curve from the root's light to the tip's, or, for a canopy, the light left
    // after the part of the field above this point: roots.ts canopyLight, the same arithmetic)
    const vAO: N = varying(o.canopy !== undefined ? exp(float(1.0).sub(t).mul(-o.canopy)) : mix(float(o.rootLight ?? 0.2), float(1.0), pow(t, float(0.8))), 'vStrandAO');
    const vT: N = varying(normalize(modelViewMatrix.mul(vec4(tg, 0.0)).xyz), 'vStrandT');
    const vN: N = varying(normalize(transformNormalToView(nrm)), 'vStrandN');
    const vt: N = varying(t, 'vStrandH'), vR: N = varying(hc.z, 'vStrandR');

    // (a haze: blended, not in the depth buffer, both faces in one pass, as the cloth's shell halo is drawn)
    const mat = new MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, ...(o.haze ? { transparent: true, depthWrite: false, forceSinglePass: true } : {}) });
    // (strands that cannot show are given no width, so they cover no pixel at all: one the surface said not to grow
    // (it was drawn a pixel wide and every pixel of it then left out), and, if asked, one whose root faces away)
    const none: N[] = [];
    if (o.tint) none.push(step(0.5, tintN.w));
    if (o.hideBack) none.push(step(-BACK, dot(nrm, normalize(eye.sub(ha.xyz)))));
    const wide: N = none.reduce((a: N, b: N) => a.mul(b), drawn.mul(0.5));
    mat.positionNode = at.add(ribbonSide(tg, normalize(eye.sub(at))).mul(positionGeometry.y).mul(wide));
    // (what the pixel stage reads of the colour and the self-shadow, held to their range: a wide strand seen nearly
    // end-on is a sliver far shorter than a pixel, and a pixel's sample taken just off it reads values carried on
    // far past its ends, which showed as single white pixels on a pile)
    const fC: N = clamp(vC, 0.0, 1.0), fAO: N = clamp(vAO, 0.0, 1.0);
    // (the strand's direction against the eye's, per pixel, for `seen`)
    const seenF: N = o.seen ? o.seen(float(1.0).sub(abs(dot(normalize(vT), positionViewDirection)))).toVar('strandSeen') : null;
    mat.colorNode = vec4(seenF ? fC.mul(fAO).mul(seenF) : fC.mul(fAO), 1.0);
    mat.normalNode = vN;
    // (the dither: a pixel of a strand under a pixel wide kept by that share, its own pattern a strand; a haze is
    // blended at that share instead, and only what has no share at all is left out)
    if (o.haze) { (mat as N).opacityNode = fade; (mat as N).maskNode = fade.greaterThan(0.002); }
    else (mat as N).maskNode = hash21(fract(screenCoordinate.xy.mul(0.1373)).add(vR.mul(17.0))).lessThan(fade);
    const rough = o.roughness ?? 0.6;
    class StrandLighting extends PhysicalLightingModel {
      direct({ lightDirection, lightColor, reflectedLight }: N) {
        const L: N = strandLight(lightDirection, positionViewDirection, normalize(vT), normalize(vN), fC, float(rough), fAO, clamp(vt, 0.0, 1.0));
        const lit: N = seenF ? lightColor.mul(seenF) : lightColor;
        reflectedLight.directDiffuse.addAssign(lit.mul(L.get('diffuse')));
        // (the lobes at the strength asked: 1 the physical one)
        reflectedLight.directSpecular.addAssign(lit.mul(L.get('specular')).mul(u.uStrandGloss));
      }
    }
    (mat as N).setupLightingModel = () => new StrandLighting();
    const mesh = new THREE.Mesh(g, mat as unknown as THREE.Material);
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    return {
      hairs, mesh, sim, mark, own, grainPass, follow,
      dispose() {
        g.dispose(); mat.dispose(); sim.dispose(); mark?.dispose(); own?.dispose(); grainPass?.dispose();
        for (const n of Object.values(buf)) n.value.dispose();
      },
    };
  }

  let set = build(o.hairs);
  const mesh = set.mesh;
  let owed = 0, seen: unknown = null, time = 0;
  const was = new THREE.Matrix4(), now = new THREE.Matrix4(), q = new THREE.Quaternion();
  // Before each frame (the stage calls prepare, as it does to bake a relief): on a new renderer (the first, or one
  // made after a lost device, whose buffers start again from their first contents) the marks are worked out and the
  // field settled; then the steps owed are run in one dispatch.
  const prepare = (m: THREE.Mesh, renderer: N) => {
    // (the stage has just said which meshes take its shadow, and leaves an instanced one out: this one may ask)
    if (o.shadowed) m.receiveShadow = true;
    if (!renderer?.compute) return undefined;
    if (renderer !== seen) {
      const fewer = o.soft ?? Math.max(512, o.hairs / 8);
      if (softwareAdapter(renderer) && set.hairs > fewer) {
        // (a software adapter: the field made again with fewer strands, the mesh kept, its geometry and material swapped)
        const old = set;
        set = build(fewer);
        mesh.geometry = set.mesh.geometry; mesh.material = set.mesh.material;
        (mesh.material as THREE.Material).userData.depth = { prepare };
        set.mesh = mesh;
        old.dispose();
      }
      seen = renderer;
      if (o.follow && live) set.follow(live.geometry);
      if (set.mark) renderer.compute(set.mark);
      // (the surface's grain for the guides and each strand's turn and tint, before the field settles on them)
      if (set.grainPass) renderer.compute(set.grainPass);
      if (set.own) renderer.compute(set.own);
      m.updateWorldMatrix(true, false);
      was.copy(m.matrixWorld);
      u.uStrandDown.value.set(0, -1, 0).applyQuaternion(q.setFromRotationMatrix(was).invert()).normalize();
      u.uStrandStep.value.set(H, SETTLE, 0, time);
      renderer.compute(set.sim);
    }
    if (owed > 0) {
      if (o.follow && live) set.follow(live.geometry);
      m.updateWorldMatrix(true, false);
      now.copy(m.matrixWorld);
      // (a point that held its place in the world, in the object's space now; none in reduced motion)
      u.uStrandTurn.value.copy(now).invert().multiply(was);
      u.uStrandDown.value.set(0, -1, 0).applyQuaternion(q.setFromRotationMatrix(now).invert()).normalize();
      u.uStrandStep.value.set(H, owed, motionOff() ? 0 : 1, time);
      renderer.compute(set.sim);
      was.copy(now);
      owed = 0;
    }
    return undefined;
  };
  (mesh.material as THREE.Material).userData.depth = { prepare };
  return {
    mesh,
    get time() { return time; }, set time(v) { time = v; },
    owe(n) { owed = Math.min(owed + n, 8); },
    get count() { return set.hairs; },
    dispose() { set.dispose(); base.dispose(); if (!o.lay) lay.dispose(); },
  };
}
