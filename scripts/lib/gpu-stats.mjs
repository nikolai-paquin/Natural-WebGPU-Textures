// The arithmetic of `npm run fps`'s GPU-time columns (pure, so it can be tested without a browser).

/** The p-th percentile (0..100) of a list of numbers, by linear interpolation between the nearest two; NaN for none. */
export function percentile(values, p) {
  if (!values.length) return NaN;
  const v = [...values].sort((a, b) => a - b), at = (Math.min(100, Math.max(0, p)) / 100) * (v.length - 1), lo = Math.floor(at), hi = Math.ceil(at);
  return v[lo] + (v[hi] - v[lo]) * (at - lo);
}

/** Median and 95th percentile of GPU milliseconds a frame, and how many readings they come from. */
export function summarise(ms) {
  return { median: percentile(ms, 50), p95: percentile(ms, 95), n: ms.length };
}

/** Whether a frame time fits the budget of `fps` frames a second (1000 / fps ms). */
export const withinBudget = (ms, fps) => ms <= 1000 / fps;

/** GPU milliseconds a frame times frames a second, as a share of a second: the part of the time the GPU was at work on
 * the page. About 1 when the GPU is what limits the frame rate, less when it was idle between frames; it cannot truly
 * be over 1 (a 33 ms frame cannot be drawn 240 times a second). */
export const share = (ms, fps) => (ms * fps) / 1000;

/** Whether a GPU time and a frame rate can both be right: their share is not over 1 by more than `slack` (0.25 by
 * default: the two are read on different pages some seconds apart, and other programs share the GPU). */
export const agrees = (ms, fps, slack = 0.25) => share(ms, fps) <= 1 + slack;
