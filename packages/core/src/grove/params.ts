// Bark and the woody parts of plants (`structure.type` "grove"): what its fields mean, how they are checked, and the
// numbers tsl/grove.ts reads. Pure: no three.js. Kept in the grove entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/grove.ts for each one's make and its sources. */
export const GROVE_KINDS = ['birch', 'plates', 'palm', 'roots', 'cone', 'pod', 'thatch'] as const;
export type GroveKind = (typeof GROVE_KINDS)[number];

/** Birch bark, pine bark in plates, a palm trunk, roots over soil, a pine cone, a lotus pod or thatch. `surface.color`
 * is the body (the white skin, the plates, the leaf bases, the roots, the scales, the pod, the straw),
 * `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface GroveStructure {
  type: 'grove';
  kind: GroveKind;
  /** Features per unit: rows of bark, plates, leaf bases, roots, scales, pits, courses. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default 0. */
  translucency?: number;
  /** Birch: the share of rows peeling. Default 0.4. */
  peel?: number;
  /** Birch: lenticels. Default 0.6. */
  lenticels?: number;
  /** Birch: black rough patches. Default 0.3. */
  dark?: number;
  /** Pine bark: how wide and deep the furrows open. Default 0.6. */
  furrows?: number;
  /** Pine bark: lichen on the plates. Default 0.2. */
  lichen?: number;
  /** Palm: fine cracks up the trunk along its fibres, in the skin between the leaf-scar rings. Default 0.4. */
  fibre?: number;
  /** Palm: the rings' torn lips worn away in stretches. Default 0.2. */
  broken?: number;
  /** Roots: how tangled. Default 0.5. */
  tangle?: number;
  /** Cone: the boss on each scale. Default 0.6. */
  umbo?: number;
  /** Cone: how open the scales stand, gaps between. Default 0.5. */
  open?: number;
  /** Lotus pod: the share of pits with a seed still in. Default 0.25. */
  seeds?: number;
  /** Palm: tiers of leaf bases crowding and opening up the trunk, tilted and wandering; boots of mixed size, cut at
   * their own heights, some short stubs. Default 0 (an even criss-cross). */
  disorder?: number;
  /** Thatch: stalks straying from the slope. Default 0.3. */
  stray?: number;
  /** Thatch: moss. Default 0.2. */
  moss?: number;
}

// (each kind's make: its define, features per unit, other colours, its own fields)
const MAKE: Record<GroveKind, KindMake> = {
  birch: { d: 'GV_BIRCH', k: 4, c: ['#c8865a', '#1a1614', '#26201c'], f: [['peel', 0.4], ['lenticels', 0.6], ['dark', 0.3]] },
  plates: { d: 'GV_PLATES', k: 3, c: ['#a8542a', '#9aa480', '#2a140a'], f: [['furrows', 0.6], ['lichen', 0.2]] },
  palm: { d: 'GV_PALM', k: 4, c: ['#4a3020', '#8a8a70', '#1a1008'], f: [['fibre', 0.4], ['broken', 0.2]] },
  roots: { d: 'GV_ROOTS', k: 3, c: [0.75, '#c8b090', '#2a1e14'], f: [['tangle', 0.5]] },
  cone: { d: 'GV_CONE', k: 7, c: ['#a08868', '#3a2210', '#120a06'], f: [['umbo', 0.6], ['open', 0.5]] },
  pod: { d: 'GV_POD', k: 5, c: [0.8, '#3a2618', '#140e0a'], f: [['seeds', 0.25]] },
  thatch: { d: 'GV_THATCH', k: 3, c: ['#c8a050', '#5a6a2a', '#1a140c'], f: [['stray', 0.3], ['moss', 0.2]] },
};

/** A grove structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function groveParams(s: GroveStructure, color: string, roughness: number): LivingParams {
  const kind = GROVE_KINDS.includes(s.kind) ? s.kind : 'birch';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (the palm's disorder in uLvD's spare slot)
  if (kind === 'palm') p.v[3][3] = s.disorder ?? 0;
  // (compiled in only where it is used)
  if (p.v[3][3] > 0) p.define += '\n#define LV_DISORDER';
  return p;
}

const UNIT = 'variation direction translucency peel lenticels dark furrows lichen fibre broken disorder tangle umbo open seeds stray moss'.split(' ');

/** What is wrong with a grove structure, one line each; empty when it is sound. */
export function validateGrove(s: Record<string, unknown>): string[] {
  return validateLiving(s, GROVE_KINDS, UNIT, [0.2, 100]);
}
