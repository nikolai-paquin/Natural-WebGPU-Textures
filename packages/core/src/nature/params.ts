// Natural organics (`structure.type` "nature"): what their fields mean, how they are checked, and the numbers
// tsl/nature.ts reads. Pure: no three.js. Kept in the nature entry, validator included (registered with the
// structure, so the base entry carries none of it).

/** What the surface is: see tsl/nature.ts for each one's make and its sources. */
export const NATURE_KINDS = ['feather', 'moss', 'beetle', 'lichen', 'coral', 'seashell', 'wing', 'horn', 'bone', 'eggshell', 'citrus', 'peacock'] as const;
export type NatureKind = (typeof NATURE_KINDS)[number];

/** A living or once-living surface. `surface.color` is its main colour (the vane, the moss, the shell, the lichen,
 * the coral, the wing seen face-on, the horn, the bone, the egg, the flesh), `surface.roughness` its own. Values 0 to
 * 1 unless noted; each field is read only by the kinds named. */
export interface NatureStructure {
  type: 'nature';
  kind: NatureKind;
  /** Features per unit, 0.2 to 200: feathers, moss shoots, rows of punctures, lichen colonies, meanders or cups, ribs,
   * wing scales, streaks, trabeculae, pores, juice sacs. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in size, tone and place. Default 0.5. */
  variation?: number;
  /** Two more colours, by kind: feather the rachis and the tips; moss dry tips and damp hollows; beetle the pits;
   * lichen the fruiting cups and the ground; coral the valleys and the pores; seashell the bands and the nacre's tint; wing the bare
   * membrane and the veins; horn dark and pale streaks; bone the spongy inside and the canals; eggshell the two
   * speckles; citrus the pith and the zest. */
  colors?: string[];
  /** Structural colour: barbules' (feather), the wing case's multilayer (beetle), the scales' ridges (wing), nacre
   * where a shell is worn (seashell). Default by kind. */
  iridescence?: number;
  /** The structural colour's layer thickness, the hue it reflects face-on: 0 violet-blue, 0.5 green-gold, 1 red-purple.
   * Default by kind. */
  hue?: number;
  /** Feather, wing: which way the feathers or the scales point; horn: the streaks; 0 to 1 of a full turn from the
   * right, 0.25 up, 0.75 down. Default 0.75. */
  direction?: number;
  /** Feather, peacock: vanes split between their barbs at the edges. Default 0.4 (peacock 0.5). */
  ragged?: number;
  /** Feather: dark bars across each feather and fine vermiculation, in the tips' colour (an owl's). Default 0. */
  bars?: number;
  /** Moss: dark, wet hollows; citrus: juice glistening on the sacs. Default 0.5 (moss), 0.7 (citrus). */
  damp?: number;
  /** Moss: shoots dried brown at their tips. Default 0.2. */
  dry?: number;
  /** Lichen: how much of the ground its colonies cover. Default 0.6. */
  cover?: number;
  /** Lichen: fruiting cups (apothecia) on the colonies. Default 0.4. */
  cups?: number;
  /** Coral: 0 separate polyp cups, 1 brain-coral meanders. Default 1. */
  meander?: number;
  /** Beetle: punctures in rows; coral, bone, eggshell: pores. Default 0.5. */
  pores?: number;
  /** Seashell: colour bands following the growth lines; horn: dark and pale streaks. Default 0.6. */
  bands?: number;
  /** Seashell: the radial ribs; horn: growth rings across the grain. Default 0.6 (seashell), 0.3 (horn). */
  ribs?: number;
  /** Wing: scales lost, showing the bare membrane. Default 0.2. */
  loss?: number;
  /** Bone: how much is broken open to the spongy inside. Default 0.4. */
  broken?: number;
  /** Eggshell: brown speckles. Default 0.4. */
  speckles?: number;
  /** Citrus: how many segments, 5 to 16. Default 11. */
  segments?: number;
  /** Light scattered through: horn, eggshell, citrus, moss. Default by kind. */
  translucency?: number;
}

/** What the shader is given (see tsl/nature.ts for the layout): colours, four vec4s and the kind's define; and the
 * lobes three adds (clear coat, sheen), whether a structural colour lobe is added per light, and whether the
 * highlight is drawn out along fibres. */
export interface NatureParams {
  define: string;
  colors: [string, string, string];
  v: [number, number, number, number][];
  clearcoat: number;
  sheen: number;
  lobe: boolean;
  aniso: boolean;
}

