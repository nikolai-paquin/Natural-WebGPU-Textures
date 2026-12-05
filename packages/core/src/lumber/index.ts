// @natural-textures/core/lumber: sawn and weathered wood (a board of any species with its figure, end grain, driftwood,
// barn boards, spalted wood, herringbone parquet, split shingles, oriented strand board). Importing it registers the
// lumber structure, and its validator, with createMaterial: drawn with WebGPU by tsl/lumber.ts through the living
// harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { lumberFns } from '../tsl/lumber';
import { lumberParams, validateLumber, LUMBER_KINDS, type LumberStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('lumber', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as LumberStructure, kind = LUMBER_KINDS.includes(s.kind) ? s.kind : 'plank';
    const p = lumberParams(s, surface.color, surface.roughness);
    // (the plank's optional parts: lumberParams adds V1's defines for them, each only where its field is over 0)
    const flags = { disorder: p.define.includes('LV_DISORDER'), knots: p.define.includes('LB_KNOTS'), swirl: p.define.includes('LB_SWIRL') };
    livingNode(m, preset, p, 'lumber', (u, ctx) => {
      // (barn boards' raised grain reads the depth layer's uWearE: ctx.depth is set once the layer is made, and read
      // only when the height's body is built)
      const f = lumberFns(kind, flags, u, () => ctx.depth!.uniforms.uWearE);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the plank's fibre streaks read: it is
      // the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight, colour: f.lvColour,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, q: N, cr: N) => f.lvColourOf(c, q, px, cr),
        },
      };
    });
  },
  validate: validateLumber,
});

export { lumberParams, validateLumber, LUMBER_KINDS, type LumberStructure, type LumberKind } from './params';
