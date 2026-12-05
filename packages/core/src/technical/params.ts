// Technical textiles and boards (`structure.type` "technical"): what its fields mean, how they are checked, and the
// numbers tsl/technical.ts reads. Pure: no three.js. Kept in the technical entry, validator included.
import type { LivingParams } from '../living/params';
import { madeParams, validateMade, type MadeFields, type MadeMake } from '../living/made';

/** What it is: see tsl/technical.ts for each one's make and its sources. */
export const TECHNICAL_KINDS = ['webbing', 'velcro', 'turf', 'kevlar', 'fibreglass', 'tarpaulin', 'feltboard', 'circuit'] as const;
export type TechnicalKind = (typeof TECHNICAL_KINDS)[number];

/** Nylon webbing, hook-and-loop tape, artificial turf, kevlar cloth, glass fibre in resin, a coated tarpaulin, felt
 * board or a circuit board. `surface.color` is the body (the yarn, the first green, the resin, the coating, the solder
 * mask), `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface TechnicalStructure extends MadeFields {
  type: 'technical';
  kind: TechnicalKind;
  /** Webbing: the weft's ribs across. Default 0.6. */
  ribs?: number;
  /** Webbing: 0 plain, 1 twill. Default 1. */
  twill?: number;
  /** Webbing, kevlar: loose filaments. Default 0.3. */
  fuzz?: number;
  /** Velcro: 0 the hook side, 1 the loop side. Default 0. */
  loops?: number;
  /** Turf: the crumb infill showing. Default 0.6. */
  infill?: number;
  /** Turf: how far the blades stray from leaning one way. Default 0.4. */
  splay?: number;
  /** Turf: the curled thatch below. Default 0.4. */
  thatch?: number;
  /** Kevlar: how tight the weave is. Default 0.6. */
  tightness?: number;
  /** Kevlar: the tows' crimp. Default 0.5. */
  crimp?: number;
  /** Fibreglass: 0 woven roving, 1 chopped strand mat. Default 1. */
  mat?: number;
  /** Fibreglass: air voids. Default 0.3. */
  bubbles?: number;
  /** Fibreglass: dry spots where the resin did not reach. Default 0.25. */
  dry?: number;
  /** Tarpaulin: the scrim's grid printing through. Default 0.5. */
  scrim?: number;
  /** Tarpaulin: creases, whitened. Default 0.6. */
  creases?: number;
  /** Felt board: the needles' dimples. Default 0.5. */
  punch?: number;
  /** Felt board: flecks of other colours. Default 0.15. */
  flecks?: number;
  /** Felt board: pills. Default 0.2. */
  pills?: number;
  /** Circuit: the share of tile edges a trace crosses. Default 0.55. */
  traces?: number;
  /** Circuit: the share of places with a part. Default 0.3. */
  parts?: number;
  /** Circuit: the silkscreen. Default 0.8. */
  silk?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, own fields)
const MAKE: Record<TechnicalKind, MadeMake> = {
  webbing: { d: 'TC_WEBBING', k: 40, c: [0.55, '#ffffff', '#ffffff'], an: true, f: [['ribs', 0.6], ['twill', 1], ['fuzz', 0.3]] },
  velcro: { d: 'TC_VELCRO', k: 14, c: ['#ffffff', '#ffffff', '#ffffff'], f: [['loops', 0]] },
  turf: { d: 'TC_TURF', k: 10, c: ['#5aa040', '#b8a050', '#141414'], an: true, f: [['infill', 0.6], ['splay', 0.4], ['thatch', 0.4]] },
  kevlar: { d: 'TC_KEVLAR', k: 9, c: ['#3a2a08', '#ffffff', '#ffffff'], an: true, sh: 0.2, f: [['tightness', 0.6], ['fuzz', 0.3], ['crimp', 0.5]] },
  fibreglass: { d: 'TC_GLASS', k: 4, c: ['#f4f2ea', '#ffffff', '#ffffff'], cc: 1, tl: 0.3, f: [['mat', 1], ['bubbles', 0.3], ['dry', 0.25]], co: true },
  tarpaulin: { d: 'TC_TARP', k: 30, c: ['#e8eef4', '#3a3a30', '#ffffff'], f: [['scrim', 0.5], ['creases', 0.6]] },
  feltboard: { d: 'TC_FELT', k: 50, c: ['#c84030', '#e8e0c8', '#ffffff'], sh: 0.3, f: [['punch', 0.5], ['flecks', 0.15], ['pills', 0.2]] },
  circuit: { d: 'TC_CIRCUIT', k: 10, c: ['#c8c8c4', '#f4f4ee', '#ffffff'], cc: 0.6, f: [['traces', 0.55], ['parts', 0.3], ['silk', 0.8]] },
};

/** A technical structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function technicalParams(s: TechnicalStructure, color: string, roughness: number): LivingParams {
  const kind = TECHNICAL_KINDS.includes(s.kind) ? s.kind : 'webbing';
  return madeParams(s as unknown as Record<string, unknown>, color, roughness, MAKE[kind]);
}

/** What is wrong with a technical structure, one line each; empty when it is sound. */
export function validateTechnical(s: Record<string, unknown>): string[] {
  return validateMade(s, TECHNICAL_KINDS, 'ribs twill fuzz loops infill splay thatch tightness crimp mat bubbles dry scrim creases punch flecks pills traces parts silk', [0.2, 200]);
}
