// The screen-space subsurface scattering pass's arithmetic (scatter/kernel.ts): the separable kernel of Jimenez et
// al. 2015 over d'Eon et al.'s sum of Gaussians, the strength a tint asks for, and the pixels a world unit covers.
import { describe, expect, it } from 'vitest';
import { scatterKernel, scatterStrength, pixelsPerUnit, profile, SKIN_GAUSSIANS } from '../src/scatter/kernel';

const taps = (k: Float32Array) => Array.from({ length: k.length / 4 }, (_, i) => ({ w: [k[i * 4], k[i * 4 + 1], k[i * 4 + 2]], o: k[i * 4 + 3] }));

describe('scatter kernel', () => {
  it('has n taps, the middle one first at offset 0, the rest within -1..1', () => {
    const t = taps(scatterKernel(11));
    expect(t).toHaveLength(11);
    expect(t[0].o).toBe(0);
    for (const { o } of t) expect(Math.abs(o)).toBeLessThanOrEqual(1);
    expect(Math.min(...t.map((x) => x.o))).toBe(-1);
    expect(Math.max(...t.map((x) => x.o))).toBe(1);
  });

  it('sums to 1 in each channel, so a flat field is left as it is', () => {
    for (const n of [3, 7, 11, 17, 25]) {
      const t = taps(scatterKernel(n));
      for (let c = 0; c < 3; c++) expect(t.reduce((s, x) => s + x.w[c], 0)).toBeCloseTo(1, 5);
    }
  });

  it('is symmetric about the middle and positive', () => {
    const t = taps(scatterKernel(11));
    for (const a of t) {
      for (const w of a.w) expect(w).toBeGreaterThan(0);
      const b = t.find((x) => Math.abs(x.o + a.o) < 1e-6)!;
      for (let c = 0; c < 3; c++) expect(b.w[c]).toBeCloseTo(a.w[c], 6);
    }
  });

  it('crowds its taps towards the middle (offset = t^2)', () => {
    const o = taps(scatterKernel(11)).map((x) => x.o).filter((x) => x > 0).sort((a, b) => a - b);
    expect(o).toEqual([0.04, 0.16, 0.36, 0.64, 1].map((x) => Math.fround(x)));
  });

  it('keeps more in the middle for a channel that falls off sooner (blue spreads less than red)', () => {
    const t = taps(scatterKernel(11, [1, 0.8, 0.65]));
    expect(t[0].w[2]).toBeGreaterThan(t[0].w[1]);
    expect(t[0].w[1]).toBeGreaterThan(t[0].w[0]);
    const end = t.find((x) => x.o === 1)!;
    expect(end.w[0]).toBeGreaterThan(end.w[2]);
  });

  it('refuses an even or too small count', () => {
    expect(() => scatterKernel(10)).toThrow();
    expect(() => scatterKernel(1)).toThrow();
  });
});

describe('scatter profile', () => {
  it('is the sum of unit-area Gaussians: its integral is the sum of the weights', () => {
    let s = 0;
    for (let x = -40; x <= 40; x += 0.001) s += profile(x) * 0.001;
    expect(s).toBeCloseTo(SKIN_GAUSSIANS.reduce((a, [, w]) => a + w, 0), 3);
  });

  it('falls with distance', () => {
    expect(profile(0)).toBeGreaterThan(profile(0.5));
    expect(profile(0.5)).toBeGreaterThan(profile(2));
  });
});

describe('scatter strength', () => {
  it('gives the brightest channel the full amount and the others less, by the square root of their share', () => {
    const [r, g, b] = scatterStrength('#ff4010', 0.8);
    expect(r).toBeCloseTo(0.8);
    expect(g).toBeCloseTo(0.8 * Math.sqrt(0x40 / 0xff));
    expect(b).toBeCloseTo(0.8 * Math.sqrt(0x10 / 0xff));
  });

  it('is even for grey and white, and white for a colour it cannot read', () => {
    expect(scatterStrength('#808080', 1)).toEqual([1, 1, 1]);
    expect(scatterStrength('nonsense', 0.5)).toEqual([0.5, 0.5, 0.5]);
  });

  it('clamps the amount to 0..1 and is 0 for black', () => {
    expect(scatterStrength('#ffffff', 2)).toEqual([1, 1, 1]);
    expect(scatterStrength('#000000', 0.9)).toEqual([0, 0, 0]);
  });
});

