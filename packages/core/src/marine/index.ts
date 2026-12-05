// @natural-textures/core/marine: the sea's creatures and what they leave (acorn barnacles, an oyster's shell, a
// nautilus, a sand dollar, a moon jellyfish, sea foam). Importing it registers the marine structure, and its validator,
// with createMaterial: drawn with WebGPU by tsl/marine.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { marineFns } from '../tsl/marine';
import { marineParams, validateMarine, MARINE_KINDS, type MarineStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('marine', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as MarineStructure, kind = MARINE_KINDS.includes(s.kind) ? s.kind : 'barnacles';
    const p = marineParams(s, surface.color, surface.roughness);
    livingNode(m, preset, p, 'marine', (u, ctx) => {
      // (V1's LV_DISORDER: the foam's disorder built in only where it is set; ctx: lvContact reads the depth layer's map)
      const f = marineFns(kind, u, p.define.includes('LV_DISORDER'), ctx);
      // (the kind's look as the harness takes it: a Solid, and the jellyfish's opacity and glow)
      const look = (x: N) => {
        const r = x.toVar('mrLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), alpha: r.get('alpha'), glow: r.get('glow') };
      };
      return {
        height: f.lvHeight,
        colour: (pp: N, px: N, cr: N, n: N, v: N) => look(f.lvColour(pp, px, cr, n, v)),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, pp: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, pp, cr, n, v)) },
      };
    });
  },
  validate: validateMarine,
});

export { marineParams, validateMarine, MARINE_KINDS, type MarineStructure, type MarineKind } from './params';
