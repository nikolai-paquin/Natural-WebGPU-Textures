// @natural-textures/core/litter: plant litter on the ground (a lawn's grass, straw, hay, the forest floor's leaves,
// needles and twigs, peat). Importing it registers the litter structure, and its validator, with createMaterial: drawn
// with WebGPU by tsl/litter.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { litterFns } from '../tsl/litter';
import { litterParams, validateLitter, LITTER_KINDS, type LitterStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('litter', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as LitterStructure, kind = LITTER_KINDS.includes(s.kind) ? s.kind : 'grass';
    livingNode(m, preset, litterParams(s, surface.color, surface.roughness), 'litter', (u) => {
      const f = litterFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the stalks' nodes read: it is the one
      // handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight, colour: f.lvColour,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N) => f.lvColourOf(c, p, px, cr),
        },
      };
    });
  },
  validate: validateLitter,
});

export { litterParams, validateLitter, LITTER_KINDS, type LitterStructure, type LitterKind } from './params';
