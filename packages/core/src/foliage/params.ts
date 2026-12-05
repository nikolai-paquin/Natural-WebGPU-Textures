// Leaves, a petal, a seed head, a cactus and needles (`structure.type` "foliage"): what their fields mean, how they
// are checked, and the numbers tsl/foliage.ts reads. Pure: no three.js. Kept in the foliage entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What the surface is: see tsl/foliage.ts for each one's make and its sources. */
export const FOLIAGE_KINDS = ['frond', 'parallel', 'palmate', 'radial', 'succulent', 'cactus', 'netted', 'petal', 'seedhead', 'needles'] as const;
export type FoliageKind = (typeof FOLIAGE_KINDS)[number];

/** A leaf, a petal, a seed head, a cactus or needles. `surface.color` is its main colour, `surface.roughness` its own.
 * The leaves, the petal and the head are read in the mesh's UVs: frond, parallel, succulent and netted on the studio's
 * leaf, petal on its flower, palmate, radial and seedhead on its card (their outlines cut from it). Values 0 to 1
 * unless noted; each field is read only by the kinds named. */
export interface FoliageStructure {
  type: 'foliage';
  kind: FoliageKind;
  /** Features per unit, 0.5 to 200: pinnae, veins across, vein steps, veins round, areoles, seeds (hundreds), needles
   * across. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind: frond the rachis and veins, the brown tips; parallel the veins, the dry tips;
   * palmate the autumn red, the autumn yellow; radial the veins, the rim; succulent the red margin, the bloom; cactus
   * the wool, the spines; netted the veins, the bloom; petal the flames, the base; seedhead the seeds, the middle;
   * needles the dry needles, the ground below. */
  colors?: string[];
  /** Needles: the first layer's direction. 0 to 1 of a turn from the right. */
  direction?: number;
  /** Light through the blade. Default by kind. */
  translucency?: number;
  /** Frond: pinnae browning at their tips. */
  brown?: number;
  /** Parallel: dry brown tip; needles: share of dry needles. */
  dry?: number;
  /** Parallel: the pleats' depth. */
  pleats?: number;
  /** Parallel: splits from the margin. */
  splits?: number;
  /** Palmate: how far the autumn colours have come. */
  autumn?: number;
  /** Palmate: black tar spots. */
  tar?: number;
  /** Radial: water beads standing on it. */
  beads?: number;
  /** Radial: the lily pad's notch. */
  notch?: number;
  /** Radial: the rim turned up and coloured. */
  rim?: number;
  /** Radial: holes eaten through. */
  holes?: number;
  /** Succulent, netted: the glaucous wax bloom. */
  bloom?: number;
  /** Succulent: the margin reddened. */
  margin?: number;
  /** Succulent: rubbed places, the bloom gone. */
  rubbed?: number;
  /** Cactus: how many ribs, 0 six to 1 twenty-six. */
  ribs?: number;
  /** Cactus: the areoles' wool. */
  areoles?: number;
  /** Cactus: the spines. */
  spines?: number;
  /** Netted: oil glands. */
  glands?: number;
  /** Netted: insect damage. */
  damage?: number;
  /** Petal: colour streaked and feathered along the veins (colors[0]). */
  flames?: number;
  /** Seedhead: shorter ray petals. */
  short?: number;
}

const MAKE: Record<FoliageKind, KindMake> = {
  frond: { d: 'LV_FROND', uv: true, k: 9, c: ['#a8c060', '#7a5a2a', 1], tl: 0.6, cut: true, f: [['brown', 0.2]] },
  parallel: { d: 'LV_PARALLEL', uv: true, k: 40, c: ['#5a8a30', '#8a6a3a', 1], cc: 0.3, tl: 0.5, cut: true, f: [['dry', 0.3], ['pleats', 0.6], ['splits', 0.3]] },
  palmate: { d: 'LV_PALMATE', uv: true, k: 12, c: ['#b8200e', '#e89a18', 1], tl: 0.5, cut: true, f: [['autumn', 0.7], ['tar', 0.3]] },
  radial: { d: 'LV_RADIAL', uv: true, k: 18, c: ['#9ab868', '#7a2a2a', 1], tl: 0.3, cut: true, f: [['beads', 0], ['notch', 0], ['rim', 0.3], ['holes', 0]] },
  succulent: { d: 'LV_SUCCULENT', uv: true, k: 3, c: ['#a83a3a', '#b8c8c8', 1], tl: 0.4, f: [['bloom', 0.7], ['margin', 0.4], ['rubbed', 0.3]] },
  cactus: { d: 'LV_CACTUS', k: 6, c: ['#f0ece0', '#d8b860', 1], f: [['ribs', 0.5], ['areoles', 0.8], ['spines', 0.8]] },
  netted: { d: 'LV_NETTED', uv: true, k: 7, c: ['#c8d0b0', '#a8b8b0', 1], tl: 0.5, f: [['glands', 0.5], ['bloom', 0.5], ['damage', 0.2]] },
  petal: { d: 'LV_PETAL', uv: true, k: 10, c: ['#f0d020', '#1a1a30', 1], tl: 0.6, an: true, f: [['flames', 0]] },
  seedhead: { d: 'LV_SEEDHEAD', uv: true, k: 12, c: ['#3a2a1a', '#6a7a2a', 1], cut: true, f: [['spare', 0], ['short', 0]] },
  needles: { d: 'LV_NEEDLES', k: 35, c: ['#8a5a2a', '#1a140c', 1], an: true, f: [['dry', 0.3]] },
};

/** A foliage structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function foliageParams(s: FoliageStructure, color: string, roughness: number): LivingParams {
  const kind = FOLIAGE_KINDS.includes(s.kind) ? s.kind : 'frond';
  return livingParams(s as unknown as Record<string, unknown>, color, roughness, MAKE[kind]);
}

const UNIT = 'variation direction translucency brown dry pleats splits autumn tar beads notch rim holes bloom margin rubbed ribs areoles spines glands damage flames short'.split(' ');

/** What is wrong with a foliage structure, one line each; empty when it is sound. */
export const validateFoliage = (s: Record<string, unknown>) => validateLiving(s, FOLIAGE_KINDS, UNIT, [0.5, 200]);
