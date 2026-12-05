// Hard parts (`structure.type` "shell"): tortoiseshell, a dense bone-like material, antler, snail shell, crab
// carapace and porcupine quills: what their fields mean, how they are checked, and the numbers tsl/shell.ts reads.
// Pure: no three.js. Kept in the shell entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What the surface is: see tsl/shell.ts for each one's make and its sources. */
export const SHELL_KINDS = ['tortoise', 'dense', 'antler', 'spiral', 'crab', 'quill'] as const;
export type ShellKind = (typeof SHELL_KINDS)[number];

/** A hard part. `surface.color` is its main colour, `surface.roughness` its own. Values 0 to 1 unless noted; each
 * field is read only by the kinds named. */
export interface ShellStructure {
  type: 'shell';
  kind: ShellKind;
  /** Features per unit, 0.2 to 200: scutes, lamellae, gutters, whorls, granules, quills across. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind: tortoise the near and the deep mottle; dense the yellowing, the checks; antler
   * the gutters, the worn tines; spiral the bands, the pale checks and apex; crab the granules' tips, the hollows;
   * quill the dark bands, the skin between. */
  colors?: string[];
  /** Dense: the lamellae; antler: the beam (in the UVs); quill: the quills point. 0 to 1 of a turn from the right. */
  direction?: number;
  /** Light scattered through. Default by kind. */
  translucency?: number;
  /** Tortoise: the dark mottle. */
  mottle?: number;
  /** Tortoise: seams between scutes. */
  seams?: number;
  /** Tortoise, spiral: growth lines. */
  growth?: number;
  /** Dense: the lamellae. */
  grain?: number;
  /** Dense: fine vascular pores. */
  pores?: number;
  /** Dense: crazing in the old polish. */
  crazing?: number;
  /** Dense: yellowed with age. */
  yellowing?: number;
  /** Antler: the long gutters. */
  gutters?: number;
  /** Antler: raised pearls. */
  pearls?: number;
  /** Antler: rubbed smooth and pale. */
  worn?: number;
  /** Spiral: dark spiral bands; quill: the dark bands along each quill. */
  bands?: number;
  /** Spiral: the suture between whorls. */
  sutures?: number;
  /** Spiral: dark flecks. */
  flecks?: number;
  /** Crab: granules and tubercles. */
  granules?: number;
  /** Crab: grooves between the regions. */
  grooves?: number;
  /** Crab: pale tips. */
  tips?: number;
}

const MAKE: Record<ShellKind, KindMake> = {
  tortoise: { d: 'LV_TORTOISE', k: 1.2, c: ['#2a120a', '#5a2410', 1], cc: 1, tl: 0.5, f: [['mottle', 0.8], ['seams', 0.4], ['growth', 0.5]] },
  dense: { d: 'LV_DENSE', k: 3, c: ['#d8b878', '#8a7458', 1], cc: 0.4, tl: 0.3, f: [['grain', 0.5], ['pores', 0.4], ['crazing', 0.3], ['yellowing', 0.4]] },
  antler: { d: 'LV_ANTLER', uv: true, k: 6, c: [0.45, '#e8dcc4', 1], f: [['gutters', 0.7], ['pearls', 0.6], ['worn', 0.3]] },
  spiral: { d: 'LV_SPIRAL', k: 3.5, c: ['#3a1e12', '#efe6cc', 1], cc: 0.5, tl: 0.15, f: [['bands', 0.8], ['growth', 0.5], ['sutures', 0.6], ['flecks', 0.2]] },
  crab: { d: 'LV_CRAB', k: 5, c: ['#f0d2a8', 0.45, 1], cc: 0.2, f: [['granules', 0.6], ['grooves', 0.5], ['tips', 0.6]] },
  quill: { d: 'LV_QUILL', k: 14, an: true, c: ['#141210', '#2a2420', 1], cc: 0.3, f: [['bands', 0.8]] },
};

/** A shell structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function shellParams(s: ShellStructure, color: string, roughness: number): LivingParams {
  const kind = SHELL_KINDS.includes(s.kind) ? s.kind : 'tortoise';
  const r = s as unknown as Record<string, unknown>;
  return livingParams(['antler', 'dense', 'quill'].includes(kind) && s.direction === undefined ? { ...r, direction: 0 } : r, color, roughness, MAKE[kind]);
}

const UNIT = 'variation direction translucency mottle seams growth grain pores crazing yellowing gutters pearls worn bands sutures flecks granules grooves tips'.split(' ');

/** What is wrong with a shell structure, one line each; empty when it is sound. */
export const validateShell = (s: Record<string, unknown>) => validateLiving(s, SHELL_KINDS, UNIT, [0.2, 200]);
