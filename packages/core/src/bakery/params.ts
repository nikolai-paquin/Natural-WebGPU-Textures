// Baked and ripened things (`structure.type` "bakery"): what its fields mean, how they are checked, and the numbers
// tsl/bakery.ts reads. Pure: no three.js. Kept in the bakery entry, validator included.
import type { LivingParams } from '../living/params';
import { foodParams, validateFood, type FoodFields, type FoodMake } from '../living/food';

/** What it is: see tsl/bakery.ts for each one's make and its sources. */
export const BAKERY_KINDS = ['crust', 'laminated', 'crumb', 'biscuit', 'waffle', 'rind', 'blue', 'parmesan'] as const;
export type BakeryKind = (typeof BAKERY_KINDS)[number];

/** A loaf's crust, a croissant, an open crumb, a biscuit, a waffle, a cheese rind, blue cheese or parmesan.
 * `surface.color` is the dough, crumb or paste (the rind's own colour for `rind`), `surface.roughness` its own.
 * Values 0 to 1; each kind field is read only by the kinds named. */
export interface BakeryStructure extends FoodFields {
  type: 'bakery';
  kind: BakeryKind;
  /** Crust, laminated, biscuit, waffle: how far it is baked, from the dough's colour through gold (`colors[0]`) to
   * brown (`colors[1]`) and toward char; the high parts first. Default by kind. */
  browning?: number;
  /** Crust: how wide the scores opened. Default 0.6. */
  scoring?: number;
  /** Crust, biscuit: blisters. Default 0.4 (crust), 0.5 (biscuit). */
  blisters?: number;
  /** Crust: the fine crackle of a cooled crust. Default 0.4. */
  crackle?: number;
  /** Laminated: how plainly the dough's sheets show on the bands' flanks. Default 0.6. */
  layers?: number;
  /** Laminated: flakes lifting off the tops. Default 0.4. */
  flakes?: number;
  /** Laminated: egg wash, glossy on the tops. Default 0.7. */
  egg?: number;
  /** Crumb: how open it is, the holes' size and share. Default 0.6. */
  holes?: number;
  /** Crumb: the gloss of the holes' gelatinised walls. Default 0.6. */
  gloss?: number;
  /** Crumb: how far the holes are drawn out along the rise. Default 0.4. */
  stretch?: number;
  /** Biscuit: the docking holes' size (0 none). Default 0.5. */
  docking?: number;
  /** Biscuit: sugar crystals on top. Default 0.3. */
  sugar?: number;
  /** Waffle: how deep the pockets are. Default 0.75. */
  pockets?: number;
  /** Waffle: how wide the ridges are. Default 0.4. */
  ridges?: number;
  /** Waffle: the share of pockets holding syrup. Default 0.3. */
  syrup?: number;
  /** Rind: the cheesecloth's weave pressed in. Default 0.6. */
  cloth?: number;
  /** Rind: the grey-white mould bloom (`colors[0]`). Default 0.4. */
  mould?: number;
  /** Rind: fine cracks. Default 0.3. */
  cracks?: number;
  /** Rind: blue-green colonies (`colors[1]`). Default 0.3. */
  spots?: number;
  /** Blue: the mould's veins. Default 0.6. */
  veins?: number;
  /** Blue: the openings the mould grows in. Default 0.5. */
  cavities?: number;
  /** Blue: how crumbly the broken face is. Default 0.6. */
  crumble?: number;
  /** Parmesan: how steep and stepped the broken facets are. Default 0.6. */
  facets?: number;
  /** Parmesan: white tyrosine crystals. Default 0.5. */
  crystals?: number;
}

// (each kind's make: its define, features per unit, other colours, sheen, translucency, own fields; its sparkle,
// dusting and browning)
const MAKE: Record<BakeryKind, FoodMake & { br: number }> = {
  crust: { d: 'BK_CRUST', k: 1.2, c: ['#c08a3e', '#5a2e12', '#ece6da'], f: [['scoring', 0.6], ['blisters', 0.4], ['crackle', 0.4]], du: 0.3, br: 0.8 },
  laminated: { d: 'BK_LAMINATED', k: 2.2, c: ['#d89a40', '#7a3a12', '#f0e8d8'], f: [['layers', 0.6], ['flakes', 0.4], ['egg', 0.7]], br: 0.85 },
  crumb: { d: 'BK_CRUMB', k: 3, c: [0.82, '#8a6a40', '#f0ece0'], f: [['holes', 0.6], ['gloss', 0.6], ['stretch', 0.4]], br: 0 },
  biscuit: { d: 'BK_BISCUIT', k: 3.5, c: ['#d0a050', '#8a5020', '#f4f0e8'], f: [['docking', 0.5], ['blisters', 0.5], ['sugar', 0.3]], sp: 0.4, br: 0.6 },
  waffle: { d: 'BK_WAFFLE', k: 2.2, c: ['#d89a3c', '#7a3a10', '#f6f2ea'], f: [['pockets', 0.75], ['ridges', 0.4], ['syrup', 0.3]], du: 0.3, br: 0.75 },
  rind: { d: 'BK_RIND', k: 2, c: ['#e8e4da', '#4a7a78', '#ffffff'], sh: 0.3, f: [['cloth', 0.6], ['mould', 0.4], ['cracks', 0.3], ['spots', 0.3]], br: 0 },
  blue: { d: 'BK_BLUE', k: 2.5, c: ['#3a6a68', '#1e3a40', '#ffffff'], f: [['veins', 0.6], ['cavities', 0.5], ['crumble', 0.6]], br: 0 },
  parmesan: { d: 'BK_PARMESAN', k: 3, c: ['#faf6ea', '#c8a860', '#ffffff'], f: [['facets', 0.6], ['crystals', 0.5]], sp: 0.5, br: 0 },
};

/** A bakery structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function bakeryParams(s: BakeryStructure, color: string, roughness: number): LivingParams {
  const kind = BAKERY_KINDS.includes(s.kind) ? s.kind : 'crust';
  const m = MAKE[kind];
  return foodParams(s as unknown as Record<string, unknown>, color, roughness, m, s.browning ?? m.br);
}

/** What is wrong with a bakery structure, one line each; empty when it is sound. */
export function validateBakery(s: Record<string, unknown>): string[] {
  return validateFood(s, BAKERY_KINDS, 'browning scoring blisters crackle layers flakes egg holes gloss stretch docking sugar pockets ridges syrup cloth mould cracks spots veins cavities crumble facets crystals', [0.2, 200]);
}
