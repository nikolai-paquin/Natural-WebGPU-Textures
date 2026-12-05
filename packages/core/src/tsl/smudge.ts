// Fingerprints and wiped smears on a polished metal, in TSL: the same function as SMUDGE in ../glsl/smudge.ts, checked
// against it by the parity harness (packages/core/test/parity/solid.parity.ts). Shared by the plain metals
// (tsl/forge.ts) and the made metals. Skin leaves a film of sebum and sweat a fraction of a micrometre thick, laid
// down along the friction ridges of the finger (ridges about 0.45 mm apart, in loops and whorls round a core: Galton,
// "Finger Prints", 1892; the ridge spacing from Cummins & Midlo, "Finger Prints, Palms and Soles", 1943). The film is
// broken into droplets that scatter light, so on a mirror a print shows as a milky haze that blurs the reflection,
// plainest where the metal mirrors something dark, and leaves the colour nearly as it was. Wiping smears the film into
// broad streaks along the stroke. Drawn here as a haze amount, 0 clean to 1 a full film, which the shading turns into
// roughness (the scattering) and a slight loss of brightness; ridges finer than the pixel fade to their mean cover.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, Loop, If, float as float_, vec3 as vec3_, floor, length, normalize, dot, cos, sin, mix as mix_, smoothstep, max as max_ } from 'three/tsl';
import { hash31, vnoise3 } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec3: N = vec3_, mix: N = mix_, max: N = max_;

/** smudgeAt(p, px, n): the haze at p (about two prints per unit at n = 1, so a print is some 2 cm on a 20 cm
 * specimen), px the pixel's footprint. */
export const smudgeAt = Fn(([p, px, n]: N[]) => {
  const k = float(2.2).mul(n).toVar();
  const q = p.mul(k).toVar(), b = floor(q.sub(0.5)).toVar();
  const s = float(0.0).toVar(), keep = float(1.0).sub(smoothstep(0.3, 0.8, px.mul(190.0))).toVar();
  // (V1's loop over the eight cells round q, kept a loop: the cell is worked out in the shader from the pass number)
  Loop(8, ({ i }: N) => {
    const c = b.add(vec3(float(i.bitAnd(1)), float(i.shiftRight(1).bitAnd(1)), float(i.shiftRight(2)))).toVar();
    const h = hash31(c.add(3.7)).toVar();
    // (about half the places carry a print; each its own size, squash, pressure and turn)
    If(h.lessThanEqual(0.55), () => {
      const o = c.add(0.2).add(vec3(hash31(c.add(1.1)), hash31(c.add(2.3)), hash31(c.add(5.9))).mul(0.6));
      const d = q.sub(o).div(k).toVar();
      const ax = normalize(vec3(hash31(c.add(7.1)), hash31(c.add(8.3)), hash31(c.add(9.7))).sub(0.5)).toVar();
      d.subAssign(ax.mul(0.35).mul(dot(ax, d)));
      const R = hash31(c.add(4.4)).mul(0.04).add(0.075).toVar(), r = length(d).toVar();
      If(r.lessThanEqual(R.mul(1.25)), () => {
        const env = float(1.0).sub(smoothstep(0.55, 1.0, r.div(R).add(vnoise3(p.mul(45.0).add(h.mul(50.0))).sub(0.5).mul(0.35)))).toVar();
        If(env.greaterThan(0.0), () => {
          // (the ridges: loops round a core set off the print's middle, wandering a little)
          const ph = length(d.add(ax.mul(0.3).mul(R))).mul(190.0).add(vnoise3(p.mul(30.0).add(3.0)).mul(1.6));
          const ridge = mix(0.55, smoothstep(0.35, 0.75, cos(ph.mul(6.2832)).mul(0.5).add(0.5)), keep);
          s.assign(max(s, env.mul(h.div(0.55).mul(0.55).add(0.45)).mul(ridge)));
        });
      });
    });
  });
  // (wiped smears: broad soft streaks along a stroke that turns slowly over the surface)
  const a = vnoise3(p.mul(0.9).add(21.0)).mul(6.2832).toVar();
  const t = vec3(cos(a), sin(a), 0.4).toVar();
  const along = dot(p, t), across = dot(p, vec3(t.y.negate(), t.x, t.z.mul(-0.3)));
  const smear = smoothstep(0.62, 0.85, vnoise3(vec3(along.mul(3.0), across.mul(40.0), p.z.mul(3.0).add(9.0))))
    .mul(smoothstep(0.45, 0.75, vnoise3(p.mul(2.0).add(33.0))));
  return max(s, smear.mul(0.6));
}).setLayout({ name: 'smudgeAt', type: 'float', inputs: [{ name: 'p', type: 'vec3' }, { name: 'px', type: 'float' }, { name: 'n', type: 'float' }] }) as N;
