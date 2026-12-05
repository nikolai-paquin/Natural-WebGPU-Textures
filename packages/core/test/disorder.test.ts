// The irregularity fields added in V7-05 (scales dislocations, grade and mottle; lumber disorder and knots; the
// disorder of the palm, pangolin, armadillo, foam and jasper): each packed where its GLSL reads it, 0 by default (the
// old, regular look), checked by its validator, and read only by the kinds named.
import { describe, it, expect } from 'vitest';
import { scalesParams, validateScales } from '../src/organic/params';
import { lumberParams, validateLumber } from '../src/lumber/params';
import { groveParams, validateGrove } from '../src/grove/params';
import { reptileParams, validateReptile } from '../src/reptile/params';
import { marineParams, validateMarine } from '../src/marine/params';
import { jewelParams, validateJewel } from '../src/jewel/params';
import { plumageParams } from '../src/plumage/params';

describe('scales: dislocations, grade, mottle', () => {
  it('pack into uScJ, 0 by default; grade is the map rate across, as taper is along', () => {
    expect(scalesParams({ type: 'scales' }, '#cccccc').j).toEqual([0, -0, 0, 0]);
    const p = scalesParams({ type: 'scales', dislocations: 0.8, grade: -0.4, mottle: 0.6, taper: 0.3 }, '#cccccc');
    expect(p.j).toEqual([0.8, 0.2, 0.6, 0]);
    expect(p.h[0]).toBeCloseTo(0.15);
  });
  it('are checked', () => {
    expect(validateScales({ dislocations: 0.5, grade: -1, mottle: 1 })).toEqual([]);
    expect(validateScales({ dislocations: 1.2 }).join()).toMatch(/dislocations must be 0 to 1/);
    expect(validateScales({ grade: -1.5 }).join()).toMatch(/grade must be -1 to 1/);
    expect(validateScales({ mottle: 'lots' }).join()).toMatch(/mottle/);
  });
});

describe('living kinds: disorder in uLvD.w (and the plank\'s knots in uLvD.z)', () => {
  it('lumber: a plank reads disorder and knots, other kinds leave the slots at 0', () => {
    const p = lumberParams({ type: 'lumber', kind: 'plank', disorder: 0.7, knots: 0.4 }, '#a07040', 0.5);
    expect(p.v[3].slice(2)).toEqual([0.4, 0.7]);
    expect(lumberParams({ type: 'lumber', kind: 'plank' }, '#a07040', 0.5).v[3].slice(2)).toEqual([0, 0]);
    expect(lumberParams({ type: 'lumber', kind: 'barn', disorder: 0.7, knots: 0.4 } as never, '#a07040', 0.5).v[3].slice(2)).toEqual([0, 0]);
    expect(validateLumber({ kind: 'plank', disorder: 1.5 }).join()).toMatch(/disorder must be 0 to 1/);
    expect(validateLumber({ kind: 'plank', knots: -0.1 }).join()).toMatch(/knots must be 0 to 1/);
    // (compiled in only where used, so other boards' shaders are as they were)
    expect(p.define).toBe('LB_PLANK\n#define LV_DISORDER\n#define LB_KNOTS');
    expect(lumberParams({ type: 'lumber', kind: 'plank' }, '#a07040', 0.5).define).toBe('LB_PLANK');
  });
  it('grove, reptile, marine, jewel: only the kinds named', () => {
    const cases: [(s: never, c: string, r: number) => { v: number[][] }, (s: Record<string, unknown>) => string[], string, string][] = [
      [groveParams as never, validateGrove, 'grove', 'palm'],
      [reptileParams as never, validateReptile, 'reptile', 'pangolin'],
      [reptileParams as never, validateReptile, 'reptile', 'armadillo'],
      [marineParams as never, validateMarine, 'marine', 'foam'],
      [jewelParams as never, validateJewel, 'jewel', 'jasper'],
    ];
    for (const [params, validate, type, kind] of cases) {
      expect(params({ type, kind, disorder: 0.6 } as never, '#808080', 0.5).v[3][3]).toBe(0.6);
      expect(params({ type, kind } as never, '#808080', 0.5).v[3][3]).toBe(0);
      expect((params({ type, kind, disorder: 0.6 } as never, '#808080', 0.5) as never as { define: string }).define).toMatch(/\n#define LV_DISORDER$/);
      expect((params({ type, kind } as never, '#808080', 0.5) as never as { define: string }).define).not.toMatch(/DISORDER/);
      expect(validate({ kind, disorder: 0.6 })).toEqual([]);
      expect(validate({ kind, disorder: 2 }).join()).toMatch(/disorder must be 0 to 1/);
    }
    // (others of the same entries ignore it)
    expect((groveParams as never as (s: unknown, c: string, r: number) => { v: number[][] })({ type: 'grove', kind: 'birch', disorder: 0.6 }, '#808080', 0.5).v[3][3]).toBe(0);
    expect((reptileParams as never as (s: unknown, c: string, r: number) => { v: number[][] })({ type: 'reptile', kind: 'lizard', disorder: 0.6 }, '#808080', 0.5).v[3][3]).toBe(0);
    expect((marineParams as never as (s: unknown, c: string, r: number) => { v: number[][] })({ type: 'marine', kind: 'oyster', disorder: 0.6 }, '#808080', 0.5).v[3][3]).toBe(0);
    // (a jewel kind with glints keeps its own uLvD.z, and its w stays 0)
    expect((jewelParams as never as (s: unknown, c: string, r: number) => { v: number[][] })({ type: 'jewel', kind: 'corundum', disorder: 0.6 }, '#808080', 0.5).v[3][3]).toBe(0);
  });
});

describe('figure that compiles in only where it is asked for (V8-04)', () => {
  it('lumber: a swirled plank (olive) adds LB_SWIRL; a plain one and other kinds do not', () => {
    expect(lumberParams({ type: 'lumber', kind: 'plank', swirl: 0.7 }, '#d2b486', 0.4).define).toBe('LB_PLANK\n#define LB_SWIRL');
    expect(lumberParams({ type: 'lumber', kind: 'plank', swirl: 0.7, knots: 0.3 }, '#d2b486', 0.4).define).toBe('LB_PLANK\n#define LB_KNOTS\n#define LB_SWIRL');
    expect(lumberParams({ type: 'lumber', kind: 'plank', swirl: 0 }, '#d2b486', 0.4).define).toBe('LB_PLANK');
    expect(lumberParams({ type: 'lumber', kind: 'spalt', swirl: 0.7 } as never, '#d2b486', 0.4).define).toBe('LB_SPALT');
  });
  it('plumage: a barred vane (pheasant) adds PL_BARRED; an unbarred vane and down do not', () => {
    expect(plumageParams({ type: 'plumage', kind: 'vane', bars: 0.75 }, '#b8864a', 0.55).define).toBe('PL_VANE\n#define PL_BARRED');
    expect(plumageParams({ type: 'plumage', kind: 'vane' }, '#2a5aa8', 0.5).define).toBe('PL_VANE');
    expect(plumageParams({ type: 'plumage', kind: 'down', bars: 0.75 } as never, '#e8e4dc', 0.9).define).toBe('PL_DOWN');
  });
});
