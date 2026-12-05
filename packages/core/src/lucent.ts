// The light-carrying solids of a preset (`structure.type`: "glass", "crystal", "wax" or "ice"): what their fields
// mean and how they are checked (the validator needs them, so this is in the base entry). Pure: no three.js, no WebGL,
// so it is tested on its own. The shader's numbers are lucent/params.ts, the shading tsl/lucent.ts; lucent/node.ts
// joins them.

/** Glass: clear or tinted, blown or frosted. Values run 0 to 1 unless noted. */
export interface GlassStructure {
  type: 'glass';
  /** Size of the bubbles and the waviness: features per unit, 0.2 to 20. Default 2. */
  scale?: number;
  /** Frosted finish: the light through it and off it blurred (sandblasted or tumbled). Default 0. */
  frost?: number;
  /** Seeds: small trapped bubbles. Default 0. */
  bubbles?: number;
  /** Gentle unevenness of a hand-blown surface. Default 0. */
  waviness?: number;
  // The fields below are drawn and checked by the lucent entry (tsl/glass.ts, lucent/params.ts), not the base; with
  // them the glass takes the depth and wear blocks.
  /** Flutes: half-round reeds pressed into the face, running up it. Default 0. */
  flutes?: number;
  /** Reeds per unit, 2 to 80. Default 16. */
  fluteSize?: number;
  /** Cracks: a network of cracks through the glass, each a plane that flashes in the light. Default 0. */
  cracks?: number;
  /** Shards per unit, 0.5 to 40. Default 4. */
  crackSize?: number;
  /** Stained glass: pieces of coloured glass held in lead cames. Default 0. */
  stain?: number;
  /** Pieces per unit, 0.5 to 20. Default 2.5. */
  stainSize?: number;
  /** One to four colours for the pieces. */
  stainColors?: string[];
  /** The lead's colour. Default #4a4a4c. */
  cameColor?: string;
  /** Dichroic: a coating of thin layers that reflects one colour and passes the rest. Default 0. */
  dichroic?: number;
  /** The coating's optical thickness, 0 to 1: the colour it reflects, blue to red, then paler. Default 0.5. */
  dichroicThickness?: number;
  /** Condensation: drops standing on the pane as lenses among a mist of fine ones. Default 0. */
  droplets?: number;
  /** Large drops per unit, 1 to 60. Default 8. */
  dropletSize?: number;
  /** How many drops have run down, leaving clear trails. Default 0.3. */
  runs?: number;
  /** Fern frost: ice dendrites branching over the pane. Default 0. */
  rime?: number;
  /** Fern seeds per unit, 0.3 to 10. Default 1.5. */
  rimeSize?: number;
  /** A soap film: thin-film colours, draining to black at the top. Use with ior 1 and transmission 1. Default 0. */
  soap?: number;
  /** The film's thickness, 0 to 1 (about 150 to 1050 nm at the bottom). Default 0.5. */
  soapThickness?: number;
}

/** Crystal: facets, fire, veils and a deeper colour towards the tips. */
export interface CrystalStructure {
  type: 'crystal';
  scale?: number;
  /** How strongly a smooth shape is cut into flat facets. Default 0. */
  facets?: number;
  /** Facets per unit of direction, 1 to 12. Default 4. */
  facetSize?: number;
  /** Faint cloudy planes inside. Default 0. */
  veils?: number;
  /** Small dark inclusions. Default 0. */
  inclusions?: number;
  /** A thin-film rainbow on the faces. Default 0. */
  film?: number;
  /** How much deeper the colour is towards the tips (away from the shape's middle). Default 0. */
  tip?: number;
  /** The colour light takes on at the tips. Defaults to surface.attenuationColor. */
  tipColor?: string;
  /** Feathers: healed fractures inside that flash as the stone turns. Default 0. */
  feathers?: number;
  // The two below are drawn on the cut stones only (the `gem` and `gem-step` shapes; lucent/cut.ts).
  /** Silk: fine needles of rutile in three directions across the stone, a soft sheen inside. Default 0. */
  silk?: number;
  /** Colour zoning: bands of deeper and paler colour seen through the stone. Default 0. */
  zoning?: number;
}

/** Wax: light scattered through the body, glowing where it is thin. */
export interface WaxStructure {
  type: 'wax';
  scale?: number;
  /** Strength of the light carried through thin parts and edges. Default 0.5. */
  glow?: number;
  /** The colour of that light (deeper than the surface, as it has travelled further). Defaults to surface.color. */
  glowColor?: string;
  /** How far diffuse light wraps past the shadow line. Default 0.5. */
  wrap?: number;
  /** A soft haze on the surface, as on a candle. Default 0. */
  bloom?: number;
  /** How much one sees into it: 0 opaque wax, 1 clear resin. Default 0. */
  clarity?: number;
  /** Small dark specks inside (resin). Default 0. */
  inclusions?: number;
}

/** Ice: a clear rind round a cloudy core, bubble streaks, cracks and frost. */
export interface IceStructure {
  type: 'ice';
  scale?: number;
  /** Whiteness towards the middle. Default 0.5. */
  cloud?: number;
  /** Trapped bubbles, drawn out in streaks. Default 0.4. */
  bubbles?: number;
  /** Bright internal cracks. Default 0.3. */
  cracks?: number;
  /** Frosted patches on the surface (the rest is wet). Default 0. */
  frost?: number;
}

export type LucentStructure = GlassStructure | CrystalStructure | WaxStructure | IceStructure;
export const LUCENTS = ['glass', 'crystal', 'wax', 'ice'] as const;

const HEX = /^#[0-9a-f]{6}$/i;
const UNITS: Record<string, string[]> = {
  glass: ['frost', 'bubbles', 'waviness'],
  crystal: ['facets', 'veils', 'inclusions', 'film', 'tip', 'silk', 'feathers', 'zoning'],
  wax: ['glow', 'wrap', 'bloom', 'clarity', 'inclusions'],
  ice: ['cloud', 'bubbles', 'cracks', 'frost'],
};
const COLOURS: Record<string, string[]> = { glass: [], crystal: ['tipColor'], wax: ['glowColor'], ice: [] };

/** What is wrong with a glass, crystal, wax or ice structure, one line each; empty when it is sound. */
export function validateLucent(s: Record<string, unknown>): string[] {
  const e: string[] = [], type = String(s.type);
  for (const k of UNITS[type] ?? []) { const v = s[k]; if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 1)) e.push(`structure.${k} must be 0 to 1`); }
  const range = (k: string, lo: number, hi: number) => { const v = s[k]; if (v !== undefined && (typeof v !== 'number' || !(v >= lo && v <= hi))) e.push(`structure.${k} must be ${lo} to ${hi}`); };
  range('scale', 0.2, 20);
  if (type === 'crystal') range('facetSize', 1, 12);
  for (const k of COLOURS[type] ?? []) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  return e;
}
