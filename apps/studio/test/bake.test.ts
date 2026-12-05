import { describe, it, expect } from 'vitest';
import { blur, brightnessOf, prepare, normalOf, flipRows, fitSize, presetFor } from '../src/bake';
import { validatePreset } from '../../../packages/core/src/preset';

describe('in-browser bake', () => {
  it('blur keeps a flat picture flat and spreads a spot', () => {
    const w = 33, h = 33, flat = new Float32Array(w * h).fill(0.5);
    expect(blur(flat, w, h, 6).every((v) => Math.abs(v - 0.5) < 1e-5)).toBe(true);
    const spot = new Float32Array(w * h); spot[16 * w + 16] = 1;
    const b = blur(spot, w, h, 2);
    expect(b[16 * w + 16]).toBeLessThan(0.2);
    expect(b[16 * w + 18]).toBeGreaterThan(0);
    expect(b.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 3);
  });
  it('brightness weighs green most', () => {
    const b = brightnessOf([255, 0, 0, 255, 0, 255, 0, 255], 2);
    expect(b[1]).toBeGreaterThan(b[0]);
  });
  it('a bump gives a normal map that leans away from its middle, flat elsewhere', () => {
    const w = 64, h = 64, px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = Math.exp(-((x - 32) ** 2 + (y - 32) ** 2) / 60) * 255, i = (y * w + x) * 4;
      px.set([v, v, v, 255], i);
    }
    const n = normalOf(prepare(px, w, h), 6);
    expect(n.length).toBe(w * h * 4);
    const at = (x: number, y: number) => (y * w + x) * 4;
    expect(n[at(40, 32)]).toBeGreaterThan(128); // right of the peak the height falls, so the surface faces right
    expect(n[at(24, 32)]).toBeLessThan(128);
    expect(n[at(1, 1) + 2]).toBeGreaterThan(250);
  });
  it('flipRows reverses rows and fitSize caps the longer side', () => {
    const d = Uint8Array.from([1, 1, 1, 1, 2, 2, 2, 2]);
    expect([...flipRows(d, 1, 2)]).toEqual([2, 2, 2, 2, 1, 1, 1, 1]);
    expect(fitSize(4000, 2000)).toEqual({ w: 1024, h: 512 });
    expect(fitSize(30, 20)).toEqual({ w: 30, h: 20 });
  });
  it('the preset it writes is valid', () => {
    const p = presetFor({ aspect: 1.5, gloss: 0.4, ext: 'webp' });
    expect(validatePreset(p as never)).toEqual([]);
    expect(p.picture.map).toBe('color.webp');
  });
});
