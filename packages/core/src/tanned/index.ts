// @natural-textures/core/tanned: leathers whose surface is more than grain (ostrich with its quill follicles, tooled
// and carved leather). Importing it registers the tanned structure, and its validator, with createMaterial: drawn with
// WebGPU by tsl/tanned.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { tannedFns } from '../tsl/tanned';
import { tannedParams, validateTanned, TANNED_KINDS, type TannedStructure } from './params';

registerStructure('tanned', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as TannedStructure, kind = TANNED_KINDS.includes(s.kind) ? s.kind : 'ostrich';
    livingNode(m, preset, tannedParams(s, surface.color, surface.roughness), 'tanned', (u) => {
      const f = tannedFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
      return { height: f.lvHeight, colour: f.lvColour, shapes: { at: f.lvAt, height: (c: unknown) => (c as { get(k: string): unknown }).get('h'), colour: (c: unknown, p: unknown, cr: unknown) => f.lvColourOf(c, p, cr) } };
    });
  },
  validate: validateTanned,
});

export { tannedParams, validateTanned, TANNED_KINDS, type TannedStructure, type TannedKind } from './params';