describe('pixels per unit', () => {
  it('is half the height over tan(fov / 2)', () => {
    expect(pixelsPerUnit(800, 90)).toBeCloseTo(400);
    expect(pixelsPerUnit(600, 26)).toBeCloseTo(300 / Math.tan((13 * Math.PI) / 180));
  });
});

// Light through thin parts (scatter/thin.ts): Jimenez et al. 2010's transmittance over the same profile, the thickness
// read from a lamp's depth map, and how the harnesses' older stand-ins give way.
import { transmittance, transmitTerms, entryDepth, thickness, thicknessMm, throughLight, giveWay, EMPTY_DEPTH } from '../src/scatter/thin';
import { FALLOFF, KERNEL_RANGE } from '../src/scatter/kernel';

describe('transmittance through a thin part', () => {
  it('lets everything through at no thickness and nothing through a thick body', () => {
    expect(transmittance(0)).toBeCloseTo(1, 6);
    expect(transmittance(20)).toBeLessThan(1e-6);
    for (const f of FALLOFF) expect(transmittance(0, f)).toBeCloseTo(1, 6);
  });

  it('falls steadily with thickness', () => {
    let last = transmittance(0);
    for (let s = 0.1; s < 12; s += 0.1) { const t = transmittance(s); expect(t).toBeLessThan(last); expect(t).toBeGreaterThanOrEqual(0); last = t; }
  });

  it('is the sum of the profile\'s lobes, each exp(-s^2 / 2v) by its weight', () => {
    const s = 1.3;
    expect(transmittance(s)).toBeCloseTo(SKIN_GAUSSIANS.reduce((a, [v, w]) => a + w * Math.exp(-(s * s) / (2 * v)), 0), 12);
    // (through 1 mm, by hand: the two narrowest lobes are gone, the widest two carry most)
    expect(transmittance(1)).toBeCloseTo(0.118 * Math.exp(-1 / 0.374) + 0.113 * Math.exp(-1 / 1.134) + 0.358 * Math.exp(-1 / 3.98) + 0.078 * Math.exp(-1 / 14.82), 3);
  });

  it('carries red further than green, and green further than blue', () => {
    for (const s of [0.5, 1, 2, 4]) {
      expect(transmittance(s, FALLOFF[0])).toBeGreaterThan(transmittance(s, FALLOFF[1]));
      expect(transmittance(s, FALLOFF[1])).toBeGreaterThan(transmittance(s, FALLOFF[2]));
    }
  });

  it('gives the shader the same sum as terms', () => {
    const terms = transmitTerms();
    expect(terms).toHaveLength(SKIN_GAUSSIANS.length);
    for (const s of [0, 0.3, 1.7, 5]) for (let c = 0; c < 3; c++) {
      expect(terms.reduce((a, t) => a + t[0] * Math.exp(t[1 + c] * s * s), 0)).toBeCloseTo(transmittance(s, FALLOFF[c]), 10);
    }
  });
});

