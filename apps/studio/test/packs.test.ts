import { describe, it, expect } from 'vitest';
import { PNG } from 'pngjs';
import { crc32 as nodeCrc } from 'node:zlib';
import { encodePng, crc32 } from '../src/png';
import { packMaps, packReadme, gltfPlane, base64, pascal, PACK_IDS, type Sources, type PackInfo, type PackImage } from '../src/packs';
import { makeSeamless } from '../src/seamless';
import { realSize } from '../../../packages/schema/src/size';

// A 2 x 2 set of maps whose every channel differs, so a value landing in the wrong channel shows.
const W = 2, H = 2, N = W * H;
const rgba = (f: (i: number) => [number, number, number]) => Uint8Array.from({ length: N * 4 }, (_, k) => (k % 4 === 3 ? 255 : f(Math.floor(k / 4))[k % 4]));
const grey = (f: (i: number) => number) => rgba((i) => [f(i), f(i), f(i)]);
const src: Sources = {
  w: W, h: H,
  albedo: rgba((i) => [200 + i, 100 + i, 50 + i]),
  normal: rgba((i) => [120 + i, 140 + i, 250 - i]),
  roughness: grey((i) => 30 + 10 * i),
  metallic: grey((i) => (i % 2 ? 255 : 0)),
  ao: grey((i) => 180 + 20 * i),
  height: grey((i) => 60 + i),
  height16: Uint16Array.from({ length: N }, (_, i) => 1000 * i + 7),
};
// (sample c of pixel i of a pack image)
const at = (im: PackImage, i: number, c = 0) => im.data[i * im.channels + c];
const each = (f: (i: number) => void) => { for (let i = 0; i < N; i++) f(i); };
const get = (files: PackImage[], key: PackImage['key']) => files.find((f) => f.key === key)!;
const rough = (i: number) => 30 + 10 * i, metal = (i: number) => (i % 2 ? 255 : 0), ao = (i: number) => 180 + 20 * i;

