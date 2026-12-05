import { describe, it, expect } from 'vitest';
import {
  hairR, hairFresnel, scatterRoots, nearestGuides, ftlStep, restPoint, hairWidth, rootsAt, bitReverse, seeded, subPixel, coverBoost, BOOST_CAP, taperAt, strandCover,
  meshArea, turnAbout, bladePlan, canopyLight, canopyDepth, pilePlan, pileSeen, facesEye, BACK, type Surface,
} from '../src/strands/roots';

// Two triangles side by side in the xz plane facing up, the second three times the area of the first.
const quad: Surface = {
  position: [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 4, 0, 0, 1, 0, 1.5],
  normal: Array(6).fill([0, 1, 0]).flat(),
  tangent: Array(6).fill([1, 0, 0, 1]).flat(),
  uv: [0, 0, 1, 0, 0, 1, 1, 0, 4, 0, 1, 1.5],
  index: [0, 2, 1, 3, 5, 4],
};

describe('strand roots', () => {
  it('scatters by area, the same every time for one seed', () => {
    const r = scatterRoots(quad, 1024, 3), again = scatterRoots(quad, 1024, 3);
    expect(Array.from(r.position)).toEqual(Array.from(again.position));
    expect(r.area).toBeCloseTo(0.5 + 1.5 * 1.5, 6);
    let first = 0;
    for (let i = 0; i < r.count; i++) if (r.position[i * 3] < 1 && r.position[i * 3 + 2] <= 1 - r.position[i * 3] + 1e-6) first++;
    // (stratified: each triangle's share to within one root)
    expect(Math.abs(first - (1024 * 0.5) / r.area)).toBeLessThanOrEqual(1.5);
    for (let i = 0; i < r.count; i++) {
      expect(r.normal[i * 3 + 1]).toBeCloseTo(1, 5);
      expect(r.position[i * 3 + 1]).toBeCloseTo(0, 6);
    }
    expect(() => scatterRoots(quad, 1000)).toThrow();
  });

  it('spreads any first 2^k roots evenly (bit-reversed strata)', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => bitReverse(i, 3))).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
    const r = scatterRoots(quad, 256, 5);
    let first = 0;
    for (let i = 0; i < 16; i++) if (r.position[i * 3] < 1 && r.position[i * 3 + 2] <= 1 - r.position[i * 3] + 1e-6) first++;
    expect(Math.abs(first - (16 * 0.5) / r.area)).toBeLessThanOrEqual(1.5);
  });

  it('finds each point its nearest guide exactly', () => {
    const rand = seeded(9), n = 600, g = 40, pos = new Float32Array(n * 3).map(() => rand() * 2 - 1);
    const got = nearestGuides(pos, n, g);
    for (let p = 0; p < n; p++) {
      let best = -1, bd = Infinity;
      for (let k = 0; k < g; k++) { const d = (pos[k * 3] - pos[p * 3]) ** 2 + (pos[k * 3 + 1] - pos[p * 3 + 1]) ** 2 + (pos[k * 3 + 2] - pos[p * 3 + 2]) ** 2; if (d < bd) { bd = d; best = k; } }
      const d = (pos[got[p] * 3] - pos[p * 3]) ** 2 + (pos[got[p] * 3 + 1] - pos[p * 3 + 1]) ** 2 + (pos[got[p] * 3 + 2] - pos[p * 3 + 2]) ** 2;
      expect(d).toBeCloseTo(bd, 9);
      if (p < g) expect(got[p]).toBe(p);
      void best;
    }
  });

  it('rests standing up the normal unbrushed on a level face, leaning with the grain and the comb', () => {
    const up = restPoint([0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, 0], [0, 0], 0.2, 1);
    expect(up).toEqual([0, 0.2, 0]);
    const laid = restPoint([0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, 0], [1, 0], 0.2, 1);
    expect(laid[0]).toBeGreaterThan(0.2);
    expect(laid[1]).toBeLessThan(0.1);
  });

  it('keeps the shells\' hair width and coverage, within half to twice it', () => {
    // (the rabbit on the studio's sphere: 60 hairs a UV unit, 18 square UV units, as many hairs as the shells')
    const shells = (0.85 * 0.84) / 60;
    expect(hairWidth(0.85, 60, 0.84, 18, 64800)).toBeCloseTo(shells, 9);
    expect(hairWidth(0.85, 60, 0.84, 18, 64800 * 4)).toBeCloseTo(shells / 2, 9);
    expect(hairWidth(0.85, 60, 0.84, 18, 64800 / 100)).toBeCloseTo(shells * 3, 9);
  });

  it('finds the roots again on a mesh that has moved, on either face', () => {
    const r = scatterRoots(quad, 64, 2), pos = new Float32Array(64 * 4), nrm = new Float32Array(64 * 4);
    const moved = Array.from(quad.position as number[]).map((v, i) => (i % 3 === 1 ? v + 2 : v));
    rootsAt(moved, quad.normal, quad.index, r, pos, nrm, new Float32Array(64).map((_, i) => (i % 2 ? -1 : 1)));
    for (let i = 0; i < 64; i++) {
      expect(pos[i * 4]).toBeCloseTo(r.position[i * 3], 5);
      expect(pos[i * 4 + 1]).toBeCloseTo(2, 5);
      expect(nrm[i * 4 + 1]).toBeCloseTo(i % 2 ? -1 : 1, 5);
    }
  });
});

