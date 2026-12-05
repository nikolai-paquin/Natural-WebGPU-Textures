// A texture atlas for a model export: every mesh's triangles laid out without overlap in one square, 0..1, so the
// material can be baked into maps through it (model.ts) whatever the mesh's own UVs are. The studio's shapes carry UVs
// in world units (a slab's faces each from 0, so they overlap; the knot's run many units along the tube) and a model
// brought in may have any; the shading still reads those, and the atlas is a second set used only to place the bake
// and as the exported model's TEXCOORD_0.
//
// The charts are the mesh's own UV islands (triangles joined where they share a corner with the same position and
// UV), each scaled to the same texel density by its surface area (its 3D area over its UV area), a long one cut into
// pieces about as long as wide so it does not leave most of a square empty, and packed in shelves (tallest first) with a
// gutter of a few texels round each, the layout then stretched to fill the square, the gutter later filled by dilating the bake (model.ts). Charts keep their
// orientation; a mirrored one (its UVs wound the other way) is noted so the bake can turn its triangles round.
// Pure: no three.js, tested in test/atlas.test.ts.

export interface AtlasInput {
  position: ArrayLike<number>;
  uv: ArrayLike<number>;
  /** Triangle corners (three per triangle); null for an unindexed mesh. */
  index: ArrayLike<number> | null;
}
export interface AtlasPart {
  /** For each new vertex, the source vertex it copies (its position, normal, UV, any other attribute). */
  source: Uint32Array;
  /** Each new vertex's place in the atlas, u and v, 0..1 (v up, as three's UVs). */
  atlas: Float32Array;
  /** The triangles, in the new vertices, wound as the source's (for the exported mesh). */
  index: Uint32Array;
}
export interface Atlas { parts: AtlasPart[]; charts: number; /** Texels of the square the layout was made for. */ size: number; /** Share of the square the charts cover. */ fill: number }

const key = (...v: number[]) => v.map((x) => Math.round(x * 1e5)).join(',');

