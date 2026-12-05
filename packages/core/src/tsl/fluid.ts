// More liquids in the pool (water, milk, oil on water, chocolate, ink in water, lava) in TSL: FLUID in ../glsl/fluid.ts,
// function for function (test/parity/liquid.parity.ts checks them against V1), worked out from position in the pool's
// own coordinates (x, z across the disc, y up; the dish's floor the paraboloid y = -D (1 - r^2)) and its clock.
// fluidFns(u) gives them reading the uniform uFlA (features per unit, ripples, the kind's two fields), as V1's read it.
//
//  - Ripples: small capillary and gravity waves, a sum of six sines in different directions travelling at their own
//    speeds (deep-water dispersion, omega^2 = g k: Tessendorf, "Simulating Ocean Water", SIGGRAPH course notes 2001,
//    as a handful of waves rather than an FFT).
//  - Caustics on the floor: the brightness on the floor goes as the inverse of how much the refracted beam spreads,
//    1 / det(I + d H) for a surface of Hessian H at depth d (the Jacobian of the refraction map: Watt, "Light-water
//    interaction using backward beam tracing", SIGGRAPH 1990; Stam, "Random caustics", 1996), from the same waves.
//  - Ink in water: a plume's density, a column that widens as it sinks, its edges broken into curling tendrils by noise
//    looked up through a warp that turns with depth and time (domain warping: Quilez, "Domain warping", 2002; the slow
//    curl after vortex rings, Lim & Nickels, "Vortex rings", 1995).
//  - Lava: a cooling crust of plates (Worley cells drifting slowly) wrinkled into ropes where it was dragged
//    (pahoehoe); between them the cracks still molten.
// V1's loops stay loops over a runtime index (the waves' and plumes' seeds worked out from it in the shader).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, Loop, float, vec2, vec3, vec4, dot, sin, cos, sqrt, abs, max, clamp, fract, length, select, smoothstep } from 'three/tsl';
import { cell3, vnoise3 } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' }), V2 = (name: string) => ({ name, type: 'vec2' }), V3 = (name: string) => ({ name, type: 'vec3' });

/** The uniforms the functions read: uFlA (features per unit, ripples, the kind's two fields). */
export interface FluidUniforms { uFlA: N }

// (the six waves: direction, wavenumber per unit, amplitude falling as the square of the wavenumber, so the long waves
// carry the slope and each adds about as much curvature; omega from deep-water dispersion)
export const flW = Fn(([i]: N[]) => select(i.equal(0), vec4(0.94, 0.34, 7.0, 0.006), select(i.equal(1), vec4(-0.53, 0.85, 11.3, 0.0025),
  select(i.equal(2), vec4(0.2, -0.98, 17.9, 0.001), select(i.equal(3), vec4(-0.77, -0.64, 26.1, 0.0005),
    select(i.equal(4), vec4(0.62, 0.78, 38.7, 0.00022), vec4(-0.96, 0.27, 53.0, 0.00012)))))))
  .setLayout({ name: 'flW', type: 'vec4', inputs: [{ name: 'i', type: 'int' }] }) as N;

// (mat2(0.8, 0.6, -0.6, 0.8) * v, GLSL's column-major matrix written out)
const turn = (v: N): N => vec2(v.x.mul(0.8).sub(v.y.mul(0.6)), v.x.mul(0.6).add(v.y.mul(0.8)));

