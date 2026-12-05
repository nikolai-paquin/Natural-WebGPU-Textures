import { describe, it, expect } from 'vitest';
import { makeSeamless, foldAxis, keepSpread, seamWeight, seamStats, snapTile, snapAxis, minCut, cutWeight, cutFeather, findCuts, shiftAlong, grainRatio, repeatOf, regularRepeat, latticeOf, mapsPreset, LATTICE_DEFAULTS, BAND } from '../src/seamless';
import { textileParams } from '../../../packages/core/src/textile/params';
import { timberParams } from '../../../packages/core/src/timber/params';
import { coatingParams } from '../../../packages/core/src/coating/params';
import { lucentParams } from '../../../packages/core/src/lucent/params';
import { solidParams } from '../../../packages/core/src/solid/params';
import { sheetParams } from '../../../packages/core/src/sheet/params';
import { masonryParams } from '../../../packages/core/src/masonry/params';
import { METALWORK_SCALES } from '../../../packages/core/src/metalwork/params';
import { bakeryParams } from '../../../packages/core/src/bakery/params';
import { confectionParams } from '../../../packages/core/src/confection/params';
import { interiorParams } from '../../../packages/core/src/interior/params';
import { polymerParams } from '../../../packages/core/src/polymer/params';
import { technicalParams } from '../../../packages/core/src/technical/params';
import { scalesParams, SCALE_SHAPES } from '../../../packages/core/src/organic/params';
import { fidelity } from '../src/media';
import { weavePattern } from '../../../packages/core/src/fabric/pattern';

// (a deterministic random field: value noise on a lattice, smooth at a few pixels, as a stand-in for a drawn map)
function field(n: number, seed = 1, cell = 6) {
  const h = (i: number, j: number) => { const x = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return x - Math.floor(x); };
  const img = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = x / cell, fy = y / cell, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const s = (t: number) => t * t * (3 - 2 * t), a = h(i, j) + (h(i + 1, j) - h(i, j)) * s(u), b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * s(u);
    const val = 40 + 170 * (a + (b - a) * s(v));
    img.set([val, 255 - val, val * 0.5, 255], (y * n + x) * 4);
  }
  return img;
}
const spread = (img: Uint8ClampedArray, n: number, x0: number, x1: number) => {
  let s = 0, q = 0, c = 0;
  for (let y = 0; y < n; y++) for (let x = x0; x < x1; x++) { const v = img[(y * n + x) * 4]; s += v; q += v * v; c++; }
  return Math.sqrt(q / c - (s / c) ** 2);
};

