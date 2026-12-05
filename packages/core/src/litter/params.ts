// Plant litter on the ground (`structure.type` "litter"): what its fields mean, how they are checked, and the numbers
// tsl/litter.ts reads. Pure: no three.js. Kept in the litter entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';
import { groundParams, GROUND_UNIT, type GroundFields } from '../terrain/ground';

/** What lies on the ground: see tsl/litter.ts for each one's make and its sources. */
export const LITTER_KINDS = ['grass', 'straw', 'hay', 'leaves', 'peat', 'tundra'] as const;
export type LitterKind = (typeof LITTER_KINDS)[number];

/** Plant litter. `surface.color` is its main colour (the blades, stalks, leaves, the peat), `surface.roughness` its
 * own. The fourth colour (colors[2] for most) is the ground between. Values 0 to 1; each kind field is read only by
 * the kinds named. */
export interface LitterStructure extends GroundFields {
  type: 'litter';
  kind: LitterKind;
  /** Grass: blades dried at their tips. Default 0.25. */
  dry?: number;
  /** Grass: how much the blades lean every which way rather than one. Default 0.4. */
  lean?: number;
  /** Straw, hay: how tangled the stalks lie, 0 all one way. Default 0.15 (straw), 0.7 (hay). */
  tangle?: number;
  /** Hay: the share of stalks still green. Default 0.4. */
  green?: number;
  /** Straw, hay: the stalks' nodes. Default 0.6. */
  nodes?: number;
  /** Leaves: pine needles among them. Default 0.4. */
  needles?: number;
  /** Leaves: twigs. Default 0.3. */
  twigs?: number;
  /** Leaves: decay, dark rotted patches. Default 0.4. */
  decay?: number;
  /** Peat: how much fibre shows in the matrix. Default 0.6. */
  fibres?: number;
  /** Tundra: reindeer lichen in pale clumps. Default 0.5. */
  lichen?: number;
  /** Tundra: moss cushions. Default 0.6. */
  moss?: number;
  /** Tundra: dwarf shrubs' leaves and berries. Default 0.5. */
  shrubs?: number;
  /** Tundra: cotton-grass heads. Default 0.3. */
  cotton?: number;
  /** The ground between the strands. Default by kind. */
  groundColor?: string;
}

// (each kind's make: its define, features per unit, other colours, translucency, and its own fields; its ground; damp)
const MAKE: Record<LitterKind, KindMake & { g: string; dm: number }> = {
  grass: { d: 'LT_GRASS', k: 14, c: ['#c8b46a', 0.5, 1], tl: 0.35, f: [['dry', 0.25], ['lean', 0.4]], g: '#3a2c1e', dm: 0 },
  straw: { d: 'LT_STRAW', k: 9, c: [0.8, 0.55, 1], an: true, f: [['tangle', 0.15], ['green', 0], ['nodes', 0.6]], g: '#6a5530', dm: 0 },
  hay: { d: 'LT_HAY', k: 12, c: ['#8a9a4a', '#b89060', 1], an: true, f: [['tangle', 0.7], ['green', 0.4], ['nodes', 0.3]], g: '#5a4a2a', dm: 0 },
  leaves: { d: 'LT_LEAVES', k: 4, c: ['#b8762a', '#8a4a22', 1], tl: 0.1, f: [['needles', 0.4], ['twigs', 0.3], ['decay', 0.4]], g: '#2a1e16', dm: 0.2 },
  peat: { d: 'LT_PEAT', k: 10, c: ['#6a3a1e', '#b89a6a', 1], f: [['fibres', 0.6]], g: '#2a1a10', dm: 0.4 },
  tundra: { d: 'LT_TUNDRA', k: 4, c: ['#c4c6a4', '#8a2a14', 1], tl: 0.2, f: [['lichen', 0.5], ['moss', 0.6], ['shrubs', 0.5], ['cotton', 0.3]], g: '#2a1e14', dm: 0.15 },
};

/** A litter structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function litterParams(s: LitterStructure, color: string, roughness: number): LivingParams {
  const kind = LITTER_KINDS.includes(s.kind) ? s.kind : 'grass';
  const m = MAKE[kind], r = { direction: 0.25, ...(s as unknown as Record<string, unknown>) };
  const p = livingParams(r, color, roughness, m);
  p.colors[3] = s.groundColor ?? m.g;
  return groundParams(r, p, 0, m.dm, 700);
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = [...GROUND_UNIT, ...'dry lean tangle green nodes needles twigs decay fibres lichen moss shrubs cotton'.split(' ')];

/** What is wrong with a litter structure, one line each; empty when it is sound. */
export function validateLitter(s: Record<string, unknown>): string[] {
  const e = validateLiving(s, LITTER_KINDS, UNIT, [0.5, 200]);
  if (s.groundColor !== undefined && !HEX.test(String(s.groundColor))) e.push('structure.groundColor must be a #rrggbb colour');
  return e;
}
