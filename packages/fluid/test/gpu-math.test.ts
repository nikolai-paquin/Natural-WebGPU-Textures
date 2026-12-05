import { describe, expect, it } from 'vitest';
import { Fluid } from '../src/solver';
import { cohesionSpline, tensionFor, tensionMove, summarise, atRest, screenBox, MERCURY_TENSION, constants, scorrFor, blurShares, spacingFor, gridDims, cellOf, cellIndex, cellHash, hashNeighbours, referenceStep, discOffsets, bucketsFor, NEIGHBOURS } from '../src/gpu-math';

// The GPU liquid's arithmetic (gpu-math.ts, which gpu-sim.ts writes out in TSL) checked against the CPU solver.

// (the CPU solver's private pieces, read for comparison)
type Inside = { cell(x: number, y: number, z: number): number; dims: [number, number, number]; w(r2: number): number };
const inside = (f: Fluid) => f as unknown as Inside;

// A small seeded random, so the clouds are the same each run.
const random = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe('gpu fluid arithmetic', () => {
  it('has the CPU solver\'s kernel, radius and rest density for its spacing', () => {
    for (const spacing of [0.045, spacingFor(50000)]) {
      const f = new Fluid({ spacing }), c = constants(spacing);
      expect(c.h).toBeCloseTo(f.h, 12);
      expect(c.rest / f.rest).toBeCloseTo(1, 10);
      for (const r of [0, 0.3, 0.7, 0.99]) expect(c.w((r * c.h) ** 2) / inside(f).w((r * c.h) ** 2) || 1).toBeCloseTo(1, 10);
    }
    expect(spacingFor(1200)).toBeCloseTo(0.045, 12);
    // (the same volume of liquid: n spacing³ is the same)
    expect(50000 * spacingFor(50000) ** 3).toBeCloseTo(1200 * 0.045 ** 3, 10);
  });

  it('files a point in the same cell as the CPU solver, numbered the same way', () => {
    const f = new Fluid(), dims = gridDims(f.h), rnd = random(3);
    expect(dims).toEqual(inside(f).dims);
    for (let i = 0; i < 500; i++) {
      // (inside the box and a little outside it, where both clamp)
      const x = rnd() * 3.2 - 1.6, y = rnd() * 2.9 - 0.9, z = rnd() * 3.2 - 1.6;
      expect(cellIndex(cellOf(x, y, z, f.h, dims), dims)).toBe(inside(f).cell(x, y, z));
    }
  });

  it('hashes as unsigned 32-bit arithmetic wraps', () => {
    // (worked by hand in BigInt: (a·p1 xor b·p2 xor c·p3) mod 2³², then masked)
    const big = (a: number, b: number, c: number, mask: number) =>
      Number((((BigInt(a) * 73856093n) ^ (BigInt(b) * 19349663n) ^ (BigInt(c) * 83492791n)) & 0xffffffffn) & BigInt(mask));
    for (const [a, b, c] of [[0, 0, 0], [1, 2, 3], [98, 87, 99], [61, 5, 40], [97, 97, 97]]) expect(cellHash(a, b, c, 131071)).toBe(big(a, b, c, 131071));
    expect(bucketsFor(1200)).toBe(4096);
    expect(bucketsFor(50000)).toBe(131072);
  });

  it('finds exactly the neighbours a brute-force search finds, even in a table small enough to collide', () => {
    const rnd = random(11), n = 400, h = 0.1, pos = new Float64Array(n * 3);
    for (let i = 0; i < n * 3; i++) pos[i] = (rnd() - 0.5) * 0.6;
    for (const buckets of [4096, 64]) {
      const got = hashNeighbours(pos, n, h, buckets);
      for (let i = 0; i < n; i++) {
        const want: number[] = [];
        for (let j = 0; j < n; j++) if ((pos[i * 3] - pos[j * 3]) ** 2 + (pos[i * 3 + 1] - pos[j * 3 + 1]) ** 2 + (pos[i * 3 + 2] - pos[j * 3 + 2]) ** 2 < h * h) want.push(j);
        // (with 64 buckets some overflow their room and are missed; never a wrong one, and never a repeat)
        if (buckets === 4096) expect(got[i].slice().sort((a, b) => a - b)).toEqual(want.slice(0, NEIGHBOURS));
        else { expect(new Set(got[i]).size).toBe(got[i].length); for (const j of got[i]) expect(want).toContain(j); }
      }
    }
  });

  it('takes a density-constraint step for two particles as the CPU solver does', () => {
    const f = new Fluid({ viscosity: 0.4, cohesion: 0.3 }), c = constants(f.spacing);
    // (two particles in the air, a lone pair: far below the rest density, so the cohesion draws them together)
    f.add(0, 0.8, 0, 0.1, 0, 0);
    f.add(0.5 * f.spacing, 0.8 + 0.2 * f.spacing, 0, -0.1, 0, 0);
    const pos = Float64Array.from(f.pos.subarray(0, 6)), vel = Float64Array.from(f.vel.subarray(0, 6));
    const before = Math.hypot(pos[3] - pos[0], pos[4] - pos[1], pos[5] - pos[2]);
    f.step(1 / 90);
    referenceStep(pos, vel, 2, c, { dt: 1 / 90, gravity: 4, viscosity: 0.4, cohesion: 0.3, iterations: 3 });
    for (let i = 0; i < 6; i++) { expect(pos[i]).toBeCloseTo(f.pos[i], 5); expect(vel[i]).toBeCloseTo(f.vel[i], 3); }
    expect(Math.hypot(pos[3] - pos[0], pos[4] - pos[1], pos[5] - pos[2])).toBeLessThan(before);
  });

  it('moves a falling blob as the CPU solver does over several steps', () => {
    const f = new Fluid({ viscosity: 0.3, cohesion: 0.3, seed: 2 }), c = constants(f.spacing), s = f.spacing;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let d = 0; d < 4; d++) f.add((a - 2) * s * 0.9, 1 + b * s * 0.9, (d - 2) * s * 0.9, 0, 0, 0);
    const n = f.count, pos = Float64Array.from(f.pos.subarray(0, n * 3)), vel = Float64Array.from(f.vel.subarray(0, n * 3));
    for (let k = 0; k < 6; k++) { f.step(1 / 90); referenceStep(pos, vel, n, c, { dt: 1 / 90, gravity: 4, viscosity: 0.3, cohesion: 0.3, iterations: 3 }); }
    let worst = 0;
    for (let i = 0; i < n * 3; i++) worst = Math.max(worst, Math.abs(pos[i] - f.pos[i]));
    expect(worst).toBeLessThan(1e-4);
  });

  it('keeps the CPU\'s s_corr strength at 1,200 particles and scales it as the spacing\'s square', () => {
    // (exactly the CPU's at 1,200: the pour at that count behaves as before)
    expect(scorrFor(spacingFor(1200))).toBe(0.0015);
    expect(constants(0.045).k).toBe(0.0015);
    const s = spacingFor(50000);
    expect(scorrFor(s)).toBeCloseTo(0.0015 * Math.cbrt(1200 / 50000) ** 2, 12);
    // (k is a λ, and λ goes as h²: k/h² is the same at every spacing)
    expect(constants(s).k / constants(s).h ** 2).toBeCloseTo(0.0015 / (2.2 * 0.045) ** 2, 10);
  });

  it('steps the same liquid the same way at any size', () => {
    // (a cloud at the CPU's spacing, and the same cloud 3.5 times smaller at the 50,000 spacing with gravity and the
    // velocities as much smaller: every length in the step is then that much smaller, so after some steps the small
    // cloud is the large one scaled, to rounding. True only if every constant follows the spacing: with s_corr's k
    // left at 0.0015 the small cloud is pushed apart 12 times too hard and the two part company at once)
    const rnd = random(5), n = 150, big = 0.045, small = spacingFor(50000), r = small / big;
    const pos = new Float64Array(n * 3), vel = new Float64Array(n * 3);
    for (let i = 0; i < n * 3; i++) { pos[i] = (rnd() - 0.5) * 6 * big + (i % 3 === 1 ? 0.6 : 0); vel[i] = (rnd() - 0.5) * 0.2; }
    const pos2 = pos.map((v, i) => (i % 3 === 1 ? (v - 0.6) * r + 0.6 : v * r)), vel2 = vel.map((v) => v * r);
    const p = { dt: 1 / 90, viscosity: 0.04, cohesion: 0.505, iterations: 3 };
    for (let k = 0; k < 5; k++) {
      referenceStep(pos, vel, n, constants(big), { ...p, gravity: 3 });
      referenceStep(pos2, vel2, n, constants(small), { ...p, gravity: 3 * r });
    }
    let worst = 0, moved = 0;
    for (let i = 0; i < n * 3; i++) {
      const want = i % 3 === 1 ? (pos[i] - 0.6) * r + 0.6 : pos[i] * r;
      worst = Math.max(worst, Math.abs(pos2[i] - want) / small);
      moved = Math.max(moved, Math.abs(vel[i]));
    }
    // (the grid's cells fall differently round the two clouds, so sums run in another order: rounding only)
    expect(worst).toBeLessThan(1e-6);
    expect(moved).toBeGreaterThan(0.1);
    // (and with the CPU's k unscaled at the small spacing, it does not hold)
    const c = constants(small), pos3 = Float64Array.from(pos2), vel3 = Float64Array.from(vel2), pos4 = Float64Array.from(pos2), vel4 = Float64Array.from(vel2);
    referenceStep(pos3, vel3, n, c, { ...p, gravity: 3 * r });
    referenceStep(pos4, vel4, n, { ...c, k: 0.0015 }, { ...p, gravity: 3 * r });
    let apart = 0;
    for (let i = 0; i < n * 3; i++) apart = Math.max(apart, Math.abs(pos3[i] - pos4[i]) / small);
    expect(apart).toBeGreaterThan(0.05);
  });

  it('holds a drop of mercury together at the 50,000-particle spacing, near its rest density', () => {
    // (a 6 x 6 x 6 block at rest spacing in the air, no gravity, mercury's settings with its full cohesion, 60 steps:
    // it draws into a drop instead of flying apart: densest 1.05 of rest, none further than 3.2 spacings from the middle, the
    // fastest 0.15 a second. With k unscaled the same block is blown apart: densest 0.51, the farthest 59 spacings away)
    const s = spacingFor(50000), n = 216, p = { dt: 1 / 90, gravity: 0, viscosity: 0.04, cohesion: 0.505, iterations: 3 };
    const start = () => { const a = new Float64Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = ((i % 6) - 2.5) * s; a[i * 3 + 1] = 0.5 + (Math.floor(i / 6) % 6) * s; a[i * 3 + 2] = (Math.floor(i / 36) - 2.5) * s; } return a; };
    const densest = (c: ReturnType<typeof constants>) => {
      const pos = start(), vel = new Float64Array(n * 3);
      for (let k = 0; k < 60; k++) referenceStep(pos, vel, n, c, p);
      let most = 0, fastest = 0, far = 0;
      for (let i = 0; i < n; i++) {
        let rho = 0;
        for (let j = 0; j < n; j++) rho += c.w((pos[i * 3] - pos[j * 3]) ** 2 + (pos[i * 3 + 1] - pos[j * 3 + 1]) ** 2 + (pos[i * 3 + 2] - pos[j * 3 + 2]) ** 2);
        most = Math.max(most, rho / c.rest);
        fastest = Math.max(fastest, Math.hypot(vel[i * 3], vel[i * 3 + 1], vel[i * 3 + 2]));
        far = Math.max(far, Math.hypot(pos[i * 3], pos[i * 3 + 1] - 0.5 - 2.5 * s, pos[i * 3 + 2]) / s);
      }
      return { most, fastest, far };
    };
    const c = constants(s), now = densest(c), was = densest({ ...c, k: 0.0015 });
    expect(now.most).toBeGreaterThan(0.9);
    expect(now.most).toBeLessThan(1.25);
    // (no particle further from the middle than the block's own corner, 4.3 spacings, and a little)
    expect(now.far).toBeLessThan(5);
    expect(now.fastest).toBeLessThan(0.5);
    expect(was.most).toBeLessThan(0.7);
    expect(was.far).toBeGreaterThan(10);
  });

  it('spreads the depth blur\'s rounds so their reaches add up to the whole, each half the last', () => {
    const three = blurShares(3, 4);
    expect(three).toHaveLength(3);
    for (const [i, want] of [4 / 28, 2 / 28, 1 / 28].entries()) expect(three[i]).toBeCloseTo(want, 12);
    for (const [levels, taps] of [[1, 8], [2, 6], [3, 4], [4, 3]]) {
      const sh = blurShares(levels, taps);
      expect(taps * sh.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      for (let i = 1; i < sh.length; i++) expect(sh[i]).toBeCloseTo(sh[i - 1] / 2, 12);
    }
    // (one round of 8 taps a side is the blur as it was: taps an eighth of the reach apart)
    expect(blurShares(1, 8)).toEqual([1 / 8]);
  });

  it('fills an emitted disc a spacing apart', () => {
    expect(discOffsets(0.06, 0.045, 0)).toHaveLength(7);
    const d = discOffsets(0.06, spacingFor(50000), 0.3);
    expect(d.length).toBeGreaterThan(50);
    expect(d.length).toBeLessThan(256);
    for (const [a, b] of d) expect(Math.hypot(a, b)).toBeLessThanOrEqual(0.06 + 1e-9);
  });

  it('has the pair cohesion\'s spline as the paper gives it: a pull between 0.27 h and h, a push closer', () => {
    // (Akinci et al. 2013, equation 2, over 32/(π h⁹) h⁶: the two branches meet at h/2 at 1/64; -1/64 at 0; 0 at h)
    expect(cohesionSpline(0.5)).toBeCloseTo(1 / 64, 12);
    expect(cohesionSpline(0.5 + 1e-9)).toBeCloseTo(1 / 64, 8);
    expect(cohesionSpline(0)).toBeCloseTo(-1 / 64, 12);
    expect(cohesionSpline(1)).toBe(0);
    expect(cohesionSpline(1.3)).toBe(0);
    expect(cohesionSpline(0.75)).toBeCloseTo((0.25 * 0.75) ** 3, 12);
    expect(cohesionSpline(0.25)).toBeLessThan(0);
    expect(cohesionSpline(0.29)).toBeGreaterThan(0);
    // (its greatest pull is at h/2)
    for (const q of [0.3, 0.4, 0.6, 0.8, 0.95]) expect(cohesionSpline(q)).toBeLessThan(cohesionSpline(0.5));
  });

  it('gives the pair cohesion its strength by the spacing\'s inverse square', () => {
    expect(tensionFor(0.045, MERCURY_TENSION)).toBe(MERCURY_TENSION);
    // (the strength the measurements in gpu-math.ts were made at, 505 at 50,000 particles)
    expect(tensionFor(spacingFor(50000), MERCURY_TENSION)).toBeCloseTo(505, -1);
    expect(tensionFor(0.0225, 10)).toBeCloseTo(40, 10);
  });

  it('moves a pair together by the spline, equal and opposite, apart when too close, and never past its cap', () => {
    const c = constants(0.045), dt = 1 / 90, at = (r: number) => (i: number, j: number) => (i === 0 ? [-r, 0, 0] : [r, 0, 0]).map((v) => (i === j ? 0 : v));
    // (particle 0 at the origin, particle 1 at +r on x: the offset from 1 to 0 is -r)
    const a = tensionMove(0, [0, 1], at(0.5 * c.h), c, 100, dt), b = tensionMove(1, [0, 1], at(0.5 * c.h), c, 100, dt);
    expect(a[0]).toBeCloseTo((100 * dt * dt) / 64, 12);
    expect(b[0]).toBeCloseTo(-a[0], 12);
    expect(a[1]).toBe(0);
    expect(tensionMove(0, [0, 1], at(0.2 * c.h), c, 100, dt)[0]).toBeLessThan(0);
    expect(tensionMove(0, [0, 1], at(1.1 * c.h), c, 100, dt)[0]).toBeCloseTo(0, 12);
    expect(Math.hypot(...tensionMove(0, [0, 1], at(0.5 * c.h), c, 1e9, dt))).toBeCloseTo(c.spacing / 3, 12);
  });

  it('draws a thin sheet of liquid in with the pair cohesion on, and leaves its centre where it was', () => {
    const c = constants(0.045), s = c.spacing, rnd = random(5), make = () => {
      const p: number[] = [];
      for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) for (let l = 0; l < 2; l++) p.push((a - 4 + 0.05 * rnd()) * s, 0.8 + l * s, (b - 4 + 0.05 * rnd()) * s);
      return Float64Array.from(p);
    };
    const spread = (p: Float64Array) => { let r = 0; for (let i = 0; i < p.length; i += 3) r += p[i] * p[i] + p[i + 2] * p[i + 2]; return Math.sqrt(r / (p.length / 3)); };
    const run = (tension: number) => {
      const pos = make(), n = pos.length / 3, vel = new Float64Array(n * 3);
      for (let k = 0; k < 30; k++) referenceStep(pos, vel, n, c, { dt: 1 / 90, gravity: 0, viscosity: 0.04, cohesion: 0.5, iterations: 3, tension });
      let cx = 0; for (let i = 0; i < n; i++) cx += pos[i * 3] / n;
      return { spread: spread(pos), cx };
    };
    const off = run(0), on = run(tensionFor(c.spacing, MERCURY_TENSION) * 12);
    expect(on.spread).toBeLessThan(off.spread * 0.97);
    expect(Math.abs(on.cx - off.cx)).toBeLessThan(0.01 * s);
  });

  it('sums a read-back up: live particles, mean speed, mean heat and their box', () => {
    // (x, y, z, heat; the second slot is empty)
    const pos = [0, 0, 0, 0.5, 9, 9, 9, -1, 1, -2, 3, 0.1], vel = [3, 4, 0, 0, 100, 0, 0, 0, 0, 0, 1, 0];
    const st = summarise(pos, vel, 3);
    expect(st.live).toBe(2);
    expect(st.speed).toBeCloseTo(3, 12);
    expect(st.heat).toBeCloseTo(0.3, 12);
    expect(st.min).toEqual([0, -2, 0]);
    expect(st.max).toEqual([1, 0, 3]);
    expect(summarise([0, 0, 0, -1], [0, 0, 0, 0], 1)).toMatchObject({ live: 0, speed: 0, heat: 0 });
  });

  it('calls a liquid at rest once its speed has stopped falling and its heat is spent', () => {
    // (mercury on the GPU, read every half second after the pour: still falling, then steady near 0.10)
    const falling = [0.307, 0.132, 0.115, 0.112, 0.107], steady = [...falling, 0.1056, 0.1055, 0.1049, 0.1028];
    expect(atRest(falling, 0)).toBe(false);
    expect(atRest(steady, 0)).toBe(true);
    // (still hot: a molten liquid goes on cooling)
    expect(atRest(steady, 0.05)).toBe(false);
    // (too few readings to tell)
    expect(atRest([0.1, 0.1, 0.1], 0)).toBe(false);
    // (as good as stopped, whatever the ratio between readings)
    expect(atRest([0.01, 0.0015, 0.0005, 0.0001], 0)).toBe(true);
  });

  it('finds a box\'s place on the screen, and the whole view when it reaches behind the camera', () => {
    // (a camera at the origin looking down -z, a square view of 90°: x_clip = x, y_clip = y, w = -z; by columns)
    const clip = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
    // (a box 1 wide at depth 4 to 5, centred: ±0.5/4 of the half-view, so 43.75 to 56.25 of 100, less and plus 2 pixels)
    expect(screenBox([-0.5, -0.5, -5], [0.5, 0.5, -4], 0, clip, 100, 100)).toEqual([41, 41, 59, 59]);
    // (off to the right and up: x 1..2, y 1..2 at depth 4: x from 62.5 to 75 (at depth 5: 60 to 70), y from the top)
    expect(screenBox([1, 1, -5], [2, 2, -4], 0, clip, 100, 100)).toEqual([58, 23, 77, 42]);
    // (grown, it is wider; past the view's edge, kept in it)
    expect(screenBox([-0.5, -0.5, -5], [0.5, 0.5, -4], 100, clip, 100, 100)).toEqual([0, 0, 100, 100]);
    expect(screenBox([-0.5, -0.5, -5], [0.5, 0.5, 1], 0, clip, 100, 60)).toEqual([0, 0, 100, 60]);
  });
});
