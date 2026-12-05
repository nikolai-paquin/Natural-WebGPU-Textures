import { describe, expect, it } from 'vitest';
import { autoTier, slowRun, shouldDrop, deviceTier, frameTime, stepDown, TIER_LINES } from '../src/stage';

describe('auto quality', () => {
  it('starts low on touch or a small screen, high otherwise', () => {
    expect(autoTier(true, false)).toBe('low');
    expect(autoTier(false, true)).toBe('low');
    expect(autoTier(false, false)).toBe('high');
  });
  it('counts only consecutive slow frames', () => {
    let run = 0;
    for (let i = 0; i < 29; i++) run = slowRun(run, 1 / 20);
    expect(shouldDrop(run)).toBe(false);
    expect(shouldDrop(slowRun(run, 1 / 20))).toBe(true);
    expect(slowRun(run, 1 / 60)).toBe(0);
  });
  it('treats a long gap as a pause, not a slow frame', () => expect(slowRun(10, 2)).toBe(0));
});

describe('the device tier (deviceTier, frameTime, stepDown)', () => {
  it('is high on a desktop that says nothing, or a strong one', () => {
    expect(deviceTier({})).toBe('high');
    expect(deviceTier({ cores: 16, memory: 8 })).toBe('high');
    expect(deviceTier({ cores: 8 })).toBe('high');
  });
  it('keeps autoTier first: touch or a small screen is low', () => {
    expect(deviceTier({ coarse: true, cores: 8, memory: 8 })).toBe('low');
    expect(deviceTier({ small: true, cores: 8 })).toBe('low');
  });
  it('is low at 4 cores or fewer, or 2 GB or less', () => {
    expect(deviceTier({ cores: 4, memory: 8 })).toBe('low');
    expect(deviceTier({ cores: 8, memory: 2 })).toBe('low');
    expect(deviceTier({ cores: 5, memory: 4 })).toBe('high');
  });
  it('is weak at 1 GB or less, or 2 cores with 2 GB or a touch screen', () => {
    expect(deviceTier({ memory: 1 })).toBe('weak');
    expect(deviceTier({ memory: 0.5, cores: 8 })).toBe('weak');
    expect(deviceTier({ cores: 2, memory: 2 })).toBe('weak');
    expect(deviceTier({ cores: 2, coarse: true })).toBe('weak');
    expect(deviceTier({ cores: 2, memory: 4 })).toBe('low');
    expect(deviceTier({ cores: 2 })).toBe('low');
  });
  it('takes the middle frame, leaving out the first three', () => {
    expect(frameTime([500, 400, 300, 16, 17, 18, 100, 16])).toBe(17);
    expect(frameTime([1, 2])).toBe(0);
    expect(frameTime([16, 16, 16, 900, 20, 1200, 22])).toBe(22);
  });
  it('steps down once when frames are slower than a thirtieth of a second', () => {
    expect(TIER_LINES.slowMs).toBeCloseTo(33.33, 1);
    expect(stepDown('high', 16.7)).toBe('high');
    expect(stepDown('high', 50)).toBe('low');
    expect(stepDown('low', 50)).toBe('weak');
    expect(stepDown('low', 20)).toBe('low');
  });
});
