// A honey, mercury or molten structure as the shader's numbers, a viscous behaviour as the ripples' motion, and the
// colour of hot metal. Pure: no three.js, so it is tested on its own.
import type { LiquidStructure } from '../pool';

/** The shader's numbers: (scale, bubbles or skin or crust, temperature in kelvin, glow). */
export function liquidParams(s: LiquidStructure): [number, number, number, number] {
  if (s.type === 'honey') return [s.scale ?? 6, s.bubbles ?? 0.3, 0, 0];
  if (s.type === 'mercury') return [s.scale ?? 2, s.skin ?? 0, 0, 0];
  return [s.scale ?? 3, s.crust ?? 0.5, s.temperature ?? 1500, s.glow ?? 0.5];
}

/** How a viscous behaviour moves the ripples (physics/waves.ts), per step of 1/120 s, and how high the surface
 * stands in the middle over its rim (surface tension's rounded edge, in pool radii). Defaults are water-like. */
export function liquidMotion(b: { viscosity?: unknown; waveSpeed?: unknown; surfaceTension?: unknown } = {}) {
  const v = Number(b.viscosity ?? 0.2), w = Number(b.waveSpeed ?? 0.6), t = Number(b.surfaceTension ?? 0.3);
  return {
    damping: 1 - 0.0004 - 0.004 * v,
    wave: { speed: 0.1 + 0.85 * w, keep: 1 - 0.45 * v, smooth: 0.12 * v + 0.02 * t },
    bulge: 0.05 * t,
    /** How deep the pointer's wake goes: a finger drawn through honey leaves a trench; through mercury, ripples. */
    push: 0.35 + 0.65 * v,
  };
}

/** The colour of a black body at T kelvin, by Planck's law sampled at three wavelengths (red 610 nm, green 550 nm,
 * blue 465 nm: Planck, "On the Law of Distribution of Energy in the Normal Spectrum", 1901), scaled so red at
 * 1500 K is 1. A sampled spectrum rather than the CIE integral: close enough at forge heats, where it runs deep red,
 * orange, then yellow. tsl/liquid.ts works it out the same way. */
export function planck(T: number): [number, number, number] {
  const at = (l: number, t: number) => 1 / (l ** 5 * (Math.exp(14388 / (l * t)) - 1));
  const r = at(0.61, 1500);
  return [at(0.61, T) / r, at(0.55, T) / r, at(0.465, T) / r];
}
