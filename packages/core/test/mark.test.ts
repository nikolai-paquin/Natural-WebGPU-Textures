import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { markParams, validateMark, hasMark, rasterKey, MARK_MODES, MARK_SVG_MAX } from '../src/mark/params';
import { signedDistance, transform1, smoothField } from '../src/mark/field';
import { joinMark, type MarkField } from '../src/mark/apply';
import { createMaterial } from '../src/material';
import '../src/all/index';
import { MeshPhysicalNodeMaterial, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { DepthJoin } from '../src/blend/join';

const ROOT = fileURLToPath(new URL('../../../materials', import.meta.url));
const presets = () => readdirSync(ROOT).flatMap((family) => readdirSync(join(ROOT, family))
  .map((id) => join(ROOT, family, id, 'preset.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8'))));

describe('the mark block', () => {
  it('fills in defaults and clamps', () => {
    const p = markParams({ text: 'Hi' });
    expect(p).toMatchObject({ text: 'Hi', svg: '', mode: 'deboss', depth: 0.5, bevel: 0.3, size: 1, x: 0, y: 0, weight: 600, italic: false, foilColor: '#d4a640' });
    expect(markParams({ mode: 'carve' }).bevel).toBe(1);
    expect(markParams({ depth: 4, size: 0, weight: 1234, mode: 'melt' as never, font: 'x;}' })).toMatchObject({ depth: 1, size: 0.05, weight: 900, mode: 'deboss', font: 'Georgia, "Times New Roman", serif' });
    expect(markParams({ svg: 'x'.repeat(MARK_SVG_MAX + 1) }).svg).toBe('');
  });
  it('names what is wrong', () => {
    expect(validateMark(undefined)).toEqual([]);
    expect(validateMark({ text: 'VERITAS', font: '"Playfair Display", Georgia, serif', weight: 400, italic: true, mode: 'carve', depth: 0.4, bevel: 1, size: 1.1, x: 0, y: 0.2 })).toEqual([]);
    expect(validateMark({ svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>', mode: 'foil', foilColor: '#c0c0c0' })).toEqual([]);
    expect(validateMark({ text: 'a', svg: '<svg></svg>' })[0]).toMatch(/not both/);
    expect(validateMark({ svg: '<div>no</div>' })[0]).toMatch(/must be an SVG/);
    expect(validateMark({ svg: `<svg>${'x'.repeat(MARK_SVG_MAX)}</svg>` })[0]).toMatch(/at most 40000/);
    expect(validateMark({ text: 'x'.repeat(65) })[0]).toMatch(/at most 64/);
    expect(validateMark({ text: 'a\u0007b' })[0]).toMatch(/control/);
    expect(validateMark({ mode: 'melt', depth: 2, size: 9, x: 4, foilColor: 'gold', font: 'a;b' })).toHaveLength(6);
    expect(validateMark({ colour: 'red' })[0]).toMatch(/not a mark setting/);
    expect(validateMark([])).toEqual(['mark must be an object']);
  });
  it('knows when there is something to draw, and what its picture depends on', () => {
    expect(hasMark({ mode: 'foil' })).toBe(false);
    expect(hasMark({ text: '  ' })).toBe(false);
    expect(hasMark({ text: 'A' })).toBe(true);
    expect(rasterKey(markParams({ text: 'A', depth: 0.1 }))).toBe(rasterKey(markParams({ text: 'A', depth: 0.9, mode: 'cast' })));
    expect(rasterKey(markParams({ text: 'A' }))).not.toBe(rasterKey(markParams({ text: 'A', italic: true })));
  });
  it('every preset in materials/ has a sound mark block, or none', () => {
    for (const p of presets()) expect(validateMark(p.mark), p.id).toEqual([]);
  });
});

describe('the distance field', () => {
  it('is the exact 1D squared distance to the nearest sample', () => {
    const f = Float64Array.from([1e20, 0, 1e20, 1e20, 1e20, 0, 1e20]), d = new Float64Array(7);
    transform1(f, d, 7, new Int32Array(7), new Float64Array(8));
    expect([...d]).toEqual([1, 0, 1, 4, 1, 0, 1]);
  });
  it('matches a brute-force distance on a binary image, signed', () => {
    const w = 23, h = 17, cover = new Float32Array(w * h);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < cover.length; i++) cover[i] = rand() < 0.15 ? 1 : 0;
    const sd = signedDistance(cover, w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const inside = cover[y * w + x] === 1;
      let best = Infinity;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if ((cover[j * w + i] === 1) !== inside) best = Math.min(best, (i - x) ** 2 + (j - y) ** 2);
      expect(sd[y * w + x]).toBeCloseTo(inside ? -Math.sqrt(best) : Math.sqrt(best), 5);
    }
  });
  it('keeps an anti-aliased edge where its coverage puts it, to a fraction of a texel', () => {
    // (a disc of radius 20 texels, its edge texels covered in proportion, supersampled)
    const n = 64, r = 20, c = 31.5, cover = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let a = 0;
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (Math.hypot(x + (i + 0.5) / 8 - 0.5 - c, y + (j + 0.5) / 8 - 0.5 - c) < r) a++;
      cover[y * n + x] = a / 64;
    }
    const sd = signedDistance(cover, n, n);
    let worst = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) worst = Math.max(worst, Math.abs(sd[y * n + x] - (Math.hypot(x - c, y - c) - r)));
    expect(worst).toBeLessThan(0.6);
    expect(sd[31 * n + 31]).toBeCloseTo(0.707 - r, 0);
  });
});

