// @natural-textures/core/orchard: fruit skins (strawberry, watermelon rind, pineapple, kiwi and peach fuzz, banana
// peel, pomegranate, grape bloom, lemon and avocado rind, coconut husk). Importing it registers the orchard structure,
// and its validator, with createMaterial: drawn with WebGPU by tsl/orchard.ts through the living harness
// (living/node.ts), the banana in the mesh's UVs and the banana and husk with a fibre direction (aniso), as their
// params say.
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { orchardFns } from '../tsl/orchard';
import { orchardParams, validateOrchard, ORCHARD_KINDS, type OrchardStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('orchard', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as OrchardStructure, kind = ORCHARD_KINDS.includes(s.kind) ? s.kind : 'achene';
    livingNode(m, preset, orchardParams(s, surface.color, surface.roughness), 'orchard', (u) => {
      const f = orchardFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. No kind's
      // colour reads the pixel's footprint except through the shapes, so none is kept for it)
      return {
        height: f.lvHeight, colour: f.lvColour,
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N, v: N) => f.lvColourOf(c, p, cr, n, v) },
      };
    });
  },
  validate: validateOrchard,
});

export { orchardParams, validateOrchard, ORCHARD_KINDS, type OrchardStructure, type OrchardKind } from './params';
