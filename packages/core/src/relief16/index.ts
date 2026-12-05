// @natural-textures/core/relief16: the depth layer's relief maps drawn in 16-bit floating point, and horizons baked
// over them. Off unless a page asks for it; nothing of it is in the default path.
//
//   createStage(el, { relief: relief16() })     // or setDepthRelief(relief16()) before any material is made
//
// What it changes, for materials made after it is set (WebGPU, high tier, where the relief is baked and marched):
//  - every relief map (2D in the UVs, 3D in object space) is RGBA16F in place of RGBA8, so the height is no longer cut
//    into 256 levels (on a smooth slope under grazing light, 8 bits showed as terraces);
//  - over each 2D map, a second pass bakes the horizon in eight directions round every texel (Max, "Horizon Mapping:
//    Shadows for Bump-mapped Surfaces", 1988: tsl/horizon.ts), and the self-shadow reads it (two taps) in place of
//    the six taps marched toward the light, and the ambient occlusion is the sky those horizons hide.
//  - over each 3D map, the horizon in 26 directions round every texel, over the whole sphere (a solid's surface may
//    lie any way through its map: tsl/horizon.ts says why 26 and how they are read), and the self-shadow reads those
//    (seven taps) in place of the six marched toward the light. The occlusion of a 3D map stays the layer's own
//    cavity, which is worked out at the pixel and is finer than the map. `relief16({ volume: false })` leaves 3D maps
//    with the 16-bit map and the marched shadow alone.
//
// Costs: the maps take twice the memory, the horizons four times a 2D map's 8-bit size more (two RGBA16F textures,
// mip-mapped), and their pass reads the map 64 times a texel, once per relief change (as the map itself is drawn).
// A 3D map's horizons are seven RGBA8 3D textures of its size, seven times its 8-bit size more (the largest map, 128
// cubed: 56 MB over 8), and their pass reads the map 416 times a texel, in seven drawings a slice. Measured with this
// pass on the gate's software device (2026-12-01, bark on the slab in parallax mode, a map of 105 x 128 x 36, the
// frame that draws it timed until the device had finished, shaders already compiled): 0.86 s with the horizons
// against 0.23 s for the 16-bit map alone and 0.29 s for the 8-bit one, so the horizons take about 0.6 s; in memory
// 12.9 MB of horizons beside the map's 3.7 MB (1.8 MB in 8 bits). (An earlier figure here, 0.2 s and 9.5 MB, was an
// estimate from a stand-in pass on a smaller map.)
// A lost device: the maps and the horizons remember the renderer they were drawn with and are drawn again for the
// new one, as the relief map is (depth/node-bake.ts); checked on bark as above, all seven made again and the picture
// after the loss the same as before it, pixel for pixel.
import { RenderTarget, RenderTarget3D, HalfFloatType, UnsignedByteType, RGBAFormat, LinearFilter, LinearMipmapLinearFilter, ClampToEdgeWrapping, type Texture } from 'three/webgpu';
import { setDepthRelief } from '../depth';
import { horizonPass, horizonShade, horizonPass3, horizonShade3, hzReach, HZ3_MAPS } from '../tsl/horizon';
import type { ReliefHook } from '../depth/node-layer';
import type { HorizonMaps } from '../depth/node-bake';

export { horizonShade, horizonPass, hzReach, hzStep, hzSin, hzWeights, hzAt, hzShadow, hzOcclusion, hzHorizons, hzShadowFn, hzOcclusionFn, HZ_DIRS, HZ_STEPS, HZ_REACH, HZ_SOFT, type HorizonShade } from '../tsl/horizon';
export { horizonShade3, horizonPass3, hzShadow3, hz3Dir, hz3Weights, hz3At, hz3Shadow, hz3Horizons, HZ3_DIRS, HZ3_MAPS, HZ3_COS } from '../tsl/horizon';
export { setDepthRelief, depthRelief } from '../depth';
export type { ReliefHook } from '../depth/node-layer';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
interface Maps extends HorizonMaps { targets: (RenderTarget | RenderTarget3D)[] }

// (one pass for every map: its relief map and numbers set before each drawing, as the bake does)
let pass: ReturnType<typeof horizonPass> | null = null;

function target(w: number, h: number) {
  const t = new RenderTarget(w, h, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true });
  t.texture.wrapS = t.texture.wrapT = ClampToEdgeWrapping;
  return t;
}

