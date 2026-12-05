// When a lamp's depth map (scatter/index.ts, light through thin parts) has to be drawn again, kept free of three.js
// so it can be tested on the CPU. Each map is one more pass over the scattering meshes, and a frame's cost on a busy
// GPU follows the number of its passes more than what they draw, so a map is kept while what it shows has not moved
// by more than the map can resolve: a specimen turning at the stage's pace moves a fraction of a texel a frame.

/** The furthest any point of a ball (centre cx, cy, cz and radius, in the mesh's own space) moved between two
 * placements of its mesh (`a` and `b`: world matrices as three keeps them, 16 numbers by columns), in world units.
 * The centre's own movement, plus the radius times the change of the matrix's turning-and-scaling part, whose
 * Frobenius norm is at least the furthest it moves any unit vector: an upper bound, never an underestimate. */
export function movedBy(a: ArrayLike<number>, b: ArrayLike<number>, cx: number, cy: number, cz: number, radius: number): number {
  let centre = 0, turn = 0;
  for (let r = 0; r < 3; r++) {
    const d = (b[r] - a[r]) * cx + (b[4 + r] - a[4 + r]) * cy + (b[8 + r] - a[8 + r]) * cz + (b[12 + r] - a[12 + r]);
    centre += d * d;
    for (let c = 0; c < 3; c++) { const e = b[c * 4 + r] - a[c * 4 + r]; turn += e * e; }
  }
  return Math.sqrt(centre) + radius * Math.sqrt(turn);
}

/** Which lamps' maps to draw this frame. `forced[i]`: the map cannot be kept (never drawn, the lamp itself moved, the
 * meshes are not the ones it shows, it is too old). `moved[i]`: how far the meshes have moved since it was drawn
 * (world units). `allow`: the movement a map is kept through (one texel of it). A forced map is always drawn. Of
 * the others past `allow`, only the one that has fallen furthest behind is drawn, so that two lamps take turns and
 * a frame carries one map's pass and not two; unless one of them is past twice `allow` (a fast drag, a slow frame),
 * when every map past `allow` is drawn at once. So a kept map is never more than two texels behind. */
export function lampsDue(forced: readonly boolean[], moved: readonly number[], allow: number): boolean[] {
  const past = moved.map((m, i) => !forced[i] && m > allow);
  const all = moved.some((m, i) => past[i] && m > 2 * allow);
  let worst = -1;
  moved.forEach((m, i) => { if (past[i] && (worst < 0 || m > moved[worst])) worst = i; });
  return forced.map((f, i) => f || (past[i] && (all || i === worst)));
}
