// Gemstones as found or tumbled rather than cut (`structure.type` "jewel"): what its fields mean, how they are checked,
// and the numbers tsl/jewel.ts reads. Pure: no three.js. Kept in the jewel entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/jewel.ts for each one's make and its sources. */
export const JEWEL_KINDS = ['corundum', 'beryl', 'diamond', 'garnet', 'moonstone', 'jasper', 'rosequartz'] as const;
export type JewelKind = (typeof JEWEL_KINDS)[number];

/** Corundum (ruby, sapphire) or beryl (emerald), as crystals on the crystal cluster or cut (on `gem`, `gem-step`, with no
 * matrix: these two kinds are worked out in three dimensions, so they follow any shape), rough diamonds in kimberlite or
 * garnets in mica schist on the slab, or tumbled moonstone, jasper or rose quartz on the sphere. `surface.color` is
 * the stone's body, `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface JewelStructure {
  type: 'jewel';
  kind: JewelKind;
  /** Features per unit: crystals, fragments, cracks. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light carried through the stone. Default by kind. */
  translucency?: number;
  /** Corundum: the silk of rutile needles inside. Default 0.5. */
  silk?: number;
  /** Corundum, beryl, garnet: cracks and feathers inside. Default by kind. */
  fractures?: number;
  /** Corundum: colour zoning in bands. Default 0.4. */
  zoning?: number;
  /** Corundum, beryl: the matrix rock round the crystals' foot. Default 0.6. */
  matrix?: number;
  /** Beryl: the jardin of veils and fingerprints. Default 0.6. */
  jardin?: number;
  /** Beryl: striations along the prisms. Default 0.6. */
  striations?: number;
  /** Diamond, garnet: how many crystals in the matrix. Default by kind. */
  crystals?: number;
  /** Diamond: trigons on the faces. Default 0.6. */
  trigons?: number;
  /** Diamond: the frosted skin. Default 0.5. */
  frost?: number;
  /** Diamond: fire in the glints. Default 0.5. */
  fire?: number;
  /** Garnet: the schist's glittering mica. Default 0.7. */
  mica?: number;
  /** Garnet: rust where it has weathered. Default 0.3. */
  rust?: number;
  /** Moonstone: the floating blue sheen. Default 0.8. */
  schiller?: number;
  /** Moonstone: cleavage cracks inside. Default 0.5. */
  cleavage?: number;
  /** Moonstone: centipede inclusions. Default 0.3. */
  centipedes?: number;
  /** Moonstone, jasper: tumbling pits. Default 0.3. */
  pits?: number;
  /** Jasper: fragments torn rather than cut, bands each of its own width and strength, orbicules of their own sizes
   * and outlines, ringed unevenly. Default 0. */
  disorder?: number;
  /** Jasper: white quartz veins between the fragments. Default 0.7. */
  veins?: number;
  /** Jasper: orbicules. Default 0.3. */
  orbs?: number;
  /** Jasper: banding inside the fragments. Default 0.5. */
  bands?: number;
  /** Rose quartz: rainbow colours in the fractures. Default 0.6. */
  rainbows?: number;
  /** Rose quartz: white bruises from tumbling. Default 0.4. */
  bruises?: number;
  /** Rose quartz: milky veils. Default 0.5. */
  cloud?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, translucency, its own fields; and the
// glint's strength and exponent for the kinds whose faces glint)
const MAKE: Record<JewelKind, KindMake & { g?: [number, number] }> = {
  corundum: { d: 'JW_CORUNDUM', k: 1, c: ['#e8a0b0', '#ece8e0', '#000000'], tl: 0.5, f: [['silk', 0.5], ['fractures', 0.5], ['zoning', 0.4], ['matrix', 0.6]], g: [0.8, 500] },
  beryl: { d: 'JW_BERYL', k: 1, c: ['#a8d0b0', '#2a2a28', '#000000'], tl: 0.5, f: [['jardin', 0.6], ['fractures', 0.5], ['striations', 0.6], ['matrix', 0.6]], g: [1.0, 500] },
  diamond: { d: 'JW_DIAMOND', k: 2.2, c: ['#5a6a70', '#6a6a48', '#000000'], tl: 0.3, f: [['crystals', 0.5], ['trigons', 0.6], ['frost', 0.5], ['fire', 0.5]], g: [3.0, 900] },
  garnet: { d: 'JW_GARNET', k: 2.2, c: ['#9a9a9c', '#3a3a3c', '#7a4a22'], tl: 0.4, f: [['crystals', 0.6], ['fractures', 0.5], ['mica', 0.7], ['rust', 0.3]], g: [1.2, 500] },
  moonstone: { d: 'JW_MOONSTONE', k: 1.5, c: ['#a8c8ff', '#fff4ea', '#000000'], cc: 0.9, tl: 0.6, f: [['schiller', 0.8], ['cleavage', 0.5], ['centipedes', 0.3], ['pits', 0.3]] },
  jasper: { d: 'JW_JASPER', k: 2.5, c: ['#ece4d8', '#c08a3a', '#2a1a14'], cc: 0.6, f: [['veins', 0.7], ['orbs', 0.3], ['bands', 0.5], ['pits', 0.3]] },
  rosequartz: { d: 'JW_ROSEQUARTZ', k: 1.2, c: ['#fbeef0', '#000000', '#000000'], cc: 0.8, tl: 0.7, f: [['fractures', 0.5], ['rainbows', 0.6], ['bruises', 0.4], ['cloud', 0.5]] },
};

/** A jewel structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function jewelParams(s: JewelStructure, color: string, roughness: number): LivingParams {
  const kind = JEWEL_KINDS.includes(s.kind) ? s.kind : 'corundum';
  const make = MAKE[kind];
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, make);
  if (make.g) { p.glint = true; p.v[2][2] = make.g[0]; p.v[3][2] = make.g[1]; }
  // (all but the opaque jasper carry light through)
  if (kind !== 'jasper') p.glow = true;
  // (the jasper's disorder in uLvD's spare slot)
  else p.v[3][3] = s.disorder ?? 0;
  // (compiled in only where it is used)
  if (p.v[3][3] > 0) p.define += '\n#define LV_DISORDER';
  // (the polished milky stones are seen into, the room through them blurred and tinted)
  if (kind === 'rosequartz' || kind === 'moonstone') p.clear = true;
  return p;
}

const UNIT = 'disorder variation direction translucency silk fractures zoning matrix jardin striations crystals trigons frost fire mica rust schiller cleavage centipedes pits veins orbs bands rainbows bruises cloud'.split(' ');

/** What is wrong with a jewel structure, one line each; empty when it is sound. */
export function validateJewel(s: Record<string, unknown>): string[] {
  return validateLiving(s, JEWEL_KINDS, UNIT, [0.2, 100]);
}
