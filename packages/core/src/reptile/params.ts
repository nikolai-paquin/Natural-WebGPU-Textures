// Reptile skins and armour (`structure.type` "reptile"): what its fields mean, how they are checked, and the numbers
// tsl/reptile.ts reads. Pure: no three.js. Kept in the reptile entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/reptile.ts for each one's make and its sources. */
export const REPTILE_KINDS = ['lizard', 'chameleon', 'gator', 'carapace', 'pangolin', 'armadillo', 'shagreen'] as const;
export type ReptileKind = (typeof REPTILE_KINDS)[number];

/** A lizard's beaded skin, a chameleon's granules, an alligator's back, a turtle's carapace, a pangolin's scales, an
 * armadillo's banded shell or shagreen. `surface.color` is the body (the granules, the scutes, the scales, the dye),
 * `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface ReptileStructure {
  type: 'reptile';
  kind: ReptileKind;
  /** Features per unit: granules, scutes, scales, beads. Default by kind. */
  scale?: number;
  /** How much neighbouring scales differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the body runs, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default 0. */
  translucency?: number;
  /** Lizard: enlarged tubercles among the granules. Default 0.5. */
  tubercles?: number;
  /** Lizard, chameleon: creases across the skin; armadillo: how deep the folds between bands. Default 0.4. */
  folds?: number;
  /** Lizard: old skin lifting in pale flakes. Default 0.25. */
  shed?: number;
  /** Lizard: dark crossbands; chameleon: its pale and turquoise bands. Default 0.6. */
  bands?: number;
  /** Chameleon: larger flat plates among the granules. Default 0.4. */
  plates?: number;
  /** Chameleon: dark speckled granules. Default 0.4. */
  speckles?: number;
  /** Alligator: how high the keels stand. Default 0.7. */
  keels?: number;
  /** Alligator: dried mud in the folds. Default 0.3. */
  mud?: number;
  /** Alligator: algae in patches. Default 0.2. */
  algae?: number;
  /** Alligator: the keels worn paler. Default 0.4. */
  wear?: number;
  /** Carapace: how many growth annuli on each scute. Default 0.6. */
  rings?: number;
  /** Carapace: how deep the seams. Default 0.7. */
  seams?: number;
  /** Carapace: pale rays from each areola (a star tortoise) instead of a dark blotch. Default 0. */
  rays?: number;
  /** Carapace: the high middles worn smooth and pale. Default 0.4. */
  rub?: number;
  /** Pangolin: fine striations along each scale. Default 0.6. */
  striae?: number;
  /** Pangolin: chipped free edges. Default 0.3. */
  chips?: number;
  /** Pangolin: how far each scale lifts at its free edge. Default 0.6. */
  lift?: number;
  /** Pangolin, armadillo: how far from an even lattice. Pangolin: rows bent by the body's swell, scales graded larger
   * and smaller across it, each at its own turn and shade. Armadillo: bands of uneven width bowing round the body,
   * scutes of uneven width. Default 0. */
  disorder?: number;
  /** Pangolin, armadillo: dirt where scales meet and in the folds. Default 0.3. */
  dirt?: number;
  /** Armadillo: bristles in the folds. Default 0.4. */
  hairs?: number;
  /** Shagreen: the beads' tops sanded flat, white through the dye. Default 0.6. */
  sanding?: number;
  /** Shagreen: large crown beads among the small. Default 0.4. */
  crown?: number;
  /** Shagreen: dye left on the beads' sides. Default 0.6. */
  dye?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, its own fields)
const MAKE: Record<ReptileKind, KindMake> = {
  lizard: { d: 'RP_LIZARD', k: 30, c: ['#3a2a1c', '#e0d2b0', '#1a140e'], f: [['tubercles', 0.5], ['folds', 0.4], ['shed', 0.25], ['bands', 0.6]] },
  chameleon: { d: 'RP_CHAMELEON', k: 45, c: ['#2aa8a0', '#e8d860', '#0e140c'], cc: 0.2, f: [['plates', 0.4], ['bands', 0.6], ['speckles', 0.4], ['folds', 0.3]] },
  gator: { d: 'RP_GATOR', k: 3.2, c: ['#5a4a32', '#4a5a2a', '#080806'], f: [['keels', 0.7], ['mud', 0.3], ['algae', 0.2], ['wear', 0.4]] },
  carapace: { d: 'RP_CARAPACE', k: 1.6, c: ['#1a0e06', '#d8c49a', '#120c08'], f: [['rings', 0.6], ['seams', 0.7], ['rays', 0], ['rub', 0.4]] },
  pangolin: { d: 'RP_PANGOLIN', k: 3, c: ['#c8a070', '#3a3020', '#120c08'], cc: 0.15, f: [['striae', 0.6], ['chips', 0.3], ['lift', 0.6], ['dirt', 0.3]] },
  armadillo: { d: 'RP_ARMADILLO', k: 4, c: ['#b09088', '#d8ccb8', '#2a2018'], f: [['hairs', 0.4], ['folds', 0.5], ['dirt', 0.3]] },
  shagreen: { d: 'RP_SHAGREEN', k: 45, c: ['#f0ece0', '#c8d8c8', '#0e1a12'], cc: 0.3, f: [['sanding', 0.6], ['crown', 0.4], ['dye', 0.6]] },
};

/** A reptile structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function reptileParams(s: ReptileStructure, color: string, roughness: number): LivingParams {
  const kind = REPTILE_KINDS.includes(s.kind) ? s.kind : 'lizard';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (the pangolin's and the armadillo's disorder in uLvD's spare slot)
  if (kind === 'pangolin' || kind === 'armadillo') p.v[3][3] = s.disorder ?? 0;
  // (compiled in only where it is used)
  if (p.v[3][3] > 0) p.define += '\n#define LV_DISORDER';
  return p;
}

const UNIT = 'variation direction translucency disorder tubercles folds shed bands plates speckles keels mud algae wear rings seams rays rub striae chips lift dirt hairs sanding crown dye'.split(' ');

/** What is wrong with a reptile structure, one line each; empty when it is sound. */
export function validateReptile(s: Record<string, unknown>): string[] {
  return validateLiving(s, REPTILE_KINDS, UNIT, [0.2, 100]);
}
