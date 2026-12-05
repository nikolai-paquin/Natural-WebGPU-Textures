import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cutOf } from '../src/lucent/cut';
import { lucentParams } from '../src/lucent/params';
import { specimenGeometry } from '../src/shapes/index';

// (how far p lies outside the cut's planes: negative inside)
const outside = (planes: number[][], p: THREE.Vector3) => Math.max(...planes.map(([x, y, z, c]) => x * p.x + y * p.y + z * p.z - c));

describe('cut stones', () => {
  it('gives the planes of the gem and gem-step shapes, none for other shapes', () => {
    expect(cutOf('gem')!.planes).toHaveLength(33);
    expect(cutOf('gem-step')!.planes).toHaveLength(34);
    expect(cutOf('sphere')).toBeNull();
    expect(cutOf(undefined)).toBeNull();
  });
  it('the planes are unit normals and hold every vertex of the mesh on or inside them', () => {
    for (const shape of ['gem', 'gem-step'] as const) {
      const cut = cutOf(shape)!, g = specimenGeometry(shape), pos = g.attributes.position, v = new THREE.Vector3();
      for (const [x, y, z] of cut.planes) expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
      let worst = -Infinity;
      for (let i = 0; i < pos.count; i++) worst = Math.max(worst, outside(cut.planes, v.fromBufferAttribute(pos, i)));
      // (the crown of the step cut is taken as one slope per side, so its middle steps stand a little proud of it)
      expect(worst).toBeLessThan(0.06);
      expect(outside(cut.planes, new THREE.Vector3(0, -0.2, 0))).toBeLessThan(0);
      g.dispose();
    }
  });
  it('a crystal on a cut shape carries the cut, silk and zoning; elsewhere not', () => {
    const s = { type: 'crystal' as const, silk: 0.5, zoning: 0.3, feathers: 0.4 };
    const p = lucentParams(s, '#ff0000', '#ff0000', false, 'gem');
    expect(p.cut?.silk).toBe(0.5);
    expect(p.cut?.zoning).toBe(0.3);
    expect(p.a[3]).toBe(0.4);
    expect(lucentParams(s, '#ff0000', '#ff0000', false, 'crystal').cut).toBeUndefined();
  });
});
