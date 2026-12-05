// @natural-textures/core/frozen: snow, ice and frost on the ground (fresh powder, packed snow, glacier ice, hoarfrost,
// permafrost). Importing it registers the frozen structure, and its validator, with createMaterial: drawn with WebGPU
// by tsl/frozen.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { frozenFns } from '../tsl/frozen';
import { frozenParams, validateFrozen, FROZEN_KINDS, type FrozenStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('frozen', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as FrozenStructure, kind = FROZEN_KINDS.includes(s.kind) ? s.kind : 'powder';
    livingNode(m, preset, frozenParams(s, surface.color, surface.roughness), 'frozen', (u, ctx) => {
      const f = frozenFns(kind, u, ctx);
      // (the kind's look as the harness takes it: a Solid, the grains' glint (V1's lvGn and lvGlint, read only when the
      // params ask for a glint) and what is seen through the ice (V1's lvClear, read only for glacier ice and icicles))
      const look = (x: N) => {
        const r = x.toVar('fzLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), gn: r.get('gn'), glint: vec3(r.get('k')), clear: r.get('clear') };
      };
      // (the harness hands the colour the shapes but not the pixel's footprint, which the bubbles, rime and glints
      // read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight, flash: f.lvFlash,
        colour: (p: N, qpx: N, cr: N, n: N, v: N) => look(f.lvColour(p, qpx, cr, n, v)),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, px, cr, n, v)),
        },
      };
    });
  },
  validate: validateFrozen,
});

export { frozenParams, validateFrozen, FROZEN_KINDS, type FrozenStructure, type FrozenKind } from './params';
