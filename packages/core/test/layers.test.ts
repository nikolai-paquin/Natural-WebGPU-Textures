// The layered blend's arithmetic (layers/params.ts), which layers/node.ts does per pixel.
import { describe, it, expect } from 'vitest';
import { layerLevel, layerWeight, layerField, encodeDriver, decodeDriver, layerKey, layerStack, layerTexel, joinKey, layerOnly, markScale, LAYER_FIELDS } from '../src/layers/params';

const E = 0.05; // moss's edge (tsl/blend.ts, EDGE)
const grid = Array.from({ length: 101 }, (_, i) => i / 100);

describe('layers: the height-blend', () => {
  it('covers nothing at amount 0 and everything at amount 1, whatever the field', () => {
    for (const f of grid) {
      expect(layerWeight(f, 0, E)).toBe(0);
      expect(layerWeight(f, 1, E)).toBe(1);
    }
  });
  it('covers more as the amount rises, everywhere', () => {
    for (const f of grid) {
      let was = 0;
      for (const a of grid) { const w = layerWeight(f, a, E); expect(w).toBeGreaterThanOrEqual(was - 1e-12); was = w; }
    }
  });
  it('covers about half the field at amount 0.5, and the share follows the amount', () => {
    const share = (a: number) => grid.reduce((s, f) => s + layerWeight(f, a, E), 0) / grid.length;
    expect(share(0.5)).toBeCloseTo(0.5, 1);
    expect(share(0.25)).toBeLessThan(share(0.5));
    expect(share(0.75)).toBeGreaterThan(share(0.5));
  });
  it('the higher surface wins: the layer where its field is over the level, the base where under', () => {
    const thr = layerLevel(0.4, E);
    expect(layerWeight(thr + 2 * E, 0.4, E)).toBe(1);
    expect(layerWeight(thr - 2 * E, 0.4, E)).toBe(0);
    expect(layerWeight(thr, 0.4, E)).toBeCloseTo(0.5, 10);
  });
  it('a softer edge spreads the same crossing wider', () => {
    const thr = layerLevel(0.5, E), at = thr + 1.5 * E;
    expect(layerWeight(at, 0.5, E)).toBe(1);
    expect(layerWeight(at, 0.5, 3 * E)).toBeLessThan(1);
    expect(layerWeight(thr, 0.5, 3 * E)).toBeCloseTo(0.5, 10);
  });
  it('mixes the driver and the noise by the breakup, clamped to 0..1', () => {
    expect(layerField(0.7, 0.2, 0)).toBeCloseTo(0.9, 10);
    expect(layerField(0.7, 0.2, 1)).toBe(0);
    expect(layerField(1.4, 0.5, 0)).toBe(1);
  });
});

describe('layers: the map', () => {
  it('stores the driver over -0.5..1.5 in 0..1 and reads it back', () => {
    for (const g of [-0.5, 0, 0.3, 1, 1.5]) {
      expect(encodeDriver(g)).toBeGreaterThanOrEqual(0);
      expect(encodeDriver(g)).toBeLessThanOrEqual(1);
      expect(decodeDriver(encodeDriver(g))).toBeCloseTo(g, 12);
    }
  });
  it('is keyed by the base map, the kind, the mode and the scale, never by a uniform-only setting', () => {
    expect(layerKey('t', 1, 1, 0, 2.5)).toBe(layerKey('t', 1, 1, 0, 2.5));
    expect(layerKey('t', 1, 1, 0, 2.5)).not.toBe(layerKey('t', 1, 1, 0, 3));
    expect(layerKey('t', 1, 1, 0, 2.5)).not.toBe(layerKey('t', 2, 1, 0, 2.5));
    expect(layerKey.length).toBe(5);
  });
});

describe('layers: the thickness, as the blend stores it', () => {
  const relief = (s: number[], dx: number, dy: number) => (s[0] - 0.5) * dx + (s[1] - 0.5) * dy;
  it('adds the whole thickness while the channels hold it', () => {
    const s: [number, number] = [0.5, 0.5], t = layerStack(s, 1, 0.02, 0.5, 0.05, 0.01);
    expect(relief(t, 0.05, 0.01) - relief(s, 0.05, 0.01)).toBeCloseTo(0.02, 10);
  });
  it('holds a thick layer over a shallow base to the channels\' top, as the blend without layers does', () => {
    const t = layerStack([0.5, 0.5], 1, 0.032, 0.5, 0.005, 0.005);
    expect(t).toEqual([1.45, 1.45]);
  });
  it('adds nothing where it does not lie, and keeps the base\'s fine relief there', () => {
    expect(layerStack([0.3, 0.7], 0, 0, 0.5, 0.05, 0.01)).toEqual([0.3, 0.7]);
  });
});

