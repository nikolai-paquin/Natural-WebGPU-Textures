// Bare skins (`structure.type` "skin"): what its fields mean, how they are checked, and the numbers tsl/skin.ts
// reads. Pure: no three.js. Kept in the skin entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/skin.ts for each one's make and its sources. */
export const SKIN_KINDS = ['frog', 'toad', 'batwing', 'whale'] as const;
export type SkinKind = (typeof SKIN_KINDS)[number];

/** A frog's wet skin, a toad's warts, a bat's wing membrane or a whale's skin. `surface.color` is the body (the skin,
 * the membrane), `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface SkinStructure {
  type: 'skin';
  kind: SkinKind;
  /** Features per unit: spots, warts, bones, barnacles. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the body runs, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Frog: the share of places with a dark spot. Default 0.5. */
  spots?: number;
  /** Frog: the folds down the back. Default 0.6. */
  ridges?: number;
  /** Frog: fine granules. Default 0.4. */
  granules?: number;
  /** Frog: how wet, and how unevenly (the clear coat's gloss). Default 0.7. */
  wet?: number;
  /** Toad: how many of the cells carry a wart. Default 0.6. */
  warts?: number;
  /** Toad: the large pitted glands. Default 0.4. */
  glands?: number;
  /** Bat wing: the finger bones. Default 0.6. */
  bones?: number;
  /** Bat wing: the elastin fibres crossing the membrane. Default 0.6. */
  fibres?: number;
  /** Bat wing: blood vessels. Default 0.4. */
  vessels?: number;
  /** Bat wing: healed punctures. Default 0.2. */
  scars?: number;
  /** Whale: barnacle clusters. Default 0.5. */
  barnacles?: number;
  /** Whale: rake scars and barnacle rings. Default 0.5. */
  rakes?: number;
  /** Whale: orange whale lice. Default 0.3. */
  lice?: number;
  /** Whale: pale mottling. Default 0.5. */
  mottle?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, its own fields)
const MAKE: Record<SkinKind, KindMake> = {
  frog: { d: 'SK_FROG', k: 3, c: ['#1e1a10', '#c8b070', '#0e0c08'], cc: 1, tl: 0.2, f: [['spots', 0.5], ['ridges', 0.6], ['granules', 0.4], ['wet', 0.7]] },
  toad: { d: 'SK_TOAD', k: 4, c: ['#2a1e14', '#a8643a', '#0e0a06'], f: [['warts', 0.6], ['glands', 0.4]] },
  batwing: { d: 'SK_BATWING', k: 2.5, c: ['#6a564a', '#3a1414', '#0e0a08'], tl: 0.55, f: [['bones', 0.6], ['fibres', 0.6], ['vessels', 0.4], ['scars', 0.2]] },
  whale: { d: 'SK_WHALE', k: 1.5, c: ['#d8d8d0', '#c8c0a8', '#d8803a'], cc: 0.3, f: [['barnacles', 0.5], ['rakes', 0.5], ['lice', 0.3], ['mottle', 0.5]] },
};

/** A skin structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function skinParams(s: SkinStructure, color: string, roughness: number): LivingParams {
  const kind = SKIN_KINDS.includes(s.kind) ? s.kind : 'frog';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (the frog's mucus lies unevenly: its coat's gloss varies pixel by pixel)
  if (kind === 'frog') p.coat = true;
  return p;
}

const UNIT = 'variation direction translucency spots ridges granules wet warts glands bones fibres vessels scars barnacles rakes lice mottle'.split(' ');

/** What is wrong with a skin structure, one line each; empty when it is sound. */
export function validateSkin(s: Record<string, unknown>): string[] {
  return validateLiving(s, SKIN_KINDS, UNIT, [0.2, 100]);
}
