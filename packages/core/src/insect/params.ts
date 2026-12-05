// What insects and spiders build and wear (`structure.type` "insect"): what its fields mean, how they are checked,
// and the numbers tsl/insect.ts reads. Pure: no three.js. Kept in the insect entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/insect.ts for each one's make and its sources. */
export const INSECT_KINDS = ['nest', 'web', 'dragonfly', 'cocoon', 'moth'] as const;
export type InsectKind = (typeof INSECT_KINDS)[number];

/** A hornet's paper nest, a spider's orb web (on the card), a dragonfly's wing (on the leaf), a silk cocoon or a
 * moth's wing (on the leaf). `surface.color` is the body (the paper, the silk, the membrane, the scales' ground),
 * `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface InsectStructure {
  type: 'insect';
  kind: InsectKind;
  /** Features per unit: shells, cells, loops, scale rows. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the rows run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Nest: how far the arcs of pulp differ in colour. Default 0.7. */
  bands?: number;
  /** Nest: how far each shell bulges out over the one above. Default 0.6. */
  scallops?: number;
  /** Nest: the wood fibres in the paper. Default 0.5. Cocoon: the loops' relief. Default 0.6. */
  fibres?: number;
  /** Nest: torn places showing the cells within. Default 0.2. */
  holes?: number;
  /** Web: how many radii. Default 0.6. */
  spokes?: number;
  /** Web: how close the capture spiral's turns lie. Default 0.6. */
  spiral?: number;
  /** Web: dew on the threads. Default 0.4. */
  dew?: number;
  /** Web: torn sectors and gaps in the spiral. Dragonfly: the margin frayed and cells broken. Default by kind. */
  tears?: number;
  /** Dragonfly: how far the membrane clouds toward grazing angles. Default 0.5. */
  haze?: number;
  /** Dragonfly: the pterostigma. Default 0.8. */
  stigma?: number;
  /** Dragonfly: the thin film's colours. Default 0.5. */
  film?: number;
  /** Cocoon: the loose floss over it. Default 0.5. */
  floss?: number;
  /** Cocoon: the wall's lumps. Default 0.5. */
  lumps?: number;
  /** Cocoon: brown stains. Default 0.2. */
  stains?: number;
  /** Moth: the wavy cross-lines and the band between them. Default 0.7. */
  lines?: number;
  /** Moth: the discal spot. Default 0.6. */
  spot?: number;
  /** Moth: how much the scales' rows show. Default 0.6. */
  scales?: number;
  /** Moth: scales rubbed off in patches. Default 0.3. */
  rubbed?: number;
  /** Cocoon, moth: the sheen's colour. Default the body's. */
  fuzzColor?: string;
}

// (each kind's make: its define, whether read in the UVs, features per unit, other colours, clear coat, sheen,
// translucency, whether it cuts its outline, its own fields)
const MAKE: Record<InsectKind, KindMake> = {
  nest: { d: 'IK_NEST', k: 3, c: ['#6a5a48', '#c8b89a', '#140e0a'], tl: 0.15, f: [['bands', 0.7], ['scallops', 0.6], ['fibres', 0.5], ['holes', 0.2]] },
  web: { d: 'IK_WEB', uv: true, k: 1, c: ['#f4faff', '#8a7a60', '#000000'], tl: 0.3, cut: true, f: [['spokes', 0.6], ['spiral', 0.6], ['dew', 0.4], ['tears', 0.25]] },
  dragonfly: { d: 'IK_DRAGONFLY', uv: true, k: 8, c: ['#1a1612', '#5a2414', '#000000'], tl: 0.4, cut: true, f: [['haze', 0.5], ['stigma', 0.8], ['film', 0.5], ['tears', 0.2]] },
  cocoon: { d: 'IK_COCOON', k: 4, c: ['#a88a50', '#ffffff', '#5a4a30'], sh: 0.6, tl: 0.4, f: [['fibres', 0.6], ['floss', 0.5], ['lumps', 0.5], ['stains', 0.2]] },
  moth: { d: 'IK_MOTH', uv: true, k: 8, c: ['#3a2e24', '#d8c8a8', '#120e0a'], sh: 0.35, tl: 0.2, f: [['lines', 0.7], ['spot', 0.6], ['scales', 0.6], ['rubbed', 0.3]] },
};

/** An insect structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function insectParams(s: InsectStructure, color: string, roughness: number): LivingParams {
  const kind = INSECT_KINDS.includes(s.kind) ? s.kind : 'nest';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (the sheen is the silk's own colour, not a second one; the dragonfly's membrane is see-through)
  if (kind === 'cocoon' || kind === 'moth') p.sheenColor = typeof s.fuzzColor === 'string' ? s.fuzzColor : color;
  if (kind === 'dragonfly') p.alpha = true;
  return p;
}

const UNIT = 'variation direction translucency bands scallops fibres holes spokes spiral dew tears haze stigma film floss lumps stains lines spot scales rubbed'.split(' ');

/** What is wrong with an insect structure, one line each; empty when it is sound. */
export function validateInsect(s: Record<string, unknown>): string[] {
  return validateLiving(s, INSECT_KINDS, UNIT, [0.2, 100]);
}
