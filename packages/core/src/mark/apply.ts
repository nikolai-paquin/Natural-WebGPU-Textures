// A mark joined to a material that draws the shared depth layer (stone, wood, metal, ceramic, gem, timber, glass with
// relief, paper, leather, cloth, textiles): its distance field made into a texture once, and the mark's relief joined
// to the structure's through the depth layer's list of joins (tsl/mark.ts). The family's code is not touched and pays
// nothing when no mark is set: the join lives here, in the mark entry.
//
// Where it lies: on a solid, read in object space, on the face toward +z (a slab's front, a sphere's near side, the flat
// stage's plane), its middle at the object's origin; on a family reading its height in the UVs (a sheet, a cloth), in
// the UVs, its middle at the middle of the mesh's UVs (the card's face), or at a geometry's `userData.markOrigin` (the
// flat stage's tiles share one plane of UVs: the mark is in the middle of the whole cover, not of each tile), on the
// faces toward +z only (a slab's faces share their UVs: the mark is not repeated on its back and sides). Either way
// moved by the block's x and y. The studio's and the element's shapes have UVs in world units, so a mark keeps
// its proportions on them.
import * as THREE from 'three';
import { Vector4, Color } from 'three/webgpu';
import { uniform, texture, float, vec2, vec4, select } from 'three/tsl';
import { markFns, markTextures, markWeight } from '../tsl/mark';
import { joinsOf, type DepthJoin } from '../blend/join';
import { signedDistance, smoothField } from './field';
import { stitchField } from './stitch';
import { MARK_MODES, type MarkParams } from './params';
import type { Coverage } from './raster';

/** A mark's distance field on the graphics card, shared by every material it is applied to. */
export interface MarkField {
  readonly texture: THREE.DataTexture;
  /** The texture's size, and the mark's own (its ink's box), in texels. */
  readonly width: number; readonly height: number; readonly cw: number; readonly ch: number;
  /** The signed distance in texels, rows from the top, kept for a stitched outline to be traced from. */
  readonly sd: Float32Array;
  /** A stitched outline's own texture (mark/stitch.ts), made once for each stitch length and thread width. */
  stitches(length: number, width: number): THREE.DataTexture;
  dispose(): void;
}

/** The distance field of a coverage, as a half-float texture (filterable on every WebGL2 device), rows from the bottom
 * so the mark reads the right way round on a face seen from the front. */
export function markField(c: Coverage): MarkField {
  const sd = smoothField(signedDistance(c.data, c.width, c.height), c.width, c.height), data = new Uint16Array(sd.length);
  for (let y = 0; y < c.height; y++) {
    const from = (c.height - 1 - y) * c.width, to = y * c.width;
    for (let x = 0; x < c.width; x++) data[to + x] = THREE.DataUtils.toHalfFloat(sd[from + x]);
  }
  const texture = new THREE.DataTexture(data, c.width, c.height, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  // (a stitched outline's field: its distance to the nearest stitch and the position along it, rows flipped as above)
  const made = new Map<string, THREE.DataTexture>();
  const stitches = (length: number, width: number) => {
    const key = `${length.toFixed(1)}|${width.toFixed(2)}`;
    let t = made.get(key);
    if (!t) {
      const f = stitchField(sd, c.width, c.height, length, width / 2, 2 * width + 3), st = new Uint16Array(f.length);
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width * 2; x++) st[y * c.width * 2 + x] = THREE.DataUtils.toHalfFloat(f[(c.height - 1 - y) * c.width * 2 + x]);
      t = new THREE.DataTexture(st, c.width, c.height, THREE.RGFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      made.set(key, t);
    }
    return t;
  };
  return { texture, width: c.width, height: c.height, cw: c.cw, ch: c.ch, sd, stitches, dispose: () => { texture.dispose(); for (const t of made.values()) t.dispose(); } };
}

/** How deep a mark of depth 1 is, in height-space units (a specimen is about 2 across): a deep carving. */
export const MARK_DEPTH = 0.05;

// (the middle of each geometry's UVs, kept per geometry)
const middles = new WeakMap<THREE.BufferGeometry, [number, number]>();
function uvMiddle(g: THREE.BufferGeometry): [number, number] {
  const at = g.userData?.markOrigin as [number, number] | undefined;
  if (at) return at;
  let m = middles.get(g);
  if (!m) {
    const uv = g.attributes?.uv, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; uv && i < uv.count; i++) for (let k = 0; k < 2; k++) { const v = uv.getComponent(i, k); lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }
    middles.set(g, (m = uv && uv.count ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2] : [0.5, 0.5]));
  }
  return m;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

// (layers/index.ts, useLayers(): a mark joined from now on is kept out of the base's relief map's key, as it is not in
// that map; its depth, place and size are then uniform writes that draw nothing again)
let layered = false;
/** On, marks joined to node materials from now on are layers of their own (see layered above). */
export function setMarkLayers(on: boolean) { layered = on; }

/** Joins a mark to a material made by createMaterial, if it draws the depth layer (returns false and leaves it as it
 * was if not: a liquid, fur, or plain material). The field may be shared; the material does not free it. The mark's
 * functions (tsl/mark.ts) are joined to the depth layer through its list of joins (blend/join.ts): its relief beside
 * the family's in the march, the self-shadow and the marched point (not in the bake: the map is too coarse for a
 * letter's edge), more steps near its walls, its level kept out of the layer's, its cavity and edge, its exact slope
 * in the normal, and the die's look first in the wear. Placed per mesh (each mesh's UVs' middle, set by the layer's
 * prepare before each frame). Nothing here draws into a render target: the field is a texture made once on the CPU
 * (markField), and the only drawing before the frame is the layer's own bake of the family's relief. */
