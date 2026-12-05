import { describe, expect, it } from 'vitest';
import { frozenParams } from '../src/frozen/params';
import { polymerParams } from '../src/polymer/params';

// Which kinds the living harness draws as a body one sees into (its clear option): glacier ice, icicles and silicone
// (V8-02), and no other frozen or polymer kind, so their looks stay as they were.
describe('clear kinds', () => {
  it('glacier ice and icicles are seen into; the other frozen kinds are not', () => {
    for (const kind of ['glacier', 'icicles'] as const) expect(frozenParams({ type: 'frozen', kind }, '#2a78a8', 0.1).clear).toBe(true);
    for (const kind of ['powder', 'packed', 'hoarfrost', 'permafrost', 'lake', 'hail'] as const) expect(frozenParams({ type: 'frozen', kind }, '#c0d4de', 0.2).clear).toBeFalsy();
  });
  it('glacier ice has a wet clear coat', () => {
    expect(frozenParams({ type: 'frozen', kind: 'glacier' }, '#2a78a8', 0.1).clearcoat).toBeGreaterThan(0);
    expect(frozenParams({ type: 'frozen', kind: 'lake' }, '#10181e', 0.1).clearcoat).toBe(0);
  });
  it('silicone is seen into; bubble wrap and the other polymers are not', () => {
    expect(polymerParams({ type: 'polymer', kind: 'silicone' }, '#58a4c0', 0.45).clear).toBe(true);
    for (const kind of ['latex', 'bubble', 'foam', 'tyre'] as const) expect(polymerParams({ type: 'polymer', kind }, '#888888', 0.4).clear).toBeFalsy();
  });
});
