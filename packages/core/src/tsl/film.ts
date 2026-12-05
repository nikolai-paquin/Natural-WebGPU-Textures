// Thin-film interference in TSL: FILM in ../glsl/film.ts, line for line (test/parity/lucent.parity.ts checks it), shared
// by everything that colours by it: a gem's nacre and pearl, a dichroic coat and a soap bubble on glass (lucent/node.ts),
// an oil slick on water. Light reflected from the top and the bottom of a film of optical thickness n d differs in
// phase by 2 pi (2 n d cos(theta_t)) / lambda, and the two add or cancel by that phase (Born & Wolf, "Principles of
// Optics", ch. 7, the Airy sum's first two terms). Sampled at three wavelengths, 630, 532 and 465 nm. Each user scales
// the result its own way: squared for a stack of layers (narrower, more saturated peaks), times the interfaces' own
// reflectance for a single film.
// Written for this project from the source cited; no third-party shader code.
import { Fn, vec3, sqrt, cos } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** filmPhase(nd, cosi, n2) → vec3: 0.5 - 0.5 cos(phase) at 630, 532 and 465 nm; nd the optical thickness in nm, cosi
 * the cosine of incidence, n2 the film's index squared (for the refracted angle's cosine). 0 where the reflections
 * cancel, 1 where they add. */
export const filmPhase = Fn(([nd, cosi, n2]: N[]) => {
  const ct = sqrt(cosi.mul(cosi).oneMinus().div(n2).oneMinus());
  return vec3(0.5).sub(cos(nd.mul(12.566).mul(ct).div(vec3(630.0, 532.0, 465.0))).mul(0.5));
}).setLayout({ name: 'filmPhase', type: 'vec3', inputs: [{ name: 'nd', type: 'float' }, { name: 'cosi', type: 'float' }, { name: 'n2', type: 'float' }] }) as N;
