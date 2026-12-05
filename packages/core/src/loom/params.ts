// Cloth whose pattern is in its threads (`structure.type` "loom"): a weave or knit (every field of weave.ts's
// WeaveStructure means the same here) with yarn-dyed setts, herringbone, ripstop, figured weaves, crinkle and pucker,
// bouclé loops and tufts, resist dye, sashiko stitches and cables or eyelets in a knit. What the fields mean, how they
// are checked and the numbers tsl/loom.ts reads. Pure: no three.js. Kept in the loom entry, validator included.
import { validateWeave, type WeaveStructure } from '../weave';
import { weavePattern } from '../fabric/pattern';

export const LOOM_FIGURES = ['none', 'floral', 'diamond'] as const;
export const LOOM_DYES = ['none', 'ikat', 'shibori'] as const;

/** Values 0 to 1 unless noted; colours #rrggbb. */
export interface LoomStructure extends Omit<WeaveStructure, 'type'> {
  type: 'loom';
  /** The lengthwise yarns' colours in order, as a tartan's thread count: "#rrggbb n" pairs (n yarns, 1 to 400), up
   * to eight, repeating across the cloth. Overrides warpColor. */
  warpSett?: string;
  /** The crosswise yarns' colours in order, the same way. Overrides weftColor. */
  weftSett?: string;
  /** Herringbone: the twill's diagonal reverses every this many lengthwise yarns (2 to 64; 0 none). */
  reverse?: number;
  /** Ripstop: a doubled yarn woven in pairs every this many yarns each way, an even number 4 to 64 (0 none). */
  ripstop?: number;
  /** A figured weave: inside the motif the cloth is woven turned over (weft-faced), as on a jacquard loom. */
  figure?: (typeof LOOM_FIGURES)[number];
  /** Motif repeats per unit, 0.2 to 40. Default 3. */
  figureScale?: number;
  /** The crosswise yarn inside the motif (a brocade's gold, a jacquard's second colour). Default weftColor. */
  figureColor?: string;
  /** Crepe: the cloth pebbled a few yarns across where hard-twisted yarns relaxed. */
  crinkle?: number;
  /** Seersucker: blisters in every other stripe of the warp sett (the whole cloth without one). */
  pucker?: number;
  /** Bouclé: loops of yarn standing off the cloth, how many. */
  loops?: number;
  /** Clumps of fibre standing up (fleece, chenille), how many. */
  tufts?: number;
  /** Resist dye: ikat's warp tied and dyed before weaving, or shibori's cloth bound and dyed after. */
  dye?: (typeof LOOM_DYES)[number];
  /** The dye's colour (indigo by default). */
  dyeColor?: string;
  /** Dyed motifs per unit, 0.2 to 40. Default 3. */
  dyeScale?: number;
  /** Sashiko: rows and columns of running stitch, this many per unit (0 none, up to 100). */
  stitch?: number;
  /** The stitching thread. Default a cotton white. */
  stitchColor?: string;
  /** Cable knit: two strands this many wales wide crossing on a purl ground (2 to 8; 0 none). Knits only. */
  cable?: number;
  /** A sett's stripes wandering a yarn or two either way along the cloth, the weft not quite square. Default 0. */
  drift?: number;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A sett as [colour, yarns] pairs, or null when it is not one. */
export function parseSett(s: unknown): [string, number][] | null {
  if (typeof s !== 'string') return null;
  const t = s.trim().split(/\s+/);
  if (t.length < 2 || t.length > 16 || t.length % 2) return null;
  const out: [string, number][] = [];
  for (let i = 0; i < t.length; i += 2) {
    const n = Number(t[i + 1]);
    if (!HEX.test(t[i]) || !Number.isInteger(n) || n < 1 || n > 400) return null;
    out.push([t[i], n]);
  }
  return out;
}

export interface LoomParams {
  defines: string[];
  /** uLmA, uLmB, uLmC, uLmD, uLmFigPat, uLmSettN */
  v: [number, number, number, number][];
  /** 16 entries: [colour, the yarn where its stripe ends]; warp 0..7, weft 8..15. */
  sett: [string, number][];
  /** figure, dye, stitch */
  colors: [string, string, string];
  /** How much deeper the fine relief is than a plain weave's. */
  micro: number;
}

const u = (x: number | undefined) => x ?? 0;

/** A loom structure as shader inputs. `color` is the surface's. */
export function loomParams(s: LoomStructure, color: string): LoomParams {
  const knit = ['stockinette', 'rib', 'garter'].includes(s.pattern), d: string[] = ['LM_YARNS'];
  const warp = parseSett(s.warpSett), weft = parseSett(s.weftSett);
  const ends = (x: [string, number][] | null) => { let e = 0; return (x ?? []).map(([c, n]) => [c, (e += n)] as [string, number]); };
  const sett: [string, number][] = [0, 1].flatMap((k) => { const e = ends(k ? weft : warp); return Array.from({ length: 8 }, (_, i) => e[i] ?? ['#000000', 0]); });
  const total = (x: [string, number][] | null) => (x ?? []).reduce((a, [, n]) => a + n, 0);
  const on = (k: string, v: unknown) => { if (v) d.push(k); };
  const [n, step, under, group] = weavePattern(s);
  if (!knit) {
    on('LM_SETT', warp);
    on('LM_DRIFT', warp && s.drift);
    on('LM_REVERSE', s.reverse);
    on('LM_RIP', s.ripstop);
    on('LM_FIGURE', s.figure && s.figure !== 'none');
    on('LM_IKAT', s.dye === 'ikat');
    on('LM_SHIBORI', s.dye === 'shibori');
  } else {
    on('LM_CABLE', s.cable);
    on('LM_COVER', s.openness);
  }
  on('LM_CRINKLE', s.crinkle);
  on('LM_PUCKER', s.pucker && !knit);
  on('LM_NUBS', s.loops || s.tufts);
  on('LM_LOOPS', s.loops);
  on('LM_STITCH', s.stitch);
  // (puckers, loops and stitches stand well above the yarns: the fine relief is deepened for them, the yarns kept to their own depth)
  const micro = 1 + 2.5 * u(s.pucker) + 1.2 * u(s.crinkle) + 0.8 * Math.max(u(s.loops), u(s.tufts)) + (s.stitch ? 1 : 0) + (s.cable && knit ? 0.8 : 0);
  return {
    defines: d,
    v: [
      [u(s.reverse) || 1, u(s.ripstop) || 8, s.figureScale ?? 3, s.figure === 'diamond' ? 2 : 1],
      [u(s.crinkle), u(s.pucker), u(s.loops), u(s.tufts)],
      [0, s.dyeScale ?? 3, s.stitch ? s.threadsPerUnit / s.stitch : 1, u(s.cable) || 3],
      [1 / micro, u(s.drift), 0, 0],
      // (the figure's weave: the ground's turned over, weft-faced, its satin or twill stepping the other way)
      n > 2 ? [n, n - step, n - under, group] : [n, step, under, group],
      [warp?.length ?? 0, total(warp) || 1, weft?.length ?? 0, total(weft) || 1],
    ],
    sett,
    colors: [s.figureColor ?? s.weftColor ?? s.warpColor ?? color, s.dyeColor ?? '#1d2b4f', s.stitchColor ?? '#ece6d8'],
    micro,
  };
}

/** What is wrong with a loom structure, one line each; empty when it is sound. */
export function validateLoom(s: Record<string, unknown>): string[] {
  const e = validateWeave(s);
  for (const k of ['warpSett', 'weftSett']) if (s[k] !== undefined && !parseSett(s[k])) e.push(`structure.${k} must be one to eight "#rrggbb count" pairs, each count a whole number 1 to 400`);
  const int = (k: string, lo: number, hi: number, even = false) => { const v = s[k]; if (v !== undefined && !(Number.isInteger(v) && ((v as number) === 0 || ((v as number) >= lo && (v as number) <= hi && (!even || (v as number) % 2 === 0))))) e.push(`structure.${k} must be 0 or a whole number ${lo} to ${hi}${even ? ', even' : ''}`); };
  int('reverse', 2, 64);
  int('ripstop', 4, 64, true);
  int('cable', 2, 8);
  if (s.figure !== undefined && !LOOM_FIGURES.includes(s.figure as 'none')) e.push(`structure.figure must be one of ${LOOM_FIGURES.join(', ')}`);
  if (s.dye !== undefined && !LOOM_DYES.includes(s.dye as 'none')) e.push(`structure.dye must be one of ${LOOM_DYES.join(', ')}`);
  for (const k of ['figureScale', 'dyeScale']) { const v = s[k]; if (v !== undefined && !(typeof v === 'number' && v >= 0.2 && v <= 40)) e.push(`structure.${k} must be 0.2 to 40`); }
  { const v = s.stitch; if (v !== undefined && !(typeof v === 'number' && v >= 0 && v <= 100)) e.push('structure.stitch must be 0 to 100'); }
  for (const k of ['crinkle', 'pucker', 'loops', 'tufts', 'drift']) { const v = s[k]; if (v !== undefined && !(typeof v === 'number' && v >= 0 && v <= 1)) e.push(`structure.${k} must be 0 to 1`); }
  for (const k of ['figureColor', 'dyeColor', 'stitchColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  return e;
}
