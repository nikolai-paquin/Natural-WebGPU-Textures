// @natural-textures/core/scatter: screen-space subsurface scattering, opt-in, as a pass after lighting. Light that
// enters wax, fruit, a leaf, skin or a confection comes out again some way from where it went in, which softens the
// lit side, carries colour into the shadow line and blurs fine relief in the diffuse light while the highlight on
// top stays sharp. Without this entry the harnesses fake it with wrapped diffuse and a glow term; with it, the stage
// draws the frame into targets of its own and blurs the diffuse light of every material that says it scatters.
//
// Model: Jimenez, Zsolnai, Jarabo, Freude, Auzinger, Wu, von der Pahlen, Wimmer & Gutierrez, "Separable Subsurface
// Scattering", Computer Graphics Forum 34(6), 2015 (implemented from the paper; the kernel's arithmetic is in
// kernel.ts). As there:
//  - the scene is drawn once into three targets (three's MRT): the lit colour, the diffuse light alone with the view
//    depth, and each pixel's scatter width (world units) and per-channel strength (the material's tint); specular is
//    left out of the diffuse target, so the composite never blurs a highlight;
//  - the diffuse light is blurred across and then up (two separable passes: across at half resolution, and up in the
//    composite itself, which reads the half-resolution picture between its pixels), each tap's distance on screen
//    following the pixel's width and its view depth (a width is a length on the surface, so it covers fewer pixels
//    further away);
//  - a tap that lands on a surface at a different depth (another object, the floor, the background) or one that does
//    not scatter is replaced by the middle pixel ("follow the surface", their depth test), so light does not bleed
//    across silhouettes;
//  - the composite adds (blurred - diffuse) x strength to the lit colour, i.e. lerp(diffuse, blurred, strength) in
//    place of the diffuse: the paper's per-channel strength.
//
// How a material says it scatters: `material.userData.scatter = { width, tint, amount? }` (width in world units of
// the fitted specimen, whose ball has radius 1; tint a #rrggbb whose strongest channels scatter most, see
// kernel.ts scatterStrength; amount 0..1, default 0.85). The lucent (wax), organic (leaf, petal, fruit) and living
// (any kind with translucency) harnesses set it from their presets' translucency fields; it is plain data and changes
// nothing unless this pass runs. The pass, the first time it meets such a material, wraps its lighting model so the
// diffuse light (the lit colour less the specular, taken before three's clear coat and sheen are laid on, so those
// stay sharp too) is kept in a variable the targets read; nothing else in the material's shader changes.
//
// Light through thin parts (an ear, a leaf's edge, a candle's rim, a petal) from a lamp behind: a blur of the visible
// surface cannot bring light from a back face it never drew, and the stage's shadow map holds no thickness for it
// (wax casts no shadow there at all, and the low tier has no map). So the pass keeps a small depth map of its own for
// each of up to two directional lamps (on the stage, the key and the rim behind), drawn from the lamp over the
// scattering meshes only, and each scattering material reads from it how far the lamp's light travelled inside to
// reach the point, then adds what a body that thick lets through to its diffuse light, before the blur. The model is
// Jimenez, Whelan, Sundstedt & Gutierrez, "Real-Time Realistic Skin Translucency", IEEE CG&A 30(4), 2010; its
// arithmetic, and what is taken from the paper and what is not, is in thin.ts. The pointer's spotlight is left out (it
// stands in front; a third map for it would cost a third draw).
// A leaf or a petal is a sheet with no thickness in its mesh, and one depth map cannot tell the air between two petals
// from body: a material that gives `thick` is lit through as a sheet of that thickness, and what the map holds further
// off is another sheet in its way, which shadows it with a penumbra as wide as the gap between them makes it and lets
// its own share through (thin.ts softSeen, sheetLit).
//
// The harnesses' own stand-ins for that light and this one would count it twice: on the side turned from a lamp they
// add a wrapped diffuse and, some, a glow (lucent's wax, organic's `back`, living's and solid's pow(V.-L) terms). With
// this pass on, for the lamps it has a map for, each of those is turned down by exactly what the measured light
// supplies and no further (thin.ts giveWay), so what the far side shows is the larger of the two, not their sum. Where
// the measured light is less than the stand-in (a thick part) the picture is the harness's, unchanged. With the pass
// off the harnesses are untouched. (Lucent mixes its glow into the picture after scaling it by its own Beer-Lambert
// factor, so for wax the subtraction is exact before that factor, not after it.)
//
// Cost when on. Read on the real GPU (2026-12-01, frog-skin and jade), what a frame costs follows the number of
// passes it has far more than what they draw: with the lamps' maps or the blur left out the rate rose by about the
// same share whichever was dropped, while leaving out the light-through arithmetic in the materials changed nothing,
// and on a GPU other programs are also using every pass waits its turn. So the passes are kept few:
//  - the scene's pass writes two more half-float targets (no extra draw of the scene);
//  - one blur pass at half resolution, across, of 12 lookups (the middle pixel, its width, 10 taps) for a pixel that
//    scatters and 2 for one that does not; the second blur is done in the composite, at full resolution: 14 lookups
//    for a pixel that scatters, 2 for one that does not;
//  - per lamp (two on the stage) one more draw of the scattering meshes alone, depth only, into a 512 x 512 map, but
//    only when the map has to be drawn again (drawLamps below, lamps.ts): at the stage's own turning pace that is
//    about one map every four frames, none on a frame where nothing moved, and both on a still stage's frame;
//  - in each scattering material, per lamp, 4 texel reads of that map and 6 exponentials; a sheet reads 8 more to look
//    for another sheet in its way and, where there is one, 32 more for the penumbra.
// Measure with `npm run fps` (scatter=1) or GPU timing (`?timing=1`).
import {
  RenderTarget, QuadMesh, NodeMaterial, Node, PhysicalLightingModel, Vector2, Vector4, Color, HalfFloatType, NoBlending, NoToneMapping, LinearSRGBColorSpace,
  DepthTexture, OrthographicCamera, Matrix4, Vector3, Sphere, FloatType, DoubleSide,
  type WebGPURenderer, type Scene, type PerspectiveCamera, type Texture, type ToneMapping, type Light,
} from 'three/webgpu';
import * as TSL from 'three/tsl';
import { scatterKernel, scatterStrength, pixelsPerUnit, KERNEL_RANGE } from './kernel';
import { transmitTerms, discTaps, EMPTY_DEPTH, SHEET_REACH, LAMP_TAN, SLOPE_MOST, SEARCH, SOFT_TAPS } from './thin';
import { movedBy, lampsDue } from './lamps';

