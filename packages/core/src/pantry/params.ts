// The dry store (`structure.type` "pantry"): what its fields mean, how they are checked, and the numbers
// tsl/pantry.ts reads. Pure: no three.js. Kept in the pantry entry, validator included.
import type { LivingParams } from '../living/params';
import { foodParams, validateFood, type FoodFields, type FoodMake } from '../living/food';

/** What it is: see tsl/pantry.ts for each one's make and its sources. */
export const PANTRY_KINDS = ['crystals', 'flakes', 'powder', 'beans', 'grains', 'peppercorns', 'tea', 'pasta', 'quills', 'pods'] as const;
export type PantryKind = (typeof PANTRY_KINDS)[number];

/** Sugar crystals, salt flakes, a powder, coffee beans, rice or sesame, peppercorns, tea leaves, penne, cinnamon
 * quills or vanilla pods. `surface.color` is the grains' or the things' main colour, `surface.roughness` their own.
 * Values 0 to 1; each kind field is read only by the kinds named. */
export interface PantryStructure extends FoodFields {
  type: 'pantry';
  kind: PantryKind;
  /** Crystals: how heaped the grains lie, in broad swells. Default 0.5. */
  heap?: number;
  /** Flakes: the share of hollow stepped pyramids among the flat flakes. Default 0.5. */
  hoppers?: number;
  /** Powder: how coarse and visible the particles are (ground coffee high, cocoa and matcha low). Default 0.5. */
  grain?: number;
  /** Powder: small caked clumps. Default 0.4. */
  clumps?: number;
  /** Powder: the share of places a scoop has been in. Default 0.6. */
  scoop?: number;
  /** Beans: the share lying flat side up, showing the crease (`colors[0]`). Default 0.55. */
  crease?: number;
  /** Beans: oily gloss, as a dark roast has. Default 0.4. */
  oil?: number;
  /** Grains: how long the grains are for their width. Default 0.6. */
  elongation?: number;
  /** Grains: 0 an ellipsoid (rice) to 1 a flat teardrop with a rim (sesame). Default 0. */
  taper?: number;
  /** Grains: the germ's notch at one end (`colors[1]`). Default 0.5. */
  germ?: number;
  /** Peppercorns: how deep the wrinkles are. Default 0.7. */
  wrinkles?: number;
  /** Peppercorns: the share of corns of another colour (`colors[1]`). Default 0.1. */
  others?: number;
  /** Tea: the twist's grooves. Default 0.7. */
  twist?: number;
  /** Tea: the share of golden tips (`colors[0]`). Default 0.15. */
  tips?: number;
  /** Pasta: the ridges along the tubes. Default 0.7. */
  ridges?: number;
  /** Pasta: how long the tubes are. Default 0.5. */
  length?: number;
  /** Quills: wavy pale lines along the bark where its outer layer was scraped off. Default 0.6. */
  seams?: number;
  /** Quills: checks across. Default 0.3. */
  checks?: number;
  /** Pods: the frost of vanillin crystals (`colors[1]`). Default 0.3. */
  frost?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, own fields; its
// sparkle)
const MAKE: Record<PantryKind, FoodMake> = {
  crystals: { d: 'PN_CRYSTALS', k: 14, c: ['#a8b4c0', 0.8, '#ffffff'], tl: 0.5, f: [['heap', 0.5]], sp: 0.8 },
  flakes: { d: 'PN_FLAKES', k: 7, c: ['#c8d0d8', 0.9, '#ffffff'], tl: 0.5, f: [['hoppers', 0.5]], sp: 0.7 },
  powder: { d: 'PN_POWDER', k: 3, c: [0.6, 1.4, '#ffffff'], sh: 0.4, f: [['grain', 0.5], ['clumps', 0.4], ['scoop', 0.6]] },
  beans: { d: 'PN_BEANS', k: 7, c: ['#1a0e08', '#c8a878', '#ffffff'], cc: 0.2, f: [['crease', 0.55], ['oil', 0.4]] },
  grains: { d: 'PN_GRAINS', k: 10, c: ['#f8f6f0', '#c8b890', '#ffffff'], tl: 0.4, f: [['elongation', 0.6], ['taper', 0], ['germ', 0.5]] },
  peppercorns: { d: 'PN_PEPPER', k: 8, c: ['#8a8070', '#8a3a28', '#ffffff'], f: [['wrinkles', 0.7], ['others', 0.1]] },
  tea: { d: 'PN_TEA', k: 7, c: ['#c8902a', '#5a3a1a', '#ffffff'], sh: 0.2, f: [['twist', 0.7], ['tips', 0.15]] },
  pasta: { d: 'PN_PASTA', k: 4, c: ['#3a2a10', 0.8, '#ffffff'], tl: 0.3, f: [['ridges', 0.7], ['length', 0.5]] },
  quills: { d: 'PN_QUILLS', k: 4, c: ['#4a2010', '#c08a5a', '#ffffff'], f: [['seams', 0.6], ['checks', 0.3]] },
  pods: { d: 'PN_PODS', k: 4, c: ['#5a2a14', '#f4f0e6', '#ffffff'], cc: 0.4, f: [['wrinkles', 0.7], ['frost', 0.3]], sp: 0.5 },
};

/** A pantry structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function pantryParams(s: PantryStructure, color: string, roughness: number): LivingParams {
  const kind = PANTRY_KINDS.includes(s.kind) ? s.kind : 'crystals';
  return foodParams(s as unknown as Record<string, unknown>, color, roughness, MAKE[kind], 0);
}

/** What is wrong with a pantry structure, one line each; empty when it is sound. */
export function validatePantry(s: Record<string, unknown>): string[] {
  return validateFood(s, PANTRY_KINDS, 'heap hoppers grain clumps scoop crease oil elongation taper germ wrinkles others twist tips ridges length seams checks frost', [0.2, 200]);
}