describe('the seamless fold', () => {
  it('weights the fade from the far side at the edge to the tile itself a band in', () => {
    expect(seamWeight(0)).toBe(0);
    expect(seamWeight(1)).toBe(1);
    expect(seamWeight(0.5)).toBe(0.5);
  });
  it('keeps the spread of two unrelated patches, and is a plain fade for identical ones', () => {
    // (half way, unrelated: deviations summed at half weight each, divided by sqrt(0.5))
    expect(keepSpread(110, 90, 0.5, 100, 0)).toBeCloseTo(100, 6);
    expect(keepSpread(120, 120, 0.5, 100, 0)).toBeCloseTo(100 + 20 / Math.SQRT1_2, 6);
    expect(keepSpread(120, 120, 0.5, 100, 1)).toBeCloseTo(120, 6);
    // (at the ends of the band it is the one side or the other)
    expect(keepSpread(30, 200, 0, 100, 0)).toBeCloseTo(30, 6);
    expect(keepSpread(30, 200, 1, 100, 0)).toBeCloseTo(200, 6);
  });
  it('makes a random field wrap: the seam is no rougher than the inside', () => {
    const n = 128, band = Math.round(n * BAND), src = field(n + band);
    // (the same field cut to n without folding does not wrap)
    const cut = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) cut.set(src.subarray(y * (n + band) * 4, (y * (n + band) + n) * 4), y * n * 4);
    const before = seamStats(cut, n), after = seamStats(makeSeamless(src, n, band), n);
    expect(before.seam).toBeGreaterThan(3 * before.interior);
    expect(after.seam).toBeLessThanOrEqual(after.most * 1.05);
    expect(after.seam).toBeLessThan(2 * after.interior);
  });
  it('keeps the contrast in the band (variance-preserving) where a plain fade washes it out', () => {
    const n = 128, band = 32, src = field(n + band, 3, 3);
    const keep = makeSeamless(src, n, band), plain = makeSeamless(src, n, band, 'data', false);
    // (the middle of the band, against the tile's own inside)
    const inside = spread(keep, n, 60, 90), keptMid = spread(keep, n, 12, 20), plainMid = spread(plain, n, 12, 20);
    expect(plainMid).toBeLessThan(0.85 * inside);
    expect(keptMid).toBeGreaterThan(0.9 * inside);
    expect(keptMid).toBeLessThan(1.15 * inside);
  });
  it('blends normals as unit vectors facing out', () => {
    const n = 16, band = 4, N = n + band, src = new Uint8ClampedArray(N * N * 4);
    // (tilted left on one side, right on the other)
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) src.set(x < N / 2 ? [64, 128, 238, 255] : [191, 128, 238, 255], (y * N + x) * 4);
    const out = foldAxis(src, N, N, n, band, 'x', 'normal');
    // (the folded band: left-tilted from the tile meeting right-tilted from past its edge)
    for (let y = 0; y < N; y++) for (let x = 0; x < band; x++) {
      const v = [0, 1, 2].map((c) => (out[(y * n + x) * 4 + c] / 255) * 2 - 1);
      expect(Math.hypot(...v)).toBeCloseTo(1, 1);
      expect(v[2]).toBeGreaterThan(0);
    }
  });
});

describe('snapping the tile to whole repeats', () => {
  it('knows a woven repeat from the pattern the shader uses', () => {
    for (const pattern of ['plain', 'basket', 'twill', 'satin'] as const) {
      const [rep, , , group] = weavePattern({ pattern });
      expect(repeatOf({ structure: { type: 'weave', pattern, threadsPerUnit: 100 } })).toEqual([(rep * group) / 100, (rep * group) / 100]);
    }
    expect(repeatOf({ structure: { type: 'weave', pattern: 'twill', threadsPerUnit: 90, over: 3, under: 1 } })).toEqual([4 / 90, 4 / 90]);
  });
  it('snaps a weave to whole repeats near 2 units, each axis on its own for a knit', () => {
    const linen = snapTile({ structure: { type: 'weave', pattern: 'plain', threadsPerUnit: 100 } });
    expect(linen.x).toBeCloseTo(2, 9);
    expect(linen.repeats).toEqual([100, 100]);
    const satin = snapTile({ structure: { type: 'weave', pattern: 'satin', threadsPerUnit: 360 } });
    expect((satin.x * 360) / 5).toBeCloseTo(Math.round((satin.x * 360) / 5), 9);
    const knit = snapTile({ structure: { type: 'weave', pattern: 'stockinette', threadsPerUnit: 22 } });
    expect(knit.repeats).toEqual([22, 31]);
    expect(knit.y).toBeCloseTo((31 * 2 * 0.72) / 22, 9);
    expect(Math.abs(knit.y - 2)).toBeLessThan(0.05);
  });
  it('leaves a stone and a wood at 2 units, and names the regular ones it cannot snap', () => {
    expect(snapTile({ structure: { type: 'stone' } } as never)).toEqual({ x: 2, y: 2, repeats: null });
    expect(regularRepeat({ structure: { type: 'scales', scale: 1.1, angle: -70 } })).toMatch(/scales/);
    expect(regularRepeat({ structure: { type: 'leather', tiles: 1 } })).toMatch(/tiles/);
    expect(regularRepeat({ structure: { type: 'textile', kind: 'corduroy' } })).toBeNull();
    expect(regularRepeat({ structure: { type: 'stone' } })).toBeNull();
    const base = { version: 1, id: 'k', name: 'K', family: 'fish', description: '', technique: '', surface: { color: '#888', roughness: 0.5 } };
    expect(fidelity({ ...base, structure: { type: 'scales', angle: 30 } } as never, true).lost.join(' ')).toMatch(/doubled/);
    expect(fidelity({ ...base, structure: { type: 'scales', angle: 30 } } as never, false).lost.join(' ')).not.toMatch(/doubled/);
    // (scales at a right angle snap, the flow field off for the maps, and the sidecar says so)
    expect(fidelity({ ...base, structure: { type: 'scales', flow: 0.25 } } as never, true).lost.join(' ')).toMatch(/flow field .* switched off/);
    expect(fidelity({ ...base, structure: { type: 'weave', pattern: 'plain', threadsPerUnit: 100 } } as never, true).lost.join(' ')).not.toMatch(/doubled/);
  });
});

