// A cloth you can take hold of: a curtain hung from its gathered top edge (drape.ts on the Verlet solver),
// as a mesh whose points, normals and tangents follow the simulation. Pressed, it is held at the nearest point and
// that point follows the pointer across the camera's view, its neighbours drawn along less the further they are;
// let go, it swings back. A light breeze stirs it when nothing else does, never under reduced motion.
//
// Cost: 40 × 48 points and about 11,000 lengths, held 10 times a step at 120 steps a second (at most 4 steps a
// frame): about 220,000 small length fixes a frame at 60 fps, around a millisecond of script. Normals and tangents
// come from the grid's neighbours (no computeTangents). The mesh drawn is finer than the grid simulated (3 × 3
// squares to each, 118 × 141 points, about 16,600), its points laid on a smooth curve through the simulated ones
// (Catmull-Rom, rows then columns), so folds are round and the shader's creases can move its points (depth/node-layer.ts
// displaces a mesh this dense): some 400,000 multiply-adds a frame for the curves and the normals. Self-collision (collide.ts),
// once a step after the lengths: 1,920 points hashed and about 30 distance tests each, some 60,000 a step, a
// quarter of the lengths' work again; left out on the low tier (selfCollision: false). Nothing extra per pixel: the mesh is
// shaded by whatever material it is given, and it adds no render pass.
import * as THREE from 'three';
import { gatheredCloth } from './drape';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { SelfCollision } from './collide';

export interface ClothOptions {
  /** Points across and down (default 40 × 48). */
  cols?: number;
  rows?: number;
  /** Size of the flat cloth in units; the UVs are in the same units, so a weave's threads per unit keep their size. */
  width?: number;
  height?: number;
  /** Share of its width the top edge is gathered to (default 0.6), and how many folds that makes (default 6). */
  gather?: number;
  folds?: number;
  /** Steps (of 1/120 s, no breeze) run at once, so the cloth starts hanging rather than falling. Same count, same cloth. */
  settle?: number;
  /** Keeps the cloth from passing through itself (default true): folds stack instead of crossing. */
  selfCollision?: boolean;
  /** How far apart two layers are held (default the grid's spacing across, so a point cannot slip between four others), and the floor's height (default just under the hem). */
  thickness?: number;
  floor?: number;
  /** Resistance to folding, as clothGrid's bend (default 0.15): low hangs in soft, liquid folds, high in stiff, broad ones. */
  bend?: number;
  /** Squares drawn along each side of a simulated one (default 3): the drawn mesh's fineness. */
  detail?: number;
}

export interface Cloth {
  readonly geometry: THREE.BufferGeometry;
  /** Moves the cloth on by dt seconds (spent in fixed steps of 1/120 s). */
  step(dt: number): void;
  /** Takes hold of the cloth where a world-space ray meets `object` (the mesh showing it). False when the ray misses. */
  grab(ray: THREE.Ray, object: THREE.Object3D): boolean;
  /** Moves the held point to where the ray crosses the camera-facing plane it was taken in. */
  drag(ray: THREE.Ray): void;
  release(): void;
  dispose(): void;
}

const H = 1 / 120, ITERATIONS = 10, DRAG = 0.9, GRAVITY: [number, number, number] = [0, -9.8, 0];

/** The drape's options for a cloth preset's `sag` (0 stiff to 1 liquid; default 0.5, the drape as it was). */
export function drapeOf(sag = 0.5): Pick<ClothOptions, 'bend' | 'folds'> {
  return { bend: 0.15 * 4 ** (1 - 2 * sag), folds: Math.round(5 + 2 * sag) };
}

// A Catmull-Rom curve through a, b, c, d at t between b and c (the curve passes through every point it is given).
const catmull = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