/** The atlas for these meshes, laid out for a `size`-texel square with `gutter` texels round each chart. */
export function makeAtlas(meshes: AtlasInput[], size: number, gutter = 4): Atlas {
  interface Chart { mesh: number; tris: number[]; u0: number; v0: number; u1: number; v1: number; k: number; w: number; h: number; x: number; y: number }
  const charts: Chart[] = [];
  meshes.forEach((m, mi) => {
    const tris = (m.index ? m.index.length : m.position.length / 3) / 3, corner = (t: number, c: number) => (m.index ? m.index[t * 3 + c] : t * 3 + c);
    // (corners that are one point of the surface: the same position and UV)
    const ids = new Map<string, number>(), weld = (v: number) => {
      const k = key(m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2], m.uv[v * 2], m.uv[v * 2 + 1]);
      let id = ids.get(k);
      if (id === undefined) ids.set(k, (id = ids.size));
      return id;
    };
    // (an indexed mesh's islands are as its index joins them, a box's faces apart even where their edges meet; an
    // unindexed one is joined where corners share a position and a UV)
    const welded = new Int32Array(m.position.length / 3);
    for (let v = 0; v < welded.length; v++) welded[v] = m.index ? v : weld(v);
    const up = new Int32Array(m.index ? welded.length : ids.size).map((_, i) => i), find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
    for (let t = 0; t < tris; t++) { const a = find(welded[corner(t, 0)]); for (let c = 1; c < 3; c++) { const b = find(welded[corner(t, c)]); if (a !== b) up[b] = a; } }
    const groups = new Map<number, number[]>();
    for (let t = 0; t < tris; t++) {
      const r = find(welded[corner(t, 0)]);
      let g = groups.get(r);
      if (!g) groups.set(r, (g = []));
      g.push(t);
    }
    for (const g of groups.values()) {
      // (its UV box, its area on the surface and in UV, so every chart gets the same texels per unit of surface)
      let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity, a3 = 0, a2 = 0;
      for (const t of g) {
        const [i, j, k] = [0, 1, 2].map((c) => corner(t, c));
        for (const v of [i, j, k]) { u0 = Math.min(u0, m.uv[v * 2]); u1 = Math.max(u1, m.uv[v * 2]); v0 = Math.min(v0, m.uv[v * 2 + 1]); v1 = Math.max(v1, m.uv[v * 2 + 1]); }
        a2 += Math.abs((m.uv[j * 2] - m.uv[i * 2]) * (m.uv[k * 2 + 1] - m.uv[i * 2 + 1]) - (m.uv[k * 2] - m.uv[i * 2]) * (m.uv[j * 2 + 1] - m.uv[i * 2 + 1])) / 2;
        const e1 = [0, 1, 2].map((c) => m.position[j * 3 + c] - m.position[i * 3 + c]), e2 = [0, 1, 2].map((c) => m.position[k * 3 + c] - m.position[i * 3 + c]);
        a3 += Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
      }
      if (!(a3 > 0)) continue; // (no area on the surface: nothing to show)
      // (an island with no area in UV, a stem drawn as a line of UVs, still gets its place: one colour, a texel or so)
      const k = a2 > 0 ? Math.sqrt(a3 / a2) : 1, w = Math.max(1e-6, (u1 - u0) * k), h = Math.max(1e-6, (v1 - v0) * k);
      // (a long chart cut across its length into pieces about as long as wide, by each triangle's middle)
      const long = Math.max(w, h) / Math.max(1e-9, Math.min(w, h)), pieces = long > 1.4 && a2 > 0 ? Math.min(64, Math.round(long)) : 1;
      const along = w >= h ? 0 : 1, lo = along ? v0 : u0, span = (along ? v1 - v0 : u1 - u0) / pieces;
      const split: number[][] = Array.from({ length: pieces }, () => []);
      for (const t of g) {
        let mid = 0;
        for (let c = 0; c < 3; c++) mid += m.uv[corner(t, c) * 2 + along] / 3;
        split[span > 0 ? Math.min(pieces - 1, Math.max(0, Math.floor((mid - lo) / span))) : 0].push(t);
      }
      for (const s of split) {
        if (!s.length) continue;
        let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
        for (const t of s) for (let q = 0; q < 3; q++) { const v = corner(t, q); a = Math.min(a, m.uv[v * 2]); c = Math.max(c, m.uv[v * 2]); b = Math.min(b, m.uv[v * 2 + 1]); d = Math.max(d, m.uv[v * 2 + 1]); }
        charts.push({ mesh: mi, tris: s, u0: a, v0: b, u1: c, v1: d, k, w: Math.max(1e-6, (c - a) * k), h: Math.max(1e-6, (d - b) * k), x: 0, y: 0 });
      }
    }
  });
  // Shelves, tallest chart first: the largest texels per unit at which they all fit in the square (a bisection).
  const order = [...charts].sort((a, b) => b.h - a.h);
  const fits = (dens: number) => {
    let x = 0, y = 0, row = 0;
    for (const c of order) {
      const w = c.w * dens + 2 * gutter, h = c.h * dens + 2 * gutter;
      if (w > size) return false;
      if (x + w > size) { y += row; x = 0; row = 0; }
      c.x = x + gutter; c.y = y + gutter;
      x += w; row = Math.max(row, h);
    }
    return y + row <= size;
  };
  let lo = 0, hi = 1;
  const area = charts.reduce((s, c) => s + c.w * c.h, 0);
  if (area > 0) {
    hi = size / Math.sqrt(area);
    while (fits(hi)) hi *= 2;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    fits(lo);
  }
  // (then the layout stretched to fill the square both ways: a 2:1 sphere uses all of it, its texels a little taller
  // than wide, rather than half of it)
  let usedW = 0, usedH = 0;
  for (const c of charts) { usedW = Math.max(usedW, c.x + c.w * lo + gutter); usedH = Math.max(usedH, c.y + c.h * lo + gutter); }
  const sx = usedW > 0 ? size / usedW : 1, sy = usedH > 0 ? size / usedH : 1;
  // The new vertices: one per chart and source corner (so a corner on a chart's edge is in each chart it borders).
  const parts: AtlasPart[] = meshes.map(() => ({ source: new Uint32Array(0), atlas: new Float32Array(0), index: new Uint32Array(0) }));
  meshes.forEach((m, mi) => {
    const corner = (t: number, c: number) => (m.index ? m.index[t * 3 + c] : t * 3 + c);
    const src: number[] = [], at: number[] = [], idx: number[] = [];
    for (const c of charts) {
      if (c.mesh !== mi) continue;
      const mine = new Map<number, number>();
      for (const t of c.tris) for (let q = 0; q < 3; q++) {
        const v = corner(t, q);
        let n = mine.get(v);
        if (n === undefined) {
          mine.set(v, (n = src.length));
          src.push(v);
          at.push(((c.x + (m.uv[v * 2] - c.u0) * c.k * lo) * sx) / size, ((c.y + (m.uv[v * 2 + 1] - c.v0) * c.k * lo) * sy) / size);
        }
        idx.push(n);
      }
    }
    parts[mi] = { source: Uint32Array.from(src), atlas: Float32Array.from(at), index: Uint32Array.from(idx) };
  });
  const fill = charts.reduce((s, c) => s + c.w * c.h * lo * lo * sx * sy, 0) / (size * size);
  return { parts, charts: charts.length, size, fill };
}

