// The sea's creatures and what they leave (`structure.type` "marine"): what its fields mean, how they are checked,
// and the numbers tsl/marine.ts reads. Pure: no three.js. Kept in the marine entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/marine.ts for each one's make and its sources. */
export const MARINE_KINDS = ['barnacles', 'oyster', 'nautilus', 'sanddollar', 'jellyfish', 'foam'] as const;
export type MarineKind = (typeof MARINE_KINDS)[number];

/** Acorn barnacles on a rock, an oyster's shell, a nautilus's shell, a sand dollar's test, a moon jellyfish's bell or
 * sea foam. `surface.color` is the body (the plates, the shell, the test, the bell, the foam), `surface.roughness`
 * its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface MarineStructure {
  type: 'marine';
  kind: MarineKind;
  /** Features per unit: barnacles, growth steps, stripes, tubercles, bubbles. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Barnacles: how crowded, so how far they press into polygons. Default 0.7. */
  crowd?: number;
  /** Barnacles: dead, empty shells. Default 0.3. */
  dead?: number;
  /** Barnacles: the plates' ribs and growth lines. Default 0.6. */
  ribs?: number;
  /** Barnacles: green algae over the rock and the walls. Default 0.3. */
  algae?: number;
  /** Oyster: the lamellae's height. Default 0.7. */
  lamellae?: number;
  /** Oyster: how ragged their frilled edges. Default 0.5. */
  frills?: number;
  /** Oyster: sponge borings. Default 0.3. */
  borings?: number;
  /** Oyster: Spirorbis worm tubes settled on it. Default 0.3. */
  tubes?: number;
  /** Nautilus: the flame stripes. Default 0.8. */
  flames?: number;
  /** Nautilus: the growth lines. Default 0.5. */
  growth?: number;
  /** Nautilus: the porcelain worn through to nacre. Default 0.3. */
  nacre?: number;
  /** Nautilus: chips. Default 0.2. */
  chips?: number;
  /** Sand dollar: how much the petals swell. Default 0.6. */
  petals?: number;
  /** Sand dollar: the pore slits. Default 0.7. */
  pores?: number;
  /** Sand dollar: the tubercles. Default 0.6. */
  tubercles?: number;
  /** Sand dollar: stains and wear. Default 0.3. Jellyfish: how dense the bell toward grazing. Default 0.5. */
  wear?: number;
  /** Jellyfish: the canals. Default 0.7. */
  canals?: number;
  /** Jellyfish: the gonads. Default 0.8. */
  gonads?: number;
  /** Jellyfish: the tentacle fringe. Default 0.6. */
  fringe?: number;
  /** Foam: how far the bubbles' sizes spread. Default 0.6. */
  bubbles?: number;
  /** Foam: dark water between the rafts. Default 0.4. */
  gaps?: number;
  /** Foam: thin-film colours on the large bubbles. Default 0.5. */
  film?: number;
  /** Foam: brown scum and sand in it. Default 0.3. */
  scum?: number;
  /** Foam: bubbles of a wide range of sizes, sorted in patches, large ones gathering by the open water. Default 0. */
  disorder?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, its own fields)
const MAKE: Record<MarineKind, KindMake> = {
  barnacles: { d: 'MR_BARNACLES', k: 5, c: ['#3a3834', '#4a5a24', '#120f0c'], f: [['crowd', 0.7], ['dead', 0.3], ['ribs', 0.6], ['algae', 0.3]] },
  oyster: { d: 'MR_OYSTER', k: 1.2, c: ['#6a4e66', '#ece6dc', '#1e1a16'], f: [['lamellae', 0.7], ['frills', 0.5], ['borings', 0.3], ['tubes', 0.3]] },
  nautilus: { d: 'MR_NAUTILUS', uv: true, k: 5, c: ['#8a3a18', '#f4ece0', '#d8d0dc'], cc: 0.7, f: [['flames', 0.8], ['growth', 0.5], ['nacre', 0.3], ['chips', 0.2]] },
  sanddollar: { d: 'MR_SANDDOLLAR', k: 9, c: ['#e0d4b8', '#a8946c', '#4a4034'], f: [['petals', 0.6], ['pores', 0.7], ['tubercles', 0.6], ['wear', 0.3]] },
  jellyfish: { d: 'MR_JELLYFISH', k: 1, c: ['#a86aa8', '#e8eef4', '#1a1428'], cc: 0.8, tl: 0.6, f: [['canals', 0.7], ['gonads', 0.8], ['fringe', 0.6], ['wear', 0.5]] },
  foam: { d: 'MR_FOAM', k: 6, c: ['#1a3438', '#a88a58', '#081012'], cc: 0.5, tl: 0.45, f: [['bubbles', 0.6], ['gaps', 0.4], ['film', 0.5], ['scum', 0.3]] },
};

/** A marine structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function marineParams(s: MarineStructure, color: string, roughness: number): LivingParams {
  const kind = MARINE_KINDS.includes(s.kind) ? s.kind : 'barnacles';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (the jellyfish's bell: see-through, carrying light)
  if (kind === 'jellyfish') { p.alpha = true; p.glow = true; }
  // (the foam's disorder in uLvD's spare slot)
  if (kind === 'foam') p.v[3][3] = s.disorder ?? 0;
  // (compiled in only where it is used)
  if (p.v[3][3] > 0) p.define += '\n#define LV_DISORDER';
  return p;
}

const UNIT = 'variation direction translucency disorder crowd dead ribs algae lamellae frills borings tubes flames growth nacre chips petals pores tubercles wear canals gonads fringe bubbles gaps film scum'.split(' ');

/** What is wrong with a marine structure, one line each; empty when it is sound. */
export function validateMarine(s: Record<string, unknown>): string[] {
  return validateLiving(s, MARINE_KINDS, UNIT, [0.2, 100]);
}
