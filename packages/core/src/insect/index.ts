// @natural-textures/core/insect: what insects and spiders build and wear (a hornet's paper nest, an orb web, a
// dragonfly's wing, a silk cocoon, a moth's wing). Importing it registers the insect structure, and its validator, with
// createMaterial: drawn with WebGPU by tsl/insect.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { insectFns } from '../tsl/insect';
import { insectParams, validateInsect, INSECT_KINDS, type InsectStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('insect', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as InsectStructure, kind = INSECT_KINDS.includes(s.kind) ? s.kind : 'nest';
    livingNode(m, preset, insectParams(s, surface.color, surface.roughness), 'insect', (u) => {
      const f = insectFns(kind, u);
      // (the kind's look as the harness takes it: a Solid, and the membrane's opacity)
      const look = (x: N) => {
        const r = x.toVar('ikLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), alpha: r.get('alpha') };
      };
      return {
        height: f.lvHeight, cut: f.lvCut,
        colour: (p: N, px: N, cr: N, n: N, v: N) => look(f.lvColour(p, px, cr, n, v)),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, cr, n, v)) },
      };
    });
  },
  validate: validateInsect,
});

export { insectParams, validateInsect, INSECT_KINDS, type InsectStructure, type InsectKind } from './params';
