import { describe, it, expect } from 'vitest';
import { percentile, summarise, withinBudget, share, agrees } from '../lib/gpu-stats.mjs';

describe('gpu-stats', () => {
  it('takes the median and interpolates the percentile', () => {
    expect(percentile([3, 1, 2], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile(Array.from({ length: 101 }, (_, i) => i), 95)).toBe(95);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 50)).toBeNaN();
  });
  it('summarises', () => expect(summarise([1, 2, 3])).toEqual({ median: 2, p95: 2.9, n: 3 }));
  it('checks the budget', () => { expect(withinBudget(4.1, 240)).toBe(true); expect(withinBudget(4.2, 240)).toBe(false); });
  it('takes GPU time and frame rate together as a share of a second', () => {
    expect(share(4, 250)).toBe(1);
    expect(share(1.5, 400)).toBeCloseTo(0.6);
    // (burlap as first read, 5.66 ms at 184 fps, and the old cotton-gauze reading, 54.69 ms at 99 fps)
    expect(share(5.66, 184)).toBeCloseTo(1.04, 2);
    expect(share(54.69, 99)).toBeCloseTo(5.41, 2);
  });
  it('says whether a GPU time and a frame rate can both be right', () => {
    expect(agrees(5.66, 184)).toBe(true);
    expect(agrees(1.5, 400)).toBe(true);
    expect(agrees(54.69, 99)).toBe(false);
    expect(agrees(33.92, 256)).toBe(false);
    expect(agrees(5, 250)).toBe(true);
    expect(agrees(5.1, 250)).toBe(false);
    expect(agrees(5.1, 250, 0.3)).toBe(true);
  });
});
