import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createCover, cellsFor, tileGeometry, TILE } from '../src/flat/index';
import { meshSpacing } from '../src/depth/spacing';

describe('flat cover', () => {
  it('covers the view with whole tiles on a fixed grid, any aspect', () => {
    for (const [hw, hh] of [[4, 1.25], [0.875, 2.08], [0.3, 0.3], [10, 6]]) {
      const cells = cellsFor(hw, hh);
      const xs = cells.map(([x]) => x), ys = cells.map(([, y]) => y);
      expect(Math.min(...xs)).toBeLessThanOrEqual(-hw);
      expect(Math.max(...xs) + TILE).toBeGreaterThanOrEqual(hw);
      expect(Math.min(...ys)).toBeLessThanOrEqual(-hh);
      expect(Math.max(...ys) + TILE).toBeGreaterThanOrEqual(hh);
      for (const [x, y] of cells) { expect(Math.abs(x % TILE)).toBe(0); expect(Math.abs(y % TILE)).toBe(0); }
      // (no tile wholly out of view)
      for (const [x, y] of cells) { expect(x + TILE).toBeGreaterThan(-hw); expect(y + TILE).toBeGreaterThan(-hh); expect(x).toBeLessThan(hw); expect(y).toBeLessThan(hh); }
    }
  });
  it('gives each tile UVs equal to its position, tangents along u, and a margin for the baked relief', () => {
    const g = tileGeometry(2, -4), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) { expect(uv.getX(i)).toBe(p.getX(i)); expect(uv.getY(i)).toBe(p.getY(i)); expect(p.getZ(i)).toBe(0); }
    expect(g.attributes.tangent.getX(0)).toBe(1);
    g.computeBoundingBox();
    // (the box the bake measures reaches past the tile; the triangles do not)
    expect(g.boundingBox!.min.x).toBeLessThan(2);
    expect(g.boundingBox!.max.y).toBeGreaterThan(-2);
    expect(g.index!.count).toBe(6);
    expect(Math.max(...Array.from(g.index!.array))).toBe(3);
    // (too coarse to be displaced: the relief is parallax, as on the slab)
    expect(meshSpacing(g)).toBeGreaterThan(0.045);
  });
  it('makes a material for each tile, keeps tiles when resized, and frees what it made', () => {
    const made: THREE.Material[] = [];
    let freed = 0;
    const make = () => { const m = new THREE.MeshStandardMaterial(); m.addEventListener('dispose', () => freed++); made.push(m); return m; };
    const c = createCover(make);
    c.object.userData.cover(4, 1.25);
    const first = c.object.children.length;
    expect(first).toBe(cellsFor(4, 1.25).length);
    expect(new Set(c.object.children.map((t) => (t as THREE.Mesh).material)).size).toBe(first);
    c.object.userData.cover(1, 1);
    c.object.userData.cover(4, 1.25);
    expect(made.length).toBe(first);
    c.setMaterial(make);
    expect(freed).toBe(first);
    c.dispose();
    expect(freed).toBe(2 * first);
    expect(c.object.children.length).toBe(0);
  });
});