// The lattices the export snaps to, each period read off its shader (tsl/textile.ts, timber.ts, coating.ts, glass.ts,
// earth.ts, forge.ts, sheet.ts, scales.ts), with the defaults its params file sets.
describe('the lattices of regular structures', () => {
  const close = (a: number[], b: number[]) => { expect(a.length).toBe(b.length); a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 12)); };
  it('uses the same defaults as the params files', () => {
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.textile)) expect(textileParams({ type: 'textile', kind } as never, '#808080').v[0][0], kind).toBe(S);
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.timber)) expect(timberParams({ type: 'timber', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(S);
    for (const [kind, k] of Object.entries(LATTICE_DEFAULTS.coating)) expect(coatingParams({ type: 'coating', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(k);
    expect(lucentParams({ type: 'glass', flutes: 1 } as never, '#808080').ex!.v[0][1]).toBe(LATTICE_DEFAULTS.fluteSize);
    expect(solidParams({ type: 'stone', boards: 1 } as never, '#808080', 0.5).ex!.v.flat()).toContain(LATTICE_DEFAULTS.boardWidth);
    expect(solidParams({ type: 'metal', leaf: 1 } as never, '#808080', 0.5).mx!.v[2][1]).toBe(LATTICE_DEFAULTS.leafSize);
    expect(sheetParams({ type: 'paper', corrugation: 1 } as never, '#808080', 0.5).c[1]).toBe(LATTICE_DEFAULTS.paperFlutes);
    for (const [kind, [S, L, bond]] of Object.entries(LATTICE_DEFAULTS.masonry)) {
      const v = masonryParams({ type: 'masonry', kind } as never, '#808080', 0.5).v;
      expect([v[0][0], v[1][0], v[3][0]], kind).toEqual([S, L, ['running', 'stack', 'flemish', 'english'].indexOf(bond)]);
    }
    for (const shape of SCALE_SHAPES) {
      const sp = scalesParams({ type: 'scales', shape, scale: 1.3 } as never, '#808080'), l = latticeOf({ structure: { type: 'scales', shape, scale: 1.3 } })!;
      close(l.x, [(2 * sp.s[0]) / sp.a[0]]);
      close(l.y, [1 / sp.a[0]]);
    }
  });
  it('gives made metal its period', () => {
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.bakery)) expect(bakeryParams({ type: 'bakery', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(S);
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.confection)) expect(confectionParams({ type: 'confection', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(S);
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.interior)) expect(interiorParams({ type: 'interior', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(S);
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.polymer)) expect(polymerParams({ type: 'polymer', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(S);
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.technical)) expect(technicalParams({ type: 'technical', kind } as never, '#808080', 0.5).v[0][0], kind).toBe(S);
    expect(latticeOf({ structure: { type: 'polymer', kind: 'bubble', scale: 6 } })).toEqual({ what: 'bubble domes', x: [1 / 6], y: [Math.sqrt(3) / 6] });
    expect(latticeOf({ structure: { type: 'polymer', kind: 'print', scale: 40, direction: 0.25 } })).toBeNull();
    for (const [kind, S] of Object.entries(LATTICE_DEFAULTS.metalwork)) expect(METALWORK_SCALES[kind as keyof typeof METALWORK_SCALES], kind).toBe(S);
    const m = (st: Record<string, unknown>) => latticeOf({ structure: { type: 'metalwork', ...st } })!;
    close(m({ kind: 'perforated', scale: 10 }).y, [Math.sqrt(3) / 10]);
    close(m({ kind: 'knurl', scale: 20 }).y, [1 / (20 * Math.tan(Math.PI / 6))]);
    close(m({ kind: 'tread' }).x, [2 / 4]);
    expect(m({ kind: 'corrugated' }).y).toEqual([]);
    expect(latticeOf({ structure: { type: 'metalwork', kind: 'mokume' } })).toBeNull();
    // (the loom: a sett, herringbone, a figure, a cable panel, each laid with the weave's own repeat)
    const l = (st: Record<string, unknown>) => latticeOf({ structure: { type: 'loom', threadsPerUnit: 100, ...st } })!;
    close(l({ pattern: 'twill', warpSett: '#000000 4 #ffffff 4', weftSett: '#000000 4 #ffffff 4' }).x, [8 / 100, 4 / 100]);
    close(l({ pattern: 'twill', reverse: 12 }).x, [24 / 100, 4 / 100]);
    close(l({ pattern: 'satin', figure: 'floral', figureScale: 2 }).x, [1, 5 / 100]);
    close(l({ pattern: 'stockinette', cable: 4 }).y, [(2.88 * 4) / 100, (2 * 0.72) / 100]);
    expect(latticeOf({ structure: { type: 'metalwork', kind: 'sheet' } })).toBeNull();
  });
  it('gives brick and tile bonds their period', () => {
    const m = (st: Record<string, unknown>) => latticeOf({ structure: { type: 'masonry', ...st } })!;
    close(m({ kind: 'brick', scale: 7 }).x, [3 / 7]); close(m({ kind: 'brick', scale: 7 }).y, [2 / 7]);
    close(m({ kind: 'brick', scale: 7, bond: 'flemish' }).x, [4.5 / 7]);
    close(m({ kind: 'tile', scale: 4 }).y, [1 / 4]);
    expect(latticeOf({ structure: { type: 'masonry', kind: 'flagstone' } })).toBeNull();
    expect(regularRepeat({ structure: { type: 'masonry', kind: 'slates' } })).toMatch(/slates/);
  });
  it('gives each textile kind its period', () => {
    const t = (kind: string, scale: number) => latticeOf({ structure: { type: 'textile', kind, scale } })!;
    close(t('corduroy', 30).x, [1 / 30]); expect(t('corduroy', 30).y).toEqual([]);
    close(t('tulle', 60).y, [Math.sqrt(3) / (0.87 * 60)]);
    close(t('lace', 45).x, [1 / (0.085 * 45), 1 / 45]);
    close(t('sequins', 26).y, [2 / 26, 1 / 78]);
    close(t('embroidery', 2.5).x, [0.4, 2 / 110]);
    close(t('quilted', 4.5).x, [Math.SQRT2 / 4.5, 2 / 160]);
    close(t('terry', 85).y, [1 / 85]);
    expect(latticeOf({ structure: { type: 'textile', kind: 'felt' } })).toBeNull();
  });
  it('gives timber, coatings, glass, stone, metal and paper theirs', () => {
    close(latticeOf({ structure: { type: 'timber', kind: 'bamboo', scale: 7 } })!.x, [1 / 7]);
    close(latticeOf({ structure: { type: 'timber', kind: 'rattan', scale: 6 } })!.y, [2 / 6]);
    close(latticeOf({ structure: { type: 'timber', kind: 'plywood', scale: 12 } })!.y, [2 / 12]);
    expect(latticeOf({ structure: { type: 'timber', kind: 'cork' } })).toBeNull();
    close(latticeOf({ structure: { type: 'coating', kind: 'carbon', scale: 14 } })!.x, [4 / 14]);
    close(latticeOf({ structure: { type: 'coating', kind: 'neoprene', scale: 32 } })!.y, [1 / (1.35 * 32)]);
    expect(latticeOf({ structure: { type: 'coating', kind: 'rubber', studs: 0 } })).toBeNull();
    close(latticeOf({ structure: { type: 'glass', flutes: 1, fluteSize: 14 } })!.x, [1 / 14]);
    expect(latticeOf({ structure: { type: 'glass', fluteSize: 14 } })).toBeNull();
    const boards = latticeOf({ structure: { type: 'stone', boards: 0.9, boardWidth: 5.5 } })!;
    close(boards.x, [5 / 5.5]); close(boards.y, [1 / 5.5]);
    close(latticeOf({ structure: { type: 'metal', leaf: 1, leafSize: 5 } })!.y, [0.2]);
    close(latticeOf({ structure: { type: 'paper', corrugation: 0.3, flutes: 12 } })!.y, [1 / 12]);
    close(latticeOf({ structure: { type: 'paper', laid: 0.5 } })!.x, [1 / 3.2]);
  });
  it('reads scales on the uv axes at right angles only, and draws them with the flow off', () => {
    const koi = latticeOf({ structure: { type: 'scales', scale: 1.1, flow: 0.25 } })!;
    close(koi.x, [1 / 6.6]); close(koi.y, [1 / 6.6]);
    const reef = latticeOf({ structure: { type: 'scales', scale: 1, angle: -90, shape: 'shell' } })!;
    close(reef.x, [1 / 6]); close(reef.y, [1.04 / 6]);
    expect(latticeOf({ structure: { type: 'scales', angle: -70 } })).toBeNull();
    expect(mapsPreset({ id: 'koi', structure: { type: 'scales', flow: 0.25, scale: 1.1 } }).structure).toEqual({ type: 'scales', flow: 0, scale: 1.1 });
    const linen = { structure: { type: 'weave', pattern: 'plain', threadsPerUnit: 100 } };
    expect(mapsPreset(linen)).toBe(linen);
    // (taper, grade and dislocations warp the lattice itself: all switched off with the flow, and said so)
    const warped = { id: 'carp', structure: { type: 'scales', flow: 0.5, taper: 0.3, grade: -0.3, dislocations: 0.8, mottle: 0.7 } };
    expect(mapsPreset(warped).structure).toEqual({ type: 'scales', flow: 0, taper: 0, grade: 0, dislocations: 0, mottle: 0.7 });
    expect(latticeOf(warped)!.flat!.note).toMatch(/flow field .*taper.*grade.*dislocations .* are switched off/);
    expect(mapsPreset({ structure: { type: 'scales', flow: 0, dislocations: 0.5 } }).structure).toEqual({ type: 'scales', flow: 0, dislocations: 0 });
  });
  it('snaps each axis to whole repeats of the main period, fitting the finer ones as well as it can', () => {
    for (const p of [{ type: 'textile', kind: 'corduroy', scale: 30 }, { type: 'coating', kind: 'carbon', scale: 14 }, { type: 'textile', kind: 'embroidery', scale: 2.5 }, { type: 'stone', boards: 0.9, boardWidth: 5.5 }]) {
      const t = snapTile({ structure: p }), l = latticeOf({ structure: p })!;
      for (const [size, periods] of [[t.x, l.x], [t.y, l.y]] as const) {
        if (!periods.length) { expect(size).toBe(2); continue; }
        for (const q of periods) expect(Math.abs(size / q - Math.round(size / q)), JSON.stringify(p)).toBeLessThan(1e-6);
        expect(Math.abs(size - 2)).toBeLessThanOrEqual(Math.max(0.5, periods[0] / 2) + 1e-9);
      }
    }
    // (corduroy: whole wales across, nothing regular up)
    expect(snapTile({ structure: { type: 'textile', kind: 'corduroy', scale: 30 } }).repeats).toEqual([60, null]);
    // (lace: the flowers whole, the net and the stitch as near whole as the choice of flower count allows)
    const lace = snapTile({ structure: { type: 'textile', kind: 'lace', scale: 45 } });
    expect(lace.repeats).toEqual([8, 4]);
    expect(lace.misfit).toBeLessThan(0.3);
    expect(snapAxis([0.3], 2)).toEqual({ size: 0.3 * 7, k: 7, misfit: 0 });
    expect(snapAxis([], 2)).toEqual({ size: 2, k: null, misfit: 0 });
  });
  it('a lattice point and the same point a period on fall in the same place in their cells (carbon twill, net, terry)', () => {
    // (the carbon twill's over/under rule, tsl/coating.ts: warp up where (cell.y - cell.x) mod 4 < 2)
    const warp = (x: number, y: number) => (((Math.floor(y) - Math.floor(x)) % 4) + 4) % 4 < 2;
    const k = 14, [P] = latticeOf({ structure: { type: 'coating', kind: 'carbon', scale: k } })!.x;
    for (let i = 0; i < 50; i++) { const u = Math.random() * 2, v = Math.random() * 2; expect(warp((u + P) * k, v * k)).toBe(warp(u * k, v * k)); expect(warp(u * k, (v + P) * k)).toBe(warp(u * k, v * k)); }
    // (the hexagonal net, tsl/textile.ts's txHex: distance in from the edge)
    const hex = (qx: number, qy: number) => {
      const sx = 1, sy = Math.sqrt(3), m = (a: number, b: number) => a - b * Math.floor(a / b);
      const ax = m(qx, sx) - 0.5, ay = m(qy, sy) - sy / 2, bx = m(qx - 0.5, sx) - 0.5, by = m(qy - sy / 2, sy) - sy / 2;
      const [gx, gy] = ax * ax + ay * ay < bx * bx + by * by ? [ax, ay] : [bx, by];
      return 0.5 - Math.max(Math.abs(gx) * 0.5 + Math.abs(gy) * 0.8660254, Math.abs(gx));
    };
    const S = 60, net = latticeOf({ structure: { type: 'textile', kind: 'tulle', scale: S } })!;
    for (let i = 0; i < 50; i++) {
      const u = Math.random() * 2, v = Math.random() * 2, at = (a: number, b: number) => hex(a * S, b * S * 0.87);
      expect(at(u + net.x[0], v)).toBeCloseTo(at(u, v), 6);
      expect(at(u, v + net.y[0])).toBeCloseTo(at(u, v), 6);
    }
  });
});

// The joins (Efros & Freeman's boundary cut with the broad tone faded under it; the slide for grain across a band).
describe('joining the two patches', () => {
  it('finds the least-error path, one step sideways at most, inside the bounds', () => {
    const rows = 40, band = 16, err = new Float32Array(rows * band).fill(10);
    // (a cheap valley that drifts from column 5 to column 11)
    for (let j = 0; j < rows; j++) err[j * band + Math.min(11, 5 + Math.floor(j / 4))] = 0;
    const path = minCut(err, rows, band, 3, 12);
    for (let j = 0; j < rows; j++) expect(path[j]).toBe(Math.min(11, 5 + Math.floor(j / 4)));
    const held = minCut(new Float32Array(rows * band), rows, band, 4, 9);
    for (const k of held) { expect(k).toBeGreaterThanOrEqual(4); expect(k).toBeLessThanOrEqual(9); }
  });
  it('weights all far patch before the cut and all the tile after it', () => {
    const band = 64, f = cutFeather(band);
    expect(cutWeight(30 - f - 1, 30, band)).toBe(0);
    expect(cutWeight(30 + f, 30, band)).toBe(1);
    expect(cutWeight(29.5, 30, band)).toBeCloseTo(0.5, 6);
  });
  it('makes a random field wrap across the cuts, the tile untouched past the band', () => {
    const n = 128, band = 16, N = n + band, src = field(N, 5, 4), nrm = field(N, 9, 4);
    const cuts = findCuts([{ data: src, kind: 'data' }, { data: nrm, kind: 'normal' }], n, band);
    expect(cuts.x.cut && cuts.y.cut).toBeTruthy();
    const out = makeSeamless(src, n, band, 'data', true, cuts), st = seamStats(out, n);
    expect(st.seam).toBeLessThan(2 * st.interior);
    // (a band in and beyond, the tile's own surface, untouched)
    for (let y = band; y < n; y++) for (let x = band; x < n; x++) expect(out[(y * n + x) * 4]).toBe(src[(y * N + x) * 4]);
  });
  it('pins a wrapping path to meet itself: the same column at both ends', () => {
    const rows = 60, band = 16, err = new Float32Array(rows * band).fill(10);
    // (a valley that starts at column 4 and ends at 12: unpinned the path follows it; pinned its ends agree)
    for (let j = 0; j < rows; j++) err[j * band + Math.round(4 + (8 * j) / (rows - 1))] = 0;
    const free = minCut(err, rows, band, 2, 13), pinned = minCut(err, rows, band, 2, 13, true);
    expect(free[rows - 1] - free[0]).toBe(8);
    expect(pinned[0]).toBe(pinned[rows - 1]);
  });
  it('joins the y fold so it wraps across too: no step at the left and right edges inside the top band', () => {
    // (the corner where both folds act: before the y fold's path and blur wrapped round, its two ends met different
    // patches there, a step down the first rows of the wrap)
    const n = 128, band = 24, N = n + band, src = field(N, 3, 5), nrm = field(N, 7, 5);
    const cuts = findCuts([{ data: src, kind: 'data' }, { data: nrm, kind: 'normal' }], n, band);
    expect(cuts.y.cut![0]).toBe(cuts.y.cut![n - 1]);
    const out = makeSeamless(src, n, band, 'data', true, cuts);
    const step = (x0: number, x1: number) => { let s = 0; for (let y = 0; y < band; y++) s += Math.abs(out[(y * n + x1) * 4] - out[(y * n + x0) * 4]); return s / band; };
    let inside = 0;
    for (let x = 0; x < n - 1; x++) inside += step(x, x + 1);
    expect(step(n - 1, 0)).toBeLessThan(2 * (inside / (n - 1)));
  });
  it('slides vertical grain across the y fold by the shift that lines it up', () => {
    // (stripes up the tile; past its bottom edge the same stripes lie 5 pixels further across)
    const n = 96, band = 24, N = n + band, img = new Uint8ClampedArray(n * N * 4);
    const stripe = (x: number) => 128 + 100 * Math.sin((2 * Math.PI * x) / 23) * Math.sin((2 * Math.PI * x) / 61);
    for (let y = 0; y < N; y++) for (let x = 0; x < n; x++) { const v = stripe(y >= n ? x - 5 : x); img.set([v, v, v, 255], (y * n + x) * 4); }
    expect(grainRatio([{ data: img }], n, N)).toBeGreaterThan(10);
    const d = shiftAlong([{ data: img, kind: 'data' }], n, N, n, band, 'y');
    const mid = [...d.slice(10, n - 10)];
    expect(mid.filter((v) => v === 5).length / mid.length).toBeGreaterThan(0.8);
    // (folded with the slide, every row is a stripe pattern, not two faded together: as sharp as the tile's own)
    const out = foldAxis(img, n, N, n, band, 'y', 'data', true, { shift: d });
    const sharp = (y: number) => { let s = 0; for (let x = 10; x < n - 10; x++) s += Math.abs(out[(y * n + x + 1) * 4] - out[(y * n + x) * 4]); return s; };
    expect(sharp(band >> 1)).toBeGreaterThan(0.9 * sharp(band + 10));
  });
});
