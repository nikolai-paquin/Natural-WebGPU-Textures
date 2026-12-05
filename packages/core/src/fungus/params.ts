// Fungi and soft plant matter (`structure.type` "fungus"): what its fields mean, how they are checked, and the
// numbers tsl/fungus.ts reads. Pure: no three.js. Kept in the fungus entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/fungus.ts for each one's make and its sources. */
export const FUNGUS_KINDS = ['gills', 'cap', 'bracket', 'skeleton', 'kelp'] as const;
export type FungusKind = (typeof FUNGUS_KINDS)[number];

/** A mushroom's gills, a fly agaric's cap, a bracket fungus, a leaf skeleton (on the leaf shape) or beach-cast kelp.
 * `surface.color` is the body (the gills, the cap's margin, the first zone, the veins, the blades), `surface.roughness`
 * its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface FungusStructure {
  type: 'fungus';
  kind: FungusKind;
  /** Features per unit: gills, warts, fans, areoles, blades. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Gills: how thick the blades are. Default 0.4. */
  thickness?: number;
  /** Gills: spores dusting them darker toward the stem. Default 0.4. */
  spores?: number;
  /** Cap: the white warts. Default 0.6. */
  warts?: number;
  /** Bracket: how many zones. Default 0.5. */
  zones?: number;
  /** Skeleton: the finest vein net. Default 0.7. */
  fine?: number;
  /** Skeleton: holes torn in the net. Default 0.2. */
  tears?: number;
  /** Kelp: frilled edges. Default 0.6. */
  frill?: number;
  /** Kelp: gas bladders. Default 0.3. */
  bladders?: number;
}

// (each kind's make: its define, whether read in the UVs, features per unit, other colours, clear coat, sheen,
// translucency, whether it cuts its outline, its own fields)
const MAKE: Record<FungusKind, KindMake> = {
  gills: { d: 'FG_GILLS', uv: true, k: 9, c: ['#6a4a34', '#efe8dc', '#2a1e16'], tl: 0.2, f: [['thickness', 0.4], ['spores', 0.4]] },
  cap: { d: 'FG_CAP', uv: true, k: 5, c: ['#e0581a', '#f2ecd8', '#ffffff'], cc: 0.6, tl: 0.15, f: [['warts', 0.6]] },
  bracket: { d: 'FG_BRACKET', k: 2.2, c: ['#6a7a8a', '#f0e6cc', '#2a2018'], sh: 0.6, f: [['zones', 0.5]] },
  skeleton: { d: 'FG_SKELETON', uv: true, k: 9, c: ['#a07a4a', '#ffffff', '#ffffff'], tl: 0.5, cut: true, f: [['fine', 0.7], ['tears', 0.2]] },
  kelp: { d: 'FG_KELP', k: 2, c: ['#6a5a1a', '#ffffff', '#7a6a54'], cc: 1, tl: 0.4, f: [['frill', 0.6], ['bladders', 0.3]] },
};

/** A fungus structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function fungusParams(s: FungusStructure, color: string, roughness: number): LivingParams {
  const kind = FUNGUS_KINDS.includes(s.kind) ? s.kind : 'gills';
  const r = s as unknown as Record<string, unknown>;
  const p = livingParams({ direction: 0, ...r }, color, roughness, MAKE[kind]);
  // (the kelp's sand is the fourth colour, the deep colour the third: given, or the make's)
  if (kind === 'kelp' && !(r.colors as string[] | undefined)?.[2]) p.colors[3] = '#7a6a54';
  return p;
}

const UNIT = 'variation direction translucency thickness spores warts zones fine tears frill bladders'.split(' ');

/** What is wrong with a fungus structure, one line each; empty when it is sound. */
export function validateFungus(s: Record<string, unknown>): string[] {
  return validateLiving(s, FUNGUS_KINDS, UNIT, [0.2, 100]);
}
