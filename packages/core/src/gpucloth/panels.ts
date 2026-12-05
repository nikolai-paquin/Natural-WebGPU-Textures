// Garments as flat panels sewn together: each panel is a grid of points over its flat pattern piece (in units, so the
// UVs are at the cloth's scale and a weave's threads keep their size), its warp running up the panel (v) and its weft
// across (u), so every panel has its own grain; panels are placed in space beside the body and joined by seams,
// distance constraints between matched edge points whose rest length shrinks from their starting gap to zero over the
// first steps, so the seams pull the panels together round the form (and once it is zero the solver moves each sewn
// pair as one point). This is the classic panel-and-seam assembly of
// virtual clothing, as described by P. Volino and N. Magnenat-Thalmann, "Virtual Clothing: Theory and Practice"
// (Springer, 2000), chapter on garment assembly: patterns as 2D polygons discretised, placed round the body, sewn by
// seam forces that bring matched borders together; here seams are XPBD constraints rather than forces.
// Written here from that description; the patterns themselves are original, made in code (garments.ts).
//
// Pure: everything is built on the CPU into flat typed arrays (tested in test/gpucloth-panels.test.ts); the GPU
// solver (garment-kernels.ts) reads them as they are.

/** Kinds of link between two points: along the threads, across a square, two apart (bending), a seam, and two apart
 * across a seam (bending there: between the points next in from each of a sewn pair, held once the seam is sewn, so
 * the cloth resists folding along a seam as it does anywhere else; without it a seam was a free hinge and creased). */
export const STRETCH = 0, SHEAR = 1, BEND = 2, SEAM = 3, ACROSS = 4;

export interface PanelSpec {
  /** Flat size in units: u across (the weft), v up (the warp). */
  width: number;
  height: number;
  /** Which points of the flat rectangle belong to the piece (a T, a rectangle); default all. */
  inside?: (u: number, v: number) => boolean;
  /** Where a flat point starts in space. */
  place: (u: number, v: number) => readonly [number, number, number];
  /** Points held fixed where they start (a waistband on its ring). */
  pin?: (u: number, v: number) => boolean;
  /** The piece is worn with the other side of its flat pattern out (the back of a garment, cut as its front and turned
   * to face it): its triangles wind the other way and its normals point the other way, so every panel of a garment
   * faces out and two panels sewn together shade as one surface across the seam; and its UVs run the other way
   * across, so it shows the cloth's face and not the weave seen from behind (a twill's diagonal then keeps its hand
   * round the garment; unmirrored it leant the other way on the back and met the front's in a chevron down each
   * seam). */
  flip?: boolean;
}

/** Which of a point's four neighbours in its panel are missing (it is on that edge of the piece); `corner`: none is,
 * but one across a square is (the inside corner of a T, where two cut edges meet: the armpit). */
export interface Edge { left: boolean; right: boolean; down: boolean; up: boolean; corner: boolean }

export interface SeamSpec {
  /** Panel indices sewn: points of panel a for which `along` is true, each to its partner in panel b. `edge` says which
   * sides of the point the piece ends on, so a seam can follow an edge that falls between grid lines (a T's side). */
  a: number;
  b: number;
  along: (u: number, v: number, edge: Edge) => boolean;
  /** The partner's grid cell in panel b (default the same cell: two copies of one pattern piece). */
  map?: (c: number, r: number, cols: number, rows: number) => readonly [number, number];
}

export interface Garment {
  count: number;
  /** x, y, z, inverse mass (0 pinned) a point. */
  start: Float32Array;
  /** u, v a point, in units. */
  uv: Float32Array;
  /** Each point's links: those of point i are link[first[i] … first[i + 1]), each (other, rest length, kind, 0). */
  first: Uint32Array;
  link: Float32Array;
  /** Each point's panel, column, row, and seam tag (seam index + 1 on a sewn edge, else 0): self-collision skips
   * near neighbours in one panel and partners on one seam. */
  grid: Float32Array;
  /** Each point's neighbours left, right, below, above in its panel (itself where there is none), for its normal. */
  near: Float32Array;
  /** Each point's partner across a seam (its first seam link's other point, if that point's partner is this one),
   * or itself: once sewn the solver moves the two as one point (garment-kernels.ts) and the drawn mesh is welded
   * there, both drawn at one place with one normal. */
  partner: Float32Array;
  /** Triangles: the panels' own, then the seams' (the last `seamTriangles` of them). */
  index: Uint32Array;
  /** How many triangles close the seams: two between each pair of neighbouring sewn points along a cut edge and
   * their partners. Where the two sides are drawn at one place they have no area; where the material moves each
   * side by its own relief (a crumple read at each panel's own UV) they fill the slit that would open between. */
  seamTriangles: number;
  /** Point spacing used. */
  spacing: number;
  /** How many seam links (each counted once). */
  seams: number;
}

