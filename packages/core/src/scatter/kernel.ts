// The arithmetic of the screen-space subsurface scattering pass (scatter/index.ts), kept apart and free of three.js so
// it can be tested on the CPU: the blur's kernel and the per-channel strength a material's tint asks for.
//
// The kernel follows Jimenez, Zsolnai, Jarabo, Freude, Auzinger, Wu, von der Pahlen, Wimmer & Gutierrez, "Separable
// Subsurface Scattering", Computer Graphics Forum 34(6), 2015. Light entering a translucent body comes out spread
// round the point it went in by the body's diffusion profile R(r); they show that the 2D convolution of the lit image
// by R is well approximated by two 1D passes (across, then up) of one 1D kernel, and they take that kernel from the
// profile itself, sampled at a few offsets crowded towards the middle (offset = sign(t) |t|^2 for t evenly spaced in
// -1..1, so the sharp peak of the profile is sampled finely and its long tail coarsely), each sample weighted by the
// profile times the stretch of the axis it stands for, normalised per colour channel. The profile is a sum of
// Gaussians, the form d'Eon, Luebke & Enderton fitted to measured skin ("Efficient Rendering of Human Skin", EGSR
// 2007; GPU Gems 3, ch. 14): their six variances (mm^2) and the red channel's weights, which spread furthest. Here
// every channel takes the red channel's shape, each narrowed by its own falloff (the paper's "falloff" colour: red
// spreads furthest, blue least), and how much of each channel is scattered at all is the material's tint (the paper's
// "strength": the result is lerp(unblurred, blurred, strength) per channel, which is linear, so it is applied in the
// composite rather than baked into the kernel).

/** d'Eon et al. 2007's sum of Gaussians for skin: variance in mm^2 and the red channel's weight. */
export const SKIN_GAUSSIANS: readonly (readonly [number, number])[] = [
  [0.0064, 0.233], [0.0484, 0.1], [0.187, 0.118], [0.567, 0.113], [1.99, 0.358], [7.41, 0.078],
];

/** The profile's extent (mm) that offsets -1..1 stand for: three standard deviations of its widest useful lobe. */
export const KERNEL_RANGE = 3;

/** How far each channel spreads, as a share of red's (the paper's falloff colour). */
export const FALLOFF: readonly [number, number, number] = [1, 0.8, 0.65];

/** The 1D profile at x (mm) for one channel narrowed by `falloff`: the sum of 1D Gaussians of variance v f^2. */
export function profile(x: number, falloff = 1): number {
  let s = 0;
  for (const [v0, w] of SKIN_GAUSSIANS) {
    const v = v0 * falloff * falloff;
    s += (w * Math.exp((-x * x) / (2 * v))) / Math.sqrt(2 * Math.PI * v);
  }
  return s;
}

/** The separable kernel of `n` taps (odd, at least 3): n groups of four numbers, the red, green and blue weights and the
 * offset in -1..1 (to be multiplied by the material's scatter width). The middle tap comes first, so the shader can
 * read the pixel itself once and loop over the rest. Each channel's weights sum to 1. */
export function scatterKernel(n = 11, falloff: readonly [number, number, number] = FALLOFF, exponent = 2): Float32Array {
  if (n < 3 || n % 2 === 0) throw new Error('scatterKernel: n must be odd and at least 3');
  // (the offsets, evenly spaced in -1..1 and then crowded towards the middle)
  const o: number[] = [];
  for (let i = 0; i < n; i++) { const t = -1 + (2 * i) / (n - 1); o.push(Math.sign(t) * Math.abs(t) ** exponent); }
  const out = new Float32Array(n * 4), sum = [0, 0, 0];
  const order = [(n - 1) / 2, ...o.map((_, i) => i).filter((i) => i !== (n - 1) / 2)];
  order.forEach((i, k) => {
    // (the stretch of the axis this tap stands for: half the gap to each neighbour, the ends mirrored)
    const left = i > 0 ? o[i] - o[i - 1] : o[i + 1] - o[i], right = i < n - 1 ? o[i + 1] - o[i] : o[i] - o[i - 1];
    const area = (left + right) / 2;
    for (let c = 0; c < 3; c++) { const w = profile(o[i] * KERNEL_RANGE, falloff[c]) * area; out[k * 4 + c] = w; sum[c] += w; }
    out[k * 4 + 3] = o[i];
  });
  for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) out[k * 4 + c] /= sum[c];
  return out;
}

/** The per-channel strength (0..1) a material's scatter tint asks for: the channels its colour carries most are the
 * ones light travels furthest in, so each is the square root of its share of the brightest, times `amount`. */
export function scatterStrength(hex: string, amount = 0.85): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const v = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) : [1, 1, 1];
  const top = Math.max(...v, 1e-6), a = Math.min(1, Math.max(0, amount));
  return v.map((x) => a * Math.sqrt(x / top)) as [number, number, number];
}

/** Pixels per unit of world length at view depth 1, for a camera of vertical field `fovDeg` drawn `heightPx` tall. */
export function pixelsPerUnit(heightPx: number, fovDeg: number): number {
  return heightPx / 2 / Math.tan((fovDeg * Math.PI) / 360);
}
