// More liquids in the pool (`structure.type` "fluid", with `behaviour.type` "viscous"): water, milk, oil on water,
// chocolate, ink in water and lava. Their fields, checks and shader numbers; the shading is fluid-node.ts (tsl/fluid.ts),
// registered by the liquid entry, so the base carries none of it. The pool and its clock are liquid.ts's, as for
// honey: the clock stands still under reduced motion and when the stage is not drawing.
import * as THREE from 'three';
import type { Surface } from '../preset';
import { POOL_DEPTH } from './liquid';

export const FLUID_KINDS = ['water', 'milk', 'oil', 'chocolate', 'ink', 'lava'] as const;

/** A liquid in the pool. `surface.color` is the body colour, `surface.attenuationColor` and `attenuationDistance` the
 * colour light takes on through it (water, ink, oil). Values 0 to 1 unless noted. */
export interface FluidStructure {
  type: 'fluid';
  kind: (typeof FLUID_KINDS)[number];
  /** Features per unit, 0.2 to 20: the ripples' size (water, ink, oil), the swirls (oil), the plates (lava), the folds
   * (chocolate). Default 4. */
  scale?: number;
  /** Small waves running over the surface on their own, besides those the pointer stirs. Default 0.5 (lava, chocolate 0). */
  ripples?: number;
  /** Water, ink: the floor of the basin seen through it. Default a pale stone. Oil: the water under the film. */
  floorColor?: string;
  /** Ink: its colour. Default a deep blue-black. */
  inkColor?: string;
  /** Ink: how much has spread, the plumes' width. Default 0.5. */
  plume?: number;
  /** Oil: how thick the film is, 0 thin (dark, then straw and blue) to 1 thick (pale, washed-out colours). Default 0.5. */
  film?: number;
  /** Oil: how much of the water it covers. Default 0.7. */
  slick?: number;
  /** Lava: the open melt's temperature in kelvin, 900 to 2500. Default 1350. */
  temperature?: number;
  /** Lava: how much is crusted over; chocolate: how deep its folds. Default 0.7 (lava), 0.4 (chocolate). */
  crust?: number;
}

/** What the shader is given: the kind's define, three vec4s and three colours (see tsl/fluid.ts). */
export function fluidParams(s: FluidStructure, surface: Surface) {
  const kind = FLUID_KINDS.includes(s.kind) ? s.kind : 'water';
  const abs = new THREE.Color(surface.attenuationColor ?? surface.color);
  const still = kind === 'lava' || kind === 'chocolate';
  const two: Record<string, [number, number]> = {
    water: [0, 0], milk: [0, 0], ink: [s.plume ?? 0.5, 0], oil: [s.slick ?? 0.7, 120 + 900 * (s.film ?? 0.5)],
    chocolate: [s.crust ?? 0.4, 0], lava: [s.crust ?? 0.7, s.temperature ?? 1350],
  };
  return {
    define: `FL_${kind === 'chocolate' ? 'CHOC' : kind.toUpperCase()}`,
    a: [s.scale ?? 4, s.ripples ?? (still ? 0 : 0.5), ...two[kind]] as [number, number, number, number],
    b: [abs.r, abs.g, abs.b, surface.attenuationDistance ?? 0.5] as [number, number, number, number],
    c: [surface.ior ?? 1.33, POOL_DEPTH, surface.emissiveIntensity ?? 1, surface.roughness] as [number, number, number, number],
    colors: [surface.color, s.floorColor ?? (kind === 'oil' ? '#0b0d0e' : '#c9c2b2'), s.inkColor ?? '#141a3a'],
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
/** What is wrong with a fluid structure, one line each; empty when it is sound. */
export function validateFluid(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (!FLUID_KINDS.includes(s.kind as never)) e.push(`structure.kind must be one of ${FLUID_KINDS.join(', ')}`);
  for (const k of ['ripples', 'plume', 'film', 'slick', 'crust']) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', 0.2, 20)) e.push('structure.scale must be 0.2 to 20');
  if (bad('temperature', 900, 2500)) e.push('structure.temperature must be 900 to 2500');
  for (const k of ['floorColor', 'inkColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  return e;
}