export function fluidFns(u: FluidUniforms) {
  const A = u.uFlA;
  // (a wave's wavenumber, amplitude and phase at x; each wave's front bent by a slow noise of its own, so their
  // crossings do not lie on a lattice)
  const wave = (w: N, fi: N, x: N, t: N) => {
    const k = w.z.mul(A.x).mul(0.25).toVar(), a = w.w.mul(A.y).div(max(A.x.mul(0.25), 0.2));
    const ph = k.mul(dot(w.xy, x)).sub(sqrt(k.mul(9.8)).mul(t)).add(fi.mul(1.7))
      .add(vnoise3(vec3(turn(x).mul(A.x).mul(fi.mul(0.1).add(0.35)), t.mul(0.05).add(fi.mul(3.1)))).mul(0.9)).toVar();
    return { k, a, ph };
  };

  const flWaves = Fn(([x, t]: N[]) => {
    const h = vec3(0.0).toVar();
    Loop(6, ({ i }: N) => {
      const w = flW(i).toVar(), { k, a, ph } = wave(w, float(i), x, t);
      h.addAssign(a.mul(vec3(sin(ph), k.mul(w.x).mul(cos(ph)), k.mul(w.y).mul(cos(ph)))));
    });
    return h;
  }).setLayout({ name: 'flWaves', type: 'vec3', inputs: [V2('x'), F('t')] }) as N;

  const flCaustic = Fn(([x, t, d]: N[]) => {
    // (the Hessian's trace and determinant of the waves at x: the light's spread at depth d is det(I + d H))
    const hxx = float(0.0).toVar(), hzz = float(0.0).toVar(), hxz = float(0.0).toVar();
    Loop(6, ({ i }: N) => {
      const w = flW(i).toVar(), { k, a, ph } = wave(w, float(i), x, t);
      const s = a.negate().mul(k).mul(k).mul(sin(ph)).toVar();
      hxx.addAssign(s.mul(w.x).mul(w.x)); hzz.addAssign(s.mul(w.y).mul(w.y)); hxz.addAssign(s.mul(w.x).mul(w.y));
    });
    const g = d.mul(6.0).toVar();
    const det = g.mul(hxx).add(1.0).mul(g.mul(hzz).add(1.0)).sub(g.mul(g).mul(hxz).mul(hxz));
    return clamp(float(1.0).div(max(abs(det), 0.15)), 0.0, 4.0);
  }).setLayout({ name: 'flCaustic', type: 'float', inputs: [V2('x'), F('t'), F('d')] }) as N;

  const flInk = Fn(([p, t]: N[]) => {
    // (three plumes; each a column widening as it sinks, curling as it turns with depth and time)
    const dsum = float(0.0).toVar();
    Loop(3, ({ i: j }: N) => {
      const c = select(j.equal(0), vec2(-0.25, 0.12), select(j.equal(1), vec2(0.32, -0.2), vec2(0.05, -0.45)));
      const depth = max(p.y.negate(), 0.0).toVar(), fj = float(j).toVar();
      const a = depth.mul(9.0).add(t.mul(0.12)).add(fj.mul(2.0)).toVar();
      const v = p.xz.sub(c).toVar(), ca = cos(a), sa = sin(a);
      const r = (vec2 as N)(ca.mul(v.x).sub(sa.mul(v.y)), sa.mul(v.x).add(ca.mul(v.y))).toVar();
      const q = vec3(r.x, p.y.mul(1.6).sub(t.mul(0.012)), r.y).mul(A.x).toVar();
      const wn = vnoise3(q.mul(0.9).add(fj.mul(5.0))).toVar();
      const w = q.add(vec3(wn, vnoise3(q.mul(0.9).add(11.0)), wn.oneMinus()).mul(0.55)).toVar();
      const n = vnoise3(w.mul(3.4).add(vec3(0.0, t.mul(0.05), 0.0))).mul(0.65).add(vnoise3(w.mul(8.0).add(5.0)).mul(0.35));
      const rad = length(r).sub(depth.mul(2.4).add(0.1).mul(A.z).mul(fract(fj.mul(0.37).add(0.2)).mul(0.6).add(0.7)));
      const env = smoothstep(0.15, -0.1, rad).mul(smoothstep(0.0, 0.03, depth.add(0.02)));
      dsum.addAssign(env.mul(smoothstep(0.5, 0.75, n).mul(1.4).add(0.05)));
    });
    return dsum;
  }).setLayout({ name: 'flInk', type: 'float', inputs: [V3('p'), F('t')] }) as N;

  const flLava = Fn(([x, t]: N[]) => {
    const c = cell3(vec3(x.mul(A.x), t.mul(0.01))).get('f').toVar();
    const e = c.y.sub(c.x).toVar(), crust = A.z;
    // (ropes: the plate's surface dragged into folds across its slow drift, bent by noise)
    const ang = c.z.mul(6.2832), dir = vec2(cos(ang), sin(ang));
    const rope = sin(dot(x, dir).mul(A.x).mul(14.0).add(vnoise3(vec3(x.mul(A.x).mul(2.0), c.z.mul(9.0))).mul(3.0))).mul(0.5).add(0.5);
    const open = float(1.0).sub(smoothstep(0.03, float(1.0).sub(crust).mul(0.1).add(0.09), e)).toVar();
    const h = open.oneMinus().mul(rope.mul(crust).mul(0.25).add(0.55).add(vnoise3(vec3(x.mul(A.x).mul(9.0), 1.0)).mul(0.2)));
    const glow = max(open.mul(vnoise3(vec3(x.mul(A.x).mul(3.0), t.mul(0.1))).mul(0.25).add(0.75)), float(1.0).sub(smoothstep(0.08, 0.3, e)).mul(0.3));
    return (vec2 as N)(h, glow);
  }).setLayout({ name: 'flLava', type: 'vec2', inputs: [V2('x'), F('t')] }) as N;

  return { flWaves, flCaustic, flInk, flLava };
}