describe('smoothing the field', () => {
  it('leaves a ramp as it is and evens out a wiggle', () => {
    const w = 12, h = 9, f = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f[y * w + x] = x - 5.5 + (y % 2 ? 0.3 : -0.3);
    smoothField(f, w, h);
    for (let y = 2; y < h - 2; y++) for (let x = 3; x < w - 3; x++) expect(f[y * w + x]).toBeCloseTo(x - 5.5, 1);
  });
});

describe('joining a mark to a material', () => {
  // (a tiny field: what the join needs, no canvas)
  const field: MarkField = { texture: new THREE.DataTexture(new Uint16Array(4), 2, 2, THREE.RedFormat, THREE.HalfFloatType), width: 2, height: 2, cw: 1, ch: 1, sd: new Float32Array(4), stitches: () => new THREE.DataTexture(new Uint16Array(8), 2, 2, THREE.RGFormat, THREE.HalfFloatType), dispose() {} };
  it('joins every relief-drawing preset in materials/, in every mode, and changes nothing else', () => {
    let n = 0;
    for (const p of presets()) {
      if (p.picture) continue;
      const plain = createMaterial(p);
      if (!plain.userData.depth) { expect(joinMark(plain, markParams({ text: 'A' }), field), p.id).toBe(false); continue; }
      for (const mode of MARK_MODES) {
        const m = createMaterial(p);
        expect(joinMark(m, markParams({ text: 'A', mode }), field), p.id).toBe(true);
        // (one join, named for its mode and for where the family reads its height: 3 object space, 2 the UVs)
        expect(m.userData.depth.joins.map((j: DepthJoin) => j.key), p.id).toEqual([`mark${MARK_MODES.indexOf(mode)}${m.userData.depth.space === 'uv' ? 2 : 3}`]);
        expect(m.userData.mark, p.id).toHaveProperty('uMkO');
      }
      // (a material without a mark has no join)
      expect(createMaterial(p).userData.depth.joins, p.id).toEqual([]);
      expect(plain.userData.mark, p.id).toBeUndefined();
      n++;
    }
    expect(n).toBeGreaterThan(60);
    // (seven modes for every relief preset: longer than the default 5 s on a busy machine)
  }, 60000);
});

