import { describe, it, expect } from 'vitest';
import { frameGpuMs, type TimedPass } from '../src/timing/index';

// A frame's three passes as the GPU stamps them when it is kept busy: every pass ends a frame period after the one
// before, and begins `depth` periods before it ends (the time the frame waited in the queue).
const queued = (frames: number, period: number, depth: number, t0 = 1000): TimedPass[] =>
  Array.from({ length: frames }, (_, f) => [0, 1, 2].map((k) => ({ frame: 10 + f, begin: t0 + (f - depth) * period + k * 0.01, end: t0 + f * period + k * 0.01 }))).flat();

describe('frameGpuMs', () => {
  it('needs two frames', () => {
    expect(frameGpuMs([])).toBeNull();
    expect(frameGpuMs([{ frame: 1, begin: 5, end: 9 }, { frame: 1, begin: 6, end: 10 }])).toBeNull();
  });
  it('reads the frame period on a busy GPU, however deep the queue', () => {
    for (const depth of [1, 3, 11.7]) {
      const g = frameGpuMs(queued(40, 4, depth))!;
      expect(g.frames).toBe(39);
      expect(g.render).toBeCloseTo(4, 6);
      expect(g.compute).toBe(0);
    }
  });
  it('leaves out the gaps when the GPU is idle between frames', () => {
    // (2 ms of work every 16 ms; the passes of a frame overlap and are counted once)
    const passes: TimedPass[] = [];
    for (let f = 0; f < 10; f++) passes.push({ frame: f, begin: 100 + f * 16, end: 101.5 + f * 16 }, { frame: f, begin: 100.5 + f * 16, end: 102 + f * 16 });
    const g = frameGpuMs(passes)!;
    expect(g.frames).toBe(9);
    expect(g.render).toBeCloseTo(2, 9);
  });
  it('gives compute the time only compute passes covered', () => {
    const passes: TimedPass[] = [{ frame: 0, begin: 1, end: 2 }];
    for (let f = 1; f <= 4; f++) passes.push({ frame: f, begin: f * 10, end: f * 10 + 3 }, { frame: f, begin: f * 10 + 2, end: f * 10 + 5, compute: true });
    const g = frameGpuMs(passes)!;
    expect(g.render).toBeCloseTo(3, 9);
    expect(g.compute).toBeCloseTo(2, 9);
  });
  it('leaves out queries the GPU never wrote', () => {
    const passes = queued(20, 5, 2);
    passes.push({ frame: 15, begin: 0, end: 0 }, { frame: 16, begin: 2000, end: 0 });
    expect(frameGpuMs(passes)!.render).toBeCloseTo(5, 6);
  });
  it('does not care in what order the passes come', () => {
    expect(frameGpuMs(queued(12, 7, 2).reverse())!.render).toBeCloseTo(7, 6);
  });
});
