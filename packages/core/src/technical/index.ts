// @natural-textures/core/technical: technical textiles and boards (nylon webbing, hook-and-loop tape, artificial turf,
// kevlar cloth, glass fibre in resin, a coated tarpaulin, felt board, a circuit board). Importing it registers the
// technical structure, and its validator, with createMaterial: drawn with WebGPU by tsl/technical.ts through the living
// harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { technicalFns } from '../tsl/technical';
import { technicalParams, validateTechnical, TECHNICAL_KINDS, type TechnicalStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('technical', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as TechnicalStructure, kind = TECHNICAL_KINDS.includes(s.kind) ? s.kind : 'webbing';
    livingNode(m, preset, technicalParams(s, surface.color, surface.roughness), 'technical', (u) => {
      const f = technicalFns(kind, u);
      // (the kind's look as the harness takes it: the Solid, and for glass its clear coat, V1's lvCoat. No technical
      // kind sets V1's lvGn, lvGlint or lvGlowK, so a sparkle or glow given in a preset showed nothing in V1 and shows
      // nothing here: no glint, glow or flash is handed over)
      const look = (solid: N, c: N) => (kind === 'fibreglass' ? { solid, coat: f.tcCoat(c) } : { solid });
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the scuffs and the kinds' filtering
      // read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (p: N, qpx: N, cr: N) => { const c = f.lvAt(p, qpx).toVar(); return look(f.lvColourOf(c, p, qpx, cr), c); },
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N) => look(f.lvColourOf(c, p, px, cr), c),
        },
      };
    });
  },
  validate: validateTechnical,
});

export { technicalParams, validateTechnical, TECHNICAL_KINDS, type TechnicalStructure, type TechnicalKind } from './params';
