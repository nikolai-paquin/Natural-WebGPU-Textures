// Made metal (`structure.type` "metalwork"): what its fields mean, how they are checked, and the numbers
// tsl/metalwork.ts reads. Pure: no three.js. Kept in the metalwork entry, validator included (registered with the
// structure, so the base entry carries none of it).

/** What is made: see tsl/metalwork.ts for each one's shape and its sources. */
export const METALWORK_KINDS = ['sheet', 'tread', 'corrugated', 'perforated', 'mesh', 'chainmail', 'knurl', 'engraved', 'mokume'] as const;
export type MetalworkKind = (typeof METALWORK_KINDS)[number];

/** Sheet, plate, wire and worked metal read in the mesh's UVs: a plain rolled sheet, tread plate, corrugated sheet,
 * perforated sheet, woven wire mesh, chainmail, diamond knurling, engraved scrollwork or mokume-gane, with a zinc
 * coat's spangle, brushing, tarnish, rust and fingerprints over it. `surface.color` is the metal, `surface.roughness`
 * its polish. Values 0 to 1 unless noted. */
export interface MetalworkStructure {
  type: 'metalwork';
  kind: MetalworkKind;
  /** Pattern units per unit (lugs, waves, hole pitches, wires, rings, knurl teeth, scrolls, carved dimples), 0.5 to 80. Default by kind. */
  scale?: number;
  /** The feature's size in its cell: a lug's width, a wave's depth, a hole's diameter, a wire's or a ring's
   * thickness, how fully a knurl is rolled, an engraved cut's width, how many layers of mokume. Default 0.5. */
  size?: number;
  /** How much lugs, rings, wires and scrolls differ in tone, tilt and place. Default 0.4. */
  variation?: number;
  /** Up to three more metals: mokume's layers in turn, or rings and wires of other metals among the first. */
  colors?: string[];
  /** Brushing or a mill finish along x: fine grooves and a highlight drawn out across them. Default 0. */
  brush?: number;
  /** Brush lines per unit, 20 to 4000. Default 600. */
  brushScale?: number;
  /** Hot-dip zinc's spangle: grains of zinc grown as six-armed dendrites, each catching the light its own way. Default 0. */
  spangle?: number;
  /** Spangle grains per unit, 1 to 200. Default 8. */
  spangleSize?: number;
  /** A dark oxide or sulphide grown in the recesses and in patches, rubbed off where handled. Default 0. */
  tarnish?: number;
  tarnishColor?: string;
  /** Rust in the recesses and troughs and in patches, streaked down; matte, no longer metal. Default 0. */
  rust?: number;
  rustColor?: string;
  /** Fingerprints and wiped smears of skin oil: a milky haze over the polish. Default 0. */
  smudges?: number;
  /** Use and accident, by kind: lugs and holes uneven, wires bent and broken, rings bent, opened, missing and riveted,
   * a mail sheet's rows sagging, a knurl's chatter, a graver's wavering cut. Default 0. */
  damage?: number;
  /** Dark oil and dirt packed into the recesses, overlaps, crossings and round holes. Default 0. */
  grime?: number;
  grimeColor?: string;
  /** Rubbing faces worn back to bright polished metal: rings' outer faces, lugs' crowns, a knurl's crests flattened. Default 0. */
  worn?: number;
}

/** What the shader is given: the defines, four vec4s, six colours, and the relief's depths (object units) and the bake's density. */
export interface MetalworkParams {
  defines: string[];
  v: [number, number, number, number][];
  colors: [string, string, string, string, string, string, string];
  /** [large, fine] relief in object units at depth.amount 0.5 (the layer scales them by amount, macro and micro). */
  depth: [number, number];
  /** Texels per unit the baked relief wants. */
  density: number;
  /** Whether the kind has holes that are cut through. */
  cut: boolean;
}

