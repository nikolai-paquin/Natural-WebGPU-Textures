import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { makeAtlas, frontIndex, overlapShare } from '../src/atlas';
import { writeGlb, readGlb, checkGlb } from '../src/glb';
import { specimenGeometry, SPECIMEN_SHAPES } from '../../../packages/core/src/shapes/index';

const input = (g: THREE.BufferGeometry) => ({ position: g.attributes.position.array, uv: g.attributes.uv.array, index: g.index ? g.index.array : null });
// (a 1x1 PNG: the signature, then a few bytes; checkGlb looks at the signature only)
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('atlas', () => {
  it('lays every studio shape out in the square without overlap, filling much of it', () => {
    for (const shape of SPECIMEN_SHAPES) {
      const g = specimenGeometry(shape), a = makeAtlas([input(g)], 1024, 4), p = a.parts[0];
      for (const v of p.atlas) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      // (every triangle kept, but for islands with no area on the surface or in UV, which cannot be mapped)
      expect(p.index.length).toBeGreaterThanOrEqual(0.99 * (g.index ? g.index.count : g.attributes.position.count));
      expect(overlapShare(a.parts, 256)).toBeLessThan(0.02);
      expect(a.fill).toBeGreaterThan(0.3);
    }
  }, 60000); // (eleven shapes, some of 100,000 triangles: about 3 s alone, slower on a busy machine)
  it('keeps a box\'s faces apart (their UVs overlap) and turns mirrored triangles round for the bake', () => {
    const g = new THREE.BoxGeometry(1, 2, 0.5), a = makeAtlas([input(g)], 512, 4);
    expect(a.charts).toBe(6);
    expect(overlapShare(a.parts, 256)).toBe(0);
    const p = a.parts[0], mirrored = { ...p, atlas: p.atlas.map((v, i) => (i % 2 ? v : 1 - v)) }, f = frontIndex(mirrored);
    for (let t = 0; t < f.length; t += 3) {
      const [i, j, k] = [f[t], f[t + 1], f[t + 2]], A = mirrored.atlas;
      expect((A[j * 2] - A[i * 2]) * (A[k * 2 + 1] - A[i * 2 + 1]) - (A[k * 2] - A[i * 2]) * (A[j * 2 + 1] - A[i * 2 + 1])).toBeGreaterThanOrEqual(0);
    }
  });
  it('cuts a long island into pieces, so a 2:1 sphere does not leave half the square empty', () => {
    const a = makeAtlas([input(new THREE.SphereGeometry(1, 32, 16))], 512, 2);
    expect(a.fill).toBeGreaterThan(0.8);
  });
});

describe('glb', () => {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mesh = { name: 'box', position: box.attributes.position.array as Float32Array, normal: box.attributes.normal.array as Float32Array, uv: box.attributes.uv.array as Float32Array, tangent: new Float32Array(box.attributes.position.count * 4).fill(1), index: Uint32Array.from(box.index!.array) };
  const material = { name: 'm', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } }, normalTexture: { index: 2 }, occlusionTexture: { index: 1 } };
  it('writes a GLB that reads back: header, padded chunks, accessors, indices, PNG images, the material', () => {
    const bytes = writeGlb({ meshes: [mesh], images: ['a', 'orm', 'n'].map((name) => ({ name, png: PNG })), material, extras: { note: 'x' } });
    expect(bytes.length % 4).toBe(0);
    const { json } = readGlb(bytes);
    expect(json.asset.version).toBe('2.0');
    expect(json.asset.extras.note).toBe('x');
    const c = checkGlb(bytes);
    expect(c.vertices).toBe(24);
    expect(c.triangles).toBe(12);
    expect(c.textures).toBe(3);
    expect(c.images.map((i) => i.name)).toEqual(['a', 'orm', 'n']);
    const pos = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    expect(pos.min).toEqual([-0.5, -0.5, -0.5]);
    expect(pos.max).toEqual([0.5, 0.5, 0.5]);
    expect(json.accessors[json.meshes[0].primitives[0].indices].componentType).toBe(5123);
  });
  it('unlit: the extension named and used', () => {
    const bytes = writeGlb({ meshes: [mesh], images: [{ name: 'a', png: PNG }], material: { pbrMetallicRoughness: { baseColorTexture: { index: 0 } }, extensions: { KHR_materials_unlit: {} } }, extensionsUsed: ['KHR_materials_unlit'] });
    const { json } = readGlb(bytes);
    expect(json.extensionsUsed).toEqual(['KHR_materials_unlit']);
    expect(json.materials[0].extensions.KHR_materials_unlit).toEqual({});
  });
  it('refuses what is broken', () => {
    expect(() => readGlb(new Uint8Array(40))).toThrow(/magic/);
    const bad = writeGlb({ meshes: [{ ...mesh, index: Uint32Array.from([0, 1, 99]) }], images: [], material: {} });
    expect(() => checkGlb(bad)).toThrow(/index past/);
    const notPng = writeGlb({ meshes: [mesh], images: [{ name: 'x', png: new Uint8Array([1, 2, 3, 4]) }], material: {} });
    expect(() => checkGlb(notPng)).toThrow(/not a PNG/);
  });
});
