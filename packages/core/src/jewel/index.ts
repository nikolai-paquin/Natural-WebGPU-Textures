// @natural-textures/core/jewel: gemstones as found or tumbled rather than cut (rough ruby, sapphire and emerald
// crystals, rough diamonds in kimberlite, garnets in mica schist, tumbled moonstone, jasper and rose quartz). Importing
// it registers the jewel structure, and its validator, with createMaterial: drawn with WebGPU by tsl/jewel.ts through
// the living harness (living/node.ts), its glints through LITHIC's flash (tsl/lithic.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { jewelFns } from '../tsl/jewel';
import { jewelParams, validateJewel, JEWEL_KINDS, type JewelStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

// (a stone one sees into asks the stage for the gallery of light panels that glass shows through it)
registerStructure('jewel', {
  node: (m, preset, { surface, carryLight }) => {
    const s = preset.structure as JewelStructure, kind = JEWEL_KINDS.includes(s.kind) ? s.kind : 'corundum';
    const p = jewelParams(s, surface.color, surface.roughness);
    if (p.clear) carryLight(0.35, surface.color);
    livingNode(m, preset, p, 'jewel', (u) => {
      // (the jasper's disorder: jewelParams adds V1's LV_DISORDER only where its field is over 0)
      const f = jewelFns(kind, u, p.define.includes('LV_DISORDER'));
      // (the kind's look as the harness takes it: a Solid, and V1's lvGlowK, lvGn, lvGlint and lvClear)
      const look = (x: N) => {
        const r = x.toVar('jwLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), glow: r.get('glow'), gn: r.get('gn'), glint: r.get('glint'), clear: r.get('clear') };
      };
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the glints, the silk and the
      // cleavage read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight, flash: f.lithic.lvFlash,
        colour: (q: N, qpx: N, cr: N, n: N, v: N) => look(f.lvColour(q, qpx, cr, n, v)),
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, q: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, q, px, cr, n, v)),
        },
      };
    });
  },
  validate: validateJewel,
});

export { jewelParams, validateJewel, JEWEL_KINDS, type JewelStructure, type JewelKind } from './params';
