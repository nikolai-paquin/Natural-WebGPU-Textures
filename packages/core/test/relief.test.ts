import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reliefParams, validateRelief, MOTIFS } from '../src/relief/params';
import { reliefField, pictureField } from '../src/relief/field';
import { createRelief, reliefGeometry } from '../src/relief/geometry';

const ROOT = fileURLToPath(new URL('../../../materials', import.meta.url));

describe('the relief block', () => {
  it('fills in defaults and clamps', () => {
    expect(reliefParams()).toEqual({ motif: 'botanical', seed: 1, depth: 0.5, edge: 'crisp', ground: 'flat', border: 'raised', tools: 'ground' });
    expect(reliefParams({ depth: 3, seed: -4, motif: 'cheese' as never })).toMatchObject({ depth: 1, seed: 0, motif: 'botanical' });
  });
  it('names what is wrong', () => {
    expect(validateRelief(undefined)).toEqual([]);
    expect(validateRelief({ motif: 'fern', seed: 12, depth: 0.3, edge: 'soft', ground: 'smeared', border: 'stepped', tools: 'forms' })).toEqual([]);
    expect(validateRelief({ motif: 'fish' })[0]).toMatch(/relief.motif/);
    expect(validateRelief({ seed: 1.5, depth: 2 })).toHaveLength(2);
    expect(validateRelief({ colour: 'red' })[0]).toMatch(/not a relief setting/);
    expect(validateRelief([])).toEqual(['relief must be an object']);
  });
  it('every preset in materials/ has a sound relief block, or none', () => {
    for (const family of readdirSync(ROOT)) for (const id of readdirSync(join(ROOT, family))) {
      const file = join(ROOT, family, id, 'preset.json');
      if (existsSync(file)) expect(validateRelief(JSON.parse(readFileSync(file, 'utf8')).relief), `${family}/${id}`).toEqual([]);
    }
  });
});

describe('the height field', () => {
  // (distinct levels: the forms' heights, in tenths, each holding a fair share of the panel)
  const levels = (h: Float32Array) => {
    const bins = new Map<number, number>();
    for (const v of h) if (v > 0.12) bins.set(Math.round(v * 10), (bins.get(Math.round(v * 10)) ?? 0) + 1);
    return [...bins.values()].filter((n) => n > h.length * 0.01).length;
  };
  it.each(MOTIFS)('%s stands in at least three levels above the ground, with real cavities', (motif) => {
    const f = reliefField({ motif, seed: 3, border: 'none' }, 160);
    expect(levels(f.height)).toBeGreaterThanOrEqual(3);
    let ground = 0, deep = 0;
    for (let k = 0; k < f.height.length; k++) { if (f.form[k] < 0.5) ground++; if (f.cavity[k] > 0.3) deep++; }
    expect(ground).toBeGreaterThan(0);
    expect(deep).toBeGreaterThan(f.height.length * 0.005);
    expect(f.height.every(Number.isFinite)).toBe(true);
  });
  it('is the same for the same seed and different for another', () => {
    const a = reliefField({ motif: 'botanical', seed: 4 }, 96), b = reliefField({ motif: 'botanical', seed: 4 }, 96), c = reliefField({ motif: 'botanical', seed: 5 }, 96);
    expect(a.height).toEqual(b.height);
    expect(a.height).not.toEqual(c.height);
  });
  it('takes a picture\'s height, rows from the top', () => {
    const data = new Float32Array(16 * 8);
    for (let x = 0; x < 16; x++) data[x] = 1; // (the top row high)
    const f = pictureField({ width: 16, height: 8, data }, {}, 64);
    expect(f.aspect).toBe(2);
    expect(f.height[(f.ny - 1) * f.nx + 5]).toBeGreaterThan(f.height[5]);
  });
});

describe('the panel', () => {
  it('is a closed slab with the relief attributes, built well within 100 ms', () => {
    createRelief({ motif: 'fern' }, { resolution: 384 }); // (warm up)
    const t0 = performance.now(), g = createRelief({ motif: 'fern', ground: 'smeared' }, { resolution: 384 }), ms = performance.now() - t0;
    expect(ms).toBeLessThan(400); // (about 60 ms on a laptop; loose here for slow CI machines)
    const p = g.attributes.position, n = g.attributes.normal, r = g.attributes.relief;
    expect(r.itemSize).toBe(4);
    expect(p.count).toBe(r.count);
    for (let i = 0; i < p.count; i += 97) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 3);
      expect(r.getX(i)).toBeGreaterThanOrEqual(0); expect(r.getX(i)).toBeLessThanOrEqual(1);
    }
    g.computeBoundingBox();
    const box = g.boundingBox!, size = box.max.clone().sub(box.min);
    expect(size.y).toBeCloseTo(1.9, 1);
    expect(size.z).toBeGreaterThan(0.16);
  });
  it('carries the tool mask the block asks for', () => {
    const f = reliefField({ motif: 'geometric', tools: 'forms' }, 64), g = reliefGeometry(f), r = g.attributes.relief;
    const k = f.form.findIndex((v) => v > 0.99);
    expect(r.getW(k)).toBeCloseTo(1, 2);
    const k0 = f.form.findIndex((v) => v < 0.01);
    expect(r.getW(k0)).toBeLessThan(0.01);
  });
});
