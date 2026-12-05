// Snow, ice and frost on the ground (`structure.type` "frozen"): what its fields mean, how they are checked, and the
// numbers tsl/frozen.ts reads. Pure: no three.js. Kept in the frozen entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';
import { groundParams, GROUND_UNIT, type GroundFields } from '../terrain/ground';

/** What is frozen: see tsl/frozen.ts for each one's make and its sources. */
export const FROZEN_KINDS = ['powder', 'packed', 'glacier', 'hoarfrost', 'permafrost', 'lake', 'icicles', 'hail'] as const;
export type FrozenKind = (typeof FROZEN_KINDS)[number];

/** Snow, ice or frost; lake ice, icicles (on the slab, hanging from its top) or hailstones on the ground.
 * `surface.color` is its main colour (the snow, the ice, the frost, the frozen silt),
 * `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface FrozenStructure extends GroundFields {
  type: 'frozen';
  kind: FrozenKind;
  /** Powder: how deep the drifts swell. Default 0.5. */
  drift?: number;
  /** Powder: whole crystals lying on the surface. Default 0.5. */
  flakes?: number;
  /** Packed: a tyre's tread pressed in. Default 0.7. */
  tracks?: number;
  /** Packed: patches polished to glaze. Default 0.4. */
  glaze?: number;
  /** Glacier, lake: air bubbles trapped in the ice. Default 0.6. */
  bubbles?: number;
  /** Glacier: fracture planes inside the ice. Default 0.4. */
  fractures?: number;
  /** Glacier: ablation cups melted into its face, and cryoconite holes. Default 0.6. */
  cups?: number;
  /** Hoarfrost: how long the crystals grow. Default 0.6. */
  needles?: number;
  /** Hoarfrost: how much of the ground they cover. Default 0.7. */
  cover?: number;
  /** Permafrost: lenses and veins of ice. Default 0.6. */
  lenses?: number;
  /** Permafrost: small stones in the silt. Default 0.3. */
  stones?: number;
  /** Permafrost: rime on the silt. Default 0.3. */
  rime?: number;
  /** Lake: the net of cracks. Default 0.5. */
  cracks?: number;
  /** Lake: snow dust in drifts and in the cracks. Default 0.3. */
  snow?: number;
  /** Lake: skate scratches. Default 0.3. */
  scratches?: number;
  /** Icicles: how long they hang. Default 0.7. */
  length?: number;
  /** Icicles: the ripples round them. Default 0.5. */
  ripples?: number;
  /** Icicles: drops at their tips. Default 0.5. */
  drips?: number;
  /** Icicles: the milky core down their middles. Default 0.5. */
  cloud?: number;
  /** Hail: how many stones cover the ground. Default 0.7. */
  hailstones?: number;
  /** Hail: how far their sizes spread. Default 0.5. */
  size?: number;
  /** Hail: the rings of milky ice in each. Default 0.5. */
  layers?: number;
  /** Hail: melting, glossy and wet. Default 0.4. */
  melt?: number;
}

// (each kind's make: its define, features per unit, other colours, translucency, and its own fields; its sparkle)
const MAKE: Record<FrozenKind, KindMake & { sp: number }> = {
  powder: { d: 'FZ_POWDER', k: 3, c: ['#8fb2d6', 1, 1], tl: 0.55, f: [['drift', 0.5], ['flakes', 0.5]], sp: 0.8 },
  packed: { d: 'FZ_PACKED', k: 3, c: ['#a8b8c4', '#8a8680', 1], tl: 0.4, f: [['tracks', 0.7], ['glaze', 0.4]], sp: 0.4 },
  glacier: { d: 'FZ_GLACIER', k: 2, c: ['#e8f0f4', '#2a2620', 1], tl: 0.6, cc: 0.6, f: [['bubbles', 0.6], ['fractures', 0.4], ['cups', 0.6]], sp: 0.4 },
  hoarfrost: { d: 'FZ_HOARFROST', k: 9, c: ['#2a2622', '#a8c0d8', 1], tl: 0.3, f: [['needles', 0.6], ['cover', 0.7]], sp: 0.9 },
  permafrost: { d: 'FZ_PERMAFROST', k: 2.5, c: ['#b8c8d0', '#7a7266', 1], f: [['lenses', 0.6], ['stones', 0.3], ['rime', 0.3]], sp: 0.4 },
  lake: { d: 'FZ_LAKE', k: 1.5, c: ['#e4ecf2', '#c8dce8', '#04080c'], tl: 0.3, f: [['bubbles', 0.6], ['cracks', 0.5], ['snow', 0.3], ['scratches', 0.3]], sp: 0.35 },
  icicles: { d: 'FZ_ICICLES', k: 5, c: ['#2a2622', '#eef4f8', 1], tl: 0.6, f: [['length', 0.7], ['ripples', 0.5], ['drips', 0.5], ['cloud', 0.5]], sp: 0.4 },
  hail: { d: 'FZ_HAIL', k: 6, c: ['#2e3424', '#f2f6f8', 1], tl: 0.5, f: [['hailstones', 0.7], ['size', 0.5], ['layers', 0.5], ['melt', 0.4]], sp: 0.5 },
};

/** A frozen structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function frozenParams(s: FrozenStructure, color: string, roughness: number): LivingParams {
  const kind = FROZEN_KINDS.includes(s.kind) ? s.kind : 'powder';
  const m = MAKE[kind], r = { direction: 0, ...(s as unknown as Record<string, unknown>) };
  const p = groundParams(r, livingParams(r, color, roughness, m), m.sp, 0, 900);
  // (ice one sees into: glacier ice, icicles and hailstones are drawn with the harness's clear option, tsl/frozen.ts)
  if (kind === 'glacier' || kind === 'icicles') p.clear = true;
  return p;
}

const UNIT = [...GROUND_UNIT, ...'drift flakes tracks glaze bubbles fractures cups needles cover lenses stones rime cracks snow scratches length ripples drips cloud hailstones size layers melt'.split(' ')];

/** What is wrong with a frozen structure, one line each; empty when it is sound. */
export const validateFrozen = (s: Record<string, unknown>) => validateLiving(s, FROZEN_KINDS, UNIT, [0.5, 200]);
