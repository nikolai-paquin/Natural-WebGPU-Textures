// The horizon arithmetic (src/tsl/horizon.ts, Max 1988) against references written here: a shadow ray marched in
// fine steps over a height field on the CPU, and the open sky of a V-shaped groove worked out by hand.
import { describe, expect, it } from 'vitest';
import { HZ_DIRS, HZ_STEPS, HZ_SOFT, hzReach, hzStep, hzSin, hzWeights, hzAt, hzShadow, hzOcclusion, hzHorizons, HZ3_DIRS, HZ3_MAPS, HZ3_COS, hz3Dir, hz3Weights, hz3At, hz3Shadow, hz3Horizons } from '../src/tsl/horizon';

// A field of round bumps and a ridge, in height-space units (a few tenths across, a few hundredths high).
const field = (x: number, y: number) => {
  let h = 0.03 * Math.cos(9 * x) * Math.sin(7 * y);
  for (const [cx, cy, r, a] of [[0.1, 0.05, 0.08, 0.06], [-0.15, -0.1, 0.12, 0.05], [0.2, -0.2, 0.06, 0.08]]) h += a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
  return h + 0.02 * Math.max(0, 1 - Math.abs(x + y) * 12);
};
const DEPTH = 0.12;

// The reference: is a light from L blocked at (x, y)? Marched in 4000 steps out to the same reach.
function rayLit(x: number, y: number, L: number[], reach: number): boolean {
  const h0 = field(x, y), run = Math.hypot(L[0], L[1]), tan = L[2] / run;
  for (let i = 1; i <= 4000; i++) {
    const t = (reach * i) / 4000;
    if (field(x + (L[0] / run) * t, y + (L[1] / run) * t) > h0 + tan * t) return false;
  }
  return true;
}

