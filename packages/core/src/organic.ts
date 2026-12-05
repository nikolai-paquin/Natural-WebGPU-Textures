// The living surfaces of a preset (`structure.type`: "leaf", "petal", "fruit" or "scales"): what their fields mean,
// how they are checked (the validator needs them, so this is in the base entry). Pure: no three.js, no WebGL, so it is
// tested on its own. The shader's numbers are organic/params.ts, the shading tsl/organic.ts; organic/node.ts joins
// them.

import type { SCALE_SHAPES } from './organic/params';

/** A leaf blade: veins, cells, a waxy cuticle, light through it from behind. Values run 0 to 1 unless noted. */
export interface LeafStructure {
  type: 'leaf';
  /** Vein density: 0.2 to 20, default 1 (about seven secondary veins a side on the studio's leaf). */
  scale?: number;
  /** How strongly the secondary and finer veins show (the midrib always does). Default 0.6. */
  veins?: number;
  /** Light carried through the blade from a light behind it. Default 0.7. */
  translucency?: number;
  /** The colour of that light (yellow-green for a fresh leaf). Default #b4d23c. */
  glowColor?: string;
  /** The blade's colour towards its margin. Defaults to surface.color. */
  edgeColor?: string;
  /** The veins' colour (paler than the blade). Defaults to surface.color. */
  veinColor?: string;
  /** Autumn: patchy red, orange and brown spreading in from the margins. Default 0. */
  autumn?: number;
  /** The autumn red or orange. Default #c8401a. */
  autumnColor?: string;
}

/** A petal: velvety, finely veined, coloured from base to edge, translucent. */
export interface PetalStructure {
  type: 'petal';
  /** Vein density: 0.2 to 20, default 1. */
  scale?: number;
  /** Fine parallel veins fanning from the base. Default 0.4. */
  veins?: number;
  translucency?: number;
  /** Default: surface.color. */
  glowColor?: string;
  /** The colour at the petal's outer edge (surface.color is the base's). Defaults to surface.color. */
  edgeColor?: string;
  /** Streaks of streakColor running out from the base. Default 0. */
  streaks?: number;
  /** A sharp band of streakColor round the edge. Default 0. */
  picotee?: number;
  /** The streaks' and picotee's colour. Defaults to edgeColor. */
  streakColor?: string;
  /** Velvet: soft face-on, bright at grazing angles (the conical cells of a rose). Default 0.5. */
  velvet?: number;
  /** The flower's middle on the studio's flower. Default #d8a838. */
  centreColor?: string;
}

/** Fruit skin of one of three kinds. */
export interface FruitStructure {
  type: 'fruit';
  /** citrus: oil-gland pits in a waxy peel; apple: streaked blush and lenticels; plum: a dusty bloom, partly rubbed off. */
  kind: 'citrus' | 'apple' | 'plum';
  /** Feature size: 0.2 to 20, default 1. */
  scale?: number;
  /** Pits (citrus) or lenticel specks (apple, plum). Default 0.5. */
  pores?: number;
  /** Warmth of light scattered just under the skin, past the shadow line. Default 0.3. */
  translucency?: number;
  /** Its colour. Defaults to surface.color. */
  glowColor?: string;
  /** Apple: how much of the skin is blushed. Default 0. */
  blush?: number;
  /** Apple: the blush colour. Default #a01818. */
  blushColor?: string;
  /** Plum, grape: the pale wax bloom's cover. Default 0. */
  bloom?: number;
  /** Its colour. Default #9aa0b8. */
  bloomColor?: string;
  /** The specks' colour. Default #e8d89a. */
  speckColor?: string;
}

/** Scales: overlapping plates with a real height (free edges stand over the scales behind them and shadow them),
 * fish or reptile. Values run 0 to 1 unless noted. The fields after `patchColor` are checked by the organic entry
 * (validateScales), not the base validator. */
