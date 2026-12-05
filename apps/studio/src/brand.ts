// Brand colour: a whole material moved to a given colour while staying believable, not tinted flat. The material's
// dominant colour is moved to the target, and every other colour of the preset (found through the schema's colour
// fields, and the colours written inside its text fields, such as a tartan's sett) is moved the same way: the same turn
// of hue, a proportionate change of lightness and of chroma. So a darker vein stays as much darker, a warmer grout as
// much warmer, a sheen as much paler, relative to the body, as they were.
//
// The arithmetic is in OKLab (Björn Ottosson, "A perceptual color space for image processing", 2020), whose lightness
// and hue follow what the eye sees closely enough that a turn of hue keeps lightness and a scale of chroma keeps hue.
// Implemented from the matrices and the cube-root step the article publishes (sRGB to linear, linear to LMS, cube
// root, LMS' to Lab, and back). No third-party code.
//
// Pure (the schema only): the studio measures the dominant colour from the material's own colour map (media.ts) and
// runs this; the tests run it on presets.
import { fields, get, set, type Field } from '../../../packages/schema/src/index';
import type { MaterialPreset } from '@natural-textures/core/all';

export type Lab = [number, number, number];
const HEX = /^#?([0-9a-f]{6})$/i;

// ---- sRGB <-> OKLab (Ottosson 2020) ----
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** Linear sRGB (0..1) to OKLab. */
export function linearToLab([r, g, b]: [number, number, number]): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** OKLab to linear sRGB (unclamped: outside 0..1 where the colour is out of the sRGB gamut). */
export function labToLinear([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export function hexToLab(hex: string): Lab {
  const m = HEX.exec(hex);
  if (!m) throw new Error(`"${hex}" is not a #rrggbb colour`);
  const n = parseInt(m[1], 16);
  return linearToLab([(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => toLinear(c / 255)) as [number, number, number]);
}
const inGamut = (c: [number, number, number]) => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);
/** OKLab to #rrggbb. Out of the sRGB gamut, the chroma is reduced (hue and lightness kept) until it fits. */
export function labToHex(lab: Lab): string {
  let [L, a, b] = lab;
  L = Math.min(1, Math.max(0, L));
  let rgb = labToLinear([L, a, b]);
  if (!inGamut(rgb)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (inGamut(labToLinear([L, a * k, b * k]))) lo = k; else hi = k; }
    rgb = labToLinear([L, a * lo, b * lo]);
  }
  return '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c))))) * 255).toString(16).padStart(2, '0')).join('');
}
/** The distance between two colours in OKLab (about 0.02 is just noticeable side by side). */
export const deltaE = (x: Lab, y: Lab) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
export const chroma = (x: Lab) => Math.hypot(x[1], x[2]);

/** The move that takes `from` to `to`, applied to any colour: lightness scaled in proportion (a colour darker than
 * `from` keeps its share of `from`'s lightness; a lighter one keeps its share of the way from it to white), and the
 * colour's a, b turned by the change of hue and scaled by the change of chroma. Where `from` is nearly grey its hue
 * means nothing, so the turn and scale fade out and every colour is moved by the same a, b offset instead (a grey
 * stone made blue is blue all through). Either way `from` lands exactly on `to`. */
export function shiftOf(from: Lab, to: Lab): (c: Lab) => Lab {
  const Ld = from[0], Lt = to[0];
  const cd = chroma(from), ct = chroma(to);
  // (how far the hue of `from` can be trusted: 0 grey, 1 from a chroma of 0.04 up)
  const w = Math.min(1, Math.max(0, (cd - 0.01) / 0.03));
  const turn = w * (Math.atan2(to[2], to[1]) - Math.atan2(from[2], from[1]));
  const k = 1 + w * (Math.min(4, ct / Math.max(cd, 1e-6)) - 1), cos = Math.cos(turn) * k, sin = Math.sin(turn) * k;
  const rot = (a: number, b: number): [number, number] => [a * cos - b * sin, a * sin + b * cos];
  const [fa, fb] = rot(from[1], from[2]), off = [to[1] - fa, to[2] - fb];
  const light = (L: number) => (L <= Ld ? L * (Lt / Math.max(Ld, 1e-6)) : Lt + ((L - Ld) * (1 - Lt)) / Math.max(1e-6, 1 - Ld));
  return (c) => { const [a, b] = rot(c[1], c[2]); return [Math.min(1, Math.max(0, light(c[0]))), a + off[0], b + off[1]]; };
}

// ---- the preset ----

/** Whether a metal's colour is a layer over the metal rather than the metal's own reflectance: a finish that rubs
 * through to bare metal on its edges and high points (`wearThrough`, with `wornMetal`: what shows through is metal).
 * That is how an anodised and dyed part is written (the schema's own example: "an anodised part's bare aluminium"),
 * and how any dyed or coated metal would be; its colour is the dye's or the coat's, which can be any colour. A metal
 * leaf over a bole (gold leaf: `wornMetal` 0) or a bare, patinated or filmed metal is not. */
export function dyedMetal(p: MaterialPreset): boolean {
  const st = p.structure as { wearThrough?: number; wornMetal?: number; leaf?: number } | undefined;
  return (st?.wearThrough ?? 0) > 0 && (st?.wornMetal ?? 0) >= 0.5 && !(st?.leaf ?? 0);
}

/** Why this material's colour cannot be moved, or null when it can. Its colour is physical (a bare metal's
 * reflectance, structural colour from thin layers) or comes from a picture. A dyed or coated metal (dyedMetal) can be
 * moved: its finish takes the colour, the metal under it keeps its own (colourFields). */
export function refusal(p: MaterialPreset): string | null {
  const s = p.surface as { metalness?: number; iridescence?: number }, type = p.structure?.type, kind = (p.structure as { kind?: string } | undefined)?.kind;
  if (p.picture) return 'Its colours come from its picture, not from settings: a brand colour cannot be matched here. Recolour the picture itself.';
  const metal = (s.metalness ?? 0) >= 0.5 || type === 'metal' || type === 'mercury' || type === 'molten';
  if (metal && type === 'metal' && ((p.structure as { film?: number }).film ?? 0) > 0) return 'Its colour is a thin oxide or tarnish film on bare metal, coloured by interference and set by the film\'s thickness (blueing, temper colours, a silver\'s tarnish), not by a dye: it cannot be moved to one colour. A dyed finish, such as anodising, can be matched.';
  if (metal && !dyedMetal(p)) return 'A bare metal\'s colour is its reflectance, fixed by what the metal is (gold, copper, steel): moving it would make a metal that does not exist. A dyed or coated finish over the metal (anodised aluminium) can be matched; otherwise use a paint, enamel or lacquer material for a brand colour, or a foil mark.';
  if (type === 'gem' && ['nacre', 'opal', 'labradorite'].includes(kind ?? '')) return 'Its colours are made by thin layers or spheres scattering light (structural colour), not by a pigment: they cannot be moved to one colour.';
  const st = p.structure as { soap?: number; dichroic?: number } | undefined;
  if ((st?.soap ?? 0) > 0 || (st?.dichroic ?? 0) > 0) return 'Its colours are interference in a thin film (a soap film, a dichroic coating), set by the film\'s thickness, not by a pigment: they cannot be moved to one colour.';
  if ((s.iridescence ?? 0) >= 0.5) return 'Its colour is mostly iridescence, made by thin layers and changing with the view: it cannot be moved to one colour.';
  return null;
}

/** The colour settings a match moves: every colour field of the material itself, and the text fields that hold
 * colours (a tartan's setts). Not the mark's (foil and thread are a separate choice of the brand's), nor what lies on
 * the material from outside (the wear's dust and stains, a blend's moss or rust): those keep their own colours. Nor,
 * on a dyed metal, the bare metal its finish wears through to: that is the metal's reflectance. */
export function colourFields(p: MaterialPreset): Field[] {
  const bare = dyedMetal(p) ? 'structure.wornColor' : '';
  return fields(p).filter((f) => !/^(mark|wear|blend)\./.test(f.path) && f.path !== bare && (f.type === 'colour' || (f.type === 'text' && !['name', 'description', 'technique'].includes(f.path) && /#[0-9a-f]{6}/i.test(String(get(p, f.path) ?? '')))));
}

/** The colour that stands for the material when nothing is measured: the light-through colour of a clear one, else
 * its base colour. */
export function nominalDominant(p: MaterialPreset): string {
  const s = p.surface as { transmission?: number };
  return (s.transmission ?? 0) >= 0.5 ? String(get(p, 'surface.attenuationColor') ?? p.surface.color) : String(get(p, 'surface.color') ?? '#808080');
}

export interface Match { preset: MaterialPreset; changed: string[]; from: string; to: string }

/** The preset moved so that `dominant` (its dominant colour, measured or nominal) lands on `target`, and every other
 * colour setting with it (shiftOf). Throws, saying why, where refusal() does, or on a colour that is not #rrggbb. */
export function matchColour(p: MaterialPreset, target: string, dominant = nominalDominant(p)): Match {
  const why = refusal(p);
  if (why) throw new Error(why);
  const to = hexToLab(target), shift = shiftOf(hexToLab(dominant), to);
  const move = (hex: string) => labToHex(shift(hexToLab(hex)));
  let next = p;
  const changed: string[] = [];
  for (const f of colourFields(p)) {
    const was = get(p, f.path);
    if (typeof was !== 'string' || !was) continue;
    const now = f.type === 'colour' ? (HEX.test(was) ? move(was) : was) : was.replace(/#[0-9a-f]{6}/gi, (h) => move(h));
    if (now.toLowerCase() !== was.toLowerCase()) { next = set(next, f.path, now); changed.push(f.path); }
  }
  return { preset: next, changed, from: dominant.toLowerCase(), to: labToHex(to) };
}
