// @natural-textures/core/terrain: bare ground (dunes, rippled wet sand, cracked earth and salt flats, clay clods,
// packed dirt, weathered rock, a river bed, ropy lava, ash, charcoal, shingle), with water standing in its hollows or
// rain on it. Importing it registers the terrain structure, and its validator, with createMaterial: drawn with WebGPU
// by tsl/terrain.ts through the living harness (living/node.ts).
import { registerStructure } from '../registry';
import { livingNode } from '../living/node';
import { vec3 } from 'three/tsl';
import { Solid } from '../tsl/living';
import { terrainFns } from '../tsl/terrain';
import { terrainParams, validateTerrain, TERRAIN_KINDS, type TerrainStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

registerStructure('terrain', {
  node: (m, preset, { surface }) => {
    const s = preset.structure as TerrainStructure, kind = TERRAIN_KINDS.includes(s.kind) ? s.kind : 'dunes';
    livingNode(m, preset, terrainParams(s, surface.color, surface.roughness), 'terrain', (u, ctx) => {
      const f = terrainFns(kind, u, ctx);
      // (the kind's look as the harness takes it: a Solid (charcoal's metal and fibre direction in it), and the grain's
      // glint, V1's lvGn and lvGlint, which the harness reads only when the params ask for a glint)
      const look = (x: N) => {
        const r = x.toVar('grLook');
        return { solid: Solid(r.get('color'), r.get('rough'), r.get('metal'), 0.0, vec3(0.0), r.get('dir'), r.get('aniso')), gn: r.get('gn'), glint: vec3(r.get('k')) };
      };
      return {
        height: f.lvHeight, flash: f.lvFlash,
        colour: (p: N, px: N, cr: N, n: N, v: N) => look(f.lvColour(p, px, cr, n, v)),
        // (shapes: the colour reuses the shapes the height was read from at the marched point; living/node.ts)
        shapes: { at: f.lvAt, height: (c: N) => c.get('h'), colour: (c: N, p: N, cr: N, n: N) => look(f.lvColourOf(c, p, cr, n)) },
      };
    });
  },
  validate: validateTerrain,
});

export { terrainParams, validateTerrain, TERRAIN_KINDS, type TerrainStructure, type TerrainKind } from './params';
