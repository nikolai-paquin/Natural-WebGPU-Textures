// The GPU liquid's surface, by screen-space fluid rendering after W. J. van der Laan, S. Green and M. Sainz, "Screen
// Space Fluid Rendering with Curvature Flow", I3D 2009: no mesh is built. Each frame, from the camera:
//  1. depth: every particle drawn as a sphere impostor (a camera-facing square, cut to a disc, each pixel pushed to the
//     sphere's front), keeping the nearest: the view-space depth of the liquid's front, full resolution (r32float).
//     The square is HALO times the sphere's width; its ring outside the sphere is a halo that writes the sphere's
//     middle depth with its sign turned (positive: "no liquid here, but some near, about this far"), behind every
//     front, so the smoothing has pixels to work on a little way past the spheres' own outline;
//  2. thickness: the same discs added up without a depth test, each adding the length of its chord through the sphere
//     (and its heat times that, for an average heat), at half resolution: how much liquid a pixel's ray passes;
//  3. smoothing: the paper smooths the depth by curvature flow (many small iterations); here instead by a separable
//     depth-aware Gaussian (a bilateral filter, C. Tomasi and R. Manduchi, "Bilateral Filtering for Gray and Color
//     Images", ICCV 1998, as S. Green's "Screen Space Fluid Rendering for Games", GDC 2010, does), because curvature
//     flow wants tens of passes for the same smoothness; in three rounds, widest first (see the blur below for why).
//     Its width follows a particle's size on screen, so the spheres merge into one skin whatever the distance;
//     samples much nearer or farther than the centre (another layer of liquid, the stream in front of the pool)
//     count for little, so edges between layers stay. The same passes smooth the liquid's outline: beside the
//     depth they blur, without regard to depth, whether each pixel had liquid (1 or 0), and the surface is drawn
//     where that is a half or more: one step of threshold dynamics (B. Merriman, J. Bence and S. Osher, "Diffusion
//     Generated Motion by Mean Curvature", 1992: blur a shape's indicator, cut it at a half, and its outline has moved
//     by its curvature), so the scallops of single spheres go and a straight edge stays where it was. A halo pixel
//     inside the new outline takes its depth from the liquid pixels round it. A drop alone, one sphere wide, falls
//     under the half and is not drawn; a thread has to be a little over two sphere radii wide to show.
//  4. the surface itself: a quad over the whole view, part of the stage's own scene, whose pixels read the smoothed
//     depth, are dropped where there is none, write that depth (so the jug, dish and floor hide it and it hides them,
//     by the ordinary depth test), take their normal from the depth's differences (the paper's: of the two one-sided
//     differences, the smaller, so a silhouette does not bend the normal), and are shaded by three's physical
//     lighting (the stage's lights, its room's reflection, Fresnel by the liquid's index) with the liquid's own
//     numbers: its colour, roughness and metalness; light through it absorbed by Beer-Lambert's law over the
//     thickness, T = exp(ln(attenuationColor) L / attenuationDistance), as the pour's honey does, over what is behind
//     (the frame drawn so far, read a little displaced along the normal for the refraction); for a molten metal or
//     lava, its crust of plates and its glow by Planck's law (core's lqMolten and lqPlanck, as the CPU pour's molten
//     metal is shaded), laid by the point's place in the dish and melted where the particles are still hot. Tone
//     mapping and the see-through canvas are the stage's, as for any mesh.
// Measured (50,000 particles, the liquid's outline against the same outline smoothed over two sphere radii, mean
// distance in pixels, the stream left out): mercury 3.79 at zoom 3 and 0.78 at zoom 1.25 as it was (the union of the
// spheres' discs), 0.49 and 0.12 with the outline smoothed (0.68 and 0.11 with mercury's bead, which keeps a stray
// drop); honey 0.74 and 0.24, now 0.54 and 0.15.
// The edge between two layers of liquid (the stream before the pool, the ring round its foot) is not smoothed: both
// sides are liquid, and it is still the spheres' own. The normal's change from pixel to pixel over honey's pool is as
// it was (0.77 and 1.5 against 0.80 and 1.5, on this pass's own scale).
// Cost: two passes over the particles (squares of a few pixels; the depth pass's 2.6 times larger for the halo), six
// of 9 taps per pixel at full resolution (54 reads a pixel where there is liquid or halo, 1 where there is none; it
// was two of 17, 34 reads), every pass cut to the liquid's box on the screen and none drawn while nothing has
// changed (see draw), and the surface: 5 depth reads, 5 thickness reads, 1 read of the frame behind (three copies the frame once for it) and three's lighting per
// covered pixel; molten metal and lava also one cell3 and two vnoise3. To be measured with `npm run fps` / GPU
// timing on a pour with ?gpufluid=1.
import {
  Mesh, Scene, Sprite, PlaneGeometry, Box3, Sphere, Vector3, Vector2, Vector4, Color, RenderTarget, QuadMesh, NodeMaterial, SpriteNodeMaterial, MeshPhysicalNodeMaterial,
  FloatType, HalfFloatType, RedFormat, RGFormat, RGBAFormat, NearestFilter, LinearFilter, CustomBlending, NoBlending, OneFactor, AddEquation,
  Matrix4, type WebGPURenderer, type Camera, type Material,
} from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { GpuSim } from './gpu-sim';
import { lqMolten, lqPlanck } from '@natural-textures/core/tsl';
import { blurShares, screenBox } from './gpu-math';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  Fn, Loop, If, uniform, float, int, vec2, vec3, vec4, ivec2, uv, dot, normalize, cross, max, mix, clamp, sqrt, exp, log, abs, select, floor, varying,
  modelViewMatrix, positionGeometry, cameraNear, cameraFar, cameraWorldMatrix, cameraProjectionMatrixInverse, modelWorldMatrixInverse,
  screenCoordinate, screenUV, textureLoad, texture, viewZToPerspectiveDepth, viewportSharedTexture,
} = TSL as N;

