// Minerals as they are found and collected (`structure.type` "mineral"): what its fields mean, how they are checked,
// and the numbers tsl/mineral.ts reads. Pure: no three.js. Kept in the mineral entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/mineral.ts for each one's make and its sources. */
export const MINERAL_KINDS = ['pyrite', 'bismuth', 'fluorite', 'geode', 'meteorite', 'coal', 'flowstone'] as const;
export type MineralKind = (typeof MINERAL_KINDS)[number];

/** A druse of pyrite cubes, bismuth's hopper crystals, a polished fluorite sphere, a cut geode, an etched iron
 * meteorite, bituminous coal or cave flowstone. `surface.color` is the body (the brass, the oxide's base, the purple
 * zones, the amethyst, the kamacite, the vitrain, the calcite), `surface.roughness` its own. Values 0 to 1; each kind
 * field is read only by the kinds named. */
export interface MineralStructure {
  type: 'mineral';
  kind: MineralKind;
  /** Features per unit: crystals, zones, plates, bands, rims. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Pyrite, bismuth: how crowded the crystals. Default 0.7. */
  crystals?: number;
  /** Pyrite: the striations on the faces. Default 0.7. */
  striations?: number;
  /** Pyrite: the tarnish film on some faces. Default 0.3. */
  tarnish?: number;
  /** Pyrite, meteorite: brown rust. Default by kind. */
  rust?: number;
  /** Bismuth: the hopper's terraces. Default 0.6. */
  steps?: number;
  /** Bismuth: the oxide skin's colours. Default 0.8. */
  film?: number;
  /** Bismuth: dull grey patches without colour. Default 0.2. */
  dull?: number;
  /** Fluorite: the dark edges of the colour zones. Geode: the agate band's width. Coal: the share of bright bands.
   * Flowstone: the layers' colour. Default by kind. */
  bands?: number;
  /** Fluorite: the cleavage cracks inside. Default 0.6. */
  cleavage?: number;
  /** Fluorite: a milky haze in the clear zones. Default 0.3. */
  haze?: number;
  /** Fluorite: chips. Default 0.2. */
  chips?: number;
  /** Geode: how large the quartz points. Default 0.5. */
  points?: number;
  /** Geode: how large the hollow. Default 0.5. */
  hollow?: number;
  /** Geode: the rind's knobs. Default 0.6. */
  rind?: number;
  /** Meteorite: how wide the kamacite plates. Default 0.5. */
  lamellae?: number;
  /** Meteorite: the plessite fields. Default 0.5. */
  plessite?: number;
  /** Meteorite: how deep the crust's thumbprints. Default 0.6. */
  crust?: number;
  /** Coal: how far apart the cleats lie. Default 0.5. */
  cleats?: number;
  /** Coal: how far the blocks stand apart. Default 0.6. */
  blocks?: number;
  /** Coal: pyrite flecks. Default 0.2. */
  pyrite?: number;
  /** Flowstone: how close the rims. Default 0.5. */
  rims?: number;
  /** Flowstone: pools behind the rims. Default 0.4. */
  pools?: number;
  /** Flowstone: how wet it is. Default 0.7. */
  wet?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, translucency, its own fields; and the
// glint's strength and exponent for the kinds whose faces glint)
const MAKE: Record<MineralKind, KindMake & { g?: [number, number] }> = {
  pyrite: { d: 'MN_PYRITE', k: 2.2, c: ['#3a3836', '#7a4a22', '#000000'], f: [['crystals', 0.7], ['striations', 0.7], ['tarnish', 0.3], ['rust', 0.25]] },
  bismuth: { d: 'MN_BISMUTH', k: 1.8, c: ['#b4b0b8', '#4a4642', '#000000'], f: [['crystals', 0.7], ['film', 0.8], ['dull', 0.2], ['steps', 0.6]] },
  fluorite: { d: 'MN_FLUORITE', k: 2.5, c: ['#5ea888', '#e8eef0', '#000000'], cc: 0.9, tl: 0.5, f: [['bands', 0.5], ['cleavage', 0.6], ['haze', 0.3], ['chips', 0.2]] },
  geode: { d: 'MN_GEODE', k: 1, c: ['#efeaf2', '#9ea4b0', '#6e6258'], tl: 0.3, f: [['bands', 0.5], ['points', 0.5], ['hollow', 0.5], ['rind', 0.6]], g: [1.4, 600] },
  meteorite: { d: 'MN_METEORITE', k: 4, c: ['#5a4a36', '#1e1a16', '#6a3a1a'], f: [['lamellae', 0.5], ['plessite', 0.5], ['crust', 0.6], ['rust', 0.2]] },
  coal: { d: 'MN_COAL', k: 2, c: ['#1e1e20', '#d8d4cc', '#c4a24a'], f: [['bands', 0.5], ['cleats', 0.5], ['blocks', 0.6], ['pyrite', 0.2]] },
  flowstone: { d: 'MN_FLOWSTONE', k: 2.5, c: ['#c47a3a', '#7a4a2a', '#2a2018'], cc: 0.6, tl: 0.3, f: [['rims', 0.5], ['bands', 0.6], ['pools', 0.4], ['wet', 0.7]], g: [0.8, 500] },
};

/** A mineral structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function mineralParams(s: MineralStructure, color: string, roughness: number): LivingParams {
  const kind = MINERAL_KINDS.includes(s.kind) ? s.kind : 'pyrite';
  const make = MAKE[kind];
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, make);
  if (make.g) { p.glint = true; p.v[2][2] = make.g[0]; p.v[3][2] = make.g[1]; }
  // (the clear stones carry light through)
  if (kind === 'fluorite' || kind === 'geode' || kind === 'flowstone') p.glow = true;
  // (the fluorite sphere is seen into: the room through it, tinted by the zone the ray crosses)
  if (kind === 'fluorite') p.clear = true;
  return p;
}

const UNIT = 'variation direction translucency crystals striations tarnish rust steps film dull bands cleavage haze chips points hollow rind lamellae plessite crust cleats blocks pyrite rims pools wet'.split(' ');

/** What is wrong with a mineral structure, one line each; empty when it is sound. */
export function validateMineral(s: Record<string, unknown>): string[] {
  return validateLiving(s, MINERAL_KINDS, UNIT, [0.2, 100]);
}
