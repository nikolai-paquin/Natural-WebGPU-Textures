// A mesh's mean spacing between vertices, shared by the V1 and V2 depth layers (layer.ts, node-layer.ts).
import { Vector3, type BufferGeometry } from 'three/webgpu';

// (a mesh's mean spacing between vertices, in its own units: from its area and its triangle count, each triangle
// about half a square of side s. Kept per geometry)
const spacings = new WeakMap<BufferGeometry, number>();
export function meshSpacing(g: BufferGeometry): number {
  let s = spacings.get(g);
  if (s !== undefined) return s;
  const p = g.attributes.position, idx = g.index, tris = (idx ? idx.count : p?.count ?? 0) / 3;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let area = 0;
  for (let i = 0; i < tris; i++) {
    const [i0, i1, i2] = idx ? [idx.getX(i * 3), idx.getX(i * 3 + 1), idx.getX(i * 3 + 2)] : [i * 3, i * 3 + 1, i * 3 + 2];
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  s = tris ? Math.sqrt((2 * area) / tris) : 1;
  spacings.set(g, s);
  return s;
}

