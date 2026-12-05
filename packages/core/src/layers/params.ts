// The arithmetic of a layered blend, in plain numbers: what layers/node.ts does per pixel, so it can be tested on the
// CPU (test/layers.test.ts). Pure: no three.js, no DOM. The shader functions must change with these.
//
// A growth layer (moss, rust, frost, gold leaf...) over a base is drawn by a height-blend: each texel holds the layer's
// own "height" in mask units, a field f in 0..1 (the base's relief, or the object's height, mixed with the layer's own
// breakup noise: blend/params.ts), and the base stands at a level set by the amount. Where the layer's surface is above
// the base's it wins, with a soft edge of a given width: the usual height-blend of terrain splatting (Mishkinis,
// "Advanced Terrain Texture Splatting", Gamasutra 2013: the higher surface wins, a depth of blend either side of the
// crossing), here between two surfaces. The colour, roughness and metalness then mix by the same weight.
//
// Only f is baked (with the layer's noise and, for flaking layers, its cracks): the amount, the edge's softness, the
// breakup and the layer's thickness and lift are uniforms, so changing them is a uniform write, with no new shader and
// no new map. Changing the mask's scale draws this layer's map again (its noise is in it), never the base's.

/** How the amount, 0 (none) to 1 (everywhere), becomes the base's level in mask units, for an edge of half-width e: a
 * logit, so that the share covered follows the amount about evenly (f bunches round its middle); above the field's top
 * at 0 and below its bottom at 1, exactly. As blH in tsl/blend.ts with e its EDGE. */
export function layerLevel(amount: number, e: number): number {
  if (amount <= 0) return 1 + e;
  if (amount >= 1) return -e;
  const t = Math.min(Math.max(amount, 0.001), 0.999);
  return Math.min(Math.max(0.5 - Math.log(t / (1 - t)) * 0.075, -e), 1 + e);
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

/** The layer's weight where its field is f: 0 (the base) to 1 (the layer), soft over 2e either side of the level. */
export function layerWeight(f: number, amount: number, e: number): number {
  const thr = layerLevel(amount, e);
  return smooth(thr - e, thr + e, f);
}

/** The field from the baked driver g and noise n, with the breakup b (0 the driver alone, 1 the noise alone),
 * stretched about its middle and clamped to 0..1. */
export function layerField(g: number, n: number, b: number): number {
  return Math.min(Math.max((g + (n - g) * b - 0.5) * 2 + 0.5, 0), 1);
}

/** The driver g (-0.5 to 1.5: the object's height may take it past 0..1) as stored in a map's 0..1 channel, and back. */
export const encodeDriver = (g: number) => g * 0.5 + 0.25;
export const decodeDriver = (v: number) => v * 2 - 0.5;

/** A layer's run-time settings, the parameter table's row (layers/index.ts): every field a uniform. */
export interface LayerSettings {
  /** How far it has spread, 0 to 1. */
  amount?: number;
  /** Its edge's width as a multiple of the layer's own (1 as made). */
  softness?: number;
  /** How thick it stands, in object units. */
  thickness?: number;
  /** A lift of its whole surface over the base's, in object units (0 as made). */
  offset?: number;
  /** How much its own noise breaks up the spread, 0 to 1. */
  breakup?: number;
  /** Patches per unit (0.5 to 20): baked into its map, so changing it draws its map again (the base's is kept). */
  scale?: number;
}

/** The key a layer's map is kept under: what it was drawn from (the base's map and when it was drawn, the layer's kind,
 * where it grows, its scale). Never the amount, softness, thickness, lift or breakup: those are uniforms. */
export function layerKey(base: string, made: number, kind: number, mode: number, scale: number): string {
  return `${base}|${made}|${kind}${mode}|${scale}`;
}

/** The base's height s ([large, fine], 0.5 the mean) with a layer covering m, standing `want` thick (object units),
 * its fine relief `fine`, for relief depths dx, dy: as lyStack in layers/node.ts and blH in tsl/blend.ts. The
 * thickness goes into the large relief as far as it holds (to 1.45), the rest into the fine (to 1.45). */
export function layerStack(s: [number, number], m: number, want: number, fine: number, dx: number, dy: number): [number, number] {
  const y = s[1] + (fine - s[1]) * m, ax = Math.min(Math.max(want / Math.max(dx, 1e-5), 0), Math.max(1.45 - s[0], 0));
  return [s[0] + ax, Math.min(y + (want - ax * dx) / Math.max(dy, 1e-5), 1.45)];
}

/** One texel of the joined map (layers/bake.ts), as lyJoin in layers/node.ts for a layer whose thickness follows its
 * weight (profile m; lichen, frost and the like): the base's texel tb (r, g its large and fine relief as 0.25 + 0.5 v;
 * b, a the wear's, kept) with the layer stacked on it, from the layer's texel t (the driver as 0.25 + 0.5 g, the
 * noise, the cracks, its fine relief) and the table (amount, thickness in object units, breakup, the edge's half-width
 * e, the lift), for relief depths dx, dy. */
export function layerTexel(t: readonly number[], tb: readonly number[], amount: number, thickness: number, breakup: number, e: number, lift: number, dx: number, dy: number): number[] {
  const m = layerWeight(layerField(decodeDriver(t[0]), t[1], breakup), amount, e);
  const s = layerStack([decodeDriver(tb[0]), decodeDriver(tb[1])], m, thickness * m + lift * m, t[3], dx, dy);
  return [encodeDriver(s[0]), encodeDriver(s[1]), tb[2], tb[3]];
}

/** The key a joined map is drawn for: the layer's map (its key and the time it was drawn, which change with the
 * base's map) and every value its texel reads (the table's uniforms and the relief's depths). The same key, the same
 * map: nothing is drawn. */
export function joinKey(layer: string, made: number, table: readonly number[]): string {
  return `${layer}|${made}|${table.join(',')}`;
}

/** The fields of a preset's blend and mark that a layered material takes as uniform writes (layers/index.ts,
 * editLayers): changing only these builds no material, bakes no map and compiles no shader. `blend.scale` draws the
 * layer's own map again, never the base's. */
export const LAYER_FIELDS: readonly string[] = ['blend.amount', 'blend.thickness', 'blend.breakup', 'blend.scale', 'blend.color', 'mark.depth', 'mark.x', 'mark.y', 'mark.size'];

/** Whether every changed path (dotted, as the schema names them) is one of LAYER_FIELDS, and there is one at least. */
export function layerOnly(paths: readonly string[]): boolean {
  return paths.length > 0 && paths.every((p) => LAYER_FIELDS.includes(p));
}

/** A mark's uniform values for a new size, place and depth (mark/apply.ts, joinMark): the field's texels to height
 * space. field: its size in texels (width, height) and its ink's (cw, ch); bevel the preset's 0..1; depthUnit the
 * depth of a mark of depth 1 (MARK_DEPTH). Returns unit (height-space units a texel), 1 / span each way, the bevel's
 * width and the depth, in height-space units. */
export function markScale(field: { width: number; height: number; cw: number; ch: number }, size: number, bevel: number, depth: number, depthUnit: number) {
  const unit = size / Math.max(field.cw, field.ch);
  return { unit, inv: [1 / (field.width * unit), 1 / (field.height * unit)], bevel: (0.004 + 0.06 * bevel) * Math.min(field.cw, field.ch) * unit, depth: depth * depthUnit };
}
