// Paint, weather and made surfaces (`structure.type` "coating"): what their fields mean, how they are checked, and the
// numbers tsl/coating.ts reads. Pure: no three.js. Kept in the coating entry, validator included (registered with the
// structure, so the base entry carries none of it).

/** What the surface is: see tsl/coating.ts for each one's make and its sources. */
export const COATING_KINDS = ['impasto', 'lacquer', 'enamel', 'snow', 'mud', 'peel', 'rust', 'limewash', 'softtouch', 'rubber', 'carbon', 'neoprene'] as const;
export type CoatingKind = (typeof COATING_KINDS)[number];

/** A coat, a weathering or a made surface. `surface.color` is the body colour (the paint, the lacquer, the snow, the
 * mud, the rust, the rubber), `surface.roughness` its own. Values 0 to 1 unless noted; each field is read only by the
 * kinds named. */
export interface CoatingStructure {
  type: 'coating';
  kind: CoatingKind;
  /** Features per unit, 0.2 to 200: strokes, patches, grains, plates, flakes, pits, studs, tows, wales. Default by kind. */
  scale?: number;
  /** How much neighbouring strokes, plates or tows differ (and the paints' mixing, impasto). Default 0.5. */
  variation?: number;
  /** Two more colours, by kind: impasto the second and third paints; lacquer the undercoat and the flakes; enamel the
   * metal ground and the bare steel; snow the blue of its hollows; mud wet mud; peeling paint the wood below; rust
   * the bare steel and the dark scale; limewash the wall; rubber its bloom; carbon fibre the second tow; neoprene
   * the heather yarn. */
  colors?: string[];
  /** Impasto: the painter's main direction, 0 to 1 of a half turn. Default 0.15. */
  direction?: number;
  /** Impasto: the share of strokes laid with a palette knife rather than a brush. Default 0.25. */
  knife?: number;
  /** Lacquer: fine polishing marks. Default 0.3. */
  marks?: number;
  /** Lacquer: gold flakes deep in the coat (nashiji). Default 0. */
  flakes?: number;
  /** Lacquer: how deep the flakes lie, how far they shift under the face. Default 0.5. */
  flakeDepth?: number;
  /** Enamel: 0 opaque enamel, 1 clear enamel over an engine-turned metal ground. Default 0. */
  ground?: number;
  /** Enamel: the face's faint ripple (orange peel). Default 0.4. */
  ripple?: number;
  /** Snow: how deep the drifts swell; snow, mud: (see each). Default 0.5. */
  drift?: number;
  /** Snow: wind ripples across the drifts. Default 0.3. */
  ripples?: number;
  /** Snow: grains that glint in a light; lacquer: the flakes' glint. Default 0.6. */
  sparkle?: number;
  /** Mud: how wide the drying cracks open. Default 0.5. */
  cracks?: number;
  /** Mud: water in the cracks and hollows. Default 0.4. */
  wetness?: number;
  /** Mud: how far the plates curl up at their rims; peeling paint: how far the flakes lift. Default 0.5. */
  curl?: number;
  /** Peeling paint: how much of the paint has gone. Default 0.4. */
  peeled?: number;
  /** Rust: how far each bloom has spread round its pit; rubber: its whitish bloom. Default 0.5 (rust), 0.3 (rubber). */
  bloom?: number;
  /** Rust: how deep the pits are. Default 0.5. */
  pits?: number;
  /** Limewash: how strongly the brush strokes show. Default 0.5. */
  strokes?: number;
  /** Limewash: how much of the wall shows through where it is thin. Default 0.4. */
  showThrough?: number;
  /** Rubber: raised studs, 0 for a plain sheet. Default 0. */
  studs?: number;
  /** Carbon fibre: how strongly each tow's highlight is drawn out along it. Default 0.8. */
  lustre?: number;
  /** Neoprene: the foam's soft swells under the knit. Default 0.4. */
  foam?: number;
}

/** What the shader is given (see tsl/coating.ts for the layout): colours, three vec4s and the kind's define; and the
 * lobes three adds (clear coat, sheen), the diffuse wrap, and whether a glint is added per light. */
export interface CoatingParams {
  define: string;
  colors: [string, string, string];
  v: [number, number, number, number][];
  clearcoat: number;
  sheen: number;
  glint: boolean;
}