describe('thickness from a lamp\'s depths', () => {
  it('is the point\'s depth less its ray\'s way in, in world units, never negative', () => {
    expect(thickness(0.75, 0.25, 2.4)).toBeCloseTo(1.2, 10);
    expect(thickness(0.3, 0.3, 2.4)).toBe(0);
    expect(thickness(0.29, 0.3, 2.4)).toBe(0);
    // (a sheet's own thickness is the least it can be)
    expect(thickness(0.3, 0.3, 2.4, 0.004)).toBe(0.004);
    expect(thickness(0.75, 0.25, 2.4, 0.004)).toBeCloseTo(1.2, 10);
  });

  it('becomes millimetres by the scatter width, the blur\'s own scale', () => {
    // (a width of 0.2 world units stands for KERNEL_RANGE mm: a body one width thick is KERNEL_RANGE mm thick)
    expect(thicknessMm(0.2, 0.2)).toBeCloseTo(KERNEL_RANGE, 10);
    expect(thicknessMm(0.1, 0.2)).toBeCloseTo(KERNEL_RANGE / 2, 10);
    // (the same distance is thicker, in the profile's terms, for a material that carries light less far)
    expect(thicknessMm(0.1, 0.02)).toBeGreaterThan(thicknessMm(0.1, 0.2));
    expect(Number.isFinite(thicknessMm(0.1, 0))).toBe(true);
  });

  it('reads the map between texels where all four hold the body', () => {
    expect(entryDepth(0.2, 0.4, 0.2, 0.4, 0.5, 0.5)).toBeCloseTo(0.3, 10);
    expect(entryDepth(0.2, 0.4, 0.6, 0.8, 0, 0)).toBeCloseTo(0.2, 10);
    expect(entryDepth(0.2, 0.4, 0.6, 0.8, 1, 1)).toBeCloseTo(0.8, 10);
    // (a plane seen at a slant is read exactly: z = 0.1 + 0.2 x + 0.3 y)
    expect(entryDepth(0.1, 0.3, 0.4, 0.6, 0.25, 0.75)).toBeCloseTo(0.1 + 0.2 * 0.25 + 0.3 * 0.75, 10);
  });

  it('takes the nearest texel at the body\'s outline and says so where there is no body', () => {
    expect(entryDepth(0.2, 1, 0.3, 1, 0.9, 0.5)).toBe(0.2);
    expect(entryDepth(1, 1, 1, 1, 0.5, 0.5)).toBe(-1);
    expect(entryDepth(EMPTY_DEPTH, 1, 1, 1, 0.5, 0.5)).toBe(-1);
  });
});

describe('what a lamp sends through', () => {
  const glow: [number, number, number] = [0.8, 0.5, 0.2];
  it('is nothing on the side turned to the lamp', () => {
    expect(throughLight(0.4, 0, 0.2, glow)).toEqual([0, 0, 0]);
    expect(throughLight(0, 0, 0.2, glow)).toEqual([0, 0, 0]);
  });

  it('is the back face\'s cosine times the body\'s colour over pi through no thickness', () => {
    const t = throughLight(-0.5, 0, 0.2, glow);
    for (let c = 0; c < 3; c++) expect(t[c]).toBeCloseTo((0.5 * glow[c]) / Math.PI, 10);
  });

  it('dims and reddens with thickness', () => {
    const thin = throughLight(-1, 0.02, 0.2, [1, 1, 1]), thick = throughLight(-1, 0.2, 0.2, [1, 1, 1]);
    for (let c = 0; c < 3; c++) expect(thick[c]).toBeLessThan(thin[c]);
    expect(thick[0] / thick[2]).toBeGreaterThan(thin[0] / thin[2]);
  });
});

describe('the older stand-ins giving way', () => {
  it('leaves the far side showing the larger of the two, not their sum', () => {
    for (const [old, glow, fresh] of [[0.2, 0.3, 0.1], [0.2, 0.3, 0.35], [0.2, 0.3, 0.9], [0, 0, 0.4], [0.5, 0, 0], [0, 0.6, 0.2]]) {
      const [o, g] = giveWay(old, glow, fresh);
      expect(o).toBeGreaterThanOrEqual(0);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(o + g + fresh).toBeCloseTo(Math.max(old + glow, fresh), 10);
    }
  });

  it('turns each down by exactly what the measured light supplies, the wrapped diffuse first', () => {
    expect(giveWay(0.2, 0.3, 0.1)).toEqual([0.1, 0.3]);
    const [o, g] = giveWay(0.2, 0.3, 0.35);
    expect(o).toBe(0);
    expect(g).toBeCloseTo(0.15, 10);
    expect(giveWay(0.2, 0.3, 0)).toEqual([0.2, 0.3]);
  });
});

import { sheetSeen, sheetLit, SHEET_REACH } from '../src/scatter/thin';

