// @natural-textures/core/skin: bare skins (a frog's wet skin, a toad's warts, a bat's wing membrane, a whale's skin
// with barnacles and scars). Importing it registers the skin structure, and its validator, with createMaterial: drawn
// with WebGPU by tsl/skin.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { skinFns } from '../tsl/skin';
import { skinParams, validateSkin, SKIN_KINDS, type SkinStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('skin', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as SkinStructure, kind = SKIN_KINDS.includes(s.kind) ? s.kind : 'frog';
    livingNode(m, preset, skinParams(s, surface.color, surface.roughness), 'skin', (u, ctx) => {
      const f = skinFns(kind, u, ctx);
      // (the kind's look as the harness takes it: a Solid, and the clear coat's share and added roughness, which the
      // harness reads only for the frog, whose params set coat)
      const look = (x: N) => {
        const r = x.toVar('skLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), coat: r.get('coat') };
      };
      return {
        height: f.lvHeight,
        colour: (p: N, px: N, cr: N, n: N, v: N) => look(f.lvColour(p, px, cr, n, v)),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N) => look(f.lvColourOf(c, p, cr, n)) },
      };
    });
  },
  validate: validateSkin,
});

export { skinParams, validateSkin, SKIN_KINDS, type SkinStructure, type SkinKind } from './params';