describe('a stitched outline', () => {
  // (a disc of radius 20 texels in a 64 by 64 field: its signed distance, negative inside)
  const w = 64, h = 64, sd = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sd[y * w + x] = Math.hypot(x - 32, y - 32) - 20;
  it('runs whole stitches round the outline, the thread on the edge, gaps between', async () => {
    const { stitchField } = await import('../src/mark/stitch');
    const len = 2 * Math.PI * 20 / 12, f = stitchField(sd, w, h, len, 1, 6);
    // (on the circle: some texels on a stitch, some in the gaps; far from it, the field's reach)
    let on = 0, gap = 0;
    for (let k = 0; k < 360; k++) {
      const a = (k / 360) * 2 * Math.PI, x = Math.round(32 + 20 * Math.cos(a)), y = Math.round(32 + 20 * Math.sin(a)), d = f[(y * w + x) * 2];
      if (d < 0.8) on++; else if (d > 1.2) gap++;
    }
    expect(on).toBeGreaterThan(180);
    expect(gap).toBeGreaterThan(30);
    expect(f[(32 * w + 32) * 2]).toBe(6);
    // (12 stitches: the position along each runs 0 to 1, so it jumps back 11 or 12 times going round once)
    let drops = 0, last = -1;
    for (let k = 0; k <= 720; k++) {
      const a = (k / 720) * 2 * Math.PI, x = Math.round(32 + 20 * Math.cos(a)), y = Math.round(32 + 20 * Math.sin(a)), o = (y * w + x) * 2;
      if (f[o] < 0.8) { if (last >= 0 && Math.abs(f[o + 1] - last) > 0.5) drops++; last = f[o + 1]; }
    }
    expect(drops).toBeGreaterThanOrEqual(11);
    expect(drops).toBeLessThanOrEqual(12);
  });
});

describe('joining a mark through a list of joins', () => {
  const field: MarkField = { texture: new THREE.DataTexture(new Uint16Array(4), 2, 2, THREE.RedFormat, THREE.HalfFloatType), width: 2, height: 2, cw: 1, ch: 1, sd: new Float32Array(4), stitches: () => new THREE.DataTexture(new Uint16Array(8), 2, 2, THREE.RGFormat, THREE.HalfFloatType), dispose() {} };
  const made = (joins?: DepthJoin[]) => {
    const m = new MeshPhysicalNodeMaterial();
    m.userData.depth = { prepare: () => undefined, uniforms: { uDepth: uniform(new Vector4()) }, space: 'uv', ...(joins ? { joins } : {}) };
    return m;
  };
  it('leaves it as it was while the depth layer has no list of joins, and one without the layer', () => {
    const m = made(), prepare = m.userData.depth.prepare;
    expect(joinMark(m, markParams({ text: 'A' }), field)).toBe(false);
    expect(m.userData.depth.prepare).toBe(prepare);
    expect(m.userData.mark).toBeUndefined();
    expect(joinMark(new MeshPhysicalNodeMaterial(), markParams({ text: 'A' }), field)).toBe(false);
  });
  it('joins through the list in every mode, placed in the middle of each mesh\'s UVs or on the flat cover\'s origin', () => {
    for (const mode of MARK_MODES) {
      const joins: DepthJoin[] = [], m = made(joins);
      expect(joinMark(m, markParams({ text: 'A', mode, x: 0.1 }), field)).toBe(true);
      expect(joins).toHaveLength(1);
      expect(joins[0].key).toBe(`mark${MARK_MODES.indexOf(mode)}2`);
      expect(Object.keys(joins[0].uniforms)).toEqual(expect.arrayContaining(['uMkA', 'uMkO', 'uMkB', 'uMkC', 'uMkT', ...(mode === 'stitch' ? ['uMkS'] : [])]));
      for (const k of ['begin', 'relief', 'near', 'shade', 'slope', 'look'] as const) expect(typeof joins[0][k]).toBe('function');
      expect(joins[0].before).toBe(true);
      const plane = new THREE.PlaneGeometry(2, 1);
      plane.attributes.uv.array.forEach((_, i, a) => { (a as Float32Array)[i] *= 4; });
      m.userData.depth.prepare(new THREE.Mesh(plane));
      expect(m.userData.mark.uMkO.value.x).toBeCloseTo(2.1);
      expect(m.userData.mark.uMkO.value.y).toBeCloseTo(2);
      // (or on the flat cover's origin, which its tiles carry)
      const tile = new THREE.PlaneGeometry(2, 2);
      tile.userData.markOrigin = [0, 0];
      m.userData.depth.prepare(new THREE.Mesh(tile));
      expect(m.userData.mark.uMkO.value.x).toBeCloseTo(0.1);
    }
  });
});
