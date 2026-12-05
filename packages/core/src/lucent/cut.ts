// The cut stones' faces as planes, for the crystal's cut-stone path (tsl/lucent.ts, LUCENT_CUT): the light that
// enters a cut stone is followed from face to face inside it, and that needs the faces it can meet, in the object's
// own coordinates. These are the faces of the `gem` and `gem-step` shapes (shapes/index.ts), made from the same
// proportions and turned the same way; the shapes are not imported, so the lucent entry does not carry their mesh code.
// Kept to the faces that matter for the light inside: for the round brilliant the table, the 8 bezels, the 8 pavilion
// mains and the 16 lower girdle facets (Tolkowsky, "Diamond Design", 1919: the pavilion's mains and lower girdles
// throw the light back up through the crown); the small stars and upper girdles are left out. For the step cut the
// table, the crown taken as one slope per side, the pavilion's three steps on each of its 8 sides and the culet.

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const ring = (r: number, a: number, y: number): V => [r * Math.cos(a), y, r * Math.sin(a)];

/** What the shader needs of a cut: its planes (outward normal, distance from the origin), in object space, and the
 * stone's axis (from the culet up through the table). */
export interface Cut { planes: [number, number, number, number][]; axis: V }

// (a face's plane through its first three corners, turned to face away from c, then tipped about x by t, as the shape is)
function planes(faces: V[][], c: V, t: number): Cut {
  const ct = Math.cos(t), sn = Math.sin(t), rot = (p: V): V => [p[0], p[1] * ct - p[2] * sn, p[1] * sn + p[2] * ct];
  return {
    planes: faces.map((f) => {
      let n = cross(sub(f[1], f[0]), sub(f[2], f[0]));
      const l = Math.hypot(...n);
      n = n.map((x) => x / l) as V;
      if (dot(n, sub(f[0], c)) < 0) n = n.map((x) => -x) as V;
      const nr = rot(n);
      return [nr[0], nr[1], nr[2], dot(nr, rot(f[0]))];
    }),
    axis: rot([0, 1, 0]),
  };
}

/** The planes of the cut the shape `shape` is, or null when it is not a cut stone. */
export function cutOf(shape: string | undefined): Cut | null {
  if (shape === 'gem') {
    // (shapes/index.ts gem(): crown 34.5 degrees, pavilion 40.75, table 0.53 across its corners, girdle 0.03)
    const tc = Math.tan((34.5 * Math.PI) / 180), dp = Math.tan((40.75 * Math.PI) / 180), gd = 0.03, rT = 0.53, hc = (1 - rT) * tc;
    const c8 = Math.cos(Math.PI / 8), A = (k: number) => (k * Math.PI) / 4, M = (k: number) => A(k) + Math.PI / 8;
    const T: V[] = [], S: V[] = [], G: V[] = [], G2: V[] = [], H2: V[] = [], P: V[] = [];
    for (let k = 0; k < 8; k++) {
      T.push(ring(rT, A(k), hc)); S.push(ring((1 - hc / 2 / tc) / c8, M(k), hc / 2)); G.push(ring(1, A(k), 0));
      G2.push(ring(1, A(k), -gd)); H2.push(ring(1, M(k), -gd)); P.push(ring(0.25 / c8, M(k), -gd - 0.75 * dp));
    }
    const C: V = [0, -gd - dp, 0], faces: V[][] = [T];
    for (let k = 0; k < 8; k++) {
      const n = (k + 1) % 8, p = (k + 7) % 8;
      faces.push([T[k], S[k], G[k], S[p]], [P[k], G2[k], H2[k]], [P[k], H2[k], G2[n]], [C, P[k], G2[k], P[p]]);
    }
    return planes(faces, [0, -0.3, 0], Math.atan(dp));
  }
  if (shape === 'gem-step') {
    // (shapes/index.ts gemStep(): octagons whose sides lie at 1 and 0.7 from the middle, the corners cut at 1.08)
    const h = [1, 1.08, 0.7, 1.08, 1, 1.08, 0.7, 1.08];
    const oct = (s: number, y: number) => h.map((_, j) => {
      const a0 = (j * Math.PI) / 4, a1 = a0 + Math.PI / 4, h0 = h[j] * s, h1 = h[(j + 1) % 8] * s, det = Math.sin(a1 - a0);
      return [(h0 * Math.sin(a1) - h1 * Math.sin(a0)) / det, y, (h1 * Math.cos(a0) - h0 * Math.cos(a1)) / det] as V;
    });
    const R = [[0.6, 0.21], [1, 0], [1, -0.03], [0.7, -0.27], [0.42, -0.5], [0.12, -0.7]].map(([s, y]) => oct(s, y));
    const faces: V[][] = [R[0], R[5]];
    for (const i of [0, 2, 3, 4]) for (let j = 0; j < 8; j++) faces.push([R[i][j], R[i][(j + 1) % 8], R[i + 1][(j + 1) % 8], R[i + 1][j]]);
    return planes(faces, [0, -0.25, 0], Math.atan((0.7 - 0.03) / (0.7 - 0.084)));
  }
  return null;
}
