// The no-repeat sampling (tsl/norepeat.ts, norepeat/index.ts; the GLSL the studio's kit hands out, norepeat/glsl.ts):
// the hex lattice's weights, and the material's guarantees where there is nothing to draw with.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { hexWeights, sharpenWeights, noRepeatMaterial, noRepeatNode, setNoRepeat, NOREPEAT, type NoRepeatUniforms } from '../src/norepeat/index';

// (a deterministic stream of numbers for the sample points)
const rand = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
const weightsByCell = (x: number, y: number, cell: number, h?: (v: [number, number]) => number) => {
  const { v, w } = hexWeights(x, y, cell);
  const ws = h ? sharpenWeights(w, v.map(h), 0.6) : w;
  return new Map(v.map((c, i) => [c.join(','), ws[i]]));
};
const hashH = ([a, b]: [number, number]) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

describe('hex lattice weights', () => {
  it('are three weights in 0..1 summing to 1, plain and sharpened', () => {
    for (let k = 0; k < 5000; k++) {
      const x = (rand() - 0.5) * 200, y = (rand() - 0.5) * 200, { v, w } = hexWeights(x, y, 0.6);
      expect(new Set(v.map((c) => c.join(','))).size).toBe(3);
      for (const wi of w) { expect(wi).toBeGreaterThanOrEqual(-1e-9); expect(wi).toBeLessThanOrEqual(1 + 1e-9); }
      expect(w[0] + w[1] + w[2]).toBeCloseTo(1, 9);
      const s = sharpenWeights(w, v.map(hashH), 0.6);
      expect(s[0] + s[1] + s[2]).toBeCloseTo(1, 9);
    }
  });

  it('are continuous: a tiny step anywhere changes every centre\'s weight a tiny amount', () => {
    const eps = 1e-6;
    for (const sharp of [false, true]) for (let k = 0; k < 20000; k++) {
      const x = (rand() - 0.5) * 50, y = (rand() - 0.5) * 50, a = rand() * 2 * Math.PI;
      const p = weightsByCell(x, y, 0.6, sharp ? hashH : undefined), q = weightsByCell(x + eps * Math.cos(a), y + eps * Math.sin(a), 0.6, sharp ? hashH : undefined);
      // (a centre present on one side only must have (near) zero weight there)
      for (const c of new Set([...p.keys(), ...q.keys()])) expect(Math.abs((p.get(c) ?? 0) - (q.get(c) ?? 0))).toBeLessThan(2e-4);
    }
  });

  it('are continuous right at the edges, stepping across them on purpose', () => {
    // (points on the skewed lattice's edges: s.x integer, s.y integer, s.x + s.y integer; then a step either side)
    const cell = 0.6, toUv = (sx: number, sy: number) => [(sx + 0.5 * sy) * cell, 0.8660254 * sy * cell] as const;
    let changed = 0;
    for (let k = 0; k < 3000; k++) {
      const t = rand(), i = Math.floor(rand() * 20) - 10, j = Math.floor(rand() * 20) - 10, kind = k % 3;
      const [sx, sy] = kind === 0 ? [i, j + t] : kind === 1 ? [i + t, j] : [i + t, j + 1 - t];
      const [x, y] = toUv(sx, sy);
      for (const sharp of [undefined, hashH]) {
        const a = weightsByCell(x - 1e-7, y - 1e-7, cell, sharp), b = weightsByCell(x + 1e-7, y + 1e-7, cell, sharp);
        if ([...a.keys()].join() !== [...b.keys()].join()) changed++;
        for (const c of new Set([...a.keys(), ...b.keys()])) expect(Math.abs((a.get(c) ?? 0) - (b.get(c) ?? 0))).toBeLessThan(1e-4);
      }
    }
    expect(changed).toBeGreaterThan(1000);
  });

  it('stretched along the grain: still three weights summing to 1, continuous, and fewer edges crossed going along', () => {
    const crossings = (stretch: number, dx: number, dy: number) => {
      let c = 0, prev = '';
      for (let t = 0; t < 4000; t++) { const { v, w } = hexWeights(0.123 + t * dx, 0.377 + t * dy, 0.3, stretch); const top = v[w.indexOf(Math.max(...w))].join(','); if (prev && top !== prev) c++; prev = top; }
      return c;
    };
    for (let k = 0; k < 3000; k++) {
      const x = (rand() - 0.5) * 50, y = (rand() - 0.5) * 50, a = hexWeights(x, y, 0.3, 3), b = hexWeights(x + 1e-7, y + 1e-7, 0.3, 3);
      expect(a.w[0] + a.w[1] + a.w[2]).toBeCloseTo(1, 9);
      const pa = new Map(a.v.map((c, i) => [c.join(','), a.w[i]])), pb = new Map(b.v.map((c, i) => [c.join(','), b.w[i]]));
      for (const c of new Set([...pa.keys(), ...pb.keys()])) expect(Math.abs((pa.get(c) ?? 0) - (pb.get(c) ?? 0))).toBeLessThan(1e-4);
    }
    // (walking 40 tiles up the grain meets a third as many cells as walking across it)
    expect(crossings(3, 0, 0.01)).toBeLessThan(0.5 * crossings(3, 0.01, 0));
    expect(crossings(3, 0, 0.01)).toBeLessThan(0.5 * crossings(1, 0, 0.01));
  });

  it('sharpening favours the higher sample and keeps a lone weight', () => {
    const s = sharpenWeights([1 / 3, 1 / 3, 1 / 3], [0.9, 0.5, 0.1], 0.6);
    expect(s[0]).toBeGreaterThan(s[1]);
    expect(s[1]).toBeGreaterThan(s[2]);
    sharpenWeights([1, 0, 0], [0, 1, 1], 1).forEach((v, i) => expect(v).toBeCloseTo(i ? 0 : 1, 9));
  });

  it('the shader uses the same lattice as the mirror', () => {
    for (const k of ['0.57735027', '1.15470054', '0.8660254', 'f.x + f.y < 1.0', 'textureGrad']) expect(NOREPEAT).toContain(k);
  });
});