export { scatterKernel, scatterStrength, pixelsPerUnit, profile, SKIN_GAUSSIANS, FALLOFF, KERNEL_RANGE } from './kernel';
export { transmittance, transmitTerms, entryDepth, thickness, thicknessMm, throughLight, giveWay, sheetSeen, sheetLit, sheetReach, softSeen, planeSlope, penumbra, discTaps, EMPTY_DEPTH, SHEET_REACH, LAMP_TAN, SLOPE_MOST, SEARCH, SOFT_TAPS } from './thin';
export { movedBy, lampsDue } from './lamps';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (TSL's typings do not follow a node through Fn and Loop, so the functions are taken loosely typed, as in lucent/node.ts)
const {
  mrt, output, texture, uv, fract, uniform, uniformArray, vec2, vec3, vec4, float, Fn, Loop, abs, clamp, max, min, mix, select, positionView, property, materialReference, renderOutput,
  textureLoad, ivec2, floor, exp, dot, normalize, positionWorld, normalViewGeometry, faceDirection, If, length, cos, sin, screenCoordinate, normalWorldGeometry,
} = TSL as N;

/** What a material puts in `userData.scatter` to be scattered by this pass. */
export interface ScatterSource {
  /** How far light spreads under the surface, in world units (the fitted specimen's ball has radius 1). */
  width: number;
  /** #rrggbb: the colour the light takes on inside; its strongest channels scatter most. */
  tint: string;
  /** How much of the diffuse light is scattered at all, 0..1 (default 0.85). */
  amount?: number;
  /** For a mesh that is a sheet with no thickness of its own (a leaf, a petal): the sheet's thickness in world units,
   * a number or a TSL node (so the material's own pattern can thicken its veins). Given, the material is lit through
   * as a sheet: that thickness is the distance the lamp's light travels inside, and anything the lamp's map holds
   * further off is another sheet in the way, which shadows it (thin.ts sheetSeen). Default 0: a body, its thickness
   * measured from the lamp's map. The organic harness sets it for leaves and petals. */
  thick?: number | Node;
}

/** A pass the stage runs round its drawing (StageOptions.scatter): `begin` before the scene is drawn (the drawing
 * then goes into the pass's targets), `end` after it (the pass draws the frame to the canvas). */
export interface StagePass {
  begin(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera): void;
  end(renderer: WebGPURenderer, camera: PerspectiveCamera): void;
  dispose(): void;
}

/** Taps per blur pass, and the furthest a tap may reach on screen (full-resolution pixels). */
const TAPS = 11, MAX_PX = 96;
// (the depth written for a pixel that does not scatter, and the background's: far from any real one, so a tap landing
// there always fails the surface test)
const FAR = -64;

// (light through thin parts: how many lamps get a depth map, the map's size in texels, and the layer the scattering
// meshes are also put on so the lamp's camera draws them and nothing else)
const LAMPS = 2, LAMP_MAP = 512, LAMP_LAYER = 21;
// (the longest a lamp's map is kept without being drawn again, in frames and in milliseconds)
const KEEP_FRAMES = 8, KEEP_MS = 100;

const sat = (x: N): N => clamp(x, 0.0, 1.0);

// One lamp's view of the scattering meshes: the directional light it stands for (null until one is met), a camera at
// the light looking along its rays, the depth map drawn through it, and for the materials' shaders the matrix from
// world space to the map (x, y the place in it 0..1, z the depth 0..1) and the view's depth in world units. The map
// and the uniforms are made once and kept for the pass's life, since the materials' shaders hold them; after a lost
// device the new renderer makes the map's texture again the first time it is drawn.
interface Lamp {
  light: Light | null; cam: OrthographicCamera; target: RenderTarget; depth: DepthTexture; uMap: N; uFar: N; on: boolean;
  // (what the map shows, for knowing when to draw it again: the renderer it was drawn by, the stage's frame and the
  // time, the lamp's direction, and each mesh with its geometry's version and its placement then)
  by: unknown; frame: number; time: number; dir: Vector3; shown: { o: N; version: number; at: Float32Array }[];
}
function makeLamp(i: number): Lamp {
  const depth = new DepthTexture(LAMP_MAP, LAMP_MAP);
  depth.type = FloatType;
  const target = new RenderTarget(LAMP_MAP, LAMP_MAP, { depthBuffer: true, depthTexture: depth });
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  cam.layers.set(LAMP_LAYER);
  return { light: null, cam, target, depth, uMap: uniform(new Matrix4()).setName(`uScLamp${i}`), uFar: uniform(0).setName(`uScFar${i}`), on: false, by: null, frame: 0, time: 0, dir: new Vector3(), shown: [] };
}

// What one lamp sends through the body to the point being shaded (thin.ts, in the shader): the point's place and
// depth in the lamp's map, the depth its ray entered the body at read between four texels, the distance between them
// in the profile's millimetres by the material's scatter width, the profile's transmittance at that distance, the
// lamp's light on a face turned the other way, and the body's colour inside. `L` is the direction to the lamp and
// `color` its light, both as three hands them to a lighting model. A sheet (`thick` given: a node, or the material's
// number) is its own thickness thick, and the map is weighed instead for whether another sheet stands between it and
// the lamp, with a penumbra that widens with the gap between the two (thin.ts softSeen, which this follows step for
// step and where the papers are named); where one does, the light is what that sheet lets through.
const TERMS = transmitTerms();
const DISC = discTaps();
const disc = uniformArray(Array.from({ length: SOFT_TAPS }, (_, i) => new Vector2(DISC[i * 2], DISC[i * 2 + 1])), 'vec2');
function through(lamp: Lamp, L: N, color: N, thick: N): N {
  const at = lamp.uMap.mul(vec4(positionWorld, 1.0)).xyz.toVar();
  const p = at.xy.mul(LAMP_MAP).sub(0.5).toVar(), i0 = floor(p).toVar(), f = p.sub(i0).toVar();
  const load = (xy: N) => textureLoad(lamp.depth, ivec2(clamp(xy, 0.0, LAMP_MAP - 1))).x;
  const z00 = load(i0).toVar(), z10 = load(i0.add(vec2(1, 0))).toVar(), z01 = load(i0.add(vec2(0, 1))).toVar(), z11 = load(i0.add(vec2(1, 1))).toVar();
  const near = min(min(z00, z10), min(z01, z11)), far = max(max(z00, z10), max(z01, z11));
  const entry = select(far.greaterThanEqual(EMPTY_DEPTH), near, mix(mix(z00, z10, f.x), mix(z01, z11, f.x), f.y));
  const w = materialReference('scatterWidth', 'float');
  const th = float(thick).toVar(), sheet = th.greaterThan(0.0);
  const s = select(sheet, th, max(at.z.sub(entry), 0.0).mul(lamp.uFar)).mul(KERNEL_RANGE).div(max(w, 1e-5)).toVar(), s2 = s.mul(s);
  let T: N = vec3(0.0);
  for (const [wt, kr, kg, kb] of TERMS) T = T.add(exp(vec3(kr, kg, kb).mul(s2)).mul(wt));
  T = T.toVar();
  const glow = materialReference('scatterGlow', 'color');
  // (a sheet: the share of the lamp seen past other sheets)
  const seen = float(1.0).toVar();
  If(sheet, () => {
    // (the slope of the sheet's own plane in the map, depth per texel, from its normal as the map sees it; each texel is
    // tested against that plane and not the point's own depth, so a sheet at a slant to the lamp is not in its own way)
    const m = lamp.uMap.mul(vec4(normalWorldGeometry, 0.0)).xyz;
    const mz = select(abs(m.z).lessThan(1e-6), select(m.z.lessThan(0.0), float(-1e-6), float(1e-6)), m.z);
    const g0 = m.xy.negate().div(mz);
    const g = g0.mul(min(float(SLOPE_MOST).div(max(length(g0), 1e-6)), 1.0)).div(LAMP_MAP).toVar();
    const reach = max(th.mul(SHEET_REACH), lamp.uFar.div(LAMP_MAP)).toVar();
    // (how far nearer the lamp than the plane the texel at xy lies, in world units, and whether that is another sheet)
    const gap = (xy: N, z: N): N => at.z.add(dot(xy.sub(p), g)).sub(z).mul(lamp.uFar);
    const hid = (gp: N): N => select(gp.greaterThan(reach), float(1.0), float(0.0));
    const g00 = gap(i0, z00), g10 = gap(i0.add(vec2(1, 0)), z10), g01 = gap(i0.add(vec2(0, 1)), z01), g11 = gap(i0.add(vec2(1, 1)), z11);
    const h00 = hid(g00), h10 = hid(g10), h01 = hid(g01), h11 = hid(g11);
    const here = mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y).toVar();
    const gaps = g00.mul(h00).add(g10.mul(h10)).add(g01.mul(h01)).add(g11.mul(h11)).toVar(), count = h00.add(h10).add(h01).add(h11).toVar();
    // (the taps turned by an angle of the pixel's own, from interleaved gradient noise as in the blur below)
    const ang = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).mul(2 * Math.PI);
    const cs = cos(ang).toVar(), sn = sin(ang).toVar();
    const tap = (i: N, r: N): N => { const d = disc.element(i); return p.add(vec2(d.x.mul(cs).sub(d.y.mul(sn)), d.x.mul(sn).add(d.y.mul(cs))).mul(r)); };
    // (the search: other sheets round the point, and their mean gap)
    Loop({ start: 0, end: SOFT_TAPS }, ({ i }: N) => {
      const xy = floor(tap(i, SEARCH).add(0.5)), gp = gap(xy, load(xy)), h = hid(gp);
      gaps.addAssign(gp.mul(h)); count.addAssign(h);
    });
    const hidden = here.toVar();
    If(count.greaterThan(0.5), () => {
      // (the penumbra's radius in texels, and the map weighed over a disc of it, each tap read between four texels)
      const r = clamp(gaps.div(count).mul(LAMP_TAN * LAMP_MAP).div(lamp.uFar), 0.0, SEARCH).toVar();
      Loop({ start: 0, end: SOFT_TAPS }, ({ i }: N) => {
        const x = tap(i, r), j = floor(x).toVar(), fr = x.sub(j);
        const at2 = (dx: number, dy: number): N => { const xy = j.add(vec2(dx, dy)); return hid(gap(xy, load(xy))); };
        hidden.addAssign(mix(mix(at2(0, 0), at2(1, 0), fr.x), mix(at2(0, 1), at2(1, 1), fr.x), fr.y));
      });
      hidden.divAssign(SOFT_TAPS + 1);
    });
    seen.assign(hidden.oneMinus());
  });
  // (through other sheets, what one such sheet lets by)
  const lit = select(sheet, mix(T.mul(glow), vec3(1.0), seen), vec3(1.0));
  // (nothing where the point lies outside the map, or, for a body, where the map holds no body on this ray)
  const inside = at.x.greaterThan(0.0).and(at.x.lessThan(1.0)).and(at.y.greaterThan(0.0)).and(at.y.lessThan(1.0)).and(sheet.or(near.lessThan(EMPTY_DEPTH)));
  const back = sat(dot(normalize(normalViewGeometry).mul(faceDirection), L).negate());
  return color.mul(T).mul(glow).mul(lit).mul(back.mul(1 / Math.PI)).mul(select(inside, float(1.0), float(0.0)));
}

