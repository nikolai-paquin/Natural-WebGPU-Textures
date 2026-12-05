// @natural-textures/core/shell: hard parts (tortoiseshell, a dense bone-like material, antler, snail shell, crab
// carapace, porcupine quills). Importing it registers the shell structure, and its validator, with createMaterial:
// drawn with WebGPU by tsl/shell.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { shellFns } from '../tsl/shell';
import { shellParams, validateShell, SHELL_KINDS, type ShellStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('shell', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as ShellStructure, kind = SHELL_KINDS.includes(s.kind) ? s.kind : 'tortoise';
    livingNode(m, preset, shellParams(s, surface.color, surface.roughness), 'shell', (u) => {
      const f = shellFns(kind, u);
      // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts. The
      // harness hands the colour the shapes but not the pixel's footprint, which tortoise's mottle and the snail's
      // bands read: it is the one handed to `at`, kept here as it passes)
      let px: N = null;
      return {
        height: f.lvHeight, colour: f.lvColour,
        shapes: {
          at: (q: N, qpx: N) => { px = qpx; return f.lvAt(q, qpx); },
          height: (c: N) => c.get('h'),
          colour: (c: N, p: N, cr: N, n: N, v: N) => f.lvColourOf(c, p, px, cr, n, v),
        },
      };
    });
  },
  validate: validateShell,
});

export { shellParams, validateShell, SHELL_KINDS, type ShellStructure, type ShellKind } from './params';
