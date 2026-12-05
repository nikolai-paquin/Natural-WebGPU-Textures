import { describe, expect, it } from 'vitest';
import { gatheredCloth } from '../src/fabric/drape';
import { FixedStep } from '../src/physics/step';
import * as THREE from 'three';
import { createCloth, drapeOf } from '../src/fabric/cloth';

describe('gathered cloth', () => {
  it('pins its top row gathered in and set in and out in depth', () => {
    const cols = 40, rows = 48, v = gatheredCloth(cols, rows, 2.3, 2.1, { gather: 0.6, folds: 6 });
    const xs = [], zs = [];
    for (let c = 0; c < cols; c++) { expect(v.weight[c]).toBe(0); xs.push(v.pos[c * 3]); zs.push(v.pos[c * 3 + 2]); }
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2.3 * 0.6, 5);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.1);
    for (let i = cols; i < cols * rows; i++) expect(v.weight[i]).toBe(1);
  });

  it('settles into folds, without stretching far or blowing up', () => {
    const cols = 40, rows = 48, v = gatheredCloth(cols, rows, 2.3, 2.1);
    for (let i = 0; i < 480; i++) v.step(1 / 120, { drag: 6, iterations: 10 });
    expect(Array.from(v.pos).every(Number.isFinite)).toBe(true);
    // (a column, top to hem, stays near its length)
    let length = 0;
    for (let r = 1; r < rows; r++) length += v.distance((r - 1) * cols + 20, r * cols + 20);
    expect(length).toBeGreaterThan(2.1 * 0.97);
    expect(length).toBeLessThan(2.1 * 1.1);
    // (halfway down the cloth still goes in and out: folds, not a flat sheet)
    const r = 24, zs = Array.from({ length: cols }, (_, c) => v.pos[(r * cols + c) * 3 + 2]);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.08);
    // (the same steps give the same cloth)
    const w = gatheredCloth(cols, rows, 2.3, 2.1);
    for (let i = 0; i < 480; i++) w.step(1 / 120, { drag: 6, iterations: 10 });
    expect(Array.from(w.pos)).toEqual(Array.from(v.pos));
  });
});

describe('fixed step', () => {
  it('spends time in whole steps and keeps the remainder', () => {
    const f = new FixedStep(1 / 120, 4);
    expect(f.advance(1 / 60, () => {})).toBe(2);
    expect(f.advance(1 / 240, () => {})).toBe(0);
    expect(f.advance(1 / 240, () => {})).toBe(1);
  });

  it('takes no more than its cap in a slow frame, and drops the rest', () => {
    const f = new FixedStep(1 / 120, 4), hs: number[] = [];
    expect(f.advance(0.5, (h) => hs.push(h))).toBe(4);
    expect(hs.every((h) => h === 1 / 120)).toBe(true);
    expect(f.advance(0, () => {})).toBeLessThanOrEqual(1);
    expect(f.advance(-1, () => {})).toBe(0);
  });
});

describe('the cloth you can take hold of', () => {
  it('draws a mesh three times finer than it simulates, curved through the simulated points, its cut edges marked', () => {
    const c = createCloth({ settle: 60 }), g = c.geometry;
    expect(g.attributes.position.count).toBe(118 * 142);
    expect(g.userData.clothEdges).toEqual([1, 1, 1, 0]);
    expect(Array.from(g.attributes.position.array as Float32Array).every(Number.isFinite)).toBe(true);
    // (the UVs run the flat cloth's true distances)
    const uv = g.attributes.uv.array as Float32Array;
    expect(Math.max(...uv.filter((_, i) => i % 2 === 0))).toBeCloseTo(2.3, 5);
    expect(Math.max(...uv.filter((_, i) => i % 2 === 1))).toBeCloseTo(2.1, 5);
    c.dispose();
  });
  it('settles the same way every time (still mode is deterministic)', () => {
    const a = createCloth({ settle: 120 }), b = createCloth({ settle: 120 });
    expect(Array.from(a.geometry.attributes.position.array as Float32Array)).toEqual(Array.from(b.geometry.attributes.position.array as Float32Array));
  });
  it('can still be taken hold of and pulled', () => {
    const c = createCloth({ settle: 120 }), mesh = new THREE.Mesh(c.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new THREE.Ray(new THREE.Vector3(0, -1, 5), new THREE.Vector3(0, 0, -1));
    expect(c.grab(ray, mesh)).toBe(true);
    const before = (c.geometry.attributes.position.array as Float32Array).slice();
    c.drag(new THREE.Ray(new THREE.Vector3(0.3, -0.8, 5), new THREE.Vector3(0, 0, -1)));
    c.step(0.1);
    c.release();
    const after = c.geometry.attributes.position.array as Float32Array;
    expect(after.some((v, i) => Math.abs(v - before[i]) > 0.01)).toBe(true);
    expect(Array.from(after).every(Number.isFinite)).toBe(true);
  });
  it('maps a preset\'s sag to how stiffly it folds', () => {
    expect(drapeOf()).toEqual({ bend: 0.15, folds: 6 });
    expect(drapeOf(0).bend!).toBeGreaterThan(drapeOf(1).bend!);
    expect(drapeOf(1).folds!).toBeGreaterThan(drapeOf(0).folds!);
  });
});
