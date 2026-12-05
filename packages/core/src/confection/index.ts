// @natural-textures/core/confection: moulded, poured and cut sweet things and fats (a dark chocolate bar, caramel and
// toffee, butter, marzipan, icing, a jelly, honeycomb). Importing it registers the confection structure, and its
// validator, with createMaterial: drawn with WebGPU by tsl/confection.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { confectionFns, confectionLook } from '../tsl/confection';
import { groundFns } from '../tsl/ground';
import { confectionParams, validateConfection, CONFECTION_KINDS, type ConfectionStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('confection', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as ConfectionStructure, kind = CONFECTION_KINDS.includes(s.kind) ? s.kind : 'chocolate';
    // (the icing's sugar crystals glint, through GROUND's flash; the other kinds set no facet, as in V1)
    const glints = kind === 'icing';
    livingNode(m, preset, confectionParams(s, surface.color, surface.roughness), 'confection', (u) => {
      const f = confectionFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the fine detail, the bubbles and the
      // dusting read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (p: N, qpx: N, cr: N, n: N, v: N) => confectionLook(f.lvColour(p, qpx, cr, n, v), glints),
        flash: glints ? groundFns(u).lvFlash : undefined,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, q: N, cr: N, n: N, v: N) => confectionLook(f.lvColourOf(c, q, px, cr, n, v), glints),
        },
      };
    });
  },
  validate: validateConfection,
});

export { confectionParams, validateConfection, CONFECTION_KINDS, type ConfectionStructure, type ConfectionKind } from './params';
