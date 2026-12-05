// What the living entries share that is not shader code: the numbers a kind is drawn with (LivingParams), filled in
// from a structure and its kind's make, and the checks every kind's fields share. Pure: no three.js, so an entry's
// params and validator cost the base nothing, and the WebGPU harness (node.ts) reads them as V1's (material.ts) did.

/** What an entry gives the harness for one material (its params function fills it in from the preset). */
export interface LivingParams {
  /** The kind's define, as LV_<KIND>. */
  define: string;
  /** Read in the mesh's UVs rather than the object's own coordinates. */
  uv: boolean;
  /** uLvA to uLvD. */
  v: [number, number, number, number][];
  /** uLvK0 to uLvK3. */
  colors: [string, string, string, string];
  clearcoat: number;
  /** three's sheen lobe (fuzz, bloom): its strength and colour. */
  sheen: number;
  sheenColor: string;
  /** Diffuse light wrapped past the shadow line: light scattered through. */
  wrap: number;
  /** The highlight drawn out along fibres. */
  aniso: boolean;
  /** The kind cuts its own outline (lvCut). */
  cut: boolean;
  /** Grains that glint, one sharp lobe per light (the ground entries: sand, salt, snow): the kind's GLSL then declares
   * `vec3 lvGn` (the facet's normal, object space), and `vec3 lvFlash(vec3 L, vec3 V)`, view space. */
  glint?: boolean;
  /** Light carried through the body and out again, coloured (caramel, jelly, honey, butter): the kind's GLSL then
   * declares `vec3 lvGlowK`, the colour and strength of what comes through at this pixel, set in lvColour. */
  glow?: boolean;
  /** A clear coat whose gloss varies pixel by pixel (scuffed, smudged, worn): the kind's GLSL then declares
   * `vec2 lvCoat`, the coat's strength as a share of its own and the roughness added to it, set in lvColour. */
  coat?: boolean;
  /** See-through in places (a dragonfly's membrane, a jellyfish's bell): the kind's GLSL then declares
   * `float lvAlpha`, how opaque the body is at this pixel, set in lvColour; what the surface reflects stays. */
  alpha?: boolean;
  /** A body one sees into (polished rose quartz, moonstone, fluorite, glacier ice, icicles, silicone): the kind's GLSL then sets `vec4 lvClear` in
   * lvColour, the colour light takes on through the body and how much of it is seen through (0 to 1). */
  clear?: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** The checks every living kind shares: its kind among `kinds`, the 0-to-1 fields, scale's range and up to three
 * extra colours. One line per problem. */
export function validateLiving(s: Record<string, unknown>, kinds: readonly string[], unit: string[], scale: [number, number]): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (!kinds.includes(s.kind as string)) e.push(`structure.kind must be one of ${kinds.join(', ')}`);
  for (const k of unit) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', scale[0], scale[1])) e.push(`structure.scale must be ${scale[0]} to ${scale[1]}`);
  const c = s.colors;
  if (c !== undefined && !(Array.isArray(c) && c.length <= 3 && c.every((x) => HEX.test(String(x))))) e.push('structure.colors must be one to three #rrggbb colours');
  if (s.fuzzColor !== undefined && !HEX.test(String(s.fuzzColor))) e.push('structure.fuzzColor must be a #rrggbb colour');
  return e;
}

/** A colour scaled by k (clamped), for defaults given as a share of the body colour. */
export const shade = (hex: string, k: number) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');

/** One kind's make: its define, whether it is read in the UVs, features per unit, its three other colours (a #rrggbb,
 * or a multiple of the body colour), clear coat, sheen, translucency, whether fibres draw the highlight out, whether
 * it cuts its own outline, and up to four fields of its own with their defaults (packed into uLvB in order). */
export interface KindMake { d: string; uv?: boolean; k: number; c: (string | number)[]; cc?: number; sh?: number; tl?: number; an?: boolean; cut?: boolean; f?: [string, number][] }

/** A living structure as shader inputs, defaults filled in from the kind's make. `color` and `roughness` are the
 * surface's. Read by every kind: scale, variation, colors, direction (0 to 1 of a turn from the right) and
 * translucency. */
export function livingParams(s: Record<string, unknown>, color: string, roughness: number, make: KindMake): LivingParams {
  const n = (k: string, d: number) => (typeof s[k] === 'number' ? (s[k] as number) : d);
  const given = (s.colors as string[] | undefined) ?? [];
  const c = [0, 1, 2].map((i) => given[i] ?? (typeof make.c[i] === 'string' ? (make.c[i] as string) : shade(color, (make.c[i] as number) ?? 1)));
  const f = [...(make.f ?? []).map(([k, d]) => n(k, d)), 0, 0, 0, 0].slice(0, 4) as [number, number, number, number];
  const a = n('direction', 0.75) * 2 * Math.PI, tl = n('translucency', make.tl ?? 0);
  return {
    define: make.d, uv: !!make.uv,
    v: [[n('scale', make.k), n('variation', 0.5), 0, 0], f, [roughness, tl, 0, 0], [Math.cos(a), Math.sin(a), 0, 0]],
    colors: [color, c[0], c[1], c[2]],
    clearcoat: make.cc ?? 0, sheen: make.sh ?? 0, sheenColor: typeof s.fuzzColor === 'string' ? s.fuzzColor : c[2], wrap: tl, aniso: !!make.an, cut: !!make.cut,
  };
}
