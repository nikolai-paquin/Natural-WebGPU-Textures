// Moulded, poured and cut sweet things and fats (`structure.type` "confection"): what its fields mean, how they are
// checked, and the numbers tsl/confection.ts reads. Pure: no three.js. Kept in the confection entry, validator
// included.
import type { LivingParams } from '../living/params';
import { foodParams, validateFood, type FoodFields, type FoodMake } from '../living/food';

/** What it is: see tsl/confection.ts for each one's make and its sources. */
export const CONFECTION_KINDS = ['chocolate', 'caramel', 'butter', 'marzipan', 'icing', 'jelly', 'comb'] as const;
export type ConfectionKind = (typeof CONFECTION_KINDS)[number];

/** A chocolate bar, caramel or toffee, butter, marzipan, icing, a jelly or honeycomb. `surface.color` is the body
 * (the honey, for `comb`), `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds
 * named. */
export interface ConfectionStructure extends FoodFields {
  type: 'confection';
  kind: ConfectionKind;
  /** Light carried through the body and out again, in `colors[2]`, brightest where it is thin. Default by kind. */
  glow?: number;
  /** Chocolate: how deep the grooves between the segments are (0 a plain slab). Default 0.8. */
  segments?: number;
  /** Chocolate: fat bloom, a greyish film (`colors[0]`) in blotches and streaks. Default 0.25. */
  bloom?: number;
  /** Chocolate: the snapped end, broken to a matte face (`colors[1]`): 0 none. Default 0.5. */
  snap?: number;
  /** Caramel, jelly: bubbles held in it (`colors[1]`). Default 0.4 (caramel), 0.3 (jelly). */
  bubbles?: number;
  /** Caramel: broken into shards along straight cracks, as toffee is. Default 0. */
  shards?: number;
  /** Caramel: cut into soft-shouldered squares. Default 0.7. */
  cuts?: number;
  /** Butter: the share of the face the knife has smeared. Default 0.7. */
  strokes?: number;
  /** Butter: the knife's chatter across each stroke. Default 0.4. */
  chatter?: number;
  /** Marzipan: the almond grain. Default 0.6. */
  grain?: number;
  /** Marzipan, icing: crazing where the skin dried. Default 0.3 (marzipan), 0.2 (icing). */
  cracks?: number;
  /** Marzipan: flecks of almond skin (`colors[0]`). Default 0.4. */
  specks?: number;
  /** Icing: how full the piped shells are (0 a plain coat). Default 0.8. */
  piping?: number;
  /** Jelly: the mould's flutes. Default 0.6. */
  flutes?: number;
  /** Comb: the share of cells capped with wax (`colors[1]`). Default 0.35. */
  capped?: number;
  /** Comb: how full the open cells are of honey. Default 0.7. */
  fill?: number;
  /** Comb: how thick the walls (`colors[0]`) are. Default 0.4. */
  walls?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, translucency, own fields; its sparkle,
// dusting and glow)
const MAKE: Record<ConfectionKind, FoodMake & { g: number }> = {
  chocolate: { d: 'CF_CHOCOLATE', k: 2.6, c: ['#9a8a7e', '#4a2c1e', '#5a3a2a'], f: [['segments', 0.8], ['bloom', 0.25], ['snap', 0.5]], g: 0 },
  caramel: { d: 'CF_CARAMEL', k: 3, c: ['#e0902a', '#f6e0b0', '#ff9a30'], cc: 0.6, tl: 0.3, f: [['bubbles', 0.4], ['shards', 0], ['cuts', 0.7]], g: 0.6 },
  butter: { d: 'CF_BUTTER', k: 2.5, c: [1.08, 0.92, '#ffd860'], tl: 0.25, f: [['strokes', 0.7], ['chatter', 0.4]], g: 0.2 },
  marzipan: { d: 'CF_MARZIPAN', k: 2, c: ['#9a6a40', 0.9, '#f8f6f2'], tl: 0.15, f: [['grain', 0.6], ['cracks', 0.3], ['specks', 0.4]], g: 0 },
  icing: { d: 'CF_ICING', k: 3, c: [0.82, 0.85, '#ffffff'], tl: 0.3, f: [['piping', 0.8], ['cracks', 0.2]], sp: 0.15, g: 0 },
  jelly: { d: 'CF_JELLY', k: 2, c: ['#e02838', '#ffd0d0', '#ff3040'], cc: 1, tl: 0.5, f: [['flutes', 0.6], ['bubbles', 0.3]], g: 0.8 },
  comb: { d: 'CF_COMB', k: 6, c: ['#e8c060', '#f0d890', '#ffb040'], tl: 0.3, f: [['capped', 0.35], ['fill', 0.7], ['walls', 0.4]], g: 0.6 },
};

/** A confection structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function confectionParams(s: ConfectionStructure, color: string, roughness: number): LivingParams {
  const kind = CONFECTION_KINDS.includes(s.kind) ? s.kind : 'chocolate';
  const m = MAKE[kind];
  return foodParams(s as unknown as Record<string, unknown>, color, roughness, m, s.glow ?? m.g, true);
}

/** What is wrong with a confection structure, one line each; empty when it is sound. */
export function validateConfection(s: Record<string, unknown>): string[] {
  return validateFood(s, CONFECTION_KINDS, 'glow segments bloom snap bubbles shards cuts strokes chatter grain cracks specks piping flutes capped fill walls', [0.2, 200]);
}
