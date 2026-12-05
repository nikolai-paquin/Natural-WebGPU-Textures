// A glass, crystal, wax or ice structure as the numbers tsl/lucent.ts reads, defaults filled in. Pure: no three.js.
import type { LucentStructure, GlassStructure } from '../lucent';
import { cutOf, type Cut } from './cut';

/** What the shader is given: a tint colour (#rrggbb), four groups of four numbers laid out as tsl/lucent.ts reads
 * them, and the built-in layers to switch on. */
export interface LucentParams {
  /** The tip colour (crystal) or glow colour (wax); the attenuation colour otherwise. */
  tint: string;
  /** scale, bubbles, cloud, cracks */
  a: [number, number, number, number];
  /** veils, inclusions, facets, facetSize */
  b: [number, number, number, number];
  /** frost, waviness, tip, frost patches (ice) */
  c: [number, number, number, number];
  /** glow, wrap, clarity (0 opaque, 1 see-through), 0 */
  d: [number, number, number, number];
  /** Thin-film iridescence to switch on, 0 for none. */
  film: number;
  /** A haze of sheen on the surface, 0 for none. */
  bloom: number;
  /** Glass's newer parts (tsl/glass.ts): the defines, two vec4s (uLcE, uLcF) and five colours (uLcK0..4). */
  ex?: { defines: string[]; v: number[][]; colors: string[] };
  /** A crystal on a cut stone's shape: the cut's faces and axis (lucent/cut.ts), its silk and colour zoning. */
  cut?: Cut & { silk: number; zoning: number };
}

// (glass's newer parts: each field and the define that compiles its code in; frost joins them only beside another)
const GX: [keyof GlassStructure, string][] = [['flutes', 'LC_FLUTES'], ['cracks', 'LC_CRACK'], ['stain', 'LC_STAIN'], ['dichroic', 'LC_DICHRO'], ['droplets', 'LC_DROPS'], ['rime', 'LC_RIME'], ['soap', 'LC_SOAP']];
function glassEx(s: GlassStructure, depth: boolean): LucentParams['ex'] {
  const on = (k: keyof GlassStructure) => ((s[k] as number) ?? 0) > 0;
  const defines = GX.filter(([k]) => on(k)).map(([, d]) => d);
  // (a frosted glass with a depth block is drawn with the layer too, its etched pits as fine relief)
  if (!defines.length && !(on('frost') && depth)) return undefined;
  if (on('frost')) defines.push('LC_FROST');
  const sc = s.stainColors?.length ? s.stainColors : ['#b8202c', '#1f4fa8', '#e0a81c', '#2f8a48'];
  return {
    defines: ['LC_X', ...defines],
    v: [[s.flutes ?? 0, s.fluteSize ?? 16, s.cracks ?? 0, s.crackSize ?? 4], [s.stain ?? 0, s.stainSize ?? 2.5, s.dichroic ?? 0, 180 + 420 * (s.dichroicThickness ?? 0.5)],
      [s.droplets ?? 0, s.dropletSize ?? 8, s.runs ?? 0.3, s.rime ?? 0], [s.rimeSize ?? 1.5, s.soap ?? 0, 150 + 900 * (s.soapThickness ?? 0.5), 0]],
    colors: [0, 1, 2, 3].map((i) => sc[i % sc.length]).concat(s.cameColor ?? '#4a4a4c'),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
/** What is wrong with glass's newer fields, one line each (the base's validateLucent checks the older ones). */
export function validateGlassEx(s: Record<string, unknown>): string[] {
  if (s.type !== 'glass') return [];
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  for (const k of ['flutes', 'cracks', 'stain', 'dichroic', 'dichroicThickness', 'droplets', 'runs', 'rime', 'soap', 'soapThickness']) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  for (const [k, lo, hi] of [['fluteSize', 2, 80], ['crackSize', 0.5, 40], ['stainSize', 0.5, 20], ['dropletSize', 1, 60], ['rimeSize', 0.3, 10]] as const) if (bad(k, lo, hi)) e.push(`structure.${k} must be ${lo} to ${hi}`);
  if (s.cameColor !== undefined && !HEX.test(String(s.cameColor))) e.push('structure.cameColor must be a #rrggbb colour');
  const c = s.stainColors;
  if (c !== undefined && !(Array.isArray(c) && c.length >= 1 && c.length <= 4 && c.every((x) => HEX.test(String(x))))) e.push('structure.stainColors must be one to four #rrggbb colours');
  return e;
}

/** A light-carrying structure as shader inputs, filling in the defaults. `color` and `attenuation` are the surface's;
 * `shape` is the preset's specimen (a crystal on `gem` or `gem-step` is drawn as a cut stone). */
export function lucentParams(s: LucentStructure, color: string, attenuation = color, depth = false, shape?: string): LucentParams {
  const scale = s.scale ?? 2;
  if (s.type === 'glass') {
    return { tint: attenuation, a: [scale, s.bubbles ?? 0, 0, 0], b: [0, 0, 0, 4], c: [s.frost ?? 0, s.waviness ?? 0, 0, 0], d: [0, 0, 1, 0], film: 0, bloom: 0, ex: glassEx(s, depth) };
  }
  if (s.type === 'crystal') {
    const cut = cutOf(shape);
    return {
      tint: s.tipColor ?? attenuation, a: [scale, 0, 0, s.feathers ?? 0], b: [s.veils ?? 0, s.inclusions ?? 0, s.facets ?? 0, s.facetSize ?? 4],
      c: [0, 0, s.tip ?? 0, 0], d: [0, 0, 1, 0], film: s.film ?? 0, bloom: 0,
      ...(cut ? { cut: { ...cut, silk: s.silk ?? 0, zoning: s.zoning ?? 0 } } : {}),
    };
  }
  if (s.type === 'wax') {
    return {
      tint: s.glowColor ?? color, a: [scale, 0, 0, 0], b: [0, s.inclusions ?? 0, 0, 4], c: [0, 0, 0, 0],
      d: [s.glow ?? 0.5, s.wrap ?? 0.5, s.clarity ?? 0, 0], film: 0, bloom: s.bloom ?? 0,
    };
  }
  return { tint: attenuation, a: [scale, s.bubbles ?? 0.4, s.cloud ?? 0.5, s.cracks ?? 0.3], b: [0, 0, 0, 4], c: [0, 0, 0, s.frost ?? 0], d: [0, 0, 1, 0], film: 0, bloom: 0 };
}