export function createCloth({ cols = 40, rows = 48, width = 2.3, height = 2.1, gather = 0.6, folds = 6, settle = 480, selfCollision = true, thickness = width / (cols - 1), floor = -height - 0.02, bend = 0.15, detail = 3 }: ClothOptions = {}): Cloth {
  const v = gatheredCloth(cols, rows, width, height, { gather, folds, bend });
  const n = cols * rows, pos = v.pos;
  // (once a step, after the lengths are held: the last word is the layers', so a fold never ends a step crossed)
  const touch = selfCollision ? new SelfCollision(n, cols, thickness, { friction: 0.4, floor }) : null;
  // (settled with heavy air, so it comes to rest in the steps given)
  for (let i = 0; i < settle; i++) { v.step(H, { gravity: GRAVITY, drag: 6, iterations: ITERATIONS }); touch?.apply(pos, v.prev, v.weight); }

  // The drawn mesh: C × R points, d to each simulated square along each side.
  const d = Math.max(1, Math.floor(detail)), C = (cols - 1) * d + 1, R = (rows - 1) * d + 1, N = C * R;
  const geometry = new THREE.BufferGeometry();
  const drawn = new Float32Array(N * 3), normal = new Float32Array(N * 3), tangent = new Float32Array(N * 4), uv = new Float32Array(N * 2);
  // (rows of the simulated grid with their points curved across: rows × C points, filled first)
  const across = new Float32Array(rows * C * 3);
  // (u: distance across from the left edge; v: distance up from the hem, as on the still drape)
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const i = r * C + c;
    uv[i * 2] = (c / (C - 1)) * width; uv[i * 2 + 1] = (1 - r / (R - 1)) * height;
  }
  const index: number[] = [];
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    const a = r * C + c, b = a + C;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const posAttr = new THREE.BufferAttribute(drawn, 3).setUsage(THREE.DynamicDrawUsage);
  const nAttr = new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage);
  const tAttr = new THREE.BufferAttribute(tangent, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('normal', nAttr);
  geometry.setAttribute('tangent', tAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  // (its cut edges, for the fray: the sides and the hem; the top is gathered on the rod)
  geometry.userData.clothEdges = [1, 1, 1, 0];

  // The drawn points on curves through the simulated ones, then normals and tangents from the drawn grid: the
  // tangent runs along u (across, to the next point in the row), the other way runs up the cloth; the normal is
  // their cross product, and the tangent is made square to it.
  const curve = (src: Float32Array, n: number, stride: number, base: number, out: Float32Array, outBase: number, outStride: number) => {
    for (let k = 0; k < (n - 1) * d + 1; k++) {
      const j = Math.min(Math.floor(k / d), n - 2), t = k / d - j;
      const a = base + Math.max(j - 1, 0) * stride, b = base + j * stride, c = base + (j + 1) * stride, e = base + Math.min(j + 2, n - 1) * stride;
      for (let x = 0; x < 3; x++) out[outBase + k * outStride + x] = catmull(src[a + x], src[b + x], src[c + x], src[e + x], t);
    }
  };
  const frame = () => {
    for (let r = 0; r < rows; r++) curve(pos, cols, 3, r * cols * 3, across, r * C * 3, 3);
    for (let c = 0; c < C; c++) curve(across, rows, C * 3, c * 3, drawn, c * 3, C * 3);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const i = r * C + c;
      const l = (r * C + Math.max(0, c - 1)) * 3, rt = (r * C + Math.min(C - 1, c + 1)) * 3;
      const up = (Math.max(0, r - 1) * C + c) * 3, dn = (Math.min(R - 1, r + 1) * C + c) * 3;
      const ux = drawn[rt] - drawn[l], uy = drawn[rt + 1] - drawn[l + 1], uz = drawn[rt + 2] - drawn[l + 2];
      const vx = drawn[up] - drawn[dn], vy = drawn[up + 1] - drawn[dn + 1], vz = drawn[up + 2] - drawn[dn + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const dd = ux * nx + uy * ny + uz * nz;
      let tx = ux - nx * dd, ty = uy - ny * dd, tz = uz - nz * dd;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      normal[i * 3] = nx; normal[i * 3 + 1] = ny; normal[i * 3 + 2] = nz;
      tangent[i * 4] = tx; tangent[i * 4 + 1] = ty; tangent[i * 4 + 2] = tz; tangent[i * 4 + 3] = 1;
    }
    posAttr.needsUpdate = nAttr.needsUpdate = tAttr.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  };
  frame();

  // What is held: one point pinned to the pointer, and those near it pulled after it, less the further they are.
  const RADIUS = 0.35; // (units of the flat cloth)
  let held: { i: number; f: number; x: number; y: number; z: number }[] = [];
  let core = -1;
  const delta = new THREE.Vector3(), start = new THREE.Vector3(), plane = new THREE.Plane(), hit = new THREE.Vector3();
  const toLocal = new THREE.Matrix4(), caster = new THREE.Raycaster();
  let target: THREE.Object3D | null = null;
  const clock = new FixedStep(H, 4);
  let time = 0, since = 0, stale = false;

  const one = (h: number) => {
    time += h;
    // (the breeze: a slow push in and out that moves across the cloth, so each fold sways a little on its own)
    if (!motionOff() && core < 0) {
      const h2 = h * h, gust = 0.35 + 0.25 * Math.sin(time * 0.37);
      for (let i = 0; i < n; i++) {
        if (!v.weight[i]) continue;
        const x = pos[i * 3], y = pos[i * 3 + 1];
        pos[i * 3 + 2] += gust * Math.sin(time * 1.3 + x * 2.2 + y * 0.9) * h2;
        pos[i * 3] += 0.3 * gust * Math.sin(time * 0.9 + y * 1.7) * h2;
      }
    }
    if (core >= 0) {
      for (const p of held) {
        const j = p.i * 3, tx = p.x + delta.x * p.f, ty = p.y + delta.y * p.f, tz = p.z + delta.z * p.f;
        if (p.i === core) { v.prev[j] = pos[j]; v.prev[j + 1] = pos[j + 1]; v.prev[j + 2] = pos[j + 2]; pos[j] = tx; pos[j + 1] = ty; pos[j + 2] = tz; continue; }
        const k = 0.35 * p.f;
        pos[j] += (tx - pos[j]) * k; pos[j + 1] += (ty - pos[j + 1]) * k; pos[j + 2] += (tz - pos[j + 2]) * k;
      }
    }
    v.step(h, { gravity: GRAVITY, drag: DRAG, iterations: ITERATIONS });
    touch?.apply(pos, v.prev, v.weight);
  };

  return {
    geometry,
    // (the drawn mesh is made again and sent to the graphics card at most 60 times a second, however fast the frames
    // come: sending its 670 KB was the largest cost of a frame on a fast card, and a breeze moves the cloth too slowly
    // for more updates to show; while it is held, every step)
    step(dt) { if (clock.advance(dt, one) > 0) stale = true; since += dt; if (stale && (since >= 1 / 60 || core >= 0)) { frame(); stale = false; since = 0; } },
    grab(ray, object) {
      target = object;
      object.updateWorldMatrix(true, false);
      caster.ray.copy(ray);
      const found = caster.intersectObject(object, false)[0];
      if (!found?.face) return false;
      toLocal.copy(object.matrixWorld).invert();
      start.copy(found.point).applyMatrix4(toLocal);
      // (the simulated point nearest each corner of the drawn triangle hit; of those the nearest, unless it is on
      // the rod: then the nearest free one)
      let best = -1, bestD = Infinity;
      for (const k of [found.face.a, found.face.b, found.face.c]) {
        const i = Math.round(Math.floor(k / C) / d) * cols + Math.round((k % C) / d);
        const dist = start.distanceToSquared(hit.fromArray(pos, i * 3));
        if (v.weight[i] && dist < bestD) { best = i; bestD = dist; }
      }
      if (best < 0) return false;
      core = best;
      held = [];
      const cr = Math.floor(core / cols), cc = core % cols, reach = Math.ceil((RADIUS / width) * (cols - 1)) + 1;
      for (let r = Math.max(1, cr - reach); r <= Math.min(rows - 1, cr + reach); r++) for (let c = Math.max(0, cc - reach); c <= Math.min(cols - 1, cc + reach); c++) {
        // (falloff by distance in the cloth, not in space, so a fold lying across another is not picked up with it)
        const dist = Math.hypot(((c - cc) / (cols - 1)) * width, ((r - cr) / (rows - 1)) * height) / RADIUS;
        if (dist >= 1) continue;
        const i = r * cols + c;
        held.push({ i, f: (1 - dist * dist) ** 2, x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2] });
      }
      v.pin(core);
      start.fromArray(pos, core * 3);
      delta.set(0, 0, 0);
      // (the plane the point moves in faces the viewer, through the point taken, in world space)
      plane.setFromNormalAndCoplanarPoint(hit.copy(ray.direction).negate(), found.point);
      return true;
    },
    drag(ray) {
      if (core < 0 || !target || !ray.intersectPlane(plane, hit)) return;
      target.updateWorldMatrix(true, false);
      toLocal.copy(target.matrixWorld).invert();
      delta.copy(hit.applyMatrix4(toLocal)).sub(start);
    },
    release() {
      if (core >= 0) v.release(core);
      core = -1; held = []; target = null;
    },
    dispose() { geometry.dispose(); },
  };
}
