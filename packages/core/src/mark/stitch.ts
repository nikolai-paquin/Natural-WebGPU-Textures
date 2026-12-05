// A mark's outline as a line of stitches: the field's zero contour (the mark's edge) traced into polylines, each
// divided into stitches of equal length by arc length, and a second field made from them, for every texel the
// distance to the nearest stitch and how far along that stitch it lies. The shader (tsl/mark.ts, `stitch`) turns the
// distance into a round thread and the position along it into the thread's twist; the gaps between stitches are the
// needle holes. Done once on the CPU when a stitched mark is joined, not per pixel.
//
// The contour is traced by marching squares (Lorensen & Cline, "Marching Cubes", SIGGRAPH 1987, in its 2D form), the
// crossing on each cell edge placed by linear interpolation of the two corner distances, a saddle cell resolved by the
// mean of its corners. Written for this project; no third-party code. Pure: no DOM, no three.js.

/** For each texel (w by h, rows as the field's), [distance to the nearest stitch's middle line in texels (at most
 * `reach`), the position along that stitch 0 to 1]. `length` is one stitch and its gap in texels, `radius` the
 * thread's (its rounded ends included in the stitch's length), `reach` how far the field is kept (beyond it every
 * texel reads `reach`). Each closed outline holds a whole number of stitches. */
export function stitchField(sd: ArrayLike<number>, w: number, h: number, length: number, radius: number, reach: number): Float32Array {
  const out = new Float32Array(w * h * 2);
  for (let i = 0; i < w * h; i++) out[i * 2] = reach;
  // The crossings: edge e of the grid of texel centres, horizontal (x, y)-(x+1, y) as 2(y w + x), vertical
  // (x, y)-(x, y+1) as 2(y w + x) + 1; each where the distance passes 0.
  const pts = new Map<number, [number, number]>();
  const cross = (x0: number, y0: number, x1: number, y1: number, id: number) => {
    let p = pts.get(id);
    if (!p) {
      const a = sd[y0 * w + x0], b = sd[y1 * w + x1], t = a / (a - b);
      pts.set(id, (p = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]));
    }
    return id;
  };
  // (the segments, each a pair of crossings, and at each crossing the segments that meet there: two inside the grid)
  const segs: number[] = [], at = new Map<number, number[]>();
  const seg = (a: number, b: number) => {
    const k = segs.length / 2;
    segs.push(a, b);
    for (const e of [a, b]) { const l = at.get(e); if (l) l.push(k); else at.set(e, [k]); }
  };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const v0 = sd[y * w + x], v1 = sd[y * w + x + 1], v2 = sd[(y + 1) * w + x + 1], v3 = sd[(y + 1) * w + x];
    const i0 = v0 < 0, i1 = v1 < 0, i2 = v2 < 0, i3 = v3 < 0;
    if (i0 === i1 && i1 === i2 && i2 === i3) continue;
    // (the cell's edges: below, right, above, left, those the contour crosses)
    const e: number[] = [];
    if (i0 !== i1) e[0] = cross(x, y, x + 1, y, 2 * (y * w + x));
    if (i1 !== i2) e[1] = cross(x + 1, y, x + 1, y + 1, 2 * (y * w + x + 1) + 1);
    if (i2 !== i3) e[2] = cross(x, y + 1, x + 1, y + 1, 2 * ((y + 1) * w + x));
    if (i3 !== i0) e[3] = cross(x, y, x, y + 1, 2 * (y * w + x) + 1);
    const on = e.map((_, k) => k).filter((k) => e[k] !== undefined);
    if (on.length === 2) seg(e[on[0]], e[on[1]]);
    else if (on.length === 4) {
      // (a saddle: the corners joined through the middle are those on the middle's side)
      if (i0 === (v0 + v1 + v2 + v3) / 4 < 0) { seg(e[0], e[1]); seg(e[2], e[3]); } else { seg(e[0], e[3]); seg(e[1], e[2]); }
    }
  }
  // The segments chained into polylines, walking from crossing to crossing; a chain that ends (at the grid's edge) is
  // walked the other way from where it began too.
  const used = new Uint8Array(segs.length / 2);
  const walk = (from: number, edge: number, line: number[]) => {
    for (let k = from; ;) {
      used[k] = 1;
      edge = segs[2 * k] === edge ? segs[2 * k + 1] : segs[2 * k];
      line.push(edge);
      const next = at.get(edge)!.find((j) => !used[j]);
      if (next === undefined) return;
      k = next;
    }
  };
  for (let s = 0; s < used.length; s++) {
    if (used[s]) continue;
    const line = [segs[2 * s]];
    walk(s, segs[2 * s], line);
    const closed = line[line.length - 1] === line[0];
    if (!closed) {
      const back = [segs[2 * s]], k = at.get(segs[2 * s])!.find((j) => !used[j]);
      if (k !== undefined) { walk(k, segs[2 * s], back); line.unshift(...back.slice(1).reverse()); }
    }
    lay(line.map((id) => pts.get(id)!), closed);
  }
  // One polyline cut into stitches: each `length` long with its gap, a whole number of them round a closed line;
  // each stitch drawn as four straight pieces between five points along it.
  function lay(p: [number, number][], closed: boolean) {
    const run = [0];
    for (let i = 1; i < p.length; i++) run.push(run[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const total = run[run.length - 1];
    if (total < 0.5 * length) return;
    const n = Math.max(1, closed ? Math.round(total / length) : Math.floor(total / length)), step = total / n;
    let j = 0;
    const point = (s: number): [number, number] => {
      while (j > 0 && run[j] > s) j--;
      while (j < run.length - 2 && run[j + 1] < s) j++;
      const t = (s - run[j]) / Math.max(1e-9, run[j + 1] - run[j]);
      return [p[j][0] + (p[j + 1][0] - p[j][0]) * t, p[j][1] + (p[j + 1][1] - p[j][1]) * t];
    };
    for (let i = 0; i < n; i++) {
      // (the thread shows for 75% of each stitch, its round ends included; the rest is the gap where it goes through)
      const r = Math.min(radius, 0.3 * step), a = i * step + 0.125 * step + r, q = [0, 1, 2, 3, 4].map((k) => point(a + (k / 4) * (0.75 * step - 2 * r)));
      stamp(q);
    }
  }
  // A stitch's distance written into the field where it is the nearest, within `reach` of it.
  function stamp(q: [number, number][]) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of q) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const ax = Math.max(0, Math.floor(x0 - reach)), bx = Math.min(w - 1, Math.ceil(x1 + reach)), ay = Math.max(0, Math.floor(y0 - reach)), by = Math.min(h - 1, Math.ceil(y1 + reach));
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
      let best = Infinity, along = 0;
      for (let k = 0; k < 4; k++) {
        const [px, py] = q[k], dx = q[k + 1][0] - px, dy = q[k + 1][1] - py, l2 = dx * dx + dy * dy;
        const u = l2 > 0 ? Math.min(1, Math.max(0, ((x - px) * dx + (y - py) * dy) / l2)) : 0;
        const d = Math.hypot(x - px - u * dx, y - py - u * dy);
        if (d < best) { best = d; along = (k + u) / 4; }
      }
      const o = (y * w + x) * 2;
      if (best < out[o]) { out[o] = best; out[o + 1] = along; }
    }
  }
  return out;
}