// (each kind: its define, units per unit, large relief, fine relief as a share of a pattern unit (divided by the
// scale), and texels per pattern unit for the bake)
const KIND: Record<MetalworkKind, [string, number, number, number, number]> = {
  sheet: ['MW_SHEET', 4, 0.012, 0.02, 12],
  tread: ['MW_TREAD', 4, 0.008, 0.08, 40],
  corrugated: ['MW_CORRUGATED', 5, 0, 0.02, 16],
  perforated: ['MW_PERFORATED', 12, 0.008, 0.06, 24],
  mesh: ['MW_MESH', 10, 0.006, 0, 24],
  chainmail: ['MW_CHAIN', 6, 0.006, 0, 40],
  knurl: ['MW_KNURL', 24, 0.004, 0.4, 16],
  engraved: ['MW_ENGRAVED', 3, 0.006, 0.05, 120],
  mokume: ['MW_MOKUME', 3, 0.012, 0.01, 48],
};

/** The kinds' default units per unit, for the studio's seamless export (apps/studio/src/seamless.ts). */
export const METALWORK_SCALES = Object.fromEntries(METALWORK_KINDS.map((k) => [k, KIND[k][1]])) as Record<MetalworkKind, number>;

/** A metalwork structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function metalworkParams(s: MetalworkStructure, color: string, roughness: number): MetalworkParams {
  const kind = METALWORK_KINDS.includes(s.kind) ? s.kind : 'sheet';
  const [define, scale0, macro, fine, texels] = KIND[kind];
  const S = s.scale ?? scale0, size = s.size ?? 0.5;
  // (the fine relief's whole range in object units: a wire's or a ring's own thickness for mesh and mail, from their
  // shapes in tsl/metalwork.ts; a fixed share of a unit for the others)
  const r = 0.08 + 0.17 * size, rw = 0.07 + 0.08 * size;
  const micro = kind === 'mesh' ? (4 * r) / S : kind === 'chainmail' ? (2 * (0.5 * Math.tan(0.4) + (1.5 * rw) / Math.cos(0.4))) / S : fine / S;
  const large = kind === 'corrugated' ? (0.1 + 0.22 * size) / S : macro;
  const pal = [color, ...(s.colors ?? []).slice(0, 3)];
  const defines = [define, ...((s.spangle ?? 0) > 0 ? ['MW_SPANGLE'] : []), ...((s.smudges ?? 0) > 0 ? ['MW_SMUDGE'] : [])];
  return {
    defines,
    v: [
      [S, size, Math.min(1, 0.004 / micro), s.variation ?? 0.4],
      [s.brush ?? 0, s.brushScale ?? 600, s.spangle ?? 0, s.spangleSize ?? 8],
      [s.tarnish ?? 0, s.rust ?? 0, s.smudges ?? 0, roughness],
      [pal.length, s.damage ?? 0, s.grime ?? 0, s.worn ?? 0],
    ],
    colors: [pal[0], pal[1] ?? color, pal[2] ?? color, pal[3] ?? color, s.tarnishColor ?? '#1e1a16', s.rustColor ?? '#7a3a1a', s.grimeColor ?? '#24201a'],
    depth: [large, micro],
    density: texels * S,
    cut: kind === 'perforated' || kind === 'mesh' || kind === 'chainmail',
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = 'size variation brush spangle tarnish rust smudges damage grime worn'.split(' ');

/** What is wrong with a metalwork structure, one line each; empty when it is sound. */
export function validateMetalwork(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (!METALWORK_KINDS.includes(s.kind as never)) e.push(`structure.kind must be one of ${METALWORK_KINDS.join(', ')}`);
  for (const k of UNIT) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', 0.5, 80)) e.push('structure.scale must be 0.5 to 80');
  if (bad('brushScale', 20, 4000)) e.push('structure.brushScale must be 20 to 4000');
  if (bad('spangleSize', 1, 200)) e.push('structure.spangleSize must be 1 to 200');
  for (const k of ['tarnishColor', 'rustColor', 'grimeColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  const c = s.colors;
  if (c !== undefined && !(Array.isArray(c) && c.length <= 3 && c.every((x) => HEX.test(String(x))))) e.push('structure.colors must be one to three #rrggbb colours');
  return e;
}
