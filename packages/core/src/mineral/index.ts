// @natural-textures/core/mineral: minerals as they are found and collected (a druse of pyrite cubes, bismuth's hopper
// crystals, a polished fluorite sphere, a cut geode, an etched iron meteorite, bituminous coal, cave flowstone).
// Importing it registers the mineral structure, and its validator, with createMaterial: drawn with WebGPU by
// tsl/mineral.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { mineralFns } from '../tsl/mineral';
import { mineralParams, validateMineral, MINERAL_KINDS, type MineralStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('mineral', {
  node: (m, preset, { surface, carryLight }) => {
    const s = preset.structure as MineralStructure, kind = MINERAL_KINDS.includes(s.kind) ? s.kind : 'pyrite';
    const p = mineralParams(s, surface.color, surface.roughness);
    // (a stone one sees into asks the stage for the gallery of light panels that glass shows through it)
    if (p.clear) carryLight(0.45, surface.color);
    livingNode(m, preset, p, 'mineral', (u) => {
      const f = mineralFns(kind, u);
      // (the kind's look as the harness takes it: a Solid with its metal, the light carried through (glow: the
      // fluorite, the geode, the flowstone), the glinting facet and its glint (the geode, the flowstone) and the body
      // seen into (clear: the fluorite); the harness reads each only where the params switch it on)
      const look = (x: N) => {
        const r = x.toVar('mnLook');
        return { solid: Solid(r.get('color'), r.get('rough'), r.get('metal'), 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), glow: r.get('glow'), gn: r.get('gn'), glint: r.get('glint'), clear: r.get('clear') };
      };
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the fluorite's cleavage and the
      // flowstone's glint read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (q: N, qpx: N, cr: N, n: N, v: N) => look(f.lvColour(q, qpx, cr, n, v)),
        flash: f.lvFlash,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, q: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, q, px, cr, n, v)),
        },
      };
    });
  },
  validate: validateMineral,
});

export { mineralParams, validateMineral, MINERAL_KINDS, type MineralStructure, type MineralKind } from './params';