describe('Follow-The-Leader step', () => {
  const chain = (n: number, seg: number) => { const x = new Float32Array(n * 3); for (let i = 0; i < n; i++) x[i * 3 + 1] = i * seg; return x; };
  const lengths = (x: Float32Array, n: number) => Array.from({ length: n - 1 }, (_, i) => Math.hypot(x[i * 3 + 3] - x[i * 3], x[i * 3 + 4] - x[i * 3 + 1], x[i * 3 + 5] - x[i * 3 + 2]));

  it('keeps every segment its length and the root where it is, even at a long step', () => {
    const n = 8, seg = 0.03, x = chain(n, seg), v = new Float32Array(n * 3), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = 50; a[i * 3 + 1] = -200; }
    for (let s = 0; s < 200; s++) ftlStep(x, v, a, n, { h: 0.05, seg, damp: 0.9, drag: 2 });
    for (const l of lengths(x, n)) expect(l).toBeCloseTo(seg, 5);
    expect([x[0], x[1], x[2]]).toEqual([0, 0, 0]);
    for (const k of x) expect(Number.isFinite(k)).toBe(true);
  });

  it('hangs straight down under gravity and comes to rest', () => {
    const n = 8, seg = 0.03, x = chain(n, seg), v = new Float32Array(n * 3), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a[i * 3 + 1] = -9.8;
    x[(n - 1) * 3] += 1e-3; // (a nudge off the unstable balance)
    for (let s = 0; s < 3000; s++) ftlStep(x, v, a, n, { h: 1 / 60, seg, damp: 0.9, drag: 2 });
    expect(x[(n - 1) * 3 + 1]).toBeCloseTo(-(n - 1) * seg, 3);
    expect(Math.hypot(v[(n - 1) * 3], v[(n - 1) * 3 + 1])).toBeLessThan(1e-3);
  });
});

describe('hair lobe', () => {
  it('reflects off a fibre what Fresnel lets it, no more (R albedo against Marschner\'s A_R)', () => {
    for (const thI of [0, -0.5, -1]) {
      // (the light leaving over every outgoing direction, dω = cos θr dθr dφ, times the cos θr of the far-field form)
      let albedo = 0, aR = 0;
      const n = 200;
      for (let i = 0; i < n; i++) {
        const thR = -Math.PI / 2 + ((i + 0.5) * Math.PI) / n;
        for (let j = 0; j < n; j++) albedo += hairR(thI, thR, -Math.PI + ((j + 0.5) * 2 * Math.PI) / n, 0.2) * Math.cos(thR) ** 2 * (Math.PI / n) * ((2 * Math.PI) / n);
        // (A_R: Fresnel averaged over where the light meets the fibre's width, h from -1 to 1)
        const h = -1 + ((i + 0.5) * 2) / n;
        aR += (hairFresnel(Math.cos(thI) * Math.sqrt(1 - h * h)) * (2 / n)) / 2;
      }
      expect(albedo / aR).toBeGreaterThan(0.8);
      expect(albedo / aR).toBeLessThan(1.1);
    }
  });
});