describe('noRepeatMaterial', () => {
  const tex = () => new THREE.Texture();
  it('returns null, without throwing, where WebGL 2 is missing (as in Node) or there is no colour map', () => {
    expect(typeof (globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext).toBe('undefined');
    expect(() => noRepeatMaterial({ map: tex() })).not.toThrow();
    expect(noRepeatMaterial({ map: tex() })).toBeNull();
    (globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext = function () {};
    try {
      expect(noRepeatMaterial({} as never)).toBeNull();
      const m = noRepeatMaterial({ map: tex(), normalMap: tex(), roughnessMap: tex() }, { mode: 'variation' }, { physical: true });
      expect(m).toBeInstanceOf(MeshPhysicalNodeMaterial);
      // (the node version: the slots' lookups replaced by nodes, the shared step in setupDiffuseColor)
      expect((m as unknown as { roughnessNode: unknown }).roughnessNode).toBeTruthy();
      expect((m as unknown as { normalNode: unknown }).normalNode).toBeTruthy();
      expect(Object.prototype.hasOwnProperty.call(m, 'setupDiffuseColor')).toBe(true);
      expect(m!.roughness).toBe(1);
      expect(m!.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(m!.map!.wrapS).toBe(THREE.RepeatWrapping);
      expect((m!.userData.noRepeat as NoRepeatUniforms).uNrA.value.x).toBe(2);
      expect((m!.userData.noRepeat as NoRepeatUniforms).uNrB.value.y).toBeCloseTo(0.6);
    } finally { delete (globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext; }
  });

  it('setNoRepeat changes the uniforms in place', () => {
    const m = noRepeatNode(new MeshStandardNodeMaterial({ map: tex() }), { mode: 'plain' });
    const u = m.userData.noRepeat as NoRepeatUniforms;
    expect(u.uNrA.value.x).toBe(0);
    setNoRepeat(m, { mode: 'hex', cell: 0.4, sharpness: 2, seed: 3.4, repeat: 6 });
    expect(u.uNrA.value.toArray()).toEqual([1, 0.4, 1, 1]);
    expect(u.uNrB.value.w).toBe(3);
    expect(u.uNrScale.value).toBe(6);
    // (an even lattice up the tile unless asked; stretched along a grain at an angle, clamped)
    expect(u.uNrC.value.x).toBe(1);
    expect(u.uNrC.value.y).toBeCloseTo(Math.PI / 2, 9);
    setNoRepeat(m, { mode: 'hex', stretch: 20, grainAngle: 45, across: -1 });
    expect(u.uNrC.value.x).toBe(8);
    expect(u.uNrC.value.y).toBeCloseTo(Math.PI / 4, 9);
    expect(u.uNrC.value.z).toBe(0);
  });
});