// One of the two extra targets the scene writes, worked out per material when its shader is built: nothing (FAR depth)
// for a material this pass has not taken on (the floor, anything that does not scatter), else its diffuse light and
// view depth (`diff`) or its strength and width (`info`), read from the material's own properties, per object drawn.
// The depth is written less `ref`, the camera's distance to the stage's middle: the targets are half floats (the only
// float format that can be multisampled and blended), whose step at a depth of 4 is 0.004, coarse enough that the
// surface test below turned it into contour bands across a smooth body; about 0 the step is a few ten-thousandths.
class ScatterOut extends Node {
  info: boolean; ref: N;
  constructor(info: boolean, ref: N) { super('vec4'); this.info = info; this.ref = ref; }
  setup(builder: N): N {
    const h = builder.material?.userData?.scatterHook;
    if (!h) return this.info ? vec4(0.0) : vec4(0.0, 0.0, 0.0, FAR);
    return this.info
      ? vec4(materialReference('scatterTint', 'color'), materialReference('scatterWidth', 'float'))
      : vec4(h.diff, positionView.z.negate().sub(this.ref));
  }
}

// Takes a material on: its lighting model's finish is wrapped so the diffuse light is kept in `scDiff` (three's own
// clear coat and sheen held back while the harness's finish runs, then laid on after, so they stay out of it), and its
// program is keyed apart from the same material untaken. Its `direct` is wrapped too, for the lamps that have a depth
// map: the light the lamp sends through the body is added to the diffuse light, and what the harness itself added
// for that lamp (its wrapped diffuse, and lucent's glow, which that harness keeps in `glow` on its lighting model
// until its finish) gives way to it as thin.ts giveWay says.
function hook(m: N, lamps: Lamp[]) {
  const diff = property('vec3', 'scDiff');
  const make = m.setupLightingModel, key = m.customProgramCacheKey;
  m.setupLightingModel = function (this: N, builder: N) {
    const model = make.call(this, builder);
    if (!model?.finish) return model;
    const finish = model.finish, direct = model.direct;
    if (direct) model.direct = function (this: N, data: N, b: N) {
      const node = data.lightNode, lamp = node?.light ? lamps.find((l) => l.light === node.light) : undefined;
      if (!lamp) return direct.call(this, data, b);
      const rl = data.reflectedLight, glow = this.glow?.isNode ? this.glow : null;
      const was = rl.directDiffuse.toVar(), glowWas = glow?.toVar();
      direct.call(this, data, b);
      // (the lamp's light before its shadow: the far side lies in the body's own shadow, which is the point)
      const given = m.userData.scatter?.thick;
      const fresh = through(lamp, data.lightDirection, node.baseColorNode ?? node.colorNode, given?.isNode ? given : materialReference('scatterThick', 'float')).toVar();
      const old = rl.directDiffuse.sub(was).toVar();
      rl.directDiffuse.assign(was.add(max(old, fresh)));
      if (glow) glow.assign(glowWas.add(max(glow.sub(glowWas).sub(max(fresh.sub(old), 0.0)), 0.0)));
    };
    model.finish = function (this: N, b: N) {
      const cc = this.clearcoat, sh = this.sheen;
      this.clearcoat = this.sheen = false;
      finish.call(this, b);
      this.clearcoat = cc; this.sheen = sh;
      const { reflectedLight: r, outgoingLight: o } = b.context;
      diff.assign(max(o.sub(r.directSpecular.add(r.indirectSpecular)), vec3(0.0)));
      if (this instanceof PhysicalLightingModel && (cc || sh)) PhysicalLightingModel.prototype.finish.call(this, b);
    };
    return model;
  };
  m.customProgramCacheKey = function (this: N) { return key.call(this) + ':scatter'; };
  m.scatterWidth = 0;
  m.scatterTint = new Color(0, 0, 0);
  m.scatterGlow = new Color(0, 0, 0);
  m.scatterThick = 0;
  m.userData.scatterHook = { diff };
  m.needsUpdate = true;
}