/** How far past a sphere its square is drawn in the depth pass (in radii): room for the outline's smoothing. */
const HALO = 1.6;

/** How the surface is shaded: read once from the liquid's own material. */
interface Look { color: Color; roughness: number; metalness: number; ior: number; through: boolean; absorb: Color; distance: number; glow: number[] | null }
function lookOf(m: Material): Look {
  type V4 = { value: { x: number; y: number; z: number; w: number } };
  const p = m as unknown as { color?: Color; roughness?: number; metalness?: number; ior?: number; emissiveIntensity?: number; userData: { liquid?: { glow?: number[]; uniforms?: { uLqAbs?: V4; uFlB?: V4 } } } };
  const glow = p.userData.liquid?.glow, u = p.userData.liquid?.uniforms;
  // (the liquid's absorption, as its own shading holds it: honey's uLqAbs, a fluid's uFlB, (tint rgb, distance))
  const a = (u?.uLqAbs ?? u?.uFlB)?.value;
  return {
    color: p.color?.clone() ?? new Color(1, 1, 1), roughness: p.roughness ?? 0.05, metalness: p.metalness ?? 0, ior: p.ior ?? 1.5,
    // (see-through: honey, and a fluid given an absorption of its own (water, ink, oil; core's fluid.ts falls back to
    // the body colour and a distance of 0.5 when the preset gives none, as milk and chocolate do, which their pool
    // draws opaque and so are here, scattering their colour). Mercury and molten metal reflect as metals (their
    // metalness), lava glows: neither is see-through)
    through: !!a && !glow && (p.metalness ?? 0) < 0.5 && !(u?.uFlB && a.w === 0.5 && p.color && Math.abs(p.color.r - a.x) + Math.abs(p.color.g - a.y) + Math.abs(p.color.b - a.z) < 1e-4), absorb: a ? new Color(a.x, a.y, a.z) : new Color(1, 1, 1), distance: a ? Math.max(a.w, 1e-3) : 1,
    glow: glow ? glow.map((g) => g * (p.emissiveIntensity ?? 1)) : null,
  };
}

