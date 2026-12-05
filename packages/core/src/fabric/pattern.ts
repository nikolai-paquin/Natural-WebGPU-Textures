// The weave's pattern as the shader reads it, and the same rule in script for tests and tools.
import type { WeaveStructure } from '../weave';

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * The pattern as [repeat, step, under, group], read by the shader's weaveUp: in a group-sized block (column i, row j),
 * the warp is on top unless (j - i * step) mod repeat < under. Step 1 makes a twill's diagonal; a satin's step is the
 * smallest number above 1 that shares no factor with the repeat, so no two interlacings touch.
 */
export function weavePattern(w: Pick<WeaveStructure, 'pattern' | 'over' | 'under'>): [number, number, number, number] {
  if (w.pattern === 'plain') return [2, 1, 1, 1];
  if (w.pattern === 'basket') return [2, 1, 1, 2];
  const over = w.over ?? (w.pattern === 'satin' ? 4 : 2), under = w.under ?? (w.pattern === 'satin' ? 1 : 2), n = over + under;
  let step = 1;
  if (w.pattern === 'satin') for (let s = 2; s <= n - 2; s++) if (gcd(s, n) === 1) { step = s; break; }
  return [n, step, under, 1];
}

/** True where the warp is on top at thread column i, row j: the same rule the shader uses, for tests and tools. */
export function warpUp(pattern: [number, number, number, number], i: number, j: number): boolean {
  const [n, step, under, group] = pattern, ci = Math.floor(i / group), cj = Math.floor(j / group);
  return (((cj - ci * step) % n) + n) % n >= under;
}
