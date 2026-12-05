// The dense specimens (W4-03): each shape in DENSE_SHAPES made f times finer along each direction, its seams matched so
// that moving every point along its normal by a height read at its position cannot open a crack; the usual meshes
// left exactly as they were.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { specimenGeometry, matchSeams, DENSE_SHAPES, type SpecimenShape } from '../src/shapes/index';
import { meshSpacing } from '../src/depth/spacing';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;

// (a rough height at a point, as the layer reads the baked relief at the object-space position)
const height = (x: number, y: number, z: number) => 0.03 * Math.sin(37 * x + 11 * y) * Math.cos(23 * z - 7 * x) + 0.01 * Math.sin(91 * y + 53 * z);

// Every point displaced; then every group of points that were within 1e-5 of each other must have landed on exactly
// one place. Returns the largest gap found between such points after the move.
function crack(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal, moved = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const h = height(p.getX(i), p.getY(i), p.getZ(i));
    moved.set([p.getX(i) + n.getX(i) * h, p.getY(i) + n.getY(i) * h, p.getZ(i) + n.getZ(i) * h], i * 3);
  }
  // (points bucketed by position rounded to 1e-4, neighbours compared within the bucket and the ones beside it)
  const cell = new Map<string, number[]>(), at = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)];
  for (let i = 0; i < p.count; i++) {
    const k = at(i).map((c) => Math.round(c * 1e4)).join(',');
    (cell.get(k) ?? cell.set(k, []).get(k)!).push(i);
  }
  let worst = 0;
  for (const [k, list] of cell) {
    const [x, y, z] = k.split(',').map(Number), near: number[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) near.push(...(cell.get(`${x + dx},${y + dy},${z + dz}`) ?? []));
    for (const i of list) for (const j of near) {
      if (j <= i) continue;
      const a = at(i), b = at(j);
      if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-5) continue;
      worst = Math.max(worst, Math.hypot(moved[i * 3] - moved[j * 3], moved[i * 3 + 1] - moved[j * 3 + 1], moved[i * 3 + 2] - moved[j * 3 + 2]));
    }
  }
  return worst;
}

