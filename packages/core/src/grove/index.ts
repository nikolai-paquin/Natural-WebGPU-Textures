// @natural-textures/core/grove: bark and the woody parts of plants (birch bark, pine bark, a palm trunk, roots over
// soil, a pine cone, a lotus pod, thatch). Importing it registers the grove structure, and its validator, with
// createMaterial: drawn with WebGPU by tsl/grove.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { groveFns } from '../tsl/grove';
import { groveParams, validateGrove, GROVE_KINDS, type GroveStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('grove', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as GroveStructure, kind = GROVE_KINDS.includes(s.kind) ? s.kind : 'birch';
    const params = groveParams(s, surface.color, surface.roughness);
    // (the palm's disorder is built in only where its params ask for it, as V1's LV_DISORDER)
    const disorder = params.define.includes('LV_DISORDER');
    livingNode(m, preset, params, 'grove', (u) => {
      const f = groveFns(kind, u, disorder);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
      return {
        height: f.lvHeight, colour: f.lvColour,
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N, v: N) => f.lvColourOf(c, p, cr, n, v) },
      };
    });
  },
  validate: validateGrove,
});

export { groveParams, validateGrove, GROVE_KINDS, type GroveStructure, type GroveKind } from './params';
