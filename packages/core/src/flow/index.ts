// @natural-textures/core/flow: water and what flows slowly (the open sea, a river's rapids, tar, a tree's sap on its
// bark). Importing it registers the flow structure, and its validator, with createMaterial: drawn with WebGPU by
// tsl/flow.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { flowFns } from '../tsl/flow';
import { flowParams, validateFlow, FLOW_KINDS, type FlowStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('flow', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as FlowStructure, kind = FLOW_KINDS.includes(s.kind) ? s.kind : 'sea';
    livingNode(m, preset, flowParams(s, surface.color, surface.roughness), 'flow', (u, ctx) => {
      const f = flowFns(kind, u, ctx);
      // (the kind's look as the harness takes it: a Solid, the clear coat's share and added roughness (read only for
      // the tar and the sap, whose params set coat) and the light carried through (read only for the sap, glow))
      const look = (x: N) => {
        const r = x.toVar('fwLook');
        return { solid: Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0), coat: r.get('coat'), glow: r.get('glow') };
      };
      return {
        height: f.lvHeight,
        colour: (p: N, px: N, cr: N, n: N, v: N) => look(f.lvColour(p, px, cr, n, v)),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N, v: N) => look(f.lvColourOf(c, p, cr, n, v)) },
      };
    });
  },
  validate: validateFlow,
});

export { flowParams, validateFlow, FLOW_KINDS, type FlowStructure, type FlowKind } from './params';