describe('dense specimens', () => {
  const shapes = Object.keys(DENSE_SHAPES) as SpecimenShape[];
  // (the usual meshes' counts, as they were before W4-03: with dense off nothing may change)
  const usual: Record<string, [number, number]> = { sphere: [27985, 54912], slab: [56598, 110696], knot: [8177, 15840], rough: [10086, 19200] };

  it('leaves every usual mesh as it was, and makes the same mesh without the option as with dense off', () => {
    for (const s of shapes) {
      const a = specimenGeometry(s), b = specimenGeometry(s, { dense: false });
      expect([a.attributes.position.count, tris(a)], s).toEqual(usual[s]);
      expect(Array.from(b.attributes.position.array), s).toEqual(Array.from(a.attributes.position.array));
      expect(Array.from(b.attributes.normal.array), s).toEqual(Array.from(a.attributes.normal.array));
    }
  });

  it('makes each listed shape about f squared times the triangles, finer than the layer’s line, finite, with tangents', () => {
    for (const s of shapes) {
      const f = DENSE_SHAPES[s]!, g = specimenGeometry(s, { dense: true });
      // (the sphere's pole rows are one triangle a square, so it falls short of f squared by under one per cent; a
      // factor that is not whole has its divisions rounded: the slab's 28 by 4/3 is 37, not 37.33)
      expect(Math.abs(tris(g) / (usual[s][1] * f * f) - 1), s).toBeLessThan(0.02);
      // (no more points than a frame can pay for, see DENSE_SHAPES: about 30 000 over the usual mesh)
      expect(g.attributes.position.count - usual[s][0], s).toBeLessThan(33000);
      // (never finer than the line the frame rate sets, see DENSE_SHAPES; the usual slab is at 0.0118)
      expect(meshSpacing(g), s).toBeGreaterThan(0.0085);
      expect(meshSpacing(g), s).toBeLessThan(0.045 / 2);
      expect(meshSpacing(g), s).toBeLessThan(meshSpacing(specimenGeometry(s)));
      for (const name of ['position', 'normal', 'uv', 'tangent']) expect((g.attributes[name].array as Float32Array).every(Number.isFinite), `${s} ${name}`).toBe(true);
      const n = g.attributes.normal;
      for (let i = 0; i < n.count; i += 97) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), s).toBeCloseTo(1, 4);
    }
  });

  it('keeps the shape: the same bounds and about the same UV range as the usual mesh', () => {
    for (const s of shapes) {
      const a = specimenGeometry(s), b = specimenGeometry(s, { dense: true });
      a.computeBoundingBox(); b.computeBoundingBox();
      expect(b.boundingBox!.min.distanceTo(a.boundingBox!.min), s).toBeLessThan(0.02);
      expect(b.boundingBox!.max.distanceTo(a.boundingBox!.max), s).toBeLessThan(0.02);
      const range = (g: THREE.BufferGeometry) => { const u = g.attributes.uv.array as Float32Array; let lo = Infinity, hi = -Infinity; for (let i = 0; i < u.length; i += 2) { lo = Math.min(lo, u[i]); hi = Math.max(hi, u[i]); } return [lo, hi]; };
      // (the sphere's columns are offset half a column at the poles, as three makes them: a little less at the finer mesh)
      range(b).forEach((x, i) => expect(Math.abs(x - range(a)[i]), s).toBeLessThan(0.02));
    }
  });

  it('opens no seam when every point is moved along its normal by a height read at its position', () => {
    for (const s of shapes) expect(crack(specimenGeometry(s, { dense: true })), s).toBe(0);
  });

  it('takes a factor of its own in place of the shape’s: 1 is the usual divisions with the seams matched', () => {
    const one = specimenGeometry('slab', { dense: 1 }), two = specimenGeometry('slab', { dense: 2 });
    expect([one.attributes.position.count, tris(one)]).toEqual(usual.slab);
    expect(crack(one)).toBe(0);
    expect(tris(two)).toBe(usual.slab[1] * 4);
    // (a shape not in DENSE_SHAPES is made as usual whatever is asked)
    expect(specimenGeometry('card', { dense: 2 }).attributes.position.count).toBe(specimenGeometry('card').attributes.position.count);
  });

  it('matchSeams joins copies of a point: one place, one normal; leaves single points alone', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1e-7, 0, 0, 1, 0, 0, 0.0002, 0, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1], 3));
    matchSeams(g);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    expect(p[3]).toBe(p[0]);
    expect(n[0]).toBeCloseTo(Math.SQRT1_2, 6); expect(n[4]).toBeCloseTo(Math.SQRT1_2, 6); expect(n[3]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(Array.from(p.slice(6))).toEqual([1, 0, 0, 0.0002, 0, 0].map((x) => Math.fround(x)));
  });

  // The fault W4-03 found in the usual slab, in numbers: where two faces of its box meet, each place is written twice
  // and each copy's normal was worked out from its own face, so a move of h along the normals parts the copies by
  // h times the distance between the two normals. (h for bark, the deepest slab material: its large relief, 0.09
  // units deep, moves the mesh by up to 0.045 either way.)
  it('the usual slab’s edge copies disagree, most at the corners; the dense slab’s agree exactly', () => {
    const apart = (g: THREE.BufferGeometry) => {
      const p = g.attributes.position, n = g.attributes.normal, seen = new Map<string, number[]>();
      let worst = 0, copies = 0, at = [0, 0, 0];
      const all: number[] = [];
      for (let i = 0; i < p.count; i++) {
        const k = [p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.round(c * 1e5)).join(',');
        for (const j of seen.get(k) ?? []) {
          const d = Math.hypot(n.getX(i) - n.getX(j), n.getY(i) - n.getY(j), n.getZ(i) - n.getZ(j));
          copies++; all.push(d);
          if (d > worst) { worst = d; at = [p.getX(i), p.getY(i), p.getZ(i)]; }
        }
        (seen.get(k) ?? seen.set(k, []).get(k)!).push(i);
      }
      all.sort((a, b) => a - b);
      return { worst, copies, at, median: all[all.length >> 1] ?? 0, over: all.filter((d) => d > 0.05).length };
    };
    const plain = apart(specimenGeometry('slab')), dense = apart(specimenGeometry('slab', { dense: true }));
    console.log(`usual slab: ${plain.copies} pairs of copies, normals up to ${plain.worst.toFixed(4)} apart (${(2 * Math.asin(plain.worst / 2) * 180 / Math.PI).toFixed(2)} degrees) at ${plain.at.map((x) => x.toFixed(3))}: a move of 0.045 opens ${(0.045 * plain.worst).toFixed(5)} units; median ${plain.median.toFixed(4)} (${(0.045 * plain.median).toFixed(5)} units), ${plain.over} pairs over 0.05; dense slab: ${dense.copies} pairs, ${dense.worst} apart`);
    expect(plain.worst).toBeGreaterThan(0);
    expect(plain.worst).toBeLessThan(0.6);
    expect(dense.copies).toBeGreaterThan(plain.copies);
    expect(dense.worst).toBe(0);
  });

  it('the usual meshes are the ones that crack: the test can tell', () => {
    // (the slab's box edges carry two normals for one place in the usual mesh; the dense one has none: shown above)
    expect(crack(specimenGeometry('slab'))).toBeGreaterThan(0);
  });
});