/** The distance between neighbouring points along a side of `length` units at a spacing: the side divided into a
 * whole number of squares (as buildGarment divides it), so a pattern can put its cuts on the grid's own lines. */
export function stepOf(length: number, spacing: number) {
  return length / (Math.max(2, Math.round(length / spacing) + 1) - 1);
}

/** Builds the points, links, seams and triangles of panels at a spacing (units between neighbouring points); each
 * point weighs `mass` (its inverse is stored). */
export function buildGarment(panels: readonly PanelSpec[], seams: readonly SeamSpec[], spacing: number, mass = 1): Garment {
  const grids = panels.map((p) => {
    const du = stepOf(p.width, spacing), dv = stepOf(p.height, spacing), cols = Math.round(p.width / du) + 1, rows = Math.round(p.height / dv) + 1;
    return { p, cols, rows, du, dv, id: new Int32Array(cols * rows).fill(-1) };
  });
  const pos: number[] = [], uv: number[] = [], grid: number[] = [];
  grids.forEach((g, pi) => {
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const u = c * g.du, v = r * g.dv;
      if (g.p.inside && !g.p.inside(u, v)) continue;
      g.id[r * g.cols + c] = pos.length / 4;
      const x = g.p.place(u, v);
      pos.push(x[0], x[1], x[2], g.p.pin?.(u, v) ? 0 : 1 / mass);
      // (a piece worn other side out has its pattern's UVs mirrored across, so the cloth's face is out on it too)
      uv.push(g.p.flip ? g.p.width - u : u, v);
      grid.push(pi, c, r, 0);
    }
  });
  const n = pos.length / 4, lists: number[][] = Array.from({ length: n }, () => []);
  const join = (i: number, j: number, rest: number, kind: number) => { lists[i].push(j, rest, kind, 0); lists[j].push(i, rest, kind, 0); };
  for (const g of grids) {
    const at = (c: number, r: number) => (c >= 0 && c < g.cols && r >= 0 && r < g.rows ? g.id[r * g.cols + c] : -1);
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const i = at(c, r);
      if (i < 0) continue;
      const pairs: [number, number, number, number][] = [
        [c + 1, r, g.du, STRETCH], [c, r + 1, g.dv, STRETCH], [c + 1, r + 1, Math.hypot(g.du, g.dv), SHEAR],
      ];
      // (the other diagonal of the square to the right and up, from its left-hand top corner)
      if (at(c, r + 1) >= 0 && at(c + 1, r) >= 0) join(at(c, r + 1), at(c + 1, r), Math.hypot(g.du, g.dv), SHEAR);
      // (two apart, only through a point between: a T's corner is not bridged)
      if (at(c + 1, r) >= 0) pairs.push([c + 2, r, 2 * g.du, BEND]);
      if (at(c, r + 1) >= 0) pairs.push([c, r + 2, 2 * g.dv, BEND]);
      for (const [cc, rr, rest, kind] of pairs) { const j = at(cc, rr); if (j >= 0) join(i, j, rest, kind); }
    }
  }
  let sewn = 0;
  seams.forEach((s, si) => {
    const A = grids[s.a], B = grids[s.b];
    for (let r = 0; r < A.rows; r++) for (let c = 0; c < A.cols; c++) {
      const i = A.id[r * A.cols + c];
      const has = (cc: number, rr: number) => cc >= 0 && cc < A.cols && rr >= 0 && rr < A.rows && A.id[rr * A.cols + cc] >= 0;
      const edge = { left: !has(c - 1, r), right: !has(c + 1, r), down: !has(c, r - 1), up: !has(c, r + 1) };
      const corner = !(edge.left || edge.right || edge.down || edge.up) && !(has(c - 1, r - 1) && has(c + 1, r - 1) && has(c - 1, r + 1) && has(c + 1, r + 1));
      if (i < 0 || !s.along(c * A.du, r * A.dv, { ...edge, corner })) continue;
      const [cb, rb] = s.map ? s.map(c, r, A.cols, A.rows) : [c, r];
      const j = cb >= 0 && cb < B.cols && rb >= 0 && rb < B.rows ? B.id[rb * B.cols + cb] : -1;
      if (j < 0 || j === i) continue;
      // (each pair once, though a seam's predicate may find it from both ends)
      if (lists[i].some((x, k) => k % 4 === 0 && x === j && lists[i][k + 2] === SEAM)) continue;
      join(i, j, Math.hypot(pos[i * 4] - pos[j * 4], pos[i * 4 + 1] - pos[j * 4 + 1], pos[i * 4 + 2] - pos[j * 4 + 2]), SEAM);
      grid[i * 4 + 3] = grid[j * 4 + 3] = si + 1;
      sewn++;
    }
  });
  // Bending across the seams: for each sewn pair, the point next in from each (its neighbour away from the cut edge
  // that is not itself sewn; a corner with two such, or none, is left out) joined two apart at their flat distance.
  const mate = (i: number) => { const l = lists[i]; for (let k = 0; k < l.length; k += 4) if (l[k + 2] === SEAM) return l[k]; return -1; };
  const inward = (i: number): [number, number] | null => {
    const g = grids[grid[i * 4]], c = grid[i * 4 + 1], r = grid[i * 4 + 2];
    const at = (cc: number, rr: number) => (cc >= 0 && cc < g.cols && rr >= 0 && rr < g.rows ? g.id[rr * g.cols + cc] : -1);
    const found: [number, number][] = [];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = at(c + dc, r + dr);
      if (at(c - dc, r - dr) < 0 && k >= 0 && mate(k) < 0) found.push([k, dc ? g.du : g.dv]);
    }
    return found.length === 1 ? found[0] : null;
  };
  for (let i = 0; i < n; i++) {
    const j = mate(i);
    if (j <= i || mate(j) !== i) continue;
    const a = inward(i), b = inward(j);
    if (a && b && a[0] !== b[0]) join(a[0], b[0], a[1] + b[1], ACROSS);
  }
  const first = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) first[i + 1] = first[i] + lists[i].length / 4;
  const link = new Float32Array(first[n] * 4);
  for (let i = 0; i < n; i++) link.set(lists[i], first[i] * 4);
  const near = new Float32Array(n * 4), index: number[] = [];
  for (const g of grids) {
    const at = (c: number, r: number) => (c >= 0 && c < g.cols && r >= 0 && r < g.rows ? g.id[r * g.cols + c] : -1);
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const i = at(c, r);
      if (i < 0) continue;
      const or = (j: number) => (j >= 0 ? j : i);
      // (a flipped piece: left and right changed over, so the normal taken from them points the other way, and its
      // triangles wound the other way to match)
      const lr = g.p.flip ? [or(at(c + 1, r)), or(at(c - 1, r))] : [or(at(c - 1, r)), or(at(c + 1, r))];
      near.set([lr[0], lr[1], or(at(c, r - 1)), or(at(c, r + 1))], i * 4);
      const a = i, b = at(c + 1, r), d = at(c, r + 1), e = at(c + 1, r + 1);
      if (b >= 0 && d >= 0 && e >= 0) { if (g.p.flip) index.push(a, e, b, a, d, e); else index.push(a, b, e, a, e, d); }
    }
  }
  // A square with one corner cut away is drawn as the half that is left, so a cut that runs across the grid (a round
  // neckline) is a bevel and not a staircase; unless all three of its points are sewn (the armpit's corner, where the
  // half would lie doubled inside the seam). The link along its long side is there already (across the square).
  for (const g of grids) {
    const at = (c: number, r: number) => (c >= 0 && c < g.cols && r >= 0 && r < g.rows ? g.id[r * g.cols + c] : -1);
    for (let r = 0; r < g.rows - 1; r++) for (let c = 0; c < g.cols - 1; c++) {
      // (round the square the way its two triangles go, the missing corner left out)
      const t = [at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r + 1)].filter((i) => i >= 0);
      if (t.length !== 3 || t.every((i) => mate(i) >= 0)) continue;
      if (g.p.flip) index.push(t[0], t[2], t[1]); else index.push(t[0], t[1], t[2]);
    }
  }
  const partner = new Float32Array(n), seamOf = (i: number) => { for (let k = first[i]; k < first[i + 1]; k++) if (link[k * 4 + 2] === SEAM) return link[k * 4]; return i; };
  // (only a pair that name each other: a point sewn to one that is itself sewn elsewhere first stays its own)
  for (let i = 0; i < n; i++) { const j = seamOf(i); partner[i] = seamOf(j) === i ? j : i; }
  // The seams' triangles: along each cut edge of a panel (a grid edge with a square on one side only) whose two ends
  // are sewn, a quad from the edge to its partners' edge.
  const panelTriangles = index.length / 3;
  for (const g of grids) {
    const at = (c: number, r: number) => (c >= 0 && c < g.cols && r >= 0 && r < g.rows ? g.id[r * g.cols + c] : -1);
    const square = (c: number, r: number) => at(c, r) >= 0 && at(c + 1, r) >= 0 && at(c, r + 1) >= 0 && at(c + 1, r + 1) >= 0;
    const close = (i: number, k: number) => {
      const j = partner[i], m = partner[k];
      // (once a pair: from the lower-numbered side; a seam's two sides in one panel, the skirt's, are two edges)
      if (i < 0 || k < 0 || j === i || m === k || j < i || j === k) return;
      index.push(i, k, m, i, m, j);
    };
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      if (square(c, r) !== square(c, r - 1)) close(at(c, r), at(c + 1, r));
      if (square(c, r) !== square(c - 1, r)) close(at(c, r), at(c, r + 1));
    }
  }
  return { count: n, start: Float32Array.from(pos), uv: Float32Array.from(uv), first, link, grid: Float32Array.from(grid), near, partner, index: Uint32Array.from(index), seamTriangles: index.length / 3 - panelTriangles, spacing, seams: sewn };
}