// (each kind: its define, features per unit, the two other colours' defaults as multiples of the body colour or as
// colours, clear coat, sheen, the diffuse wrap, glint exponent)
const KIND: Record<CoatingKind, [string, number, (string | number)[], number, number, number, number]> = {
  impasto: ['CO_IMPASTO', 5, ['#c9a23a', '#2f4f7a'], 0, 0, 0, 0],
  lacquer: ['CO_LACQUER', 3, ['#a3271c', '#d8b25a'], 1, 0, 0, 600],
  enamel: ['CO_ENAMEL', 3, ['#d9d9d6', '#1b1c1e'], 0.6, 0, 0, 300],
  snow: ['CO_SNOW', 4, ['#8fb2d6', 0], 0, 0, 0.55, 900],
  mud: ['CO_MUD', 4, [0.45, 0], 0, 0, 0, 0],
  peel: ['CO_PEEL', 6, ['#8a8174', 0], 0, 0, 0, 0],
  rust: ['CO_RUST', 5, ['#6e7276', '#3a1d10'], 0, 0, 0, 0],
  limewash: ['CO_LIME', 2, [0.7, 0], 0, 0, 0.2, 0],
  softtouch: ['CO_SOFT', 120, [1, 0], 0, 0.7, 0.1, 0],
  rubber: ['CO_RUBBER', 6, ['#8c8a86', 0], 0, 0.25, 0, 0],
  carbon: ['CO_CARBON', 12, [1.3, 0], 1, 0, 0, 0],
  neoprene: ['CO_NEO', 40, [0.6, 0], 0, 0.5, 0.15, 0],
};

const shade = (hex: string, k: number) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');

/** A coating structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function coatingParams(s: CoatingStructure, color: string, roughness: number): CoatingParams {
  const kind = COATING_KINDS.includes(s.kind) ? s.kind : 'impasto';
  const [define, scale, defs, clearcoat, sheen, wrap, exp] = KIND[kind];
  const c = defs.map((d, i) => s.colors?.[i] ?? (typeof d === 'string' ? d : shade(color, d || 1))) as [string, string];
  const first: Record<CoatingKind, number> = {
    impasto: s.direction ?? 0.15, lacquer: s.marks ?? 0.3, enamel: 0, snow: s.drift ?? 0.5, mud: s.cracks ?? 0.5,
    peel: s.peeled ?? 0.4, rust: s.bloom ?? 0.5, limewash: s.strokes ?? 0.5, softtouch: 0, rubber: s.studs ?? 0,
    carbon: 0, neoprene: s.foam ?? 0.4,
  };
  const rest: Record<CoatingKind, number[]> = {
    impasto: [s.knife ?? 0.25], lacquer: [s.flakes ?? 0, s.flakeDepth ?? 0.5], enamel: [s.ground ?? 0, s.ripple ?? 0.4],
    snow: [0, s.ripples ?? 0.3], mud: [s.wetness ?? 0.4, 0, s.curl ?? 0.5], peel: [s.curl ?? 0.5, 0.5],
    rust: [s.pits ?? 0.5], limewash: [s.showThrough ?? 0.4], softtouch: [], rubber: [s.bloom ?? 0.3],
    carbon: [s.lustre ?? 0.8], neoprene: [],
  };
  const b = [...rest[kind], 0, 0, 0, 0].slice(0, 4) as [number, number, number, number];
  const glint = kind === 'snow' ? s.sparkle ?? 0.6 : kind === 'lacquer' ? (s.flakes ?? 0) * (s.sparkle ?? 0.6) * 3 : kind === 'enamel' ? (s.ground ?? 0) * 1.5 : 0;
  return {
    define,
    colors: [color, c[0], c[1]],
    v: [[s.scale ?? scale, 0, s.variation ?? 0.5, first[kind]], b, [roughness, glint, exp, wrap]],
    clearcoat,
    sheen,
    glint: glint > 0,
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = 'variation direction knife marks flakes flakeDepth ground ripple drift ripples sparkle cracks wetness curl peeled bloom pits strokes showThrough studs lustre foam'.split(' ');

/** What is wrong with a coating structure, one line each; empty when it is sound. */
export function validateCoating(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (!COATING_KINDS.includes(s.kind as never)) e.push(`structure.kind must be one of ${COATING_KINDS.join(', ')}`);
  for (const k of UNIT) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', 0.2, 200)) e.push('structure.scale must be 0.2 to 200');
  const c = s.colors;
  if (c !== undefined && !(Array.isArray(c) && c.length <= 2 && c.every((x) => HEX.test(String(x))))) e.push('structure.colors must be one or two #rrggbb colours');
  return e;
}