describe('a sheet behind another sheet', () => {
  const range = 2.4, thick = 0.005, reach = thick * SHEET_REACH;
  it('sees the whole lamp where the map holds only itself or nothing', () => {
    expect(sheetSeen(0.5, 0.5, 0.5, 0.5, 0.3, 0.7, 0.5, range, reach)).toBe(1);
    expect(sheetSeen(1, 1, 0.5, 0.5, 0.3, 0.7, 0.5, range, reach)).toBe(1);
    // (its own face at a slant, a few thicknesses of depth across the texels, is still itself)
    expect(sheetSeen(0.497, 0.5, 0.5, 0.503, 0.5, 0.5, 0.5, range, reach)).toBe(1);
  });

  it('sees none of it where another sheet covers all four texels', () => {
    expect(sheetSeen(0.2, 0.2, 0.2, 0.2, 0.3, 0.7, 0.5, range, reach)).toBe(0);
  });

  it('ramps across the other sheet\'s outline instead of stepping', () => {
    const at = (fx: number) => sheetSeen(0.2, 0.5, 0.2, 0.5, fx, 0.4, 0.5, range, reach);
    expect(at(0)).toBe(0);
    expect(at(1)).toBe(1);
    expect(at(0.25)).toBeCloseTo(0.25, 10);
    for (let x = 0.1; x <= 1; x += 0.1) expect(at(x)).toBeGreaterThan(at(x - 0.1));
  });

  it('is lit behind another sheet by what that sheet lets through, not left black', () => {
    expect(sheetLit(1, 0.2)).toBe(1);
    expect(sheetLit(0, 0.2)).toBeCloseTo(0.2, 10);
    expect(sheetLit(0.5, 0.2)).toBeCloseTo(0.6, 10);
    expect(sheetLit(0, 0)).toBe(0);
  });
});

// A sheet's shadow on the sheet behind it, softened by the gap (thin.ts softSeen: Fernando 2005's percentage-closer
// soft shadows, with each texel tested against the receiver's own plane), and when a lamp's map is drawn again
// (lamps.ts).
import { softSeen, planeSlope, penumbra, discTaps, sheetReach, LAMP_TAN, SLOPE_MOST, SEARCH, SOFT_TAPS } from '../src/scatter/thin';
import { movedBy, lampsDue } from '../src/scatter/lamps';

describe('a sheet\'s own plane in the lamp\'s map', () => {
  it('has no slope facing the lamp and the tangent of its tilt otherwise', () => {
    const flat = planeSlope(0, 0, 1);
    expect(Math.abs(flat[0])).toBe(0);
    expect(Math.abs(flat[1])).toBe(0);
    // (a plane whose normal leans 45 degrees across: its depth changes by 1 per unit across, falling toward the lean)
    const [gx, gy] = planeSlope(Math.SQRT1_2, 0, Math.SQRT1_2);
    expect(gx).toBeCloseTo(-1, 10);
    expect(gy).toBeCloseTo(0, 10);
    // (the normal's sign does not matter: a sheet has two faces)
    expect(planeSlope(-0.3, 0.2, -0.9)).toEqual(planeSlope(0.3, -0.2, 0.9));
  });

  it('is held to the steepest slope followed, edge-on to the lamp', () => {
    for (const m of [[1, 0, 0], [1, 1, 1e-9], [0.99, 0.1, 0.01], [0, 1, -0]] as const) {
      const [gx, gy] = planeSlope(m[0], m[1], m[2]);
      expect(Number.isFinite(gx) && Number.isFinite(gy)).toBe(true);
      expect(Math.hypot(gx, gy)).toBeLessThanOrEqual(SLOPE_MOST + 1e-9);
    }
  });
});

describe('the penumbra', () => {
  it('widens in proportion to the gap, by the lamp\'s half-angle, up to the search', () => {
    const texel = 0.005;
    expect(penumbra(0, texel)).toBe(0);
    expect(penumbra(0.1, texel)).toBeCloseTo((0.1 * LAMP_TAN) / texel, 10);
    expect(penumbra(0.2, texel) / penumbra(0.1, texel)).toBeCloseTo(2, 10);
    expect(penumbra(100, texel)).toBe(SEARCH);
    // (the studio's key softbox: 2.6 across at 6)
    expect(LAMP_TAN).toBeCloseTo(1.3 / 6, 12);
  });

  it('takes its taps from a disc, spread evenly', () => {
    const d = discTaps();
    expect(d).toHaveLength(SOFT_TAPS * 2);
    let sx = 0, sy = 0;
    for (let i = 0; i < SOFT_TAPS; i++) { expect(Math.hypot(d[i * 2], d[i * 2 + 1])).toBeLessThanOrEqual(1); sx += d[i * 2]; sy += d[i * 2 + 1]; }
    // (no side of the disc is favoured: the taps' mean lies near its middle)
    expect(Math.hypot(sx, sy) / SOFT_TAPS).toBeLessThan(0.15);
    // (the radii grow as the square root, so each tap stands for the same area)
    expect(Math.hypot(d[0], d[1])).toBeCloseTo(Math.sqrt(0.5 / SOFT_TAPS), 6);
  });
});

