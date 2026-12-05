// @natural-textures/core/dense: the depth layer's displacement made fine, for dense meshes on the high tier (W4-03).
// Off unless a page asks for it; nothing of it is in the default path.
//
//   useDense()                    // before any material is made (or setDepthDense(dense()))
//   specimenGeometry('slab', { dense: true })   // @natural-textures/core/shapes: a mesh fine enough to carry it
//
// What it changes, for displacing materials made after it is set (WebGPU, high tier, depth mode auto or displace):
//  - the mesh is moved by the height evaluated per vertex (the family's own height, as the bake reads it, filtered to
//    twice the mesh's spacing so a vertex never samples detail finer than the mesh can hold), not by the baked map. The
//    map's 3D texels (about 0.016 units on the slab) capped the moved outline at the map's detail, however fine the
//    mesh; per vertex there is no cap but the mesh. The large relief moves the mesh as before wherever the mesh is
//    under the layer's DENSE line (0.045 units);
//  - where the mesh's spacing is at most `fine` (0.012 units by default: the slab and the relief panel, dense or
//    usual; the dense sphere, knot and rough stone are coarser), the fine relief moves it too, and the march and its self-shadow leave the fine relief out (as
//    they already leave out the large relief the mesh carries), so nothing is displaced twice. Detail finer than the
//    mesh is then no longer parallax-shifted, only shaded: the shading normal still comes from the slope of the whole
//    relief at the pixel (depthNormal), so the lit look keeps its grain.
// Not changed: the wear's own relief (chips, dents, tool marks) is never carried by the mesh, so it is marched as
// before; the shadow pass follows positionNode, so the floor shadow takes the moved outline.
//
// Cost: one evaluation of the height per vertex, in the main pass and in the shadow pass, in place of one map tap; per
// pixel nothing more (the march's sums take one max and one multiply more), and where the mesh carries the fine relief
// the march has nothing left to step through (its depth falls under a pixel and it is skipped). Measured on the M4 Max
// (2026-12-01, a 360 by 225 window so that pixels cost nearly nothing, granite on a slab of 224 000 points): this
// evaluation is about a sixth of a millisecond a frame, against a full millisecond for drawing those points at all
// (56 600 points: 0.9 ms a frame; 224 000 moved by the map: 1.8; moved by this: 2.0). So the extra itself is nearly
// free, and what a dense specimen costs is its points: see DENSE_SHAPES in shapes/index.ts for how many it is given.
import { Fn, uniform, float, max } from 'three/tsl';
import { setDepthDense, type DenseHook } from '../depth/node-layer';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** The spacing (object units) at or under which a mesh carries the fine relief too. */
export const DENSE_FINE = 0.012;

/** The extra, for setDepthDense. `fine`: the spacing line above. */
export function dense({ fine = DENSE_FINE }: { fine?: number } = {}): DenseHook {
  return {
    make() {
      // (1 while the mesh being drawn is fine enough to carry the fine relief: set per mesh, before it is drawn)
      const u: N = uniform(0).setName('uDpFine');
      return {
        u,
        keep: (big: N) => max(big, float(1.0).sub(u)),
        // (the texel holds the large and fine relief as 0.25 + 0.5 v, v the height about 0.5: so 2 t - 1 is v - 0.5)
        vertex: (bake: N, vpos: N, uDepth: N, uDepthV: N) => (Fn(() => {
          const t = bake(vpos, uDepthV.y.mul(2.0)).toVar();
          return t.x.mul(2.0).sub(1.0).mul(uDepth.x).mul(uDepthV.x).add(t.y.mul(2.0).sub(1.0).mul(uDepth.y).mul(u));
        }) as N)(),
        set(spacing: number) { u.value = spacing <= fine ? 1 : 0; },
      };
    },
  };
}

/** Turns the extra on (or off) for materials made from now on. */
export function useDense(on = true) { setDepthDense(on ? dense() : null); }
export { setDepthDense, type DenseHook } from '../depth/node-layer';
