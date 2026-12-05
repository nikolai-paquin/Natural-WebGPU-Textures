// @natural-textures/core/polymer: plastics and films (silicone, latex, open-cell foam, a sponge, expanded polystyrene,
// bubble wrap, holographic foil, mylar, corrugated plastic board, 3D-print layers, a tyre's tread). Importing it
// registers the polymer structure, and its validator, with createMaterial: drawn with WebGPU by tsl/polymer.ts through
// the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3, normalView } from 'three/tsl';
import { Solid } from '../tsl/living';
import { madeFns } from '../tsl/made';
import { polymerFns, plPitch } from '../tsl/polymer';
import { polymerParams, validatePolymer, POLYMER_KINDS, type PolymerStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('polymer', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as PolymerStructure, kind = POLYMER_KINDS.includes(s.kind) ? s.kind : 'silicone';
    livingNode(m, preset, polymerParams(s, surface.color, surface.roughness), 'polymer', (u) => {
      const f = polymerFns(kind, u);
      // (the holographic foil's grating, MADE's flash with the grating on; the glint's strength is the sparkle, V1's
      // lvGlint = uLvC.z. V1's flash read the geometry's normal: here three's shaded normal in view space)
      const { mdFlash } = madeFns(u, kind === 'holographic');
      const pitch = plPitch(u);
      // (the kind's look as the harness takes it: a Solid, and V1's globals: the glow, the grating's direction, the
      // clear body)
      const look = (x: N) => {
        const r = x.toVar('plLook');
        return {
          solid: Solid(r.get('color'), r.get('rough'), r.get('metal'), 0.0, vec3(0.0), r.get('dir'), r.get('aniso')),
          glow: r.get('glow'), gn: r.get('gn'), glint: vec3(u.uLvC.z), clear: r.get('clear'),
        };
      };
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the colour reads: it is the one
      // handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (p: N, qpx: N, cr: N, n: N, v: N) => look(f.lvColour(p, qpx, cr, n, v)),
        flash: (L: N, V: N, gn: N, glint: N) => mdFlash(L, V, normalView, gn, glint, pitch),
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, px, cr, n, v)),
        },
      };
    });
  },
  validate: validatePolymer,
});

export { polymerParams, validatePolymer, POLYMER_KINDS, type PolymerStructure, type PolymerKind } from './params';
