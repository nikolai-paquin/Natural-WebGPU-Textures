import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries as threeMerge } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { specimenGeometry, rake, mergeGeometries, SPECIMEN_SHAPES, THIN, FACING, TILT, SWATCH_TILT } from '../src/shapes/index';
import type { Stage } from '../src/stage';

describe('specimen shapes', () => {
  it('makes every shape: finite positions, normals and UVs, about two units across, tangents where indexed', () => {
    for (const shape of SPECIMEN_SHAPES) {
      const g = specimenGeometry(shape), p = g.attributes.position;
      expect(p.count, shape).toBeGreaterThan(100);
      for (const name of ['position', 'normal', 'uv']) {
        const a = g.attributes[name].array as Float32Array;
        expect(a.every(Number.isFinite), `${shape} ${name}`).toBe(true);
      }
      if (g.index) expect(g.attributes.tangent, shape).toBeDefined();
      g.computeBoundingSphere();
      expect(g.boundingSphere!.radius, shape).toBeGreaterThan(0.7);
      expect(g.boundingSphere!.radius, shape).toBeLessThan(2.5);
      g.dispose();
    }
  });
  it('marks the card and the swatch for the shaders that read their edges', () => {
    expect(specimenGeometry('card').userData.sheetEdges).toBe(true);
    expect(specimenGeometry('swatch').userData.clothEdges).toEqual([1, 1, 1, 1]);
  });
  it('makes the same geometry each time (the studio and the element draw one shape)', () => {
    const a = specimenGeometry('fish').attributes.position.array, b = specimenGeometry('fish').attributes.position.array;
    expect(Array.from(a.slice(0, 300))).toEqual(Array.from(b.slice(0, 300)));
  });
  it('merges parts exactly as three.js does (indexed and not)', () => {
    const same = (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      expect(Object.keys(a.attributes)).toEqual(Object.keys(b.attributes));
      for (const k of Object.keys(a.attributes)) {
        expect(a.attributes[k].array.constructor).toBe(b.attributes[k].array.constructor);
        expect(Array.from(a.attributes[k].array)).toEqual(Array.from(b.attributes[k].array));
        expect(a.attributes[k].itemSize).toBe(b.attributes[k].itemSize);
      }
      expect(a.index ? Array.from(a.index.array) : null).toEqual(b.index ? Array.from(b.index.array) : null);
      expect(a.index?.array.constructor).toBe(b.index?.array.constructor);
    };
    const indexed = () => [new THREE.PlaneGeometry(1, 1, 4, 5), new THREE.CylinderGeometry(0.1, 0.2, 0.4, 8, 1), new THREE.SphereGeometry(1, 40, 30)];
    same(mergeGeometries(indexed()), threeMerge(indexed())!);
    const loose = () => [new THREE.CylinderGeometry(0.3, 0.3, 1, 6, 1, true).toNonIndexed(), new THREE.ConeGeometry(0.3, 0.5, 6, 1, true).toNonIndexed()];
    same(mergeGeometries(loose()), threeMerge(loose())!);
  });
  it('cuts the stones flat: 57 facets on the brilliant (plus the girdle), each triangle\'s normal its own face\'s', () => {
    for (const shape of ['gem', 'gem-step'] as const) {
      const g = specimenGeometry(shape), p = g.attributes.position, n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      expect(g.index).toBeNull();
      const faces: THREE.Vector3[] = [];
      for (let t = 0; t < p.count; t += 3) {
        a.fromBufferAttribute(p, t); b.fromBufferAttribute(p, t + 1).sub(a); c.fromBufferAttribute(p, t + 2).sub(a);
        const fn = b.cross(c).normalize();
        for (let k = 0; k < 3; k++) expect(fn.dot(new THREE.Vector3().fromBufferAttribute(n, t + k)), shape).toBeGreaterThan(0.9999);
        if (!faces.some((f) => f.dot(fn) > 0.9999)) faces.push(fn.clone());
      }
      if (shape === 'gem') expect(faces.length).toBe(57 + 16);
    }
  });
  it('lays the mushroom\'s UVs out as three charts: the cap round (0, 0), the gills round (5, 0), the stem from u 8', () => {
    const uv = specimenGeometry('mushroom').attributes.uv, us = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    expect(us.filter((u) => u > 1.5 && u < 4).length).toBe(0);
    expect(us.filter((u) => u > 6 && u < 8).length).toBe(0);
    expect(us.some((u) => u < 0) && us.some((u) => u > 4 && u < 6) && us.some((u) => u >= 8)).toBe(true);
  });
  it('knows which are sheets and which face the visitor', () => {
    expect(THIN).toEqual(expect.arrayContaining(['leaf', 'flower', 'swatch', 'drape', 'wing', 'wing-broad']));
    expect(TILT).toEqual({ swatch: SWATCH_TILT, gem: 0.45, 'gem-step': 0.45 });
    expect(FACING).toEqual(['relief', 'swatch']);
  });
  it('rakes the key across a relief and leaves other lighting as set', () => {
    const scene = new THREE.Scene(), key = new THREE.DirectionalLight(0xffffff, 2), spot = new THREE.SpotLight(0xffffff, 4);
    key.position.set(2.8, 1.7, 1).normalize().multiplyScalar(6);
    scene.add(key, key.target, spot);
    scene.environmentIntensity = 1;
    let set = '';
    const stage = { scene, setLighting: (l: string) => { set = l; } } as unknown as Stage;
    rake(stage, 'studio', true);
    expect(set).toBe('studio');
    expect(key.intensity).toBeCloseTo(4);
    expect(spot.intensity).toBeCloseTo(1.8);
    expect(key.position.length()).toBeCloseTo(6);
    expect(key.position.x / key.position.length()).toBeCloseTo(0.8 / Math.hypot(0.8, 0.5, 0.34));
    rake(stage, 'candle', true);
    expect(key.intensity).toBeCloseTo(4);
  });
});