export class GpuSurface {
  /** The surface's quad, to add to the dish (it draws the passes before itself: see draw). */
  readonly mesh: Mesh;
  private readonly scene = new Scene();
  private readonly depthSprite: Sprite;
  private readonly thickSprite: Sprite;
  private readonly depthRT: RenderTarget;
  private readonly blurRT: RenderTarget[];
  private readonly thickRT: RenderTarget;
  private readonly blur: QuadMesh[];
  private readonly u: Record<string, N>;
  private readonly size = new Vector2();
  /** The box the liquid lies in (the dish's units): the passes are cut to its place on the screen. The engine sets it:
   * everywhere a particle may be while the liquid moves, the pool's own box once it is at rest. */
  readonly bounds = new Box3(new Vector3(-2, -2, -2), new Vector3(2, 2, 2));
  private readonly clip = new Matrix4();
  /** What the passes were last drawn for: nothing new since, nothing to draw again. */
  private readonly seen = { renderer: null as unknown, view: new Matrix4(), proj: new Matrix4(), world: new Matrix4(), w: 0, h: 0 };
  private readonly mats: Material[];

  /** For sim's particles, drawn as spheres of `radius` (the dish's units), shaded as the liquid material `look`. */
  constructor(sim: GpuSim, look0: Material, liquid: string, radius: number) {
    const look = lookOf(look0);
    this.radius = radius;
    this.volume = sim.c.spacing ** 3 / ((4 / 3) * Math.PI * radius ** 3);
    const u = (this.u = {
      uRadV: uniform(radius), uSize: uniform(new Vector2(1, 1)), uProj: uniform(new Vector4(1, 1, 0, 0)), uThick: uniform(1),
      uDir: uniform(new Vector2(1, 0)),
    });
    const P = sim.pos.toAttribute(), live = P.w.greaterThanEqual(0.0);
    // (each square's centre in view space, for the depth of the sphere's front)
    const centre = varying(modelViewMatrix.mul(vec4(P.xyz, 1.0)).xyz, 'vFgC'), heat = varying(max(P.w, 0.0), 'vFgHeat');
    const disc = Fn(() => { const q = uv().mul(2.0).sub(1.0); return dot(q, q); });
    const sprite = (m: SpriteNodeMaterial, grow = 1) => {
      m.positionNode = P.xyz;
      m.scaleNode = select(live, float(2 * radius * grow), float(0.0));
      m.maskNode = disc().lessThan(1.0);
      const s = new Sprite(m);
      s.count = sim.capacity;
      s.frustumCulled = false;
      s.matrixAutoUpdate = false;
      s.matrixWorldAutoUpdate = false;
      this.scene.add(s);
      return s;
    };
    // 1. depth: the sphere's front, view-space z (negative; 0 where there is no liquid), exact for each pixel: the ray
    // from the eye through the pixel's point on the square (which faces the camera across the sphere's centre c) met
    // with the sphere, t = d·c - sqrt((d·c)² - |c|² + R²), z = t d.z; a ray that misses it is the halo: it writes
    // -c.z (positive) and takes the far half of the pass's own depth range, the fronts the near half, so any front
    // hides any halo and of two halos the nearer shows
    const dm = new SpriteNodeMaterial({ transparent: false, blending: NoBlending });
    const ray = normalize(centre.add(vec3(uv().mul(2.0).sub(1.0).mul(u.uRadV.mul(HALO)), 0.0))), along = dot(ray, centre);
    const miss = along.mul(along).sub(dot(centre, centre)).add(u.uRadV.mul(u.uRadV));
    const front = along.sub(sqrt(max(miss, 0.0))).mul(ray.z), hit = miss.greaterThan(0.0);
    dm.outputNode = vec4(select(hit, front, centre.z.negate()), 0.0, 0.0, 1.0);
    dm.depthNode = select(hit, viewZToPerspectiveDepth(front, cameraNear, cameraFar).mul(0.5), viewZToPerspectiveDepth(centre.z, cameraNear, cameraFar).mul(0.5).add(0.5));
    this.depthSprite = sprite(dm, HALO);
    // 2. thickness: each chord's length, and heat times it, added
    const tm = new SpriteNodeMaterial({ depthTest: false, depthWrite: false, transparent: true });
    tm.blending = CustomBlending; tm.blendSrc = OneFactor; tm.blendDst = OneFactor; tm.blendEquation = AddEquation;
    tm.blendSrcAlpha = OneFactor; tm.blendDstAlpha = OneFactor;
    const chord = sqrt(max(float(1.0).sub(disc()), 0.0)).mul(u.uRadV).mul(2.0);
    tm.outputNode = vec4(chord, chord.mul(heat), 0.0, 1.0);
    this.thickSprite = sprite(tm);

    const target = (type: N, format: N, depth: boolean, filter: N) => new RenderTarget(1, 1, { type, format, depthBuffer: depth, minFilter: filter, magFilter: filter, generateMipmaps: false });
    this.depthRT = target(FloatType, RedFormat, true, NearestFilter);
    this.blurRT = [target(FloatType, RGFormat, false, NearestFilter), target(FloatType, RGFormat, false, NearestFilter)];
    this.thickRT = target(HalfFloatType, RGBAFormat, false, LinearFilter);

    // 3. the depth-aware blur: LEVELS rounds of a row pass then a column pass, each of 2 TAPS + 1 taps, the taps of
    // each round closer together than the last (the first round's reach the widest, the last's taps a pixel or two
    // apart). The whole reach is REACH particle radii, so constant in the world and shrinking on screen as 1/depth,
    // at most 48 pixels. Each pass writes two numbers: the depth (negative where known; a halo's guess, positive,
    // until a pass finds liquid within reach of it, weighed by distance on the screen and by depth from the guess) and
    // the share of liquid among its taps (the outline's smoothing: see the top of the file).
    //
    // Why rounds: one wide pass with its taps several pixels apart (what this was: 17 taps over 5 radii, once each
    // way) samples the unsmoothed spheres too sparsely, so neighbouring pixels average different spheres and the
    // result jitters from pixel to pixel; the normal, a difference of neighbouring pixels, turns that into grain.
    // Measured, the normal drawn as a colour and its mean change from one pixel to the next (0 to 255, the three
    // channels added) over a patch of honey's pool at 50,000 particles, at zoom 3 and at zoom 1.25: one round of 8
    // taps a side (as it was) 9.5 and 7.7; two rounds of 4, 3.7 and 2.9; two of 6, 2.4 and 3.3; three of 4 with the
    // widest last, 2.0 and 2.6; three of 4 with the widest first (this), 1.7 and 2.3; the same over 7 radii, 1.7 and
    // 2.4. The thickness (already read at five points) and the normal's differences were not the cause: with this
    // blur alone the grain went. A later, finer round smooths the jitter the coarser one left, the way the à-trous ("with holes") filters refine
    // (H. Dammertz, D. Sewtz, J. Hanika and H. Lensch, "Edge-Avoiding À-Trous Wavelet Transform for Fast Global
    // Illumination Filtering", HPG 2010, which spreads its taps wider each round; here the order is turned round,
    // widest first, so the last thing done to the depth is its finest smoothing).
    const LEVELS = 3, TAPS = 4, REACH = 5;
    const blurFrom = (src: RenderTarget, dir: [number, number], share: number, first: boolean) => {
      const m = new NodeMaterial();
      const tex = textureLoad(src.texture);
      m.fragmentNode = Fn(() => {
        const c = ivec2(floor(screenCoordinate.xy)).toVar(), t0 = tex.load(c).toVar(), r0 = t0.x.toVar(), out = vec2(0.0).toVar();
        If(r0.notEqual(0.0), () => {
          const z0 = abs(r0).negate().toVar();
          const px = u.uRadV.mul(u.uProj.y).mul(u.uSize.y).mul(0.5).div(z0.negate()), reach = clamp(px.mul(REACH), 1.0, 48.0), step = max(reach.mul(share), 1.0);
          const sz = u.uRadV.mul(3.0), sum = float(0.0).toVar(), wsum = float(0.0).toVar(), cov = float(0.0).toVar(), gsum = float(0.0).toVar();
          Loop({ start: int(-TAPS), end: int(TAPS + 1), type: 'int', condition: '<', name: 'k' }, ({ k }: N) => {
            const o = ivec2(vec2(dir[0], dir[1]).mul(float(k).mul(step)).round());
            const at = clamp(c.add(o), ivec2(0, 0), ivec2(u.uSize.sub(1.0)));
            const t = tex.load(at).toVar(), z = t.x, s = float(k).div(TAPS / 2), g = exp(s.mul(s).negate()).toVar();
            gsum.addAssign(g);
            cov.addAssign(g.mul(first ? select(z.lessThan(0.0), float(1.0), float(0.0)) : t.y));
            If(z.lessThan(0.0), () => {
              const dz = z.sub(z0).div(sz), w = g.mul(exp(dz.mul(dz).negate()));
              sum.addAssign(z.mul(w)); wsum.addAssign(w);
            });
          });
          out.assign(vec2(select(wsum.greaterThan(1e-6), sum.div(max(wsum, 1e-6)), r0), cov.div(gsum)));
        });
        return vec4(out, 0.0, 1.0);
      })();
      return new QuadMesh(m);
    };
    // (each pass reads the one before: the spheres' depth, then the two targets in turn; the last writes blurRT[1])
    this.blur = [];
    for (const share of blurShares(LEVELS, TAPS)) for (const dir of [[1, 0], [0, 1]] as [number, number][]) {
      const k = this.blur.length;
      this.blur.push(blurFrom(k === 0 ? this.depthRT : this.blurRT[(k + 1) % 2], dir, share, k === 0));
    }

    // 4. the surface
    const sm = new MeshPhysicalNodeMaterial({ color: look.color, roughness: look.roughness, metalness: look.metalness, ior: look.ior });
    sm.userData = { ...look0.userData, noShadow: true, liquid: undefined };
    // (the quad's corners: the view's corners, at mid depth, carried back into the dish's space so three's own
    // transform puts them there; every pixel of the view is drawn and the view direction is exact)
    sm.positionNode = Fn(() => {
      const v = cameraProjectionMatrixInverse.mul(vec4(positionGeometry.xy, 0.5, 1.0));
      return modelWorldMatrixInverse.mul(cameraWorldMatrix.mul(vec4(v.xyz.div(v.w), 1.0))).xyz;
    })();
    const smooth = textureLoad(this.blurRT[1].texture);
    const pixel = ivec2(floor(screenCoordinate.xy));
    const zAt = (o: [number, number]) => smooth.load(clamp(pixel.add(ivec2(o[0], o[1])), ivec2(0, 0), ivec2(u.uSize.sub(1.0)))).x;
    // (a pixel's view-space point from its depth: x = -z (ndc.x + P02) / P00, likewise y)
    const viewAt = (o: [number, number], z: N) => {
      const ndc = vec2(pixel.x.add(o[0]), pixel.y.add(o[1])).add(0.5).div(u.uSize).mul(vec2(2.0, -2.0)).add(vec2(-1.0, 1.0));
      return vec3(ndc.add(u.uProj.zw).mul(z.negate()).div(u.uProj.xy), z);
    };
    const here = smooth.load(pixel).toVar('fgHere'), z0 = here.x.toVar('fgZ0');
    sm.maskNode = z0.lessThan(0.0).and(here.y.greaterThanEqual(0.5));
    sm.depthNode = viewZToPerspectiveDepth(z0, cameraNear, cameraFar);
    const p0 = viewAt([0, 0], z0).toVar('fgP0');
    // (of the two one-sided differences each way, the one nearer in depth; none, the other side)
    const side = (a: [number, number], b: [number, number]) => {
      const za = zAt(a).toVar(), zb = zAt(b).toVar();
      const da = viewAt(a, za).sub(p0), db = p0.sub(viewAt(b, zb));
      const useA = za.lessThan(0.0).and(zb.greaterThanEqual(0.0).or(abs(za.sub(z0)).lessThan(abs(zb.sub(z0)))));
      return select(useA, da, db);
    };
    // (pixel y runs down the screen: "up" is y - 1)
    const normal = normalize(cross(side([1, 0], [-1, 0]), side([0, -1], [0, 1]))).toVar('fgN');
    sm.normalNode = normal;
    // (the thickness smoothed more than the depth: its half-resolution map read at the pixel and four points about 6
    // particle radii away (linear filtering does the rest), so single spheres do not show through as dots)
    const reachUV = u.uRadV.mul(u.uProj.y).mul(0.5).div(z0.negate()).mul(6.0);
    const tAt = (dx: number, dy: number) => texture(this.thickRT.texture, clamp(screenUV.add(vec2(dx, dy).mul(reachUV).mul(vec2(u.uSize.y.div(u.uSize.x), 1.0))), vec2(0.0), vec2(1.0)));
    const thick = tAt(0, 0).mul(2.0).add(tAt(0.7, 0.7)).add(tAt(-0.7, 0.7)).add(tAt(0.7, -0.7)).add(tAt(-0.7, -0.7)).div(6.0).toVar('fgT');
    const L = thick.x.mul(u.uThick), hot = thick.y.div(max(thick.x, 1e-6));
    let emit: N = vec3(0.0);
    if (look.through) {
      const T = exp(log(max(vec3(look.absorb.r, look.absorb.g, look.absorb.b), vec3(1e-3))).mul(L).div(look.distance)).toVar('fgTr');
      // (Schlick's Fresnel at the view's angle: the share not reflected is what comes through)
      const V = normalize(p0.negate()), f0 = ((look.ior - 1) / (look.ior + 1)) ** 2, cv = float(1.0).sub(clamp(dot(normal, V), 0.0, 1.0));
      const F = float(f0).add(float(1 - f0).mul(cv.mul(cv).mul(cv).mul(cv).mul(cv))).toVar('fgF');
      // (what is behind: the frame drawn so far (dish, floor, jug), read where the refracted ray would meet it, the pixel
      // pushed along the normal's screen slope by a share of the thickness; the surface is drawn after the opaque
      // meshes for this (transparent, without blending), so they are in the frame. Absorbed over the thickness, and
      // what the surface reflects (three's specular, by Fresnel) taken out)
      const bend = normal.xy.mul(L.mul(0.6).add(0.01)).mul(vec2(1.0, -1.0)).mul(u.uProj.xy).div(p0.z.negate()).mul(0.5);
      const behind = viewportSharedTexture(clamp(screenUV.add(bend), vec2(0.001), vec2(0.999))).rgb;
      emit = behind.mul(T).mul(F.oneMinus());
      // (honey also gives back light from its body: as the pour's honey has it, the lit surface seen through it, 0.45 T,
      // here in the honey's own colour (its pool lies thinner than the CPU's, so the pale tint alone reads as cream), and
      // a little scattered where it is deep, 0.12 colour (1 - T.b), three's lighting multiplying in. A clear liquid
      // (water) has no body colour of its own: what is behind, tinted, and its reflection are all that is seen)
      const body = vec3(look.color.r, look.color.g, look.color.b);
      sm.colorNode = liquid === 'honey' ? T.mul(body).mul(0.6).add(body.mul(T.z.oneMinus()).mul(0.12)) : vec3(0.0);
      sm.transparent = true;
      sm.blending = NoBlending;
      sm.depthWrite = true;
    }
    // (molten metal and lava: the crust and the melt's temperature from core's lqMolten, as the CPU pour's molten metal
    // has them (core's liquid/node.ts): plates laid by the point's place in the dish, melted away where the particles
    // are still hot (their heat, averaged over the thickness, in place of the pool's stirred heat); a plate is dark,
    // rough and not a metal, and what shows between plates glows by Planck's law at its temperature. Lava takes the
    // same plates with its own scale, cover and temperature: its own ropes (flLava, core's tsl/fluid.ts) are not
    // among what core's tsl entry gives. A molten liquid whose material has neither set of numbers keeps the plain
    // glow by heat.)
    const lu = (look0.userData as { liquid?: { time?: N; uniforms?: Record<string, N> } }).liquid, lq = lu?.uniforms;
    const plates: N = !look.glow || !lu?.time ? null : lq?.uLqA && lq.uLqOpt ? { P: lq.uLqA, gain: lq.uLqOpt.z } : lq?.uFlA && lq.uFlC ? { P: vec4(lq.uFlA.x, lq.uFlA.z, lq.uFlA.w, 0.0), gain: lq.uFlC.z } : null;
    if (plates) {
      const inDish = modelWorldMatrixInverse.mul(cameraWorldMatrix.mul(vec4(p0, 1.0))).xyz;
      const lqM = lqMolten(inDish.xz, lu!.time, plates.P, clamp(hot, 0.0, 1.0)).toVar('fgM');
      sm.colorNode = mix(vec3(look.color.r, look.color.g, look.color.b), vec3(0.045, 0.04, 0.038), lqM.x);
      sm.roughnessNode = mix(float(look.roughness), float(0.8), lqM.x);
      sm.metalnessNode = float(look.metalness).mul(lqM.x.oneMinus());
      emit = emit.add(lqPlanck(lqM.y).mul(plates.gain));
    } else if (look.glow) emit = emit.add(vec3(look.glow[0], look.glow[1], look.glow[2]).mul(clamp(hot, 0.0, 1.0).mul(0.67).add(0.33)));
    sm.emissiveNode = emit;
    const geo = new PlaneGeometry(2, 2);
    // (a point's box, so the stage frames the dish and jug as without it)
    geo.boundingBox = new Box3(new Vector3(), new Vector3());
    geo.boundingSphere = new Sphere(new Vector3(), 0);
    const mesh = (this.mesh = new Mesh(geo, sm));
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    this.mats = [dm, tm, ...this.blur.map((q) => q.material as Material), sm];
  }

