// The garments' panels and seams (gpucloth/panels.ts, the patterns in gpucloth/garments.ts), built on the CPU.
import { describe, it, expect } from 'vitest';
import { buildGarment, stepOf, STRETCH, SHEAR, BEND, SEAM, ACROSS, type Garment } from '../src/gpucloth/panels';
import { pattern, NECK, JOINT, ARMS_DOWN } from '../src/gpucloth/garments';

const links = (g: Garment, i: number) => {
  const out: { j: number; rest: number; kind: number }[] = [];
  for (let k = g.first[i]; k < g.first[i + 1]; k++) out.push({ j: g.link[k * 4], rest: g.link[k * 4 + 1], kind: g.link[k * 4 + 2] });
  return out;
};
const build = (kind: 'skirt' | 'tunic' | 'throw', spacing = 0.04) => { const p = pattern(kind, spacing); return buildGarment(p.panels, p.seams, spacing); };
// (the tunic's measures on a grid: half the body's width and the height of the sleeves' undersides, whole squares)
const tunic = (spacing: number) => { const du = stepOf(1.05, spacing), dv = stepOf(0.75, spacing); return { du, dv, half: Math.round(0.275 / du) * du, under: 0.75 - Math.round(0.27 / dv) * dv }; };

describe('one flat panel', () => {
  const g = buildGarment([{ width: 1, height: 0.5, place: (u, v) => [u, v, 0] }], [], 0.25);
  it('is a grid of points at the spacing, its UVs the flat piece in units', () => {
    expect(g.count).toBe(5 * 3);
    expect(Math.max(...Array.from(g.uv).filter((_, k) => k % 2 === 0))).toBeCloseTo(1, 9);
    expect(Math.max(...Array.from(g.uv).filter((_, k) => k % 2 === 1))).toBeCloseTo(0.5, 9);
  });
  it('joins neighbours along the threads, across the squares and two apart, each link from both ends', () => {
    const mid = links(g, 1 * 5 + 2);
    expect(mid.filter((l) => l.kind === STRETCH).length).toBe(4);
    expect(mid.filter((l) => l.kind === SHEAR).length).toBe(4);
    expect(mid.filter((l) => l.kind === BEND).length).toBe(2); // (two apart across; the panel is only 3 rows tall)
    for (let i = 0; i < g.count; i++) for (const l of links(g, i)) expect(links(g, l.j).some((m) => m.j === i && m.kind === l.kind && m.rest === l.rest)).toBe(true);
    expect(links(g, 0).find((l) => l.j === 1)!.rest).toBeCloseTo(0.25, 9);
  });
  it('makes two triangles a square and gives each point its neighbours (itself at an edge)', () => {
    expect(g.index.length).toBe(4 * 2 * 2 * 3);
    expect(Array.from(g.near.slice(0, 4))).toEqual([0, 1, 0, 5]);
  });
});

