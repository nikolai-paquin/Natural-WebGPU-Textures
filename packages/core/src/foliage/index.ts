// @natural-textures/core/foliage: leaves, a petal, a seed head, a cactus and needles (fern, palm leaf, maple leaf,
// lotus leaf and lily pad, succulent, eucalyptus, tulip petal, sunflower head, barrel cactus, pine needles). Importing
// it registers the foliage structure, and its validator, with createMaterial: drawn with WebGPU by tsl/foliage.ts
// through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { select, vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { foliageFns } from '../tsl/foliage';
import { foliageParams, validateFoliage, FOLIAGE_KINDS, type FoliageStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('foliage', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as FoliageStructure, kind = FOLIAGE_KINDS.includes(s.kind) ? s.kind : 'frond';
    livingNode(m, preset, foliageParams(s, surface.color, surface.roughness), 'foliage', (u) => {
      const f = foliageFns(kind, u);
      // (the petal's satin runs along its veins, a direction in the UVs; the flower's middle is an attached part whose
      // UVs are all one point (shapes/index.ts), so the UVs' frame there is zero and a direction in them comes out as
      // no direction at all, which the harness's normalize turns to NaN, drawing the middle black. There the satin is
      // left off and its direction given as the normal's, the one axis of the frame that is not zero)
      const look = kind !== 'petal' ? (s: N) => s : (s: N, p: N) => {
        const r = s.toVar('lfLook');
        const mid = p.y.lessThan(0.0);
        return Solid(r.get('color'), r.get('rough'), r.get('metal'), r.get('height'), r.get('grad'), select(mid, vec3(0.0, 0.0, 1.0), r.get('dir')), select(mid, 0.0, r.get('aniso')));
      };
      return {
        height: f.lvHeight, cut: f.lvCut,
        colour: (p: N, px: N, cr: N, n: N, v: N) => look(f.lvColour(p, px, cr, n, v), p),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. No
        // kind's colour reads the pixel's footprint, so the shapes are all it needs)
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, cr, n, v), p) },
      };
    });
  },
  validate: validateFoliage,
});

export { foliageParams, validateFoliage, FOLIAGE_KINDS, type FoliageStructure, type FoliageKind } from './params';