/** The pass, for `createStage(el, { scatter: scatterPass })`. Off (not given), the stage draws as it always has. */
export function scatterPass(): StagePass {
  const size = new Vector2();
  const uPx = uniform(1).setName('uScPx'), uRes = uniform(new Vector2(1, 1)).setName('uScRes'), uMax = uniform(MAX_PX).setName('uScMax');
  const k = scatterKernel(TAPS);
  const kernel = uniformArray(Array.from({ length: TAPS }, (_, i) => new Vector4(k[i * 4], k[i * 4 + 1], k[i * 4 + 2], k[i * 4 + 3])), 'vec4');
  const uRef = uniform(0).setName('uScRef');
  const scene = mrt({ output, scDiff: new ScatterOut(false, uRef), scInfo: new ScatterOut(true, uRef) });
  scene.setClearColor('scDiff', new Color(0, 0, 0), FAR);
  scene.setClearColor('scInfo', new Color(0, 0, 0), 0);
  let built: { samples: number; target: RenderTarget; a: RenderTarget; quads: QuadMesh[]; composite: NodeMaterial; tone: ToneMapping | -1; space: string } | null = null;
  let prev: unknown = null;
  // (light through thin parts: the lamps, the plain material their depth maps are drawn with (three gives it each
  // mesh's own displacement), and what the fit of a lamp's view is worked out in)
  const lamps = Array.from({ length: LAMPS }, (_, i) => makeLamp(i));
  const plain = new NodeMaterial();
  plain.fragmentNode = vec4(0.0, 0.0, 0.0, 1.0);
  plain.side = DoubleSide;
  const ball = new Sphere(), one = new Sphere(), dir = new Vector3(), toMap = new Matrix4(), meshes: N[] = [];
  // Draws the lamps' depth maps that need it (lamps.ts): a map is kept while its lamp has not moved and the meshes it
  // shows have moved less than one of its texels (two, while the lamps take turns), since each map is a pass of its
  // own; and for KEEP_FRAMES frames or KEEP_MS at most, since a shape can change in ways not seen from here (a
  // displacement edited, a mesh moved in its vertex shader). A still stage's frames come further apart than that, so
  // each draws its maps afresh. To draw one, the camera stands at the edge of the ball round the scattering meshes,
  // looking along the lamp's rays, its view just wide and deep enough for the ball; a lamp that is off, or with nothing
  // to light, is skipped and its materials told so (a map every point lies outside of).
  let frame = 0;
  const drawLamps = (renderer: WebGPURenderer, root: Scene) => {
    frame++;
    const now = performance.now();
    const forced = lamps.map(() => false), moved = lamps.map(() => 0);
    let allow = Infinity;
    lamps.forEach((l, i) => {
      const light = l.light as N;
      const on = !!light && light.visible && light.intensity > 0 && !!light.parent && meshes.length > 0;
      if (!on) { l.uMap.value.set(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 1); l.on = false; return; }
      dir.copy(light.position).sub(light.target.position).normalize();
      forced[i] = !l.on || l.by !== renderer || frame - l.frame >= KEEP_FRAMES + i || now - l.time > KEEP_MS || dir.distanceToSquared(l.dir) > 1e-12
        || l.shown.length !== meshes.length || l.shown.some((sh, k) => sh.o !== meshes[k] || sh.version !== (meshes[k].geometry.attributes.position?.version ?? 0));
      if (!forced[i]) {
        l.shown.forEach((sh) => { const b = sh.o.geometry.boundingSphere; moved[i] = Math.max(moved[i], movedBy(sh.at, sh.o.matrixWorld.elements, b.center.x, b.center.y, b.center.z, b.radius)); });
        allow = Math.min(allow, l.uFar.value / LAMP_MAP);
      }
      l.on = true;
    });
    const due = lampsDue(forced, moved, allow);
    if (!due.some(Boolean)) return;
    ball.makeEmpty();
    for (const o of meshes) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      one.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
      ball.union(one);
    }
    const r = ball.radius * 1.08 + 0.01, was = root.overrideMaterial;
    lamps.forEach((l, i) => {
      if (!due[i]) return;
      const light = l.light as N;
      l.dir.copy(light.position).sub(light.target.position).normalize();
      l.cam.left = l.cam.bottom = -r; l.cam.right = l.cam.top = r; l.cam.near = 0; l.cam.far = 2 * r;
      l.cam.up.set(0, Math.abs(l.dir.y) > 0.99 ? 0 : 1, Math.abs(l.dir.y) > 0.99 ? 1 : 0);
      l.cam.position.copy(ball.center).addScaledVector(l.dir, r);
      l.cam.lookAt(ball.center);
      l.cam.updateProjectionMatrix();
      l.cam.updateMatrixWorld();
      // (world to the map: across and up to 0..1, the map's rows counted from the top, and the depth 0..1 from the camera)
      l.uMap.value.copy(toMap.set(0.5 / r, 0, 0, 0.5, 0, -0.5 / r, 0, 0.5, 0, 0, -0.5 / r, 0, 0, 0, 0, 1)).multiply(l.cam.matrixWorldInverse);
      l.uFar.value = 2 * r;
      l.by = renderer; l.frame = frame; l.time = now;
      l.shown = meshes.map((o) => ({ o, version: o.geometry.attributes.position?.version ?? 0, at: Float32Array.from(o.matrixWorld.elements) }));
      root.overrideMaterial = plain;
      renderer.setRenderTarget(l.target);
      renderer.render(root, l.cam);
    });
    root.overrideMaterial = was;
  };

  // The blur's taps along `dir` over `src` (rgb the diffuse light, a its view depth) round the place `at`, for a pixel
  // of width `w` whose own light and depth are `c`: the kernel's sum.
  const taps = (src: Texture, at: N, c: N, w: N, dir: [number, number]): N => {
    const d = c.a;
    // (the reach on screen, in uv: the width over the view depth (the stored depth plus ref), capped, as the paper
    // projects its width)
    const px = min(w.mul(uPx).div(max(d.add(uRef), 0.05)), uMax);
    // (each pixel's taps stretched by its own amount, 0.75 to 1.25, from interleaved gradient noise (Jimenez, "Next
    // Generation Post Processing in Call of Duty: Advanced Warfare", SIGGRAPH 2014): 11 taps spread over up to 96
    // pixels leave gaps that would show as copies of an edge; jittered, they average out to the kernel instead. The
    // noise is taken per pixel of the half-resolution picture, in both directions)
    const q = floor(at.mul(uRes).mul(0.5)).add(0.5).add(dir[0] * 17.0);
    const jit = fract(fract(q.x.mul(0.06711056).add(q.y.mul(0.00583715))).mul(52.9829189)).mul(0.5).add(0.75);
    const step = vec2(dir[0], dir[1]).mul(px).mul(jit).div(uRes).toVar();
    const sum = c.rgb.mul(kernel.element(0).xyz).toVar();
    Loop({ start: 1, end: TAPS }, ({ i }: N) => {
      const kt = kernel.element(i);
      const s = texture(src, at.add(step.mul(kt.w))).level(0);
      // (follow the surface: a tap more than two widths nearer or further, or one off the scattering surface (its
      // depth FAR), is taken as the middle pixel)
      const t = sat(abs(s.a.sub(d)).div(max(w.mul(2.0), 1e-4)));
      sum.addAssign(mix(s.rgb, c.rgb, t).mul(kt.xyz));
    });
    return sum;
  };
  // The first blur pass, across, at half resolution: the diffuse light blurred along x, its depth kept. A pixel that
  // does not scatter (width 0) is passed on as it is, with no taps read.
  const across = (src: Texture, info: Texture) => Fn(() => {
    const at = uv();
    const c = texture(src, at).level(0).toVar();
    const w = texture(info, at).level(0).a.toVar();
    const out = c.rgb.toVar();
    If(w.greaterThan(0.0), () => { out.assign(taps(src, at, c, w, [1, 0])); });
    return vec4(out, c.a);
  })();

  const make = (samples: number) => {
    const target = new RenderTarget(1, 1, { count: 3, type: HalfFloatType, samples, depthBuffer: true });
    ['output', 'scDiff', 'scInfo'].forEach((n, i) => (target.textures[i].name = n));
    const a = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
    const quad = (node: N) => { const m = new NodeMaterial(); m.fragmentNode = node; m.blending = NoBlending; return new QuadMesh(m); };
    const [, tDiff, tInfo] = target.textures;
    const composite = new NodeMaterial();
    composite.blending = NoBlending;
    built = { samples, target, a, quads: [quad(across(tDiff, tInfo)), new QuadMesh(composite)], composite, tone: -1, space: '' };
  };
  // The composite, which is also the second blur pass (up), so the frame has one pass fewer: for a pixel that
  // scatters, the half-resolution picture blurred across is read between its pixels and blurred up it here, and the
  // lit colour's diffuse light is swapped for lerp(diffuse, blurred, strength) where the half-resolution picture's
  // depth agrees with the pixel's own (at a silhouette it does not, and the pixel is left as lit). A pixel that does
  // not scatter is the lit colour, with nothing else read.
  const compositeNode = () => {
    const B = built!, [tOut, tDiff, tInfo] = B.target.textures;
    return Fn(() => {
      const at = uv();
      const o = texture(tOut, at).level(0).toVar(), inf = texture(tInfo, at).level(0).toVar();
      const out = max(o.rgb, vec3(0.0)).toVar();
      If(inf.a.greaterThan(0.0), () => {
        const dd = texture(tDiff, at).level(0), c = texture(B.a.texture, at).level(0).toVar();
        const bl = taps(B.a.texture, at, c, inf.a, [0, 1]);
        const ok = select(abs(c.a.sub(dd.a)).lessThan(max(inf.a.mul(0.5), 0.01)), float(1.0), float(0.0));
        out.assign(max(o.rgb.add(bl.sub(dd.rgb).mul(inf.rgb).mul(ok)), vec3(0.0)));
      });
      return vec4(out, o.a);
    })();
  };

  return {
    begin(renderer, root, camera) {
      const samples = (renderer as N).samples ?? 0;
      if (!built || built.samples !== samples) { if (built) free(); make(samples); }
      const B = built!;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, size.x), h = Math.max(1, size.y);
      B.target.setSize(w, h);
      B.a.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
      // (each scattering material taken on once, and its width and strength read afresh: the studio edits them; the
      // directional lights given a lamp each, while there are lamps free; the scattering meshes that are shown put on
      // the lamps' layer and listed)
      meshes.length = 0;
      root.updateMatrixWorld();
      root.traverseVisible((o) => {
        if ((o as N).isDirectionalLight && !lamps.some((l) => l.light === o)) { const free = lamps.find((l) => !l.light); if (free) free.light = o as Light; }
        const mats = (o as N).material;
        if (!mats) return;
        let any = false;
        for (const m of (Array.isArray(mats) ? mats : [mats]) as N[]) {
          const s = m?.userData?.scatter as ScatterSource | undefined;
          if (!s || !m.isNodeMaterial) continue;
          if (!m.userData.scatterHook) hook(m, lamps);
          m.scatterWidth = Math.max(0, s.width);
          m.scatterThick = typeof s.thick === 'number' ? Math.max(0, s.thick) : 0;
          m.scatterTint.setRGB(...scatterStrength(s.tint, s.amount));
          // (the body's colour inside, in linear light, times the share of the light that is scattered at all)
          m.scatterGlow.set(/^#?[0-9a-f]{6}$/i.test(s.tint.trim()) ? '#' + s.tint.trim().replace('#', '') : '#ffffff').multiplyScalar(Math.min(1, Math.max(0, s.amount ?? 0.85)));
          any = true;
        }
        if (any && (o as N).isMesh && (o as N).geometry) { o.layers.enable(LAMP_LAYER); meshes.push(o); } else o.layers.disable(LAMP_LAYER);
      });
      uRef.value = camera.position.length();
      prev = renderer.getRenderTarget();
      drawLamps(renderer, root);
      renderer.setRenderTarget(B.target);
      renderer.setMRT(scene);
    },
    end(renderer, camera) {
      const B = built!;
      renderer.setMRT(null);
      uRes.value.set(B.target.width, B.target.height);
      uPx.value = pixelsPerUnit(B.target.height, camera.fov) * camera.zoom;
      renderer.setRenderTarget(B.a); B.quads[0].render(renderer);
      renderer.setRenderTarget(prev as N);
      // (to the canvas through three's own output step, tone mapping then colour space, as a frame drawn directly
      // gets: the renderer's own conversion is held off while the quad is drawn, as three's RenderPipeline does)
      const tone = renderer.toneMapping, space = renderer.outputColorSpace;
      if (B.tone !== tone || B.space !== space) {
        B.composite.fragmentNode = renderOutput(compositeNode(), tone, space);
        B.composite.needsUpdate = true;
        B.tone = tone; B.space = space;
      }
      renderer.toneMapping = NoToneMapping;
      renderer.outputColorSpace = LinearSRGBColorSpace;
      B.quads[1].render(renderer);
      renderer.toneMapping = tone;
      renderer.outputColorSpace = space;
    },
    dispose() {
      if (built) free();
      for (const l of lamps) { l.target.dispose(); l.depth.dispose(); l.light = null; }
      plain.dispose();
    },
  };
  function free() {
    const B = built!;
    B.target.dispose(); B.a.dispose();
    for (const q of B.quads) (q.material as NodeMaterial).dispose();
    built = null;
  }
}