// (each kind: its define, features per unit, the two other colours' defaults as colours or multiples of the body
// colour, clear coat, sheen, translucency, iridescence, hue, lobe exponent)
const KIND: Record<NatureKind, [string, number, (string | number)[], number, number, number, number, number, number]> = {
  feather: ['NA_FEATHER', 4, ['#d8d0c0', 0.6], 0, 0.15, 0.1, 0, 0.55, 60],
  moss: ['NA_MOSS', 9, ['#8a6a3a', '#1f2a12'], 0, 0.6, 0.45, 0, 0, 0],
  beetle: ['NA_BEETLE', 9, ['#101408', 0], 0, 0, 0, 1, 0.45, 220],
  lichen: ['NA_LICHEN', 3, ['#b8621e', '#8d8a80'], 0, 0, 0, 0, 0, 0],
  coral: ['NA_CORAL', 3, [0.62, 0.45], 0, 0, 0.25, 0, 0, 0],
  seashell: ['NA_SHELL', 4, ['#7a4a2a', '#e8dcff'], 0.4, 0, 0.15, 0.6, 0.6, 120],
  wing: ['NA_WING', 70, ['#5a5048', '#141210'], 0, 0.25, 0, 1, 0.3, 40],
  horn: ['NA_HORN', 2, [0.35, 1.5], 0.7, 0, 0.5, 0, 0, 0],
  bone: ['NA_BONE', 3, ['#6a3a22', 0.55], 0, 0, 0.3, 0, 0, 0],
  eggshell: ['NA_EGG', 30, ['#6a3a1e', '#7a7068'], 0, 0.15, 0.35, 0, 0, 0],
  citrus: ['NA_CITRUS', 7, ['#f4ead2', '#e8800e'], 0.6, 0, 0.6, 0, 0, 0],
  peacock: ['NA_PEACOCK', 3, ['#c8b890', '#e8d8b0'], 0, 0.1, 0.05, 1, 0.5, 80],
};

const shade = (hex: string, k: number) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');

/** A nature structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function natureParams(s: NatureStructure, color: string, roughness: number): NatureParams {
  const kind = NATURE_KINDS.includes(s.kind) ? s.kind : 'feather';
  const [define, scale, defs, clearcoat, sheen, tl, ir, hue, exp] = KIND[kind];
  const c = defs.map((d, i) => s.colors?.[i] ?? (typeof d === 'string' ? d : shade(color, d || 1))) as [string, string];
  const rest: Record<NatureKind, number[]> = {
    feather: [s.ragged ?? 0.4, s.bars ?? 0], peacock: [s.ragged ?? 0.5], moss: [s.damp ?? 0.5, s.dry ?? 0.2], beetle: [s.pores ?? 0.5],
    lichen: [s.cups ?? 0.4, s.cover ?? 0.6], coral: [s.meander ?? 1, s.pores ?? 0.5], seashell: [s.bands ?? 0.6, s.ribs ?? 0.6],
    wing: [s.loss ?? 0.2], horn: [s.bands ?? 0.6, s.ribs ?? 0.3], bone: [s.broken ?? 0.4, s.pores ?? 0.5],
    eggshell: [s.pores ?? 0.5, s.speckles ?? 0.4], citrus: [s.damp ?? 0.7, s.segments ?? 11],
  };
  const b = [...rest[kind], 0, 0, 0, 0].slice(0, 4) as [number, number, number, number];
  const iri = s.iridescence ?? ir, a = (s.direction ?? 0.75) * 2 * Math.PI;
  const lobe = exp > 0 && iri > 0;
  return {
    define,
    colors: [color, c[0], c[1]],
    v: [[s.scale ?? scale, iri, s.variation ?? 0.5, s.hue ?? hue], b, [roughness, lobe ? iri : 0, exp, s.translucency ?? tl], [Math.cos(a), Math.sin(a), 0, 0]],
    clearcoat: kind === 'citrus' ? clearcoat * (s.damp ?? 0.7) : clearcoat,
    sheen,
    lobe,
    aniso: kind === 'feather' || kind === 'horn' || kind === 'peacock',
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = 'bars variation iridescence hue direction ragged damp dry cover cups meander pores bands ribs loss broken speckles translucency'.split(' ');

/** What is wrong with a nature structure, one line each; empty when it is sound. */
export function validateNature(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (!NATURE_KINDS.includes(s.kind as never)) e.push(`structure.kind must be one of ${NATURE_KINDS.join(', ')}`);
  for (const k of UNIT) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', 0.2, 200)) e.push('structure.scale must be 0.2 to 200');
  if (bad('segments', 5, 16) || (s.segments !== undefined && !Number.isInteger(s.segments))) e.push('structure.segments must be a whole number 5 to 16');
  const c = s.colors;
  if (c !== undefined && !(Array.isArray(c) && c.length <= 2 && c.every((x) => HEX.test(String(x))))) e.push('structure.colors must be one or two #rrggbb colours');
  return e;
}