describe('strands finer than a pixel', () => {
  it('draws a strand never under a pixel wide and keeps the light it sends the same', () => {
    expect(subPixel(3, 1)).toEqual([3, 1]);
    for (const w of [0.01, 0.2, 0.7]) {
      const [drawn, keep] = subPixel(w, 1);
      expect(drawn).toBe(1);
      expect(keep).toBeCloseTo(w, 12);
    }
    // (far finer than a pixel and spread over four: a quarter the strength on each, the same light in all)
    const [wide, soft] = subPixel(0.02, 1, 1, 4);
    expect(wide).toBe(4);
    expect(wide * soft).toBeCloseTo(0.02, 12);
    // (the spread gone by the time it is NEAR a pixel wide)
    expect(subPixel(0.15, 1, 1, 4)[0]).toBe(1);
    expect(subPixel(0, 0)).toEqual([0, 0]);
  });

  it('keeps a far strand that stands for several by that many times its share, up to a soft mark, and as itself seen close', () => {
    expect(coverBoost(32768, 4096, 8)).toBe(8);
    expect(coverBoost(32768, 4096)).toBe(1); // (not unless the caller allows it)
    expect(coverBoost(4096, 32768, 8)).toBe(1); // (never less of a strand for drawing more)
    expect(coverBoost(512000, 16384, 64)).toBeCloseTo(31.25, 9);
    // (far off: eight strands' worth of a strand a hundredth of a pixel wide)
    expect(subPixel(0.01, 1, 8)[1]).toBeCloseTo(0.08, 12);
    // (a little nearer, held to the soft mark; from NEAR of a pixel, its own share and no more)
    expect(subPixel(0.04, 1, 8)[1]).toBe(BOOST_CAP);
    expect(subPixel(0.15, 1, 8)[1]).toBeCloseTo(0.15, 12);
    expect(subPixel(0.5, 1, 8)[1]).toBeCloseTo(0.5, 12);
    expect(subPixel(2, 1, 8)).toEqual([2, 1]);
    // (the halo's fibre, standing for fifteen and spread over six pixels, from the drape's distance to a close look:
    // never a solid patch while it is drawn wider than it is, and at the end itself)
    for (let px = 8; px > 0.01; px *= 0.9) {
      const [drawn, keep] = subPixel(0.0002, px * 0.001, 15, 6);
      if (drawn > 0.0002 * 1.0001 && 0.0002 / drawn < BOOST_CAP) expect(keep).toBeLessThanOrEqual(BOOST_CAP);
      expect(keep).toBeGreaterThanOrEqual(0.0002 / drawn - 1e-12);
    }
    expect(subPixel(0.0002, 0.0001, 15, 6)).toEqual([0.0002, 1]);
  });

  it('measures what the wool halo covers at the gate\'s framing, before and after', () => {
    // (the studio's drape: 4.78 square units over about 250,000 pixels, a pixel about 4.1 mm; a fibre 0.2 mm wide
    // and on average 8 mm long is 0.049 by 2 pixels. Before: 4,096 drawn on a software adapter, half on the face
    // seen, each pixel of one kept whole by a dither of its 0.049 share. After: 16,384 drawn, standing for the
    // 245,000 the shells' cells would hold (0.8 x 0.8 of the 5 mm cells, both faces), spread and blended)
    const pixel = 0.0041, fibre = 0.0002, long = 0.008 / pixel, stands = (2 * 0.8 * 0.8 * 4.78) / 0.005 ** 2;
    const [d0, k0] = subPixel(fibre, pixel), [d1, k1] = subPixel(fibre, pixel, coverBoost(stands, 16384, 64), 6);
    const before = { marks: 2048 * (d0 / pixel) * long * k0, strength: 1 }, after = { marks: 8192 * (d1 / pixel) * long, strength: k1 };
    // (before: some 200 pixels of the cloth's 250,000 lit whole; after: some 90,000 pixels, a third of the cloth,
    // each by about 0.12: the light added is about 50 times more, and it is spread thin instead of in single pixels)
    expect(before.marks).toBeGreaterThan(150);
    expect(before.marks).toBeLessThan(250);
    expect(after.marks / 250000).toBeGreaterThan(0.3);
    expect(after.marks / 250000).toBeLessThan(0.45);
    expect(after.strength).toBeGreaterThan(0.08);
    expect(after.strength).toBeLessThanOrEqual(BOOST_CAP);
    expect((after.marks * after.strength) / (before.marks * before.strength)).toBeGreaterThan(40);
  });

  it('covers the ground by the count: none with no strands, all with many, more with more', () => {
    expect(strandCover(0, 0.01, 0.1, 1)).toBe(0);
    expect(strandCover(1e6, 0.01, 0.1, 1)).toBeCloseTo(1, 9);
    // (a thousand strands whose rectangles add up to the ground once, half of each facing the eye: 1 - e^-0.5)
    expect(strandCover(1000, 0.01, 0.1, 1)).toBeCloseTo(1 - Math.exp(-0.5), 12);
    expect(strandCover(2000, 0.01, 0.1, 1)).toBeGreaterThan(strandCover(1000, 0.01, 0.1, 1));
  });
});