export interface ScalesStructure {
  type: 'scales';
  /** Scales per unit: 0.2 to 20, default 1 (about sixteen from pole to pole of the studio's sphere). */
  scale?: number;
  /** Growth rings (circuli) on each scale. Default 0.3. */
  rings?: number;
  /** How dark the hollow is under each free edge. Default 0.5. */
  edge?: number;
  /** Thin-film colour that shifts with the angle of view, differing a little scale to scale. Default 0.6. */
  film?: number;
  /** Silvery mirror of the guanine crystals in the skin: 1 a herring's flank, low a pearly koi, 0 a reptile. Default 0.7. */
  silver?: number;
  /** The colour along the back (surface.color is the belly's). Defaults to surface.color. */
  backColor?: string;
  /** Patches of patchColor, whole scales at a time (koi). Default 0. */
  patches?: number;
  /** Default #e05a14. */
  patchColor?: string;
  /** The scale's outline: `cycloid` (round, fish), `ctenoid` (comb-toothed edge), `ganoid` (thick diamond plates),
   * `keeled` (reptile, a ridge down the middle), `shell` (fan-ribbed), `pointed`. Default cycloid. */
  shape?: (typeof SCALE_SHAPES)[number];
  /** Which way the scales point, degrees: 0 the free edges toward +u (head to tail along the UVs), 90 toward +v,
   * -90 down a sphere or a slab. -180 to 180, default 0. */
  angle?: number;
  /** Per-scale randomness of size, turn, place and lift. Default 0.4. */
  irregularity?: number;
  /** Rows bending and shearing over the body. Default 0.3. */
  flow?: number;
  /** How domed each scale is across its width. Default 0.5. */
  dome?: number;
  /** A ridge down the middle of each scale. Default 0 (0.8 for keeled). */
  keel?: number;
  /** Radial grooves (radii) fanning from each scale's focus, or ribs on a shell scale. Default 0.4. */
  ridges?: number;
  /** Notches along the free edge: fine crenulations, or comb teeth on ctenoid scales. Default 0.4. */
  crenulation?: number;
  /** A thin pale translucent margin along each free edge. Default 0.4. */
  margin?: number;
  /** Rough pitted keratin grain over each plate (reptiles). Default 0. */
  grain?: number;
  /** A clear wet film with its own smoother surface, pooled in the overlaps: sharp bright highlights. 0 dry. Default 0. */
  wetness?: number;
  /** Dark pigment speckles (chromatophores), clustered toward each scale's root. Default 0. */
  speckles?: number;
  /** Their colour. Default #2f3a1c. */
  speckleColor?: string;
  /** The patches laid as bands round the body instead of blotches (a banded snake). Default 0. */
  bands?: number;
  /** Size of the patches: higher makes larger patches. 0.2 to 5, default 1. */
  patchScale?: number;
  /** Rims and free edges worn or coloured in tipColor. Default 0. */
  tipWear?: number;
  /** Default #d8562a. */
  tipColor?: string;
  /** Confines the coloured tips to a band across the body. Default 0. */
  tipBand?: number;
  /** Dark dirt and algae gathered in the overlaps. Default 0. */
  grime?: number;
  /** Default #3b4128. */
  grimeColor?: string;
  /** Dark spots on the back above the lateral line, some drawn into an X (a salmon's). Default 0. */
  spots?: number;
  /** Wavy dark bars across the back, forking and joining (a mackerel's). Default 0. */
  bars?: number;
  /** The spots' and bars' colour. Default #14181c. */
  markColor?: string;
  /** A few scales missing, lifted, chipped or regrown smaller. Default 0. */
  damage?: number;
  /** Streaks of glossy slime over the scales. Default 0. */
  slime?: number;
  /** Scales growing smaller along the body toward +u (toward -u when negative), as toward a fish's tail. -1 to 1, default 0. */
  taper?: number;
  /** Scales broadening into wide plates once round the body (along v), as on a snake's belly side. Default 0. */
  belly?: number;
  /** Patches where the skin is stretched and shows between the scales. Default 0. */
  stretch?: number;
  /** Healed scars across the scales, smooth and pale, and on reptiles patches of dull skin about to be shed. Default 0. */
  scars?: number;
  /** Large armoured plates of mixed size in uneven, overlapping rows among the scales, with chipped rims. Default 0. */
  plates?: number;
  /** Each scale seated at its own slight tilt, so each catches the light differently. Default 0. */
  tilt?: number;
  /** Rows that split and merge here and there (pairs of dislocations in the lattice). Default 0. */
  dislocations?: number;
  /** Scales growing smaller across the body toward +v (toward -v when negative), as toward a fish's belly; with
   * taper, both at once. -1 to 1, default 0. */
  grade?: number;
  /** Each scale its own tone and hue, lighter and darker in slow patches; regrown scales plain and pale. Default 0. */
  mottle?: number;
}

export type OrganicStructure = LeafStructure | PetalStructure | FruitStructure | ScalesStructure;
export const ORGANICS = ['leaf', 'petal', 'fruit', 'scales'] as const;
export const FRUITS = ['citrus', 'apple', 'plum'] as const;

const HEX = /^#[0-9a-f]{6}$/i;
const UNITS: Record<string, string[]> = {
  leaf: ['veins', 'translucency', 'autumn'],
  petal: ['veins', 'translucency', 'streaks', 'picotee', 'velvet'],
  fruit: ['pores', 'translucency', 'blush', 'bloom'],
  scales: ['rings', 'edge', 'film', 'silver', 'patches'],
};
const COLOURS: Record<string, string[]> = {
  leaf: ['glowColor', 'edgeColor', 'veinColor', 'autumnColor'],
  petal: ['glowColor', 'edgeColor', 'streakColor', 'centreColor'],
  fruit: ['glowColor', 'blushColor', 'bloomColor', 'speckColor'],
  scales: ['backColor', 'patchColor'],
};

/** What is wrong with a leaf, petal, fruit or scales structure, one line each; empty when it is sound. */
export function validateOrganic(s: Record<string, unknown>): string[] {
  const e: string[] = [], type = String(s.type);
  for (const k of UNITS[type] ?? []) { const v = s[k]; if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 1)) e.push(`structure.${k} must be 0 to 1`); }
  const sc = s.scale;
  if (sc !== undefined && (typeof sc !== 'number' || !(sc >= 0.2 && sc <= 20))) e.push('structure.scale must be 0.2 to 20');
  for (const k of COLOURS[type] ?? []) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  if (type === 'fruit' && !FRUITS.includes(s.kind as (typeof FRUITS)[number])) e.push(`structure.kind must be one of ${FRUITS.join(', ')}`);
  return e;
}
