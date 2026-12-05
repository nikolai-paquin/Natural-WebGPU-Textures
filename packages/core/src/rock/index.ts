// @natural-textures/core/rock: rocks as they are found (a knapped flint nodule, banded gneiss, garnet mica schist, a
// conglomerate, a welded tuff, an ammonite in limestone, a polished section of petrified wood). Importing it registers
// the rock structure, and its validator, with createMaterial: drawn with WebGPU by tsl/rock.ts through the living
// harness (living/node.ts), the schist's and the wood's glints through LITHIC's flash (tsl/lithic.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { rockFns } from '../tsl/rock';
import { rockParams, validateRock, ROCK_KINDS, type RockStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('rock', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as RockStructure, kind = ROCK_KINDS.includes(s.kind) ? s.kind : 'flint';
    const p = rockParams(s, surface.color, surface.roughness);
    livingNode(m, preset, p, 'rock', (u, ctx) => {
      // (ctx: the conglomerate's lvContact reads the depth layer's map)
      const f = rockFns(kind, u, ctx);
      // (the kind's look as the harness takes it: a Solid with its metalness and fibre direction, and V1's lvGlowK,
      // lvGn and lvGlint)
      const look = (x: N) => {
        const r = x.toVar('rkLook');
        return { solid: Solid(r.get('color'), r.get('rough'), r.get('metal'), 0.0, vec3(0.0), r.get('dir'), r.get('aniso')), glow: r.get('glow'), gn: r.get('gn'), glint: r.get('glint') };
      };
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the glints and the matrix's grit
      // read: it is the one handed to `at`, kept here as it passes)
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
  validate: validateRock,
});

export { rockParams, validateRock, ROCK_KINDS, type RockStructure, type RockKind } from './params';