describe('the patterns', () => {
  it('skirt: a tube sewn down one side and pinned round its waist', () => {
    const g = build('skirt'), p = pattern('skirt'), rows = Math.round(p.panels[0].height / 0.04) + 1, cols = Math.round(p.panels[0].width / 0.04) + 1;
    expect(g.seams).toBe(rows);
    let pinned = 0; for (let i = 0; i < g.count; i++) if (g.start[i * 4 + 3] === 0) pinned++;
    expect(pinned).toBe(cols);
    // (the seam's ends start at one place: the tube is closed from the first step)
    const sewn = links(g, 0).find((l) => l.kind === SEAM)!;
    expect(sewn.rest).toBeLessThan(1e-6);
  });
  it('tunic: two T-shaped pieces with a round neck cut out, sewn at the top, under the sleeves and down the sides', () => {
    const g = build('tunic'), half = g.count / 2, t = tunic(0.04);
    expect(g.count % 2).toBe(0);
    // (no point where the T is cut away: below the sleeves and beyond the body, or inside the neck's hole)
    for (let i = 0; i < g.count; i++) {
      const u = g.uv[i * 2] - 0.525, v = g.uv[i * 2 + 1];
      expect(Math.abs(u) <= t.half + 1e-6 || v >= t.under - 1e-6).toBe(true);
      expect(Math.hypot(u, 0.75 - v)).toBeGreaterThanOrEqual(NECK - 1e-6);
    }
    let rim = 0, seamPoints = 0;
    for (let i = 0; i < half; i++) {
      const s = links(g, i).filter((l) => l.kind === SEAM);
      // (the two pieces start flat, 2 mm apart: every seam is closed from the first step)
      if (s.length) { seamPoints++; expect(s[0].j).toBe(i + half); expect(s[0].rest).toBeLessThan(0.002 + 1e-6); expect(g.grid[i * 4 + 3]).toBe(1); }
      // (the neckline: the points beside the hole and below the top edge are not sewn)
      const u = g.uv[i * 2] - 0.525, v = g.uv[i * 2 + 1];
      if (v < 0.75 - 1e-6 && Math.hypot(u, 0.75 - v) < NECK + 0.03) { rim++; expect(s.length).toBe(0); }
    }
    expect(rim).toBeGreaterThan(4);
    // (top edge both sides of the neck, two sleeve undersides, two body sides: dozens of points)
    expect(seamPoints).toBeGreaterThan(40);
    expect(g.seams).toBe(seamPoints);
    // (each sewn point's partner across the seam, for the weld; itself elsewhere)
    for (let i = 0; i < half; i++) {
      const s = links(g, i).find((l) => l.kind === SEAM);
      expect(g.partner[i]).toBe(s ? s.j : i);
      if (s) expect(g.partner[s.j]).toBe(i);
    }
    // (the hem between its ends and the cuffs between theirs are open)
    for (let i = 0; i < half; i++) {
      const u = Math.abs(g.uv[i * 2] - 0.525), v = g.uv[i * 2 + 1];
      if (v < 1e-6 && u < t.half - 1e-6) expect(g.partner[i]).toBe(i);
      if (u > 0.525 - 1e-6 && v > t.under + 1e-6 && v < 0.75 - 1e-6) expect(g.partner[i]).toBe(i);
    }
  });
  it('draws a square with one corner cut away as the half that is left, but not doubled inside a seam`s corner', () => {
    // (a 3 × 3 piece with one corner point cut off: four squares less one, and half of that one)
    const one = buildGarment([{ width: 1, height: 1, inside: (u, v) => !(u > 0.9 && v > 0.9), place: (u, v) => [u, v, 0] }], [], 0.5);
    expect(one.count).toBe(8);
    expect(one.index.length / 3).toBe(3 * 2 + 1);
    const last = Array.from(one.index.slice(-3)), P = (i: number) => [one.start[i * 4], one.start[i * 4 + 1]];
    // (wound as the others: facing +z)
    expect(Math.sign((P(last[1])[0] - P(last[0])[0]) * (P(last[2])[1] - P(last[0])[1]) - (P(last[1])[1] - P(last[0])[1]) * (P(last[2])[0] - P(last[0])[0]))).toBe(1);
    // (the tunic's neckline is bevelled so; its armpits' corners, sewn on all three points, are not)
    const g = build('tunic', 0.0125), T = g.index.length / 3 - g.seamTriangles;
    let halves = 0;
    const seen = new Map<string, number>();
    for (let k = 0; k < T; k++) { const v = [0, 1, 2].map((a) => g.index[k * 3 + a]); if (v.every((i) => g.partner[i] !== i)) halves++; for (const i of v) seen.set(`${i}`, (seen.get(`${i}`) ?? 0) + 1); }
    expect(halves).toBe(0);
    // (more triangles than two a whole square: the bevels)
    let squares = 0;
    const at = new Map<string, number>();
    for (let i = 0; i < g.count; i++) at.set(`${g.grid[i * 4]},${g.grid[i * 4 + 1]},${g.grid[i * 4 + 2]}`, i);
    for (let i = 0; i < g.count; i++) { const [p, c, r] = [g.grid[i * 4], g.grid[i * 4 + 1], g.grid[i * 4 + 2]]; if (at.has(`${p},${c + 1},${r}`) && at.has(`${p},${c},${r + 1}`) && at.has(`${p},${c + 1},${r + 1}`)) squares++; }
    expect(T).toBeGreaterThan(2 * squares);
    expect(T - 2 * squares).toBeLessThan(80);
  });
  it('tunic: is cut on the grid`s own lines, so it is as wide at 4 cm spacing as at 1.25 cm', () => {
    // (cut on lines between the grid's, the body at 4 cm was a square narrower each side, 0.97 m round a form of 1.01 m)
    for (const spacing of [0.04, 0.0125]) {
      const g = build('tunic', spacing), t = tunic(spacing);
      let widest = 0, lowest = Infinity;
      for (let i = 0; i < g.count / 2; i++) { const u = Math.abs(g.uv[i * 2] - 0.525), v = g.uv[i * 2 + 1]; if (v < 0.2) widest = Math.max(widest, u); if (u > 0.4) lowest = Math.min(lowest, v); }
      expect(widest).toBeCloseTo(t.half, 6);
      expect(lowest).toBeCloseTo(t.under, 6);
      expect(Math.abs(2 * widest - 0.55)).toBeLessThan(spacing + 1e-6);
      expect(Math.abs(0.75 - lowest - 0.27)).toBeLessThan(spacing / 2 + 1e-6);
    }
    expect(stepOf(1.05, 0.04)).toBeCloseTo(1.05 / 26, 12);
    expect(stepOf(0.01, 0.04)).toBeCloseTo(0.01, 12);
  });
  it('tunic: its form holds its arms down from shoulder joints, inside the sleeves the flat pieces start with', () => {
    const p = pattern('tunic'), [, left, right] = p.body, slope = Math.tan((ARMS_DOWN * Math.PI) / 180);
    expect(right.a[0]).toBeCloseTo(JOINT, 9);
    expect(left.a[0]).toBeCloseTo(-JOINT, 9);
    expect((right.a[1] - right.b[1]) / (right.b[0] - right.a[0])).toBeCloseTo(slope, 9);
    // (friction 0.6 holds a sleeve on that slope)
    expect(slope).toBeLessThan(0.6);
    // (each arm's axis lies between the sleeve's top and underside where the pieces start, front 1 mm before it, back 1 mm behind)
    const t = tunic(0.0125), [front, back] = p.panels;
    for (const x of [JOINT, 0.3, 0.5]) {
      const yArm = right.a[1] - (x - JOINT) * slope, yTop = front.place(0.525 + x, 0.75)[1], yUnder = front.place(0.525 + x, t.under)[1];
      expect(yTop).toBeGreaterThan(yArm);
      expect(yUnder).toBeLessThan(yArm);
    }
    expect(front.place(0.3, 0.3)[2]).toBeCloseTo(0.001, 9);
    expect(back.place(0.3, 0.3)[2]).toBeCloseTo(-0.001, 9);
    expect(p.grow).toBeGreaterThan(0);
  });
  it('throw: one square, no seams, nothing pinned', () => {
    const g = build('throw');
    expect(g.seams).toBe(0);
    for (let i = 0; i < g.count; i++) expect(g.start[i * 4 + 3]).toBeGreaterThan(0);
  });
  it('is finer at the high tier`s spacing, its pieces the same size', () => {
    const lo = build('throw', 0.04), hi = build('throw', 0.0125);
    expect(hi.count).toBeGreaterThan(9 * lo.count);
    expect(Math.max(...hi.uv)).toBeCloseTo(Math.max(...lo.uv), 9);
  });
});