export function joinMark(m: THREE.Material, p: MarkParams, field: MarkField): boolean {
  const depth = m.userData?.depth as { prepare(mesh: THREE.Mesh, r?: unknown): unknown; space?: 'object' | 'uv' } | undefined;
  if (!depth) return false;
  const joins = joinsOf(m, 'mark');
  if (!joins) return false;
  const mode = MARK_MODES.indexOf(p.mode), stitch = p.mode === 'stitch', object = depth.space !== 'uv';
  // (units per texel: the ink's longer side is `size` units; the bevel is a share of its shorter side, the letters' height)
  const unit = p.size / Math.max(field.cw, field.ch), span = [field.width * unit, field.height * unit];
  const bevel = (0.004 + 0.06 * p.bevel) * Math.min(field.cw, field.ch) * unit;
  const u = {
    uMkA: uniform(new Vector4(p.x, p.y, 1 / span[0], 1 / span[1])).setName('uMkA'),
    // (z: the foil's roughness)
    uMkO: uniform(new Vector4(p.x, p.y, p.foilRoughness, 0)).setName('uMkO'),
    uMkB: uniform(new Vector4(p.depth * MARK_DEPTH, bevel, p.mode === 'foil' ? 1 : 0, unit)).setName('uMkB'),
    uMkC: uniform(new Color(stitch ? p.threadColor : p.foilColor)).setName('uMkC'),
  };
  // (made with a coordinate, so neither it nor its copies read a texture matrix: three would read it through an unnamed uniform, which the field's layout functions, kept from
  // the first shader that built them, would name as that shader did and a second shader would not declare)
  const uMkT: N = texture(field.texture as N, vec2(0.0)).setName('uMkT');
  // (a stitched outline's stitches, each `stitchLength` thread widths long, the thread as wide as the bevel)
  const uMkS: N = stitch ? texture(field.stitches((p.stitchLength * bevel) / unit, bevel / unit) as N, vec2(0.0)).setName('uMkS') : undefined;
  // (one set of functions per material: two in one shader would write each function twice)
  const f = markFns(mode, object, u, markTextures(uMkT, uMkS));
  const { uMkB } = u;
  const join: DepthJoin = {
    key: `mark${mode}${object ? 3 : 2}`,
    uniforms: { ...u, uMkT, ...(uMkS ? { uMkS } : {}) },
    // (the face's weight; beyond the mark's reach, where its height is 0 along every ray from the pixel; and the depth
    // it adds to the march's reach near it, twice its own)
    begin: (q, px, nObj) => {
      const w = markWeight(nObj).toVar();
      const s = select(w.greaterThan(0.0), f.dpMkDist(f.dpMkQ(q)), float(1e3));
      const far = select(s.greaterThan(f.dpMkBevel(px).mul(1.5).add(uMkB.x.mul(8.0)).add(px.mul(2.0))), float(1.0), float(0.0)).toVar();
      return vec4(px, w, far, float(1.0).sub(far).mul(uMkB.x).mul(2.0));
    },
    relief: (q, j, full) => (full ? (() => { const h = f.dpMarkH(q, j.x, j.y, j.z).toVar(); return vec2(h.get('r'), h.get('f')); })() : f.dpMarkB(q, j.x, j.y, j.z)),
    near: (q, j, sp) => select(j.y.greaterThan(0.0).and(f.dpMkDist(f.dpMkQ(q)).abs().lessThan(f.dpMkBevel(j.x).mul(1.5).add(sp))), float(1.6), float(1.0)),
    shade: (q, j) => {
      const h: N = f.dpMarkH(q, j.x, j.y, j.z).toVar();
      const c: N = f.dpMarkCurve(h.get('s'), j.x, j.y, h.get('t').x).toVar();
      return vec4(h.get('r'), c.x, c.y, h.get('r').negate().div(uMkB.x.max(1e-6)).clamp(0.0, 1.0));
    },
    slope: (q, j) => f.dpMarkG(q, j.x, j.y, select(j.z.greaterThan(0.5), float(1e3), f.dpMkDist(f.dpMkQ(q)))),
    look: (d, color, rough, metal) => {
      const j = d.get('j'), h: N = f.dpMarkH(d.get('p'), j.x, j.y, j.z).toVar();
      const deep = h.get('r').negate().div(uMkB.x.max(1e-6)).clamp(0.0, 1.0);
      return f.markLook(d.get('p'), d.get('px'), h.get('s'), j.y, deep, h.get('t'), d.get('rub'), color, rough, metal);
    },
    before: true,
    ...(layered ? { baked: false as const } : {}),
  };
  joins.push(join);
  // (each mesh's UVs' middle, set as it is drawn, before the layer's own prepare)
  const prepare = depth.prepare;
  depth.prepare = (mesh, r) => { const g = mesh?.geometry as THREE.BufferGeometry | undefined; if (g) { const [x, y] = uvMiddle(g); u.uMkO.value.set(x + p.x, y + p.y, p.foilRoughness, 0); } return prepare(mesh, r); };
  m.userData.mark = u;
  // (layers: the values and the field's size kept, for setMarkLayer in layers/index.ts to write the uniforms again)
  if (layered) m.userData.markLayer = { p, field };
  m.needsUpdate = true;
  return true;
}