// Draws the two horizon maps for a relief map of d texels over a box of `size` (height-space units), its relief's
// depths `depth` (see horizonPass). Reuses old's targets when they are of this size and renderer, else frees them.
function horizon(renderer: N, map: Texture, d: number[], size: number[], depth: number[], old?: HorizonMaps): HorizonMaps {
  const o = old as Maps | undefined;
  const reuse = o && o.renderer === renderer && o.targets.length === 2 && o.targets[0].width === d[0] && o.targets[0].height === d[1];
  if (o && !reuse) o.dispose();
  const targets = reuse ? o!.targets : [target(d[0], d[1]), target(d[0], d[1])];
  const p = (pass ??= horizonPass());
  const texel = Math.max(size[0] / d[0], size[1] / d[1]);
  p.map.value = map;
  p.size.value.set(size[0], size[1], texel, hzReach(depth[0] + depth[1], texel, Math.max(size[0], size[1])));
  const rt = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(), auto = renderer.autoClear;
  renderer.autoClear = false;
  targets.forEach((t, half) => {
    p.depth.value.set(depth[0], depth[1], depth[2], half);
    renderer.setRenderTarget(t);
    p.quad.render(renderer);
  });
  renderer.setRenderTarget(rt, face, mip);
  renderer.autoClear = auto;
  return { targets, textures: targets.map((t) => t.texture), renderer, bytes: d[0] * d[1] * 16 * 4 / 3, dispose: () => targets.forEach((t) => t.dispose()) } as Maps;
}

let pass3: ReturnType<typeof horizonPass3> | null = null;

// Draws the seven horizon maps for a 3D relief map of d texels over a box of `size` (object units), its relief's
// depths `depth`: each a 3D texture of the map's size, drawn slice by slice. Reuses old's targets when they are of
// this size and renderer, else frees them.
function horizon3(renderer: N, map: Texture, d: number[], size: number[], depth: number[], old?: HorizonMaps): HorizonMaps {
  const o = old as Maps | undefined, t0 = o?.targets[0] as (RenderTarget3D & { depth: number }) | undefined;
  const reuse = o && o.renderer === renderer && o.targets.length === HZ3_MAPS && t0!.width === d[0] && t0!.height === d[1] && t0!.depth === d[2];
  if (o && !reuse) o.dispose();
  const targets = reuse ? o!.targets : Array.from({ length: HZ3_MAPS }, () => {
    const t = new RenderTarget3D(d[0], d[1], d[2], { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false });
    t.texture.wrapS = t.texture.wrapT = (t.texture as N).wrapR = ClampToEdgeWrapping;
    return t;
  });
  const p = (pass3 ??= horizonPass3());
  const texel = Math.max(size[0] / d[0], size[1] / d[1], size[2] / d[2]);
  p.map.value = map;
  p.size.value.set(size[0], size[1], size[2], hzReach(depth[0] + depth[1], texel, Math.max(size[0], size[1], size[2])));
  const rt = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(), auto = renderer.autoClear;
  renderer.autoClear = false;
  targets.forEach((t, which) => {
    p.depth.value.set(depth[0], depth[1], depth[2], which);
    for (let z = 0; z < d[2]; z++) {
      p.slice.value = (z + 0.5) / d[2];
      renderer.setRenderTarget(t, z);
      p.quad.render(renderer);
    }
  });
  renderer.setRenderTarget(rt, face, mip);
  renderer.autoClear = auto;
  return { targets, textures: targets.map((t) => t.texture), renderer, bytes: d[0] * d[1] * d[2] * 4 * HZ3_MAPS, dispose: () => targets.forEach((t) => t.dispose()) } as Maps;
}

/** The extra, for createStage's `relief` or setDepthRelief. horizon: false keeps only the 16-bit maps; volume: false
 * keeps the horizons to 2D maps (3D maps then get the 16-bit map alone, and the marched shadow). */
export function relief16({ horizon: withHorizon = true, volume = true }: { horizon?: boolean; volume?: boolean } = {}): ReliefHook {
  if (!withHorizon) return { key: 'r16', type: HalfFloatType };
  return {
    key: volume ? 'r16h3' : 'r16h', type: HalfFloatType,
    horizon: (renderer, map, d, size, depth, old, space) => (space !== 'object' ? horizon(renderer, map, d, size, depth, old) : volume ? horizon3(renderer, map, d, size, depth, old) : undefined),
    shade: (space) => (space !== 'object' ? horizonShade() : volume ? horizonShade3() : undefined),
  };
}

/** Turns the extra on (or off) for materials made from now on, without a stage. */
export function useRelief16(on = true) { setDepthRelief(on ? relief16() : null); }
