// @natural-textures/core/hide: thick and wet skins and sea creatures (an elephant's and a rhino's wrinkled hide, shark
// skin, octopus skin, a starfish, a sea urchin's test, a sponge). Importing it registers the hide structure, and its
// validator, with createMaterial: drawn with WebGPU by tsl/hide.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { hideFns } from '../tsl/hide';
import { hideParams, validateHide, HIDE_KINDS, type HideStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('hide', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as HideStructure, kind = HIDE_KINDS.includes(s.kind) ? s.kind : 'wrinkle';
    livingNode(m, preset, hideParams(s, surface.color, surface.roughness), 'hide', (u) => {
      const f = hideFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the octopus's speckle reads: it is the
      // one handed to `at`, kept here as it passes)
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
  validate: validateHide,
});

export { hideParams, validateHide, HIDE_KINDS, type HideStructure, type HideKind } from './params';
