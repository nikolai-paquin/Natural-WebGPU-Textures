// @natural-textures/core/pantry: the dry store (sugar crystals, sea-salt flakes, powders, coffee beans, rice and
// sesame, peppercorns, tea leaves, penne, cinnamon quills, vanilla pods). Importing it registers the pantry structure,
// and its validator, with createMaterial: drawn with WebGPU by tsl/pantry.ts through the living harness
// (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { groundFns } from '../tsl/ground';
import { pantryFns } from '../tsl/pantry';
import { pantryParams, validatePantry, PANTRY_KINDS, type PantryStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('pantry', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as PantryStructure, kind = PANTRY_KINDS.includes(s.kind) ? s.kind : 'crystals';
    // (sugar, salt and the vanilla's frost glint, each grain's facet its own: V1's lvGn and lvGlint)
    const glints = kind === 'crystals' || kind === 'flakes' || kind === 'pods';
    livingNode(m, preset, pantryParams(s, surface.color, surface.roughness), 'pantry', (u) => {
      const f = pantryFns(kind, u);
      // (the kind's look as the harness takes it: a Solid, and for the glinting kinds the facet and its strength)
      const look = (x: N) => {
        const r = x.toVar('pnLook');
        const solid = Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
        return glints ? { solid, gn: r.get('gn'), glint: vec3(r.get('glint')) } : { solid };
      };
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the colour's fine detail reads: it is
      // the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (p: N, qpx: N, cr: N, n: N, v: N) => look(f.lvColour(p, qpx, cr, n, v)),
        flash: groundFns(u).lvFlash,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, px, cr, n, v)),
        },
      };
    });
  },
  validate: validatePantry,
});

export { pantryParams, validatePantry, PANTRY_KINDS, type PantryStructure, type PantryKind } from './params';
