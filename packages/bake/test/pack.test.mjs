import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { packMaterial } from '../src/index.mjs';
import { validatePreset } from '../../core/src/preset.ts';

const picture = async (dir) => {
  const file = join(dir, 'in.png'), data = Buffer.alloc(300 * 200 * 3);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37) % 256;
  await sharp(data, { raw: { width: 300, height: 200, channels: 3 } }).png().toFile(file);
  return file;
};

describe('packMaterial', () => {
  for (const tile of [false, true]) {
    it(`writes a valid folder (tile ${tile})`, async () => {
      const dir = mkdtempSync(join(tmpdir(), 'pack-')), out = join(dir, 'old-brick');
      const r = await packMaterial(await picture(dir), out, { name: 'Old Brick', size: 128, tile, blend: 16 });
      for (const f of ['color.webp', 'normal.webp', 'preset.json']) expect(existsSync(join(out, f))).toBe(true);
      const preset = JSON.parse(readFileSync(join(out, 'preset.json'), 'utf8'));
      expect(validatePreset(preset)).toEqual([]);
      expect(preset.id).toBe('old-brick');
      expect(existsSync(join(out, 'PROVENANCE.json'))).toBe(false);
      expect((await sharp(join(out, 'color.webp')).metadata()).width).toBeLessThanOrEqual(128);
      expect(r.totalKB).toBeLessThan(400);
      expect(Object.keys(r.provenance)).toContain('materials/stone/old-brick/color.webp');
    });
  }
  it('refuses a bad folder name', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-'));
    await expect(packMaterial(await picture(dir), join(dir, 'Bad Name'))).rejects.toThrow(/folder name/);
  });
});
