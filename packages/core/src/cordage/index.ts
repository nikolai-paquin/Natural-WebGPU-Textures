// @natural-textures/core/cordage: rope, twine, basketry and netting (three-strand rope, two-ply twine, willow randing,
// a plaited rush mat, a knotted fishing net). Importing it registers the cordage structure, and its validator, with
// createMaterial: drawn with WebGPU by tsl/cordage.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { cordageFns } from '../tsl/cordage';
import { cordageParams, validateCordage, CORDAGE_KINDS, type CordageStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('cordage', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as CordageStructure, kind = CORDAGE_KINDS.includes(s.kind) ? s.kind : 'rope';
    livingNode(m, preset, cordageParams(s, surface.color, surface.roughness), 'cordage', (u) => {
      const f = cordageFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
      return {
        height: f.lvHeight, cut: f.lvCut, colour: f.lvColour,
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N) => f.lvColourOf(c, p, cr) },
      };
    });
  },
  validate: validateCordage,
});

export { cordageParams, validateCordage, CORDAGE_KINDS, type CordageStructure, type CordageKind } from './params';
