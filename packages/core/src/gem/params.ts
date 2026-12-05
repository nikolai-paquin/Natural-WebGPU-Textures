// Gems and shell (`structure.type` "gem"): what their fields mean, how they are checked, and the numbers tsl/gem.ts
// reads. Pure: no three.js. Kept in the gem entry, validator included (registered with the structure, so the base
// entry carries none of it).

/** How the stone or shell makes its colour change with the light: see tsl/gem.ts. */
export const GEM_KINDS = ['nacre', 'opal', 'labradorite', 'chatoyant', 'malachite', 'pearl', 'agate'] as const;

/** A gem or a shell. `surface.color` is the body colour, `surface.roughness` the polished face's. Values 0 to 1 unless noted. */
export interface GemStructure {
  type: 'gem';
  /** `nacre` (mother of pearl, abalone: stacked layers, iridescent in bands), `opal` (play of colour in domains),
   * `labradorite` (schiller: a flash from thin lamellae at one angle), `chatoyant` (tiger's eye: a band of light
   * across fibres), `malachite` (concentric bands, silky), `pearl` (orient over a soft lustre) or `agate` (fortification bands round a quartz-lined hollow, no flash). Default nacre. */
  kind?: (typeof GEM_KINDS)[number];
  /** How large the bands and stripes are: features per unit, 0.2 to 20. Default 2. */
  scale?: number;
  /** Strength of the light-dependent colour: the iridescence, play of colour, schiller, chatoyant band or orient. Default 0.7. */
  play?: number;
  /** How narrow that flash is: 0 broad and soft, 1 a sharp glint that only shows at the right angle. Default 0.5. */
  sharpness?: number;
  /** Where the colours sit: the thickness of the layers (nacre, labradorite, pearl) or the spacing of opal's spheres,
   * from 0 thin (blue, violet) to 1 thick (red, then pale higher orders). Default 0.5. */
  film?: number;
  /** How widely the thickness or spacing varies from band to band and domain to domain: more hues at once. Default 0.5. */
  spread?: number;
  /** How far the layers or domains are tilted from the face: the flashes spread wider over it. Default 0.5. */
  tilt?: number;
  /** Strength of the banding: growth bands, malachite's rings, tiger's eye's stripes, labradorite's twin stripes. Default 0.5. */
  bands?: number;
  /** The other band colour (pearl: the overtone at the rim). Default a darker body colour. */
  bandColor?: string;
  /** How far the bands wander and fold. Default 0.5. */
  warp?: number;
  /** Domains per unit, 0.5 to 60: opal's patches of colour, labradorite's crystals, malachite's clusters. Default 6. */
  domains?: number;
  /** Light carried into the body and back out past the shadow line and through thin edges. Default 0.2. */
  translucency?: number;
  /** 0 a natural face (growth ridges, lumps), 1 cut and polished. Default 0.8. */
  polish?: number;
  /** Dark inclusions: labradorite's needles, an opal's matrix, specks. Default 0. */
  inclusions?: number;
  inclusionColor?: string;
}

/** What the shader is given (see tsl/gem.ts for the layout): colours, four vec4s and the kind's define. */
export interface GemParams {
  colors: [string, string, string];
  v: [number, number, number, number][];
  define: string;
  /** A soft sheen at the rim (pearl's overtone), 0 for none. */
  sheen: number;
}

// (each kind's define, and its film thickness or sphere spacing range in nanometres: optical path n d)
const KIND: Record<string, [string, number, number]> = {
  nacre: ['GM_NACRE', 280, 820], opal: ['GM_OPAL', 150, 270], labradorite: ['GM_LAB', 100, 180],
  chatoyant: ['GM_FIBRE', 0, 0], malachite: ['GM_MALA', 0, 0], pearl: ['GM_PEARL', 300, 760], agate: ['GM_AGATE', 0, 0],
};

const darker = (hex: string) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.55).toString(16).padStart(2, '0')).join('');

/** A gem structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function gemParams(s: GemStructure, color: string, roughness: number): GemParams {
  const kind = s.kind ?? 'nacre', [define, lo, hi] = KIND[kind] ?? KIND.nacre;
  const film = s.film ?? 0.5, spread = s.spread ?? 0.5, sharp = s.sharpness ?? 0.5;
  // (the flash lobe's exponent: a power of the cosine to the layers, 3 to about 250; fibres a little broader)
  const exp = 3 + 247 * sharp * sharp * (define === 'GM_FIBRE' || define === 'GM_MALA' ? 0.5 : 1);
  return {
    colors: [color, s.bandColor ?? darker(color), s.inclusionColor ?? '#16181a'],
    v: [
      [s.scale ?? 2, s.play ?? 0.7, exp, lo + (hi - lo) * film],
      [(hi - lo || 300) * spread * 0.5, s.bands ?? 0.5, s.warp ?? 0.5, s.domains ?? 6],
      [s.translucency ?? 0.2, s.polish ?? 0.8, s.inclusions ?? 0, roughness],
      [s.tilt ?? 0.5, 0, 0, 0],
    ],
    define,
    sheen: kind === 'pearl' ? 0.6 * (s.bands ?? 0.5) : 0,
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = 'play sharpness film spread tilt bands warp translucency polish inclusions'.split(' ');

/** What is wrong with a gem structure, one line each; empty when it is sound. */
export function validateGem(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (s.kind !== undefined && !GEM_KINDS.includes(s.kind as never)) e.push(`structure.kind must be one of ${GEM_KINDS.join(', ')}`);
  for (const k of UNIT) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', 0.2, 20)) e.push('structure.scale must be 0.2 to 20');
  if (bad('domains', 0.5, 60)) e.push('structure.domains must be 0.5 to 60');
  for (const k of ['bandColor', 'inclusionColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  return e;
}
