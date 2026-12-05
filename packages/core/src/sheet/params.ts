// A paper or leather structure as the numbers tsl/sheet.ts reads, defaults filled in. Pure: no three.js.
import type { SheetStructure } from '../sheet';

/** What the shader is given: six colours (#rrggbb) and four groups of four numbers, laid out as tsl/sheet.ts reads them. */
export interface SheetParams {
  colors: [string, string, string, string, string, string];
  a: [number, number, number, number];
  b: [number, number, number, number];
  c: [number, number, number, number];
  d: [number, number, number, number];
  /** Diffuse wrap for light carried through the sheet, 0 for none. */
  wrap: number;
  /** The least radius of the depth layer's cavity ring, in UV units: about the finest relief's size. */
  ring: number;
  /** Texels per UV unit for the baked relief: about eight across the finest feature that should cast parallax. */
  density: number;
}

// (a colour a share t of the way to white: the default for paper's fibres, a little paler than the sheet)
const paler = (hex: string, t: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, '0')).join('');

/** A sheet structure as shader inputs, filling in the defaults. `color` and `roughness` are the surface's. */
export function sheetParams(s: SheetStructure, color: string, roughness: number): SheetParams {
  const mottle = s.mottleColor ?? '#8a6a44', wrap = (s.translucency ?? 0) * 0.7;
  if (s.type === 'paper') {
    return {
      colors: [color, s.fibreColor ?? paler(color, 0.25), s.fleckColor ?? '#3a2a1c', s.inclusionColor ?? '#8a4a3a', mottle, s.foilColor ?? '#d4a640'],
      a: [s.fibres ?? 0.4, s.fibreScale ?? 40, s.formation ?? 0.4, s.tooth ?? 0.5],
      b: [s.cockle ?? 0.2, s.flecks ?? 0, s.inclusions ?? 0, s.laid ?? 0],
      c: [s.corrugation ?? 0, s.flutes ?? 14, s.deckle ?? 0, s.foil ?? 0],
      d: [s.mottle ?? 0, 0, roughness, 0],
      wrap,
      ring: 0.004,
      density: 600,
    };
  }
  const rad = ((s.napAngle ?? 90) * Math.PI) / 180, grain = s.grainSize ?? 45;
  return {
    colors: [color, color, color, color, mottle, color],
    a: [s.grain ?? 0.6, grain, s.creases ?? 0.4, s.pores ?? 0.4],
    b: [s.polish ?? 0.2, s.nap ?? 0, Math.cos(rad), Math.sin(rad)],
    c: [s.tiles ?? 0, s.tileSize ?? 6, s.tileRound ?? 0.4, s.tileWear ?? 0],
    d: [s.mottle ?? 0, 0, roughness, 1],
    wrap,
    ring: 0.3 / grain,
    density: Math.max(10 * grain, (s.tiles ?? 0) > 0 ? 40 * (s.tileSize ?? 6) : 0),
  };
}
