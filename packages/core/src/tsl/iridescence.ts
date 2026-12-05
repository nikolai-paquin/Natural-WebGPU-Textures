// A cosine colour wheel for thin films (oil on metal, crystal faces, fish scales), in TSL: the same function as
// IRIDESCENCE in ../glsl/iridescence.ts, checked against it by the parity harness (test/parity/organic.parity.ts).
// In a file of its own so that only the entries that use it (organic's scales) download it.
import { Fn, float, vec3, cos } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** iri(float t) → rgb, each channel a cosine a third of a turn apart. */
export const iri = Fn(([t]: N[]) => (float(0.5) as N).add((cos as N)((vec3 as N)(t).add(vec3(0.0, 0.33, 0.67)).mul(6.2831853)).mul(0.5)))
  .setLayout({ name: 'iri', type: 'vec3', inputs: [{ name: 't', type: 'float' }] }) as N;