  /** Draws the passes for this camera (called from the quad's onBeforeRender, before it is drawn). `world`: the dish's
   * matrix; `moved`: the liquid has been stepped since the last call. With the liquid, the camera, the dish and the
   * view's size all as they were, the targets still hold the right picture and nothing is drawn. */
  draw(renderer: WebGPURenderer, camera: Camera, world: Matrix4, moved = true) {
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x), h = Math.max(1, this.size.y), seen = this.seen;
    if (!moved && seen.renderer === renderer && seen.w === w && seen.h === h && seen.view.equals(camera.matrixWorld) && seen.proj.equals(camera.projectionMatrix) && seen.world.equals(world)) return;
    seen.renderer = renderer; seen.w = w; seen.h = h; seen.view.copy(camera.matrixWorld); seen.proj.copy(camera.projectionMatrix); seen.world.copy(world);
    if (this.depthRT.width !== w || this.depthRT.height !== h) {
      this.depthRT.setSize(w, h); for (const t of this.blurRT) t.setSize(w, h);
      this.thickRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    }
    const e = camera.projectionMatrix.elements, scale = world.getMaxScaleOnAxis();
    this.u.uSize.value.set(w, h);
    this.u.uProj.value.set(e[0], e[5], e[8], e[9]);
    for (const s of [this.depthSprite, this.thickSprite]) s.matrixWorld.copy(world);
    // (thickness: the chords added overcount where spheres overlap; scaled by a particle's share of volume, spacing³
    // over a sphere's, and back to the dish's units)
    this.u.uThick.value = this.volume / scale;
    this.u.uRadV.value = this.radius * scale;
    // (the passes cut to the liquid's box on the screen, a halo and two pixels wider; a clear still empties the whole
    // target, so nothing stale is left outside it. A box that reaches behind the camera: the whole view.)
    const clip = this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world);
    const cut = screenBox(this.bounds.min.toArray(), this.bounds.max.toArray(), HALO * this.radius, clip.elements, w, h);
    for (const t of [this.depthRT, ...this.blurRT]) { t.scissor.set(cut[0], cut[1], cut[2] - cut[0], cut[3] - cut[1]); t.scissorTest = true; }
    this.thickRT.scissor.set(cut[0] >> 1, cut[1] >> 1, ((cut[2] + 1) >> 1) - (cut[0] >> 1), ((cut[3] + 1) >> 1) - (cut[1] >> 1)); this.thickRT.scissorTest = true;
    const was = { target: renderer.getRenderTarget(), mrt: renderer.getMRT(), clear: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
    renderer.setMRT(null);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    this.thickSprite.visible = false; this.depthSprite.visible = true;
    renderer.setRenderTarget(this.depthRT); renderer.render(this.scene, camera);
    this.thickSprite.visible = true; this.depthSprite.visible = false;
    renderer.setRenderTarget(this.thickRT); renderer.render(this.scene, camera);
    for (const [k, q] of this.blur.entries()) { renderer.setRenderTarget(this.blurRT[k % 2]); q.render(renderer); }
    renderer.setRenderTarget(was.target);
    renderer.setMRT(was.mrt);
    renderer.setClearColor(was.clear, was.alpha);
    renderer.autoClear = was.auto;
  }

  /** The spheres' radius (the dish's units), and a particle's share of a sphere's volume (for the thickness). */
  private readonly radius: number;
  private readonly volume: number;

  dispose() {
    for (const t of [this.depthRT, this.thickRT, ...this.blurRT]) t.dispose();
    for (const m of this.mats) m.dispose();
    this.mesh.geometry.dispose();
    for (const q of this.blur) q.geometry?.dispose();
  }
}
