import { describe, expect, it } from 'vitest';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { normalFromHeight, seamlessTile, bakeNormal, bakeTile } from '../src/index.mjs';

describe('normalFromHeight', () => {
  it('a flat height faces straight out', () => {
    const n = normalFromHeight(new Float32Array(16), 4, 4);
    expect(Array.from(n.slice(0, 4))).toEqual([128, 128, 255, 255]);
  });
  it('a slope rising to the right leans left', () => {
    const w = 8, h = 4, height = Float32Array.from({ length: w * h }, (_, i) => (i % w) * 0.1);
    const n = normalFromHeight(height, w, h, { depth: 4 });
    const i = (1 * w + 4) * 4;
    expect(n[i]).toBeLessThan(110);
    expect(n[i + 1]).toBe(128);
  });
  it('wrapping reads across the edges', () => {
    const w = 8, h = 1, height = Float32Array.from({ length: w }, (_, x) => Math.sin((x / w) * Math.PI * 2));
    const n = normalFromHeight(height, w, h, { wrap: true, depth: 2 });
    expect(n[0]).toBeLessThan(128);
  });
});

describe('seamlessTile', () => {
  it('comes out smaller by the blend, its start running on from its end', () => {
    const w = 40, h = 40, img = Float32Array.from({ length: w * h }, (_, i) => (i % w) * 3 + Math.floor(i / w));
    const t = seamlessTile(img, w, h, 1, 8);
    expect([t.width, t.height]).toEqual([32, 32]);
    // (the tile's first column, away from the top blend, is what followed its last in the picture)
    expect(t.data[20 * 32]).toBe(img[20 * w + 32]);
    expect(t.data[20 * 32 + 31]).toBe(img[20 * w + 31]);
  });
  it('refuses a blend wider than the picture allows', () => {
    expect(() => seamlessTile(new Float32Array(100), 10, 10, 1, 6)).toThrow();
  });
});

describe('baking files', () => {
  it('writes a normal map and a tile', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bake-')), src = join(dir, 'src.png');
    const w = 160, h = 160, px = Buffer.from(Uint8Array.from({ length: w * h * 3 }, (_, i) => 128 + 100 * Math.sin((Math.floor(i / 3) % w) / 9)));
    await sharp(px, { raw: { width: w, height: h, channels: 3 } }).png().toFile(src);
    expect(await bakeNormal(src, join(dir, 'n.webp'))).toEqual({ width: 160, height: 160 });
    expect(await bakeTile(src, join(dir, 't.webp'), { blend: 32 })).toEqual({ width: 128, height: 128 });
    expect((await sharp(join(dir, 'n.webp')).metadata()).hasAlpha).toBe(true);
    expect(statSync(join(dir, 't.webp')).size).toBeGreaterThan(0);
  });
});