describe('a sheet behind another sheet, with a penumbra', () => {
  const range = 2.4, texel = range / 512, thick = 0.005, reach = sheetReach(thick, texel);
  // (the lamp's map of two flat sheets facing the lamp: the far one everywhere at depth `far`, the near one over the
  // texels left of x = 100 at a gap in front of it)
  const scene = (gap: number, far = 0.5) => (ix: number) => (ix < 100 ? far - gap / range : far);
  const seenAt = (gap: number, x: number, turn = 0) => softSeen(scene(gap), x, 50, 0.5, 0, 0, range, texel, reach, turn);
  // (the mean over the taps' turns, as neighbouring pixels average them on screen)
  const mean = (gap: number, x: number) => { let s = 0; for (let k = 0; k < 16; k++) s += seenAt(gap, x, (k * Math.PI) / 8); return s / 16; };

  it('is one texel of floor at least, and four thicknesses otherwise', () => {
    expect(sheetReach(0.005, 0.001)).toBeCloseTo(0.02, 12);
    expect(sheetReach(0.0001, 0.005)).toBe(0.005);
  });

  it('sees the whole lamp far from the other sheet\'s outline and none of it deep behind it', () => {
    for (const gap of [0.05, 0.2]) {
      expect(seenAt(gap, 100 + SEARCH + 2)).toBe(1);
      expect(seenAt(gap, 100 - SEARCH - 2)).toBe(0);
    }
  });

  it('ramps across the outline over a width that grows with the gap', () => {
    // (the width of the ramp: the run of x over which the lamp is neither wholly seen nor wholly hidden)
    const width = (gap: number) => { let n = 0; for (let x = 80; x <= 120; x += 0.25) { const s = mean(gap, x); if (s > 0.02 && s < 0.98) n += 0.25; } return n; };
    const narrow = width(0.05), wide = width(0.2);
    expect(wide).toBeGreaterThan(narrow * 2);
    // (about twice the penumbra's radius, in texels, within the few taps' coarseness)
    expect(wide).toBeGreaterThan(1.2 * penumbra(0.2, texel));
    expect(wide).toBeLessThan(2.6 * penumbra(0.2, texel) + 2);
    // (and it falls steadily from the open side to the hidden side)
    let last = 2;
    for (let x = 114; x >= 86; x -= 2) { const s = mean(0.2, x); expect(s).toBeLessThanOrEqual(last + 0.08); last = s; }
    expect(mean(0.2, 100)).toBeGreaterThan(0.3);
    expect(mean(0.2, 100)).toBeLessThan(0.7);
  });

  it('is the old one-texel ramp where the sheets all but touch', () => {
    // (a gap just past the reach: the penumbra is a fraction of a texel, and the taps all land on the point)
    const gap = reach * 1.05;
    expect(penumbra(gap, texel)).toBeLessThan(1);
    expect(seenAt(gap, 99.5)).toBeGreaterThan(0.2);
    expect(seenAt(gap, 99.5)).toBeLessThan(0.8);
    expect(seenAt(gap, 97)).toBe(0);
    expect(seenAt(gap, 102)).toBe(1);
  });

  it('does not count a slanted sheet as in its own way, where the point\'s own depth alone would', () => {
    // (one sheet at a slant of 3 to the lamp's rays: its depth in the map changes by 3 texels' worth per texel)
    for (const slope of [0.5, 3, SLOPE_MOST]) {
      const read = (ix: number, iy: number) => 0.5 + ((ix - 50) * slope + (iy - 50) * 0.4 * slope) * (texel / range);
      for (const turn of [0, 1, 2.5]) for (const [x, y] of [[50, 50], [50.3, 49.6], [61.7, 40.2]]) {
        const depth = 0.5 + ((x - 50) * slope + (y - 50) * 0.4 * slope) * (texel / range);
        expect(softSeen(read, x, y, depth, slope, 0.4 * slope, range, texel, reach, turn)).toBe(1);
      }
    }
    // (without the plane, the search's far taps lie many reaches nearer the lamp and hide it)
    const read = (ix: number) => 0.5 + (ix - 50) * 3 * (texel / range);
    expect(softSeen(read, 50, 50, 0.5, 0, 0, range, texel, reach)).toBeLessThan(1);
  });
});

