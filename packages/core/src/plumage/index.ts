// @natural-textures/core/plumage: feathers seen close (a bed of down, flight and tail feathers laid side by side).
// Importing it registers the plumage structure, and its validator, with createMaterial: drawn with WebGPU by
// tsl/plumage.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { plumageFns } from '../tsl/plumage';
import { plumageParams, validatePlumage, PLUMAGE_KINDS, type PlumageStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('plumage', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as PlumageStructure, kind = PLUMAGE_KINDS.includes(s.kind) ? s.kind : 'down';
    const p = plumageParams(s, surface.color, surface.roughness);
    // (a barred vane, a pheasant's: plumageParams adds V1's PL_BARRED define, the bars field over 0)
    const barred = p.define.includes('PL_BARRED');
    livingNode(m, preset, p, 'plumage', (u) => {
      const f = plumageFns(kind, barred, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
      return {
        height: f.lvHeight, colour: f.lvColour,
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N, v: N) => f.lvColourOf(c, p, cr, n, v) },
      };
    });
  },
  validate: validatePlumage,
});

export { plumageParams, validatePlumage, PLUMAGE_KINDS, type PlumageStructure, type PlumageKind } from './params';