describe('layers: the joined map the march reads (one tap)', () => {
  // (a base texel: large relief 0.4, fine 0.6, tool marks and wear as the bake stores none)
  const tb = [encodeDriver(0.4), encodeDriver(0.6), 0.5, 2.5 / 2.8];
  const field = (g: number, n: number, fine: number) => [encodeDriver(g), n, 0, fine];
  it('is the base\'s own texel where the layer does not lie', () => {
    const t = layerTexel(field(0, 0, 0.5), tb, 0.5, 0.02, 0, E, 0, 0.05, 0.01);
    t.forEach((v, i) => expect(v).toBeCloseTo(tb[i], 12));
    layerTexel(field(0.9, 0.9, 0.5), tb, 0, 0.02, 0.5, E, 0, 0.05, 0.01).forEach((v, i) => expect(v).toBeCloseTo(tb[i], 12));
  });
  it('stands the layer\'s whole thickness on the base where it lies, with its own fine relief, and keeps the wear\'s channels', () => {
    const dx = 0.05, dy = 0.01, t = layerTexel(field(1, 1, 0.5), tb, 0.5, 0.02, 0, E, 0, dx, dy);
    const relief = (v: number[]) => (decodeDriver(v[0]) - 0.5) * dx + (decodeDriver(v[1]) - 0.5) * dy;
    // (the base's fine relief, 0.6, gives way to the layer's, 0.5: 0.1 of dy less)
    expect(relief(t) - relief(tb)).toBeCloseTo(0.02 - 0.1 * dy, 10);
    expect(t[2]).toBe(tb[2]);
    expect(t[3]).toBe(tb[3]);
  });
  it('rises with the amount and with the lift, and never leaves the channel', () => {
    let was = -1;
    for (const a of grid) {
      const t = layerTexel(field(0.5, 0.5, 0.5), tb, a, 0.5, 0.3, E, 0.2, 0.05, 0.01);
      expect(t[0]).toBeGreaterThanOrEqual(was - 1e-12); was = t[0];
      for (const v of t) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
    const flat = layerTexel(field(1, 1, 0.5), tb, 1, 0, 0, E, 0, 0.05, 0.01), lifted = layerTexel(field(1, 1, 0.5), tb, 1, 0, 0, E, 0.01, 0.05, 0.01);
    expect(decodeDriver(lifted[0]) - decodeDriver(flat[0])).toBeCloseTo(0.01 / 0.05, 10);
  });
  it('is drawn again for a value its texel reads, and for nothing else', () => {
    const table = [0.5, 0.02, 0.3, 1, 0, 0.05, 0.01];
    expect(joinKey('k', 7, table)).toBe(joinKey('k', 7, [...table]));
    table.forEach((_, i) => { const other = [...table]; other[i] += 0.01; expect(joinKey('k', 7, other)).not.toBe(joinKey('k', 7, table)); });
    expect(joinKey('k', 8, table)).not.toBe(joinKey('k', 7, table));
    expect(joinKey('j', 7, table)).not.toBe(joinKey('k', 7, table));
  });
});

describe('layers: an edit taken as uniform writes', () => {
  it('only when every changed field is a layer\'s uniform', () => {
    for (const f of LAYER_FIELDS) expect(layerOnly([f])).toBe(true);
    expect(layerOnly(['blend.amount', 'mark.depth'])).toBe(true);
    expect(layerOnly([])).toBe(false);
    for (const f of ['blend.layer', 'blend.mode', 'mark.text', 'mark.mode', 'mark.bevel', 'surface.color', 'depth.amount']) {
      expect(layerOnly([f])).toBe(false);
      expect(layerOnly(['blend.amount', f])).toBe(false);
    }
  });
  it('a mark\'s size scales its texel, its span and its bevel together, and leaves its depth alone', () => {
    const f = { width: 300, height: 120, cw: 200, ch: 60 };
    const a = markScale(f, 1, 0.5, 0.5, 0.05), b = markScale(f, 2, 0.5, 0.5, 0.05);
    expect(a.unit).toBeCloseTo(1 / 200, 12);
    expect(1 / a.inv[0]).toBeCloseTo(300 / 200, 12);
    expect(1 / a.inv[1]).toBeCloseTo(120 / 200, 12);
    expect(a.bevel).toBeCloseTo((0.004 + 0.03) * 60 / 200, 12);
    expect(b.unit / a.unit).toBeCloseTo(2, 12);
    expect(b.bevel / a.bevel).toBeCloseTo(2, 12);
    expect(a.inv[0] / b.inv[0]).toBeCloseTo(2, 12);
    expect(b.depth).toBe(a.depth);
    expect(markScale(f, 1, 0.5, 1, 0.05).depth).toBeCloseTo(0.05, 12);
  });
});