// A small deterministic random sequence
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('horizon mapping', () => {
  it('weights the two stored directions either side of the azimuth, summing to 1', () => {
    for (let k = 0; k < HZ_DIRS; k++) {
      const w = hzWeights((k * Math.PI) / 4);
      expect(w[k]).toBeCloseTo(1, 6);
      expect(w.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
    }
    for (let i = 0; i < 200; i++) {
      const a = (rand() - 0.5) * 4 * Math.PI, w = hzWeights(a);
      expect(w.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
      expect(w.filter((v) => v > 1e-9).length).toBeLessThanOrEqual(2);
    }
    // (half way between 315 degrees and 0, wrapping round)
    const w = hzWeights(-Math.PI / 8);
    expect(w[0]).toBeCloseTo(0.5, 6); expect(w[7]).toBeCloseTo(0.5, 6);
  });

  it('steps out to the reach, the reach bounded', () => {
    expect(hzStep(HZ_STEPS - 1, 2)).toBeCloseTo(2, 9);
    expect(hzStep(0, 1)).toBeCloseTo(1 / HZ_STEPS ** 2, 9);
    expect(hzReach(0.1, 0.001, 10)).toBeCloseTo(0.8, 9);
    expect(hzReach(0, 0.01, 10)).toBeCloseTo(0.04, 9);
    expect(hzReach(10, 0.001, 1)).toBeCloseTo(0.5, 9);
    expect(hzSin(-1)).toBe(0);
    expect(hzSin(1)).toBeCloseTo(Math.SQRT1_2, 9);
  });

  it('agrees with a marched shadow ray along the stored directions', () => {
    const reach = hzReach(DEPTH, 0.002, 1);
    let agree = 0, n = 0;
    for (let i = 0; i < 400; i++) {
      const x = (rand() - 0.5) * 0.6, y = (rand() - 0.5) * 0.6, h = hzHorizons(field, x, y, reach);
      const k = Math.floor(rand() * HZ_DIRS), az = (k * Math.PI) / 4, el = 0.05 + rand() * 0.6;
      const L = [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
      // (the hard test, as Max's: lit when the light is over the horizon; samples within the penumbra left out)
      if (Math.abs(L[2] - h[k]) < 0.02) continue;
      n++;
      if ((L[2] > h[k]) === rayLit(x, y, L, reach)) agree++;
    }
    expect(n).toBeGreaterThan(300);
    expect(agree / n).toBeGreaterThan(0.97);
  });

  it('agrees mostly with the marched ray between them too', () => {
    const reach = hzReach(DEPTH, 0.002, 1);
    let agree = 0, n = 0;
    for (let i = 0; i < 400; i++) {
      const x = (rand() - 0.5) * 0.6, y = (rand() - 0.5) * 0.6, h = hzHorizons(field, x, y, reach);
      const az = rand() * 2 * Math.PI, el = 0.05 + rand() * 0.6;
      const L = [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
      if (Math.abs(L[2] - hzAt(h, az)) < 0.03) continue;
      n++;
      if ((hzShadow(h, L) > 0.5) === rayLit(x, y, L, reach)) agree++;
    }
    expect(agree / n).toBeGreaterThan(0.9);
  });

  it('shades softly under the horizon and leaves a light under the plane alone', () => {
    const h = [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3];
    const at = (z: number) => hzShadow(h, [Math.sqrt(1 - z * z), 0, z]);
    expect(at(0.5)).toBe(1);
    expect(at(0.3)).toBe(1);
    expect(at(0.3 - HZ_SOFT)).toBe(0);
    expect(at(0.3 - HZ_SOFT / 2)).toBeCloseTo(0.5, 6);
    expect(at(0.01)).toBe(1);
  });

  it('gives the open sky of a flat face and of a V-shaped groove', () => {
    expect(hzOcclusion(hzHorizons(() => 0, 0, 0, 0.5))).toBe(0);
    // At the bottom of a groove h = k |x|, the slope toward azimuth a is k |cos a|: the sky hidden is the mean of
    // sin^2 of each horizon, k^2 cos^2 a / (1 + k^2 cos^2 a).
    const k = 0.8, groove = (x: number) => k * Math.abs(x);
    const h = hzHorizons((x) => groove(x), 0, 0, 0.5);
    const want = Array.from({ length: HZ_DIRS }, (_, i) => { const c = k * Math.abs(Math.cos((i * Math.PI) / 4)); return (c * c) / (1 + c * c); });
    expect(hzOcclusion(h)).toBeCloseTo(want.reduce((s, v) => s + v, 0) / HZ_DIRS, 6);
  });
});

// ---- a 3D map's horizons ----

// A relief field through a volume, as a solid's is (object units: lumps a tenth or two across, a few hundredths high).
const field3 = (x: number, y: number, z: number) => {
  let h = 0.02 * Math.cos(9 * x + 2 * z) * Math.sin(7 * y - 3 * z) + 0.015 * Math.sin(11 * z + 4 * x);
  for (const [cx, cy, cz, r, a] of [[0.1, 0.05, 0.02, 0.09, 0.06], [-0.15, -0.1, 0.1, 0.12, 0.05], [0.2, -0.2, -0.1, 0.08, 0.07], [-0.05, 0.2, -0.15, 0.1, 0.06]]) h += a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (r * r));
  return h;
};
const dot3 = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / l); };
// (a unit vector across n, turned by `az` round it, and the light at elevation `el` over the plane in that direction)
function lightOver(n: number[], az: number, el: number) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], t = unit([a[0] - n[0] * dot3(a, n), a[1] - n[1] * dot3(a, n), a[2] - n[2] * dot3(a, n)]);
  const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const d = t.map((v, i) => v * Math.cos(az) + b[i] * Math.sin(az));
  return { d, L: d.map((v, i) => v * Math.cos(el) + n[i] * Math.sin(el)) };
}
// The reference: a ray marched over the relief in the tangent plane at p, in 4000 steps out to the reach.
function rayLit3(p: number[], d: number[], el: number, reach: number): boolean {
  const h0 = field3(p[0], p[1], p[2]), tan = Math.tan(el);
  for (let i = 1; i <= 4000; i++) {
    const t = (reach * i) / 4000;
    if (field3(p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t) > h0 + tan * t) return false;
  }
  return true;
}
// How often the stored horizons and the marched ray agree, for surfaces of normal n(), over random points and lights.
function agreement(normal: () => number[], along?: (n: number[]) => number[]) {
  const reach = hzReach(DEPTH, 0.016, 2);
  let agree = 0, n = 0, dark = 0, caught = 0;
  for (let i = 0; i < 800; i++) {
    const p = [(rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6, (rand() - 0.5) * 0.4], nn = normal();
    // (low lights, 2 to 17 degrees over the plane, where a third or so are in shadow)
    const el = 0.03 + rand() * 0.27, lt = lightOver(nn, rand() * 2 * Math.PI, el), d = along ? along(nn) : lt.d;
    const L = d.map((v, k) => v * Math.cos(el) + nn[k] * Math.sin(el)), h = hz3Horizons(field3, p, reach);
    // (samples within the penumbra left out, as above)
    if (Math.abs(Math.sin(el) - hz3At(h, d)) < 0.03) continue;
    n++;
    const lit = rayLit3(p, d, el, reach), got = hz3Shadow(h, L, nn) > 0.5;
    if (!lit) { dark++; if (!got) caught++; }
    if (got === lit) agree++;
  }
  return { share: agree / n, n, dark: dark / n, caught: caught / Math.max(dark, 1) };
}

describe('horizon mapping on a 3D map', () => {
  it('stores 26 unit directions, each with its opposite, in seven textures', () => {
    expect(HZ3_MAPS * 4).toBeGreaterThanOrEqual(HZ3_DIRS);
    const dirs = Array.from({ length: HZ3_DIRS }, (_, i) => hz3Dir(i));
    for (const d of dirs) {
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 12);
      expect(dirs.some((e) => dot3(d, e) < -1 + 1e-9)).toBe(true);
    }
    expect(new Set(dirs.map((d) => d.map((v) => v.toFixed(6)).join())).size).toBe(HZ3_DIRS);
    expect(hz3Dir(26)).toEqual([0, 0, 0]);
    expect(hz3Dir(27)).toEqual([0, 0, 0]);
  });
  it('gives a stored direction its own horizon, and every direction on the sphere a weight', () => {
    const h = Array.from({ length: HZ3_DIRS }, (_, i) => i / 40);
    for (let i = 0; i < HZ3_DIRS; i++) expect(hz3At(h, hz3Dir(i))).toBeCloseTo(h[i], 9);
    let least = 1;
    for (let i = 0; i < 4000; i++) {
      const d = unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]), w = hz3Weights(d);
      expect(w.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 9);
      least = Math.min(least, Math.max(...Array.from({ length: HZ3_DIRS }, (_, k) => dot3(d, hz3Dir(k)))));
    }
    // (no direction farther than the weights' reach from all 26)
    expect(least).toBeGreaterThan(HZ3_COS);
  });
  it('is Max\'s horizon map on a box\'s face: agrees with a marched ray along the eight stored directions in its plane', () => {
    const faces = [[0, 0, 1], [1, 0, 0], [0, -1, 0]];
    for (const f of faces) {
      const inPlane = Array.from({ length: HZ3_DIRS }, (_, i) => hz3Dir(i)).filter((d) => Math.abs(dot3(d, f)) < 1e-9);
      expect(inPlane.length).toBe(8);
      const got = agreement(() => f, () => inPlane[Math.floor(rand() * 8)]);
      console.log(`3D horizons along a face's stored directions: ${(100 * got.share).toFixed(1)}% of ${got.n} agree; ${(100 * got.dark).toFixed(1)}% in shadow, ${(100 * got.caught).toFixed(1)}% of those found`);
      expect(got.n).toBeGreaterThan(350);
      // (what is missed is a blocker narrower than the gap between two of the sixteen steps: a fifth of these low
      // lights are in shadow)
      expect(got.dark).toBeGreaterThan(0.15);
      expect(got.share).toBeGreaterThan(0.94);
    }
  });
  it('agrees mostly with the marched ray between the stored directions on a face', () => {
    const got = agreement(() => [0, 0, 1]);
    console.log(`3D horizons between a face's stored directions: ${(100 * got.share).toFixed(1)}% of ${got.n} agree; ${(100 * got.dark).toFixed(1)}% in shadow, ${(100 * got.caught).toFixed(1)}% of those found`);
    expect(got.share).toBeGreaterThan(0.93);
  });
  it('agrees mostly on surfaces turned any way (a sphere, a knot)', () => {
    const got = agreement(() => unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]));
    console.log(`3D horizons on surfaces turned any way: ${(100 * got.share).toFixed(1)}% of ${got.n} lights agree with the marched ray; ${(100 * got.dark).toFixed(1)}% of them are in shadow, ${(100 * got.caught).toFixed(1)}% of those found`);
    expect(got.dark).toBeGreaterThan(0.15);
    expect(got.share).toBeGreaterThan(0.92);
  });
  it('shades softly under the horizon and leaves a light under the plane alone', () => {
    const h = Array.from({ length: HZ3_DIRS }, () => 0.3), n = [0, 0, 1];
    const at = (z: number) => hz3Shadow(h, [Math.sqrt(1 - z * z), 0, z], n);
    expect(at(0.5)).toBe(1);
    expect(at(0.3 - HZ_SOFT)).toBe(0);
    expect(at(0.3 - HZ_SOFT / 2)).toBeCloseTo(0.5, 6);
    expect(at(0.01)).toBe(1);
    expect(hz3Shadow(h, [0, 0, 1], n)).toBe(1);
  });
});