describe('a piece worn with its other side out', () => {
  const spec = { width: 1, height: 0.5, place: (u: number, v: number) => [u, v, 0] as const };
  const g = buildGarment([spec], [], 0.25), f = buildGarment([{ ...spec, flip: true }], [], 0.25);
  // (the normal of a triangle of the flat piece, by its winding)
  const facing = (x: Garment, t: number) => {
    const [a, b, c] = [0, 1, 2].map((k) => x.index[t * 3 + k]), P = (i: number) => [x.start[i * 4], x.start[i * 4 + 1]];
    return Math.sign((P(b)[0] - P(a)[0]) * (P(c)[1] - P(a)[1]) - (P(b)[1] - P(a)[1]) * (P(c)[0] - P(a)[0]));
  };
  it('winds its triangles the other way and gives its points their left and right neighbours changed over', () => {
    for (let t = 0; t < g.index.length / 3; t++) { expect(facing(g, t)).toBe(1); expect(facing(f, t)).toBe(-1); }
    expect(Array.from(f.near.slice(0, 4))).toEqual([1, 0, 0, 5]);
    for (let i = 0; i < g.count; i++) { expect(f.near[i * 4]).toBe(g.near[i * 4 + 1]); expect(f.near[i * 4 + 1]).toBe(g.near[i * 4]); expect(f.near[i * 4 + 2]).toBe(g.near[i * 4 + 2]); }
    expect(Array.from(f.link)).toEqual(Array.from(g.link));
  });
  it('has its UVs mirrored across, so it shows the cloth`s face: a twill keeps its hand round a garment', () => {
    for (let i = 0; i < g.count; i++) { expect(f.uv[i * 2]).toBeCloseTo(1 - g.uv[i * 2], 12); expect(f.uv[i * 2 + 1]).toBe(g.uv[i * 2 + 1]); }
    // (seen from outside, u then runs the same way round on both: on the piece as cut, along +x with its face toward +z;
    // on the turned piece, whose face is toward -z, along -x, which is to the right for a viewer standing behind it)
    const along = (x: Garment) => Math.sign((x.start[1 * 4] - x.start[0]) * (x.uv[1 * 2] - x.uv[0]));
    expect(along(g)).toBe(1);
    expect(along(f)).toBe(-1);
  });
  it('is the tunic`s back and the throw, so every panel faces out', () => {
    expect(pattern('tunic').panels.map((p) => !!p.flip)).toEqual([false, true]);
    expect(pattern('throw').panels[0].flip).toBe(true);
    expect(pattern('skirt').panels[0].flip).toBeFalsy();
  });
});

