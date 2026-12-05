// @natural-textures/core/interior: fitted interior surfaces (polished concrete, an epoxy flake floor, terrazzo tiles,
// linoleum, vinyl planks, a chalkboard, a whiteboard, sandpaper, wallpaper, a cork pinboard). Importing it registers
// the interior structure, and its validator, with createMaterial: drawn with WebGPU by tsl/interior.ts through the
// living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3, normalView } from 'three/tsl';
import { Solid } from '../tsl/living';
import { madeFns } from '../tsl/made';
import { interiorFns } from '../tsl/interior';
import { interiorParams, validateInterior, INTERIOR_KINDS, type InteriorStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('interior', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as InteriorStructure, kind = INTERIOR_KINDS.includes(s.kind) ? s.kind : 'concrete';
    livingNode(m, preset, interiorParams(s, surface.color, surface.roughness), 'interior', (u) => {
      const f = interiorFns(kind, u);
      const { mdFlash } = madeFns(u);
      // (the kind's look as the harness takes it: a Solid, and V1's globals: the clear coat (lvCoat, used where the
      // kind has a coat), the facet's normal and the glint (lvGn, lvGlint, used where the kind sparkles))
      const look = (x: N) => {
        const r = x.toVar('inLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), coat: r.get('coat'), gn: r.get('gn'), glint: vec3(r.get('glint')) };
      };
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which the scuffs and the kinds' filtering
      // read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight,
        colour: (p: N, qpx: N, cr: N, n: N, v: N) => look(f.lvColour(p, qpx, cr, n, v)),
        // (V1's lvFlash passed the geometry's normal; the made glint does not read it, the grating does)
        flash: (L: N, V: N, gn: N, glint: N) => mdFlash(L, V, normalView, gn, glint, 0.0),
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, px, cr, n, v)),
        },
      };
    });
  },
  validate: validateInterior,
});

export { interiorParams, validateInterior, INTERIOR_KINDS, type InteriorStructure, type InteriorKind } from './params';