describe('engine packs: every channel of every pack', () => {
  it('Unreal: sRGB colour, DirectX normal (green flipped), ORM as R occlusion, G roughness, B metallic, height', () => {
    const f = packMaps('unreal', 'red-brick-wall', src);
    expect(f.map((x) => x.name)).toEqual(['T_RedBrickWall_BC.png', 'T_RedBrickWall_N.png', 'T_RedBrickWall_ORM.png', 'T_RedBrickWall_H.png']);
    const bc = get(f, 'colour'), n = get(f, 'normal'), orm = get(f, 'packed');
    expect([bc.channels, bc.srgb, n.srgb, orm.srgb]).toEqual([3, true, false, false]);
    each((i) => {
      expect([at(bc, i, 0), at(bc, i, 1), at(bc, i, 2)]).toEqual([200 + i, 100 + i, 50 + i]);
      expect([at(n, i, 0), at(n, i, 1), at(n, i, 2)]).toEqual([120 + i, 255 - (140 + i), 250 - i]);
      expect([at(orm, i, 0), at(orm, i, 1), at(orm, i, 2)]).toEqual([ao(i), rough(i), metal(i)]);
    });
  });
  it('Unity URP: one map with R metallic, G occlusion, B unused, A smoothness = 1 - roughness; OpenGL normal', () => {
    const f = packMaps('unity-urp', 'x', src), m = get(f, 'packed'), n = get(f, 'normal');
    expect(m.name).toBe('x_MetalAOSmooth.png');
    expect(m.channels).toBe(4);
    each((i) => {
      expect([at(m, i, 0), at(m, i, 1), at(m, i, 2), at(m, i, 3)]).toEqual([metal(i), ao(i), 0, 255 - rough(i)]);
      expect(at(n, i, 1)).toBe(140 + i);
    });
  });
  it('Unity HDRP: mask map R metallic, G occlusion, B detail mask (white), A smoothness', () => {
    const m = get(packMaps('unity-hdrp', 'x', src), 'packed');
    expect(m.name).toBe('x_MaskMap.png');
    each((i) => expect([at(m, i, 0), at(m, i, 1), at(m, i, 2), at(m, i, 3)]).toEqual([metal(i), ao(i), 255, 255 - rough(i)]));
  });
  it('Godot: OpenGL normal, ORM as R occlusion, G roughness, B metallic', () => {
    const f = packMaps('godot', 'x', src), orm = get(f, 'packed'), n = get(f, 'normal');
    expect(f.map((x) => x.name)).toEqual(['x_albedo.png', 'x_normal.png', 'x_orm.png', 'x_height.png']);
    each((i) => {
      expect([at(orm, i, 0), at(orm, i, 1), at(orm, i, 2)]).toEqual([ao(i), rough(i), metal(i)]);
      expect([at(n, i, 0), at(n, i, 1), at(n, i, 2)]).toEqual([120 + i, 140 + i, 250 - i]);
    });
  });
  it('glTF: occlusion in R, roughness in G, metalness in B, in one image the material uses twice', () => {
    const f = packMaps('gltf', 'x', src), orm = get(f, 'packed');
    each((i) => expect([at(orm, i, 0), at(orm, i, 1), at(orm, i, 2)]).toEqual([ao(i), rough(i), metal(i)]));
    const info: PackInfo = { id: 'x', name: 'X', size: 2, metres: [0.3, 0.3], sizeWhy: 'test', heightMetres: 0.01, seamless: true, lost: [] };
    const doc = JSON.parse(gltfPlane(info, f));
    const mat = doc.materials[0], uri = (t: { index: number }) => doc.images[doc.textures[t.index].source].uri;
    expect(uri(mat.pbrMetallicRoughness.baseColorTexture)).toBe('x_baseColor.png');
    expect(uri(mat.pbrMetallicRoughness.metallicRoughnessTexture)).toBe('x_occlusionRoughnessMetallic.png');
    expect(uri(mat.occlusionTexture)).toBe('x_occlusionRoughnessMetallic.png');
    expect(uri(mat.normalTexture)).toBe('x_normal.png');
    expect(doc.images.map((i: { uri: string }) => i.uri)).not.toContain('x_height.png');
    expect(doc.accessors[0].max).toEqual([0.15, 0.15, 0]);
    // (the buffer decodes to the plane: 4 positions, 4 normals, 4 tangents, 4 UVs, 6 indices)
    const bin = Buffer.from(doc.buffers[0].uri.split(',')[1], 'base64');
    expect(bin.length).toBe(doc.buffers[0].byteLength);
    expect(Array.from(new Float32Array(bin.buffer, bin.byteOffset, 3))).toEqual([-0.15, -0.15, 0].map(Math.fround));
  });
  it('fills a missing metalness with 0 and a missing occlusion with 1', () => {
    const orm = get(packMaps('godot', 'x', { ...src, metallic: null, ao: null }), 'packed');
    each((i) => expect([at(orm, i, 0), at(orm, i, 2)]).toEqual([255, 0]));
  });
  it('writes the height at 16 bits where it was read so, else 8', () => {
    for (const p of PACK_IDS) {
      if (p === 'plain') continue;
      const h16 = get(packMaps(p, 'x', src), 'height'), h8 = get(packMaps(p, 'x', { ...src, height16: null }), 'height');
      expect([h16.depth, h16.channels, Array.from(h16.data)]).toEqual([16, 1, [7, 1007, 2007, 3007]]);
      expect([h8.depth, Array.from(h8.data)]).toEqual([8, [60, 61, 62, 63]]);
    }
  });
  it('says how to import each, with the real size', () => {
    const info: PackInfo = { id: 'x', name: 'X', size: 2, metres: [1.05, 1.05], sizeWhy: '14 brick courses', heightMetres: 0.02, seamless: true, lost: [] };
    const ue = packReadme('unreal', info, packMaps('unreal', 'x', src));
    expect(ue).toMatch(/1\.05 m across/);
    expect(ue).toMatch(/Normalmap[\s\S]*Masks \(no sRGB\)/);
    expect(packReadme('unity-urp', info, packMaps('unity-urp', 'x', src))).toMatch(/Metallic Alpha/);
    expect(packReadme('godot', info, packMaps('godot', 'x', src))).toMatch(/Invert Y off/);
    expect(pascal('red-brick-wall')).toBe('RedBrickWall');
    expect(base64(new Uint8Array([1, 2, 3, 4]))).toBe(Buffer.from([1, 2, 3, 4]).toString('base64'));
  });
});