describe('blades and barbs', () => {
  it('narrows a hair straight to a point, a blade late, a cut blade to a blunt tip', () => {
    expect(taperAt(0)).toBe(1);
    expect(taperAt(0.5)).toBe(0.5);
    expect(taperAt(1)).toBe(0.04);
    expect(taperAt(0.5, 1, 3)).toBeCloseTo(0.875, 12);
    expect(taperAt(1, 1, 3)).toBe(0.04);
    expect(taperAt(1, 0.6)).toBeCloseTo(0.4, 12);
  });

  it('sizes and counts grass and turf blades from the material\'s own numbers', () => {
    // (the studio's grass at scale 6 and astroturf at scale 10, over the slab's face of 2.67 square units)
    const g = bladePlan('grass', 6, 2.67), t = bladePlan('turf', 10, 2.67);
    expect([g.high, g.low, t.high, t.low]).toEqual([2048, 1024, 4096, 2048]);
    expect(g.length).toBeCloseTo(2.3 / 6, 12);
    expect(g.width).toBeCloseTo(0.26 / 6, 12);
    expect([g.taper, g.taperPower]).toEqual([1, 3]);
    expect(t.length).toBeCloseTo(0.3, 12);
    expect(t.width).toBeCloseTo(0.022, 12);
    expect([t.taper, t.taperPower]).toEqual([0.6, 1]);
    for (const p of [g, t]) {
      for (const n of [p.high, p.low]) expect(Math.log2(n) % 1).toBe(0);
      expect(p.low).toBeLessThanOrEqual(p.high);
      // (the low tier still covers the ground: nine tenths and more by the blades alone)
      expect(p.cover(p.low)).toBeGreaterThanOrEqual(0.9);
      // (and at least the blades the material draws: its layers times scale squared a square unit)
    }
    expect(g.low).toBeGreaterThanOrEqual(3 * 36 * 2.67);
    expect(t.low).toBeGreaterThanOrEqual(2 * 100 * 2.67);
    // (a large ground is held to 32,768 blades)
    expect(bladePlan('turf', 10, 400).high).toBe(32768);
  });

  it('measures a mesh\'s area and the turn from one way to another about the normal', () => {
    expect(meshArea(quad.position, quad.index)).toBeCloseTo(0.5 + 1.5 * 1.5, 9);
    const n = [0, 0, 1];
    expect(turnAbout(n, [1, 0, 0], [0, 1, 0])).toBeCloseTo(Math.PI / 2, 12);
    expect(turnAbout(n, [0, 1, 0], [1, 0, 0])).toBeCloseTo(-Math.PI / 2, 12);
    expect(turnAbout(n, [1, 0, 0], [-1, 0, 0])).toBeCloseTo(Math.PI, 12);
    expect(turnAbout(n, [1, 0, 0], [0, 0, 0])).toBe(0);
    // (a barb either side of a rachis running up: 45 degrees out to the right, and to the left, a quarter turn apart)
    const right = [Math.SQRT1_2, Math.SQRT1_2, 0], left = [-Math.SQRT1_2, Math.SQRT1_2, 0];
    expect(turnAbout(n, right, left)).toBeCloseTo(Math.PI / 2, 12);
  });

  it('shades a strand in a stand by the leaf area above it (Monsi & Saeki)', () => {
    // (the tip is in full light, the root under the whole stand, and in between by the share above)
    expect(canopyLight(1, 3)).toBe(1);
    expect(canopyLight(0, 3)).toBeCloseTo(Math.exp(-3), 12);
    expect(canopyLight(0.5, 3)).toBeCloseTo(Math.exp(-1.5), 12);
    expect(canopyLight(-1, 3)).toBe(canopyLight(0, 3));
    expect(canopyLight(2, 3)).toBe(1);
    // (no stand, no shade; two layers one above the other pass the product of what each passes)
    expect(canopyLight(0.2, 0)).toBe(1);
    expect(canopyLight(0, 1.2 + 0.7)).toBeCloseTo(canopyLight(0, 1.2) * canopyLight(0, 0.7), 12);
    for (let t = 0; t < 1; t += 0.1) expect(canopyLight(t + 0.1, 2)).toBeGreaterThan(canopyLight(t, 2));
    // (the depth: K times the leaf area a ground area; with strandCover's shape, the leaf area is -ln of the ground left bare)
    expect(canopyDepth(2048, 0.26 / 6, 2.3 / 6, 3.4, 0.5, 0.5)).toBeCloseTo((0.5 * 2048 * (0.26 / 6) * (2.3 / 6) * 0.5) / 3.4, 12);
    expect(canopyDepth(1000, 0.01, 0.2, 2, 0.5, 1)).toBeCloseTo(-Math.log(1 - strandCover(1000, 0.01, 0.2, 2, 0.5)), 9);
    // (twice the blades, twice the depth; twice the ground, half)
    expect(canopyDepth(2000, 0.01, 0.2, 2)).toBeCloseTo(2 * canopyDepth(1000, 0.01, 0.2, 2), 12);
    expect(canopyDepth(1000, 0.01, 0.2, 4)).toBeCloseTo(0.5 * canopyDepth(1000, 0.01, 0.2, 2), 12);
  });

  it('plans a pile\'s tufts from the weave', () => {
    // (velvet on the studio's drape: 120 threads a unit over 2.3 by 2.1, a tuft a crossing)
    const v = pilePlan(120, 1, 2.3 * 2.1);
    expect(v.tufts).toBeCloseTo(120 * 120 * 4.83, 6);
    expect(v.count).toBe(65536);
    expect(v.width).toBeCloseTo((0.8 / 120) * Math.sqrt(v.tufts / 65536), 12);
    expect(v.length).toBeCloseTo(1.5 / 120, 12);
    // (a shorter pile, half a pitch at the least; a longer UV unit, larger tufts)
    expect(pilePlan(120, 0, 4.83).length).toBeCloseTo(0.5 / 120, 12);
    expect(pilePlan(120, 0.5, 4.83, 2).length).toBeCloseTo(2 / 120, 12);
    // (a coarse weave draws every tuft, no wider than four fifths of the pitch; a fine one draws the most and widens
    // them to cover as much, never over three times)
    const coarse = pilePlan(30, 1, 4.83), fine = pilePlan(2000, 1, 4.83), low = pilePlan(120, 1, 4.83, 1, 16384);
    expect(coarse.count).toBe(4096);
    expect(coarse.width).toBeCloseTo((0.8 / 30) * Math.sqrt(coarse.tufts / 4096), 12);
    expect(fine.count).toBe(65536);
    expect(fine.width).toBeCloseTo(3 * 0.8 / 2000, 12);
    expect(low.count).toBe(16384);
    // (the drawn tufts cover the same share of the cloth at either count: count times width squared)
    expect(low.count * low.width ** 2).toBeCloseTo(v.count * v.width ** 2, 9);
  });

  it('sees less of a pile tuft looked down its length', () => {
    expect(pileSeen(0)).toBeCloseTo(0.22, 12);
    expect(pileSeen(1)).toBeCloseTo(1.4 * 0.65 + 0.22, 12);
    expect(pileSeen(-3)).toBe(pileSeen(0));
    for (let f = 0; f < 1; f += 0.05) expect(pileSeen(f + 0.05)).toBeGreaterThan(pileSeen(f));
  });

  it('hides a short strand whose root faces away', () => {
    const v = [0, 0, 1], at = (deg: number) => [Math.sin((deg * Math.PI) / 180), 0, Math.cos((deg * Math.PI) / 180)];
    // (facing the eye, on the outline, and a little past it: drawn; well round the back: not)
    for (const deg of [0, 60, 90, 105]) expect(facesEye(at(deg), v)).toBe(true);
    for (const deg of [110, 135, 180]) expect(facesEye(at(deg), v)).toBe(false);
    expect(Math.asin(BACK) * 180 / Math.PI).toBeCloseTo(17.46, 1);
  });
});
