// A relief panel as real geometry: the field's grid (field.ts) as the front face, each point raised by its height, so
// the levels stand out, hide one another and cast true shadows; then the slab it was carved from: an outline a little
// irregular, as a cast or a hand-cut slab is, its front arris rounded off, sides, and a flat back. Normals come from
// the height field (central differences); UVs run in panel units (one UV unit is one unit of the panel); and each
// vertex carries `relief` = (level 0..1, cavity 0..1, 1, tool marks 0..1), which the material's depth and wear layer
// reads (tsl/depth.ts): hollows darker and dustier, high points rubbed, tool marks on the ground or on the forms.
import * as THREE from 'three';
import { noise } from './canvas';
import { reliefField, pictureField, type ReliefField, type HeightImage } from './field';
import type { ReliefBlock } from './params';

/** The panel's height in scene units (the studio's other shapes are about 2 across). */
export const PANEL_HEIGHT = 1.9;
/** How far the highest form stands out at a depth (0..1), in scene units, for a panel PANEL_HEIGHT high. */
export const reliefDepth = (depth: number) => PANEL_HEIGHT * (0.012 + 0.07 * depth);

export interface ReliefOptions {
  /** Grid points along the panel's taller side: 384 by default, about 192 on a low quality tier. */
  resolution?: number;
  /** The slab's thickness behind the ground, in scene units. Default 0.16. */
  thickness?: number;
  /** A picture's height (0..1, light high, rows from the top) to carve instead of the block's motif. */
  picture?: HeightImage;
}

/** The relief block made into a panel. Builds the height field and then the geometry. */
export function createRelief(block?: ReliefBlock, opts: ReliefOptions = {}): THREE.BufferGeometry {
  const res = opts.resolution ?? 384;
  return reliefGeometry(opts.picture ? pictureField(opts.picture, block, res) : reliefField(block, res), opts.thickness);
}

/** The geometry of a height field (see the comment at the top). */
export function reliefGeometry(f: ReliefField, thickness = 0.16): THREE.BufferGeometry {
  const { nx, ny, aspect, height, level, cavity, form, params } = f;
  const H = PANEL_HEIGHT, W = H * aspect, amp = reliefDepth(params.depth), seed = params.seed;
  const front = nx * ny, loop = 2 * (nx - 1) + 2 * (ny - 1);
  const count = front + loop * 3 + loop + 1;
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), uv = new Float32Array(count * 2), rel = new Float32Array(count * 4);
  const tool = params.tools;
  // (the outline: each edge pushed in or out by a slow wander and a little roughness, the push fading inward, so the
  // slab is not a perfect rectangle; e is the distance in from the edge in scene units)
  const wander = (t: number, s: number) => 0.012 * (noise(t * 4, s, seed) - 0.5) * 2 + 0.0025 * (noise(t * 19, s, seed + 1) - 0.5) * 2;
  const R = 0.024; // (the arris's radius)
  const z = new Float32Array(front);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, u = i / (nx - 1), v = j / (ny - 1);
    let x = (u - 0.5) * W, y = (v - 0.5) * H;
    const ex = Math.min(u, 1 - u) * W, ey = Math.min(v, 1 - v) * H, fx = Math.max(0, 1 - ex / 0.05), fy = Math.max(0, 1 - ey / 0.05);
    x += (u < 0.5 ? -1 : 1) * wander(v * H, u < 0.5 ? 1 : 2) * fx;
    y += (v < 0.5 ? -1 : 1) * wander(u * W, v < 0.5 ? 3 : 4) * fy;
    const e = Math.min(ex, ey), drop = e < R ? R - Math.sqrt(R * R - (R - e) * (R - e)) : 0;
    z[k] = height[k] * amp - drop;
    pos[k * 3] = x; pos[k * 3 + 1] = y;
    uv[k * 2] = u * W; uv[k * 2 + 1] = v * H;
    rel[k * 4] = level[k]; rel[k * 4 + 1] = cavity[k]; rel[k * 4 + 2] = 1;
    rel[k * 4 + 3] = tool === 'all' ? 1 : tool === 'forms' ? form[k] : 1 - form[k];
  }
  const dx = W / (nx - 1), dy = H / (ny - 1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(ny - 1, j + 1);
    const gx = (z[j * nx + i1] - z[j * nx + i0]) / ((i1 - i0) * dx), gy = (z[j1 * nx + i] - z[j0 * nx + i]) / ((j1 - j0) * dy);
    const l = 1 / Math.hypot(gx, gy, 1);
    pos[k * 3 + 2] = z[k];
    nrm[k * 3] = -gx * l; nrm[k * 3 + 1] = -gy * l; nrm[k * 3 + 2] = l;
  }
  // The rim: the front's boundary once round, anticlockwise seen from the front (bottom, right side, top, left side).
  const rim: number[] = [];
  for (let i = 0; i < nx - 1; i++) rim.push(i);
  for (let j = 0; j < ny - 1; j++) rim.push(j * nx + nx - 1);
  for (let i = nx - 1; i > 0; i--) rim.push((ny - 1) * nx + i);
  for (let j = ny - 1; j > 0; j--) rim.push(j * nx);
  const index = new Uint32Array((nx - 1) * (ny - 1) * 6 + loop * 15);
  let ix = 0;
  const tri = (a: number, b: number, c: number) => { index[ix++] = a; index[ix++] = b; index[ix++] = c; };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    tri(a, b, d); tri(a, d, c);
  }
  // (sides: three rows round the rim, the front edge, a slight bulge a third of the way back, and the back edge,
  // each facing out along the rim's own outward direction)
  const T = thickness, rows = [front, front + loop, front + 2 * loop], back = front + 3 * loop, centre = back + loop;
  let run = 0;
  for (let m = 0; m < loop; m++) {
    const k = rim[m], kp = rim[(m + loop - 1) % loop], kn = rim[(m + 1) % loop];
    const tx = pos[kn * 3] - pos[kp * 3], ty = pos[kn * 3 + 1] - pos[kp * 3 + 1], tl = Math.hypot(tx, ty) || 1, ox = ty / tl, oy = -tx / tl;
    const x = pos[k * 3], y = pos[k * 3 + 1], zf = pos[k * 3 + 2];
    if (m) run += Math.hypot(x - pos[kp * 3], y - pos[kp * 3 + 1]);
    const at = [[x, y, zf], [x + ox * 0.004, y + oy * 0.004, zf - (zf + T) * 0.35], [x, y, -T]];
    for (let r = 0; r < 3; r++) {
      const q = rows[r] + m;
      pos.set(at[r], q * 3); nrm.set([ox, oy, 0], q * 3); uv.set([run, at[r][2]], q * 2); rel.set([0, 0.15 * (1 - r), 1, 1], q * 4);
    }
    const q = back + m;
    pos.set([x, y, -T], q * 3); nrm.set([0, 0, -1], q * 3); uv.set([x + W / 2, y + H / 2], q * 2); rel.set([0, 0, 1, 1], q * 4);
    const n = (m + 1) % loop;
    for (let r = 0; r < 2; r++) {
      const a = rows[r] + m, b = rows[r] + n, c = rows[r + 1] + m, d = rows[r + 1] + n;
      tri(a, c, d); tri(a, d, b);
    }
    tri(centre, back + n, back + m);
  }
  pos.set([0, 0, -T], centre * 3); nrm.set([0, 0, -1], centre * 3); uv.set([W / 2, H / 2], centre * 2); rel.set([0, 0, 1, 1], centre * 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('relief', new THREE.BufferAttribute(rel, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