/** The triangles of an atlas part wound counter-clockwise in the atlas (v up), for drawing the bake: a mirrored
 * chart's are turned round, so every one faces the bake's camera. */
export function frontIndex(part: AtlasPart): Uint32Array {
  const out = Uint32Array.from(part.index), a = part.atlas;
  for (let t = 0; t < out.length; t += 3) {
    const [i, j, k] = [out[t], out[t + 1], out[t + 2]];
    const cross = (a[j * 2] - a[i * 2]) * (a[k * 2 + 1] - a[i * 2 + 1]) - (a[k * 2] - a[i * 2]) * (a[j * 2 + 1] - a[i * 2 + 1]);
    if (cross < 0) { out[t + 1] = k; out[t + 2] = j; }
  }
  return out;
}

/** How much of the atlas is covered twice or more (0..1 of the covered texels), drawn coarsely at `n` square: 0 when
 * no two triangles share a place, as the atlas should be. */
export function overlapShare(parts: AtlasPart[], n = 256): number {
  const hits = new Uint8Array(n * n);
  for (const p of parts) for (let t = 0; t < p.index.length; t += 3) {
    const v = [0, 1, 2].map((c) => [p.atlas[p.index[t + c] * 2] * n, p.atlas[p.index[t + c] * 2 + 1] * n]);
    const x0 = Math.max(0, Math.floor(Math.min(...v.map((q) => q[0])))), x1 = Math.min(n - 1, Math.ceil(Math.max(...v.map((q) => q[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...v.map((q) => q[1])))), y1 = Math.min(n - 1, Math.ceil(Math.max(...v.map((q) => q[1]))));
    const area = (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[2][0] - v[0][0]) * (v[1][1] - v[0][1]);
    if (Math.abs(area) < 1e-12) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((v[1][0] - px) * (v[2][1] - py) - (v[2][0] - px) * (v[1][1] - py)) / area;
      const w1 = ((v[2][0] - px) * (v[0][1] - py) - (v[0][0] - px) * (v[2][1] - py)) / area;
      if (w0 > 1e-6 && w1 > 1e-6 && w0 + w1 < 1 - 1e-6) hits[y * n + x] = Math.min(255, hits[y * n + x] + 1);
    }
  }
  let one = 0, more = 0;
  for (const h of hits) { if (h) one++; if (h > 1) more++; }
  return one ? more / one : 0;
}
