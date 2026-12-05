// @natural-textures/core/bakery: baked and ripened things (a loaf's crust, a croissant, sourdough's crumb, a biscuit, a
// waffle; a clothbound cheese rind, blue cheese, parmesan). Importing it registers the bakery structure, and its
// validator, with createMaterial: drawn with WebGPU by tsl/bakery.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { bakeryFns, bakeryLook } from '../tsl/bakery';
import { groundFns } from '../tsl/ground';
import { bakeryParams, validateBakery, BAKERY_KINDS, type BakeryStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('bakery', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as BakeryStructure, kind = BAKERY_KINDS.includes(s.kind) ? s.kind : 'crust';
    // (the biscuit's sugar and parmesan's crystals glint, through GROUND's flash; the other kinds set no facet, as in V1)
    const glints = kind === 'biscuit' || kind === 'parmesan';
    livingNode(m, preset, bakeryParams(s, surface.color, surface.roughness), 'bakery', (u) => {
      const f = bakeryFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the fine detail and the dusting read:
      // it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (p: N, qpx: N, cr: N, n: N, v: N) => bakeryLook(f.lvColour(p, qpx, cr, n, v), glints),
        flash: glints ? groundFns(u).lvFlash : undefined,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, q: N, cr: N, n: N) => bakeryLook(f.lvColourOf(c, q, px, cr, n), glints),
        },
      };
    });
  },
  validate: validateBakery,
});

export { bakeryParams, validateBakery, BAKERY_KINDS, type BakeryStructure, type BakeryKind } from './params';