describe('the seams closed', () => {
  it('pairs sewn points both ways', () => {
    for (const kind of ['skirt', 'tunic'] as const) {
      const g = build(kind);
      let pairs = 0;
      for (let i = 0; i < g.count; i++) { expect(g.partner[g.partner[i]]).toBe(i); if (g.partner[i] !== i) pairs++; }
      expect(pairs).toBe(2 * g.seams);
    }
  });
  it('sews the tunic`s armpit corners, which are on no edge of the piece', () => {
    const g = build('tunic', 0.0125), half = g.count / 2;
    let corners = 0;
    for (let i = 0; i < half; i++) {
      const u = Math.abs(g.uv[i * 2] - 0.525), v = g.uv[i * 2 + 1];
      // (the corner point: the body`s outermost column, the sleeve`s lowest row, at 0.475 on this grid)
      if (Math.abs(u - 0.275) < 0.006 && Math.abs(v - 0.475) < 0.006 && g.near[i * 4] !== i && g.near[i * 4 + 1] !== i && g.near[i * 4 + 2] !== i && g.near[i * 4 + 3] !== i) { corners++; expect(g.partner[i]).toBe(i + half); }
    }
    expect(corners).toBe(2);
  });
  it('joins the points next in from each sewn pair two apart, at their flat distance, so a seam resists folding', () => {
    const g = build('skirt'), p = pattern('skirt'), cols = Math.round(p.panels[0].width / 0.04) + 1, rows = Math.round(p.panels[0].height / 0.04) + 1, du = p.panels[0].width / (cols - 1);
    // (row 3: column 1 to the last but one, round the back of the seam)
    const l = links(g, 3 * cols + 1).filter((x) => x.kind === ACROSS);
    expect(l.length).toBe(1);
    expect(l[0].j).toBe(3 * cols + cols - 2);
    expect(l[0].rest).toBeCloseTo(2 * du, 6);
    let across = 0;
    for (let i = 0; i < g.count; i++) across += links(g, i).filter((x) => x.kind === ACROSS).length;
    expect(across).toBe(2 * rows);
    // (the tunic: under each point of the shoulder seam, front to back)
    const t = build('tunic'), half = t.count / 2;
    let top = 0;
    for (let i = 0; i < half; i++) for (const x of links(t, i)) if (x.kind === ACROSS) { expect(x.j).toBe(i + half); expect(t.partner[i]).toBe(i); top++; }
    expect(top).toBeGreaterThan(30);
    expect(build('throw').link.filter((_, k) => k % 4 === 2).includes(ACROSS)).toBe(false);
  });
  it('adds two triangles along each sewn cut edge, from the edge to its partners`, with no area when the pair is drawn at one place', () => {
    for (const [kind, spacing] of [['skirt', 0.04], ['tunic', 0.04], ['tunic', 0.0125]] as const) {
      const g = build(kind, spacing), T = g.index.length / 3;
      expect(g.seamTriangles).toBeGreaterThan(0);
      expect(g.seamTriangles % 2).toBe(0);
      const one = (i: number) => Math.min(i, g.partner[i]);
      for (let t = T - g.seamTriangles; t < T; t++) {
        const [a, b, c] = [0, 1, 2].map((k) => g.index[t * 3 + k]);
        for (const i of [a, b, c]) expect(g.partner[i]).not.toBe(i);
        expect(new Set([one(a), one(b), one(c)]).size).toBeLessThan(3);
      }
      // (the panels' own triangles never join a point to its partner)
      for (let t = 0; t < T - g.seamTriangles; t++) { const v = [0, 1, 2].map((k) => g.index[t * 3 + k]); expect(v.some((i) => v.includes(g.partner[i]) && g.partner[i] !== i)).toBe(false); }
    }
    // (the skirt's one seam: a quad between each two rows)
    const p = pattern('skirt'), rows = Math.round(p.panels[0].height / 0.04) + 1;
    expect(build('skirt').seamTriangles).toBe(2 * (rows - 1));
    expect(build('throw').seamTriangles).toBe(0);
  });
  it('cuts the tunic`s neck, sleeves and body wider than round the form with the deepest relief a cloth is drawn with', () => {
    const deep = 0.033;
    for (const spacing of [0.04, 0.0125]) {
      const p = pattern('tunic', spacing), t = tunic(spacing), [torso, arm, , neck] = p.body;
      expect(2 * Math.PI * NECK).toBeGreaterThan(2 * Math.PI * (neck.r + deep));
      expect(2 * (0.75 - t.under)).toBeGreaterThan(2 * Math.PI * (arm.r + deep));
      expect(4 * t.half).toBeGreaterThan(2 * Math.PI * (torso.r + deep));
    }
  });
});
