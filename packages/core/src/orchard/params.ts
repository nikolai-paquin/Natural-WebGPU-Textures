// Fruit skins (`structure.type` "orchard"): what their fields mean, how they are checked, and the numbers
// tsl/orchard.ts reads. Pure: no three.js. Kept in the orchard entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What the skin is: see tsl/orchard.ts for each one's make and its sources. */
export const ORCHARD_KINDS = ['achene', 'rind', 'fruitlet', 'fuzz', 'banana', 'pomegranate', 'bloom', 'pebble', 'husk'] as const;
export type OrchardKind = (typeof ORCHARD_KINDS)[number];

/** A fruit's skin. `surface.color` is its main colour, `surface.roughness` its own. Values 0 to 1 unless noted; each
 * field is read only by the kinds named. */
export interface OrchardStructure {
  type: 'orchard';
  kind: OrchardKind;
  /** Features per unit, 0.5 to 200: pits, stripes round, fruitlet rows, hair tufts, spots, facets, specks, pebbles,
   * strands. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind: achene the seeds, the calyx; rind the stripes, the ground spot; fruitlet the
   * creases, the bracts; fuzz the blush, the spots, the fuzz's sheen; banana the sugar spots, the bruises;
   * pomegranate the ground, the sunburn; bloom the bloom, the specks; pebble the patches, the dimples; husk the gaps,
   * the frayed fibre (fuzz's sheen is fuzzColor). */
  colors?: string[];
  /** Light scattered through. Default by kind. */
  translucency?: number;
  /** Achene: how deep the pits are. */
  pits?: number;
  /** Achene: the green calyx at the stalk. */
  calyx?: number;
  /** Rind: how wide the dark stripes are. */
  stripes?: number;
  /** Rind: the pale ground spot. */
  spot?: number;
  /** Rind: faint netting. */
  netting?: number;
  /** Fruitlet: the bracts' points. */
  bracts?: number;
  /** Fruitlet: ripened gold from the base up (the rest green). */
  ripeness?: number;
  /** Fuzz: the sheen's colour at a slant (the hairs lit from the side). Default #e8d8c0. */
  fuzzColor?: string;
  /** Fuzz: the hairs' coarseness. */
  hair?: number;
  /** Fuzz: a red blush on the sunny side. */
  blush?: number;
  /** Fuzz: a peach's suture. */
  suture?: number;
  /** Fuzz: small dark spots; banana: sugar spots. */
  spots?: number;
  /** Banana: soft brown bruises. */
  bruises?: number;
  /** Banana: the ridge where two faces meet. */
  ridge?: number;
  /** Banana: fine fibres along the peel; husk: the coir strands. */
  fibres?: number;
  /** Pomegranate: facets from the arils beneath. */
  facets?: number;
  /** Pomegranate: sunburnt patches. */
  burn?: number;
  /** Pomegranate: the crown at the blossom end. */
  crown?: number;
  /** Bloom: the wax bloom. */
  bloom?: number;
  /** Bloom: corky specks. */
  specks?: number;
  /** Pebble: how far the swellings stand. */
  pebbles?: number;
  /** Pebble: oil glands' dimples. */
  glands?: number;
  /** Pebble: patches of the second colour. */
  patches?: number;
  /** Husk: the three eyes at the base. */
  eyes?: number;
}

const MAKE: Record<OrchardKind, KindMake> = {
  achene: { d: 'LV_ACHENE', k: 9, c: ['#e8c040', '#3a6a1e', 1], cc: 0.5, tl: 0.2, f: [['pits', 0.7], ['calyx', 1]] },
  rind: { d: 'LV_RIND', k: 16, c: ['#16340e', '#d8c878', 1], cc: 0.4, f: [['stripes', 0.5], ['spot', 0.6], ['netting', 0.4]] },
  fruitlet: { d: 'LV_FRUITLET', k: 5, c: ['#5a6a20', '#6a4a24', 1], f: [['bracts', 0.7], ['ripeness', 0.6]] },
  fuzz: { d: 'LV_FUZZ', k: 10, c: ['#b02818', '#3a2410', '#e8d8c0'], sh: 0.8, tl: 0.1, f: [['hair', 0.5], ['blush', 0], ['suture', 0], ['spots', 0]] },
  banana: { d: 'LV_BANANA', uv: true, k: 6, c: ['#3a2008', '#4a2a10', 1], an: true, f: [['spots', 0.3], ['bruises', 0.3], ['ridge', 0.6], ['fibres', 0.5]] },
  pomegranate: { d: 'LV_POMEGRANATE', k: 6, c: ['#d8906a', '#6a3a1a', 1], f: [['facets', 0.4], ['burn', 0.3], ['crown', 1]] },
  bloom: { d: 'LV_BLOOM', k: 12, c: ['#a8b0c8', '#5a4028', 1], tl: 0.6, f: [['bloom', 0.8], ['specks', 0.3]] },
  pebble: { d: 'LV_PEBBLE', k: 22, c: [0.7, 0.6, 1], cc: 0.3, f: [['pebbles', 0.6], ['glands', 0.5], ['spare', 0], ['patches', 0]] },
  husk: { d: 'LV_HUSK', k: 5, c: ['#1e120a', '#b89a70', 1], an: true, f: [['fibres', 0.8], ['eyes', 1]] },
};

/** An orchard structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function orchardParams(s: OrchardStructure, color: string, roughness: number): LivingParams {
  const kind = ORCHARD_KINDS.includes(s.kind) ? s.kind : 'achene';
  return livingParams(s as unknown as Record<string, unknown>, color, roughness, MAKE[kind]);
}

const UNIT = 'variation translucency pits calyx stripes spot netting bracts ripeness hair blush suture spots bruises ridge fibres facets burn crown bloom specks pebbles glands patches eyes'.split(' ');

/** What is wrong with an orchard structure, one line each; empty when it is sound. */
export const validateOrchard = (s: Record<string, unknown>) => validateLiving(s, ORCHARD_KINDS, UNIT, [0.5, 200]);
