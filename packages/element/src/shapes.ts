// The three plain shapes the element can show. UVs are in world units, as in the studio, so a weave's threads per unit
// keep their size; tangents run along u for highlights that follow the threads.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Shape } from './attrs';

function scaleUv(g: THREE.BufferGeometry, su: number, sv: number) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

function withTangents(g: THREE.BufferGeometry) {
  if (!g.index) return g;
  g.computeTangents();
  const t = g.attributes.tangent, n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < t.count; i++) {
    a.fromBufferAttribute(t, i);
    if (Number.isFinite(a.x + a.y + a.z) && a.lengthSq() > 1e-8) continue;
    b.fromBufferAttribute(n, i);
    a.set(1, 0, 0).addScaledVector(b, -b.x);
    if (a.lengthSq() < 1e-6) a.set(0, 0, 1).addScaledVector(b, -b.z);
    a.normalize();
    t.setXYZW(i, a.x, a.y, a.z, 1);
  }
  return g;
}

export function shapeGeometry(shape: Shape): THREE.BufferGeometry {
  return withTangents(
    shape === 'sphere' ? scaleUv(new THREE.SphereGeometry(1, 96, 72), 6, 3)
    : shape === 'slab' ? scaleUv(new RoundedBoxGeometry(1.5, 1.9, 0.34, 6, 0.05), 1.5, 1.9)
    : scaleUv(new THREE.TorusKnotGeometry(0.62, 0.24, 220, 36), 12, 1.5));
}
