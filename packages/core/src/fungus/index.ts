// @natural-textures/core/fungus: fungi and soft plant matter (a mushroom's gills, a fly agaric's cap, a bracket fungus,
// a leaf skeleton, kelp). Importing it registers the fungus structure, and its validator, with createMaterial: drawn
// with WebGPU by tsl/fungus.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { fungusFns } from '../tsl/fungus';
import { fungusParams, validateFungus, FUNGUS_KINDS, type FungusStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('fungus', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as FungusStructure, kind = FUNGUS_KINDS.includes(s.kind) ? s.kind : 'gills';
    livingNode(m, preset, fungusParams(s, surface.color, surface.roughness), 'fungus', (u) => {
      const f = fungusFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
      return {
        height: f.lvHeight, cut: f.lvCut, colour: f.lvColour,
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N) => f.lvColourOf(c, p, cr) },
      };
    });
  },
  validate: validateFungus,
});

export { fungusParams, validateFungus, FUNGUS_KINDS, type FungusStructure, type FungusKind } from './params';
