// @natural-textures/core/reptile: reptile skins and armour (a lizard's beaded skin, a chameleon's granules, an
// alligator's back, a turtle's carapace, a pangolin's scales, an armadillo's banded shell, shagreen). Importing it
// registers the reptile structure, and its validator, with createMaterial: drawn with WebGPU by tsl/reptile.ts through
// the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { reptileFns } from '../tsl/reptile';
import { reptileParams, validateReptile, REPTILE_KINDS, type ReptileStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('reptile', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as ReptileStructure, kind = REPTILE_KINDS.includes(s.kind) ? s.kind : 'lizard';
    const p = reptileParams(s, surface.color, surface.roughness);
    livingNode(m, preset, p, 'reptile', (u) => {
      // (V1's LV_DISORDER: the pangolin's and the armadillo's disorder built in only where it is set)
      const f = reptileFns(kind, u, p.define.includes('LV_DISORDER'));
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
      return { height: f.lvHeight, colour: f.lvColour, shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, pp: N, cr: N) => f.lvColourOf(c, pp, cr) } };
    });
  },
  validate: validateReptile,
});

export { reptileParams, validateReptile, REPTILE_KINDS, type ReptileStructure, type ReptileKind } from './params';