describe('when a lamp\'s map is drawn again', () => {
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const turnY = (a: number, x = 0) => [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, x, 0, 0, 1];

  it('measures no movement for the same placement and a slide exactly', () => {
    expect(movedBy(I, I, 0.2, 0.1, 0, 1)).toBe(0);
    expect(movedBy(I, turnY(0, 0.25), 0, 0, 0, 1)).toBeCloseTo(0.25, 12);
  });

  it('never understates how far a turn carries a point of the ball', () => {
    for (const a of [0.001, 0.01, 0.2, 1]) for (const [cx, cy, cz, r] of [[0, 0, 0, 1], [0.3, 0.1, -0.2, 0.7]] as const) {
      const bound = movedBy(I, turnY(a), cx, cy, cz, r);
      // (points of the ball, turned: none moves further than the bound)
      for (let k = 0; k < 200; k++) {
        const u = Math.sin(k * 12.9898) * 43758.5453, v = Math.sin(k * 78.233) * 12543.123, t = (u - Math.floor(u)) * 2 * Math.PI, z = (v - Math.floor(v)) * 2 - 1, s = Math.sqrt(1 - z * z);
        const p = [cx + r * s * Math.cos(t), cy + r * z, cz + r * s * Math.sin(t)];
        const q = [Math.cos(a) * p[0] + Math.sin(a) * p[2], p[1], -Math.sin(a) * p[0] + Math.cos(a) * p[2]];
        expect(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])).toBeLessThanOrEqual(bound + 1e-12);
      }
      // (and for a small turn it is close to the arc, not wildly more: within twice)
      if (a <= 0.01 && cx === 0) expect(bound).toBeLessThan(2 * a * r);
    }
  });

  it('keeps every map while nothing has moved a texel, and always draws one that cannot be kept', () => {
    expect(lampsDue([false, false], [0, 0], 0.005)).toEqual([false, false]);
    expect(lampsDue([false, false], [0.004, 0.0049], 0.005)).toEqual([false, false]);
    expect(lampsDue([true, false], [0, 0.001], 0.005)).toEqual([true, false]);
    expect(lampsDue([true, true], [0, 0], Infinity)).toEqual([true, true]);
  });

  it('lets the lamps take turns past one texel, and draws all of them past two', () => {
    // (both past a texel, neither past two: only the one furthest behind)
    expect(lampsDue([false, false], [0.006, 0.008], 0.005)).toEqual([false, true]);
    expect(lampsDue([false, false], [0.006, 0.006], 0.005)).toEqual([true, false]);
    // (one past two texels: every map past one is drawn)
    expect(lampsDue([false, false], [0.006, 0.011], 0.005)).toEqual([true, true]);
    // (a forced map does not take the other's turn away)
    expect(lampsDue([true, false], [0, 0.006], 0.005)).toEqual([true, true]);
    // (turn by turn, a kept map is never more than two texels behind: a steady drift of 0.3 texel a frame)
    const behind = [0, 0]; let worst = 0, drawn = 0;
    for (let f = 0; f < 200; f++) {
      behind[0] += 0.0015; behind[1] += 0.0015;
      const due = lampsDue([false, false], behind, 0.005);
      due.forEach((d, i) => { if (d) { behind[i] = 0; drawn++; } });
      worst = Math.max(worst, ...behind);
    }
    expect(worst).toBeLessThanOrEqual(0.01 + 1e-9);
    // (and far fewer maps are drawn than two a frame)
    expect(drawn).toBeLessThan(200 * 2 * 0.4);
  });
});
