import { describe, it, expect } from 'vitest';
import { approach, FOLLOW } from '../src/attrs';
import { follower, placeLight, findKey } from '../src/rig';
import * as THREE from 'three';

// (steps a value toward a target at a steady frame rate for `seconds`, returning where it is and how many frames it took to arrive)
const run = (fps: number, seconds: number, from = 0, to = 1) => {
  let v = from, arrived = -1;
  const n = Math.round(seconds * fps);
  for (let i = 0; i < n; i++) { v = approach(v, to, 1 / fps); if (v === to && arrived < 0) arrived = i + 1; }
  return { v, arrived };
};

describe('the scroll ease', () => {
  it('converges: about 63% of the way in one time constant, all the way soon after', () => {
    expect(run(60, FOLLOW).v).toBeCloseTo(1 - Math.exp(-1), 2);
    expect(run(60, 2).v).toBe(1);
    // (and from above, toward a lower target)
    expect(run(60, 2, 1, 0).v).toBe(0);
  });
  it('is the same at any frame rate', () => {
    // (times a whole number of frames at each rate)
    for (const t of [0.1, 0.2, 0.5]) {
      const at30 = run(30, t).v, at60 = run(60, t).v, at240 = run(240, t).v;
      expect(Math.abs(at30 - at60)).toBeLessThan(1e-3);
      expect(Math.abs(at60 - at240)).toBeLessThan(1e-3);
    }
    // (two half steps land where one whole step does, exactly)
    expect(approach(approach(0, 1, 0.008), 1, 0.008)).toBeCloseTo(approach(0, 1, 0.016), 12);
  });
  it('stops: it lands exactly on the target in a bounded number of frames', () => {
    const { arrived } = run(60, 5);
    expect(arrived).toBeGreaterThan(0);
    // (within 1e-3 of a full sweep: ln(1e3) time constants, about 0.7 s at 0.1 s)
    expect(arrived / 60).toBeLessThan(0.75);
    expect(arrived / 60).toBeGreaterThan(0.6);
    expect(approach(0.5, 0.5, 0.016)).toBe(0.5);
  });
  it('jumps with no time constant, and never overshoots', () => {
    expect(approach(0, 1, 0.016, 0)).toBe(1);
    let v = 0;
    for (let i = 0; i < 100; i++) { v = approach(v, 1, 0.05); expect(v).toBeLessThanOrEqual(1); }
    // (a long frame, as after a tab comes back, just lands)
    expect(approach(0, 1, 10)).toBe(1);
  });
});

// A stage with only what the follower and placeLight use: frames run by hand, the light aimed, a key light in a scene.
function fakeStage() {
  const frames = new Set<(dt: number) => void>(), aims: unknown[][] = [];
  const scene = new THREE.Scene(), key = new THREE.DirectionalLight();
  key.position.set(1, 2, 3);
  scene.add(key, key.target);
  const stage = { scene, onFrame(fn: (dt: number) => void) { frames.add(fn); return () => frames.delete(fn); }, aimLight: (...a: unknown[]) => aims.push(a) };
  const tick = (dt = 1 / 60) => { for (const fn of [...frames]) fn(dt); };
  return { stage: stage as never, frames, aims, tick };
}

describe('the follower', () => {
  it('jumps the first time and when asked (reduced motion), and asks for no frames then', () => {
    const f = fakeStage(), seen: number[] = [];
    const s = follower(() => f.stage, (v) => seen.push(v));
    s.to(0.3, false);
    expect(seen).toEqual([0.3]);
    s.to(0.9, true);
    expect(seen.at(-1)).toBe(0.9);
    expect(f.frames.size).toBe(0);
  });
  it('eases toward a new target frame by frame, then stops asking for frames', () => {
    const f = fakeStage(), seen: number[] = [];
    const s = follower(() => f.stage, (v) => seen.push(v));
    s.to(0, false);
    s.to(1, false);
    expect(f.frames.size).toBe(1);
    f.tick();
    expect(seen.at(-1)).toBeGreaterThan(0);
    expect(seen.at(-1)).toBeLessThan(0.3);
    // (a target moved while easing: the same loop carries on toward it)
    s.to(0.5, false);
    expect(f.frames.size).toBe(1);
    for (let i = 0; i < 120 && f.frames.size; i++) f.tick();
    expect(seen.at(-1)).toBe(0.5);
    expect(f.frames.size).toBe(0);
  });
});

describe('placing the light for the page', () => {
  it('swings the key with the scroll and sends the spotlight to where the scroll asks', () => {
    const f = fakeStage(), key = findKey(f.stage)!;
    const from = key.light.position.clone();
    placeLight(f.stage, key, false, { pointer: false, scroll: true }, 0.5, 0.5);
    // (mid pass: the rig's own direction, and the spotlight in the middle of its sweep)
    expect(key.light.position.distanceTo(from)).toBeLessThan(1e-6);
    expect(f.aims.at(-1)).toEqual([0, 0.35]);
    placeLight(f.stage, key, false, { pointer: false, scroll: true }, 0.2, 0.9);
    expect(key.light.position.distanceTo(from)).toBeGreaterThan(0.1);
    expect((f.aims.at(-1) as number[])[0]).toBeCloseTo(-1.1 + 2.2 * 0.9, 6);
    // (fixed: the resting spot, the key at the rig's own place)
    placeLight(f.stage, key, false, { pointer: false, scroll: false }, null, null);
    expect(f.aims.at(-1)).toEqual([0.35, 0.45]);
    expect(key.light.position.distanceTo(from)).toBeLessThan(1e-6);
  });
});