describe('the PNG writer', () => {
  it('uses the CRC-32 PNG specifies', () => {
    const d = new TextEncoder().encode('IEND');
    expect(crc32(d)).toBe(nodeCrc(d));
  });
  it('writes 16-bit greyscale that a PNG decoder reads back exactly', async () => {
    const w = 37, h = 5, data = Uint16Array.from({ length: w * h }, (_, i) => (i * 2654435761) % 65536);
    const png = PNG.sync.read(Buffer.from(await encodePng({ width: w, height: h, channels: 1, depth: 16, data })), { skipRescale: true });
    expect([png.width, png.height, png.depth, png.colorType]).toEqual([w, h, 16, 0]);
    const back = png.data as unknown as Uint16Array;
    for (let i = 0; i < w * h; i++) expect(back[i * 4]).toBe(data[i]);
  });
  it('keeps colour under an alpha of 0 (what a canvas loses)', async () => {
    const data = Uint8Array.from([10, 20, 30, 0, 40, 50, 60, 255, 70, 80, 90, 1, 1, 2, 3, 128]);
    const png = PNG.sync.read(Buffer.from(await encodePng({ width: 2, height: 2, channels: 4, depth: 8, data })));
    expect(Array.from(png.data)).toEqual(Array.from(data));
  });
  it('writes RGB and grey', async () => {
    const rgb = PNG.sync.read(Buffer.from(await encodePng({ width: 1, height: 2, channels: 3, depth: 8, data: Uint8Array.from([1, 2, 3, 4, 5, 6]) })));
    expect(Array.from(rgb.data)).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
  });
});

describe('the seamless fold at more than 8 bits', () => {
  it('folds a float map as the 8-bit one, without rounding', () => {
    const n = 16, band = 4, Nn = n + band;
    const f = Float32Array.from({ length: Nn * Nn * 4 }, (_, k) => (k % 4 === 3 ? 255 : 100 + 50 * Math.sin(k * 0.37) + 0.3));
    const u8 = Uint8ClampedArray.from(f, (v) => Math.round(v));
    const a = makeSeamless(f, n, band, 'data', true), b = makeSeamless(u8, n, band, 'data', true);
    expect(a).toBeInstanceOf(Float32Array);
    let fractional = 0;
    for (let i = 0; i < a.length; i++) { expect(Math.abs(a[i] - b[i])).toBeLessThan(1.5); if (Math.abs(a[i] - Math.round(a[i])) > 1e-3) fractional++; }
    expect(fractional).toBeGreaterThan(n * n);
  });
});

describe('the real size of a tile', () => {
  it('comes from the preset, then the structure, then the family', () => {
    expect(realSize({ family: 'stone', realSize: 2 })).toMatchObject({ metres: 2, from: 'preset' });
    expect(realSize({ family: 'ceramic', structure: { type: 'masonry', kind: 'brick', scale: 7 } })).toMatchObject({ metres: 1.05, from: 'structure' });
    expect(realSize({ family: 'metal', structure: { type: 'metalwork', kind: 'corrugated', scale: 4 } })).toMatchObject({ metres: 0.608, from: 'structure' });
    expect(realSize({ family: 'fabric', structure: { type: 'weave', threadsPerUnit: 90 } })).toMatchObject({ metres: 0.06, from: 'structure' });
    expect(realSize({ family: 'gem' })).toMatchObject({ metres: 0.05, from: 'family' });
  });
});
