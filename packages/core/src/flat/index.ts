// @natural-textures/core/flat: the surface a flat stage shows (createStage's `flat` option), a material laid edge to
// edge on a plane facing the viewer, as a background. The stage keeps the scale fixed and tells the cover how much to
// cover whenever the container changes size; a bigger box shows more of the surface, never a stretched one.
//
// The plane is made of square tiles, TILE units a side, on a fixed grid about the origin: as many as cover the view,
// each made when first needed and kept (with its baked relief), so a box resized back and forth reuses them. Tiles,
// not one plane, because the depth layer bakes the relief into a map over each mesh's box, of capped size (a 3D map
// 128 texels along its longest side, a 2D one 2048; depth/node-layer.ts): one plane as wide as a hero banner would get
// its parallax and self-shadow from a map four or five times coarser than a slab's, where a tile of 2 units gets
// about what a slab gets. The tiles share one object space and one UV space (u = x, v = y, in units, as on every
// shape), in which the structure's height and colour are evaluated, so the surface runs on across them and nothing
// repeats. Each tile also carries four vertices that no triangle uses, MARGIN beyond its corners: the bake measures
// its box from the vertices, so the map reaches past the tile's edge and the parallax march near an edge reads the
// relief that is there rather than the map's clamped rim (which would draw a seam).
// Each tile has a material of its own, made by the function the cover is given: the depth layer keeps a mesh's map
// in its material's uniforms, set as each mesh is drawn, and three.js sends a material's uniforms again only when
// another material was drawn in between, so tiles sharing one material would all read the first tile's map. The
// programs are shared (same shader, same cache key); only the uniforms are per tile. Registers nothing.
import * as THREE from 'three';

/** A tile's side, in units of the surface. */
export const TILE = 2;
const MARGIN = 0.2;

/** A flat stage's surface: put `object` on the stage with setSpecimen. It owns the materials it makes. */
export interface Cover {
  readonly object: THREE.Group;
  /** Lays another material on every tile (one made by `make` for each), disposing the ones it had. */
  setMaterial(make: () => THREE.Material): void;
  dispose(): void;
}

/** One tile, its lower left corner at (x, y): a quad facing +z with UVs equal to its position and tangents along u. */
export function tileGeometry(x: number, y: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), a = -MARGIN, b = TILE + MARGIN;
  const corners = [[0, 0], [TILE, 0], [TILE, TILE], [0, TILE], [a, a], [b, a], [b, b], [a, b]].map(([u, v]) => [x + u, y + v]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([u, v]) => [u, v, 0]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(corners.flatMap(() => [0, 0, 1]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flat(), 2));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(corners.flatMap(() => [1, 0, 0, 1]), 4));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  // (a mark in the UVs is centred on the whole cover, not on each tile: core/mark; and anything a family measures
  // from a mesh's UV range, as scales do for a snake's belly, is given one range for every tile, so it runs on
  // across the joins)
  g.userData.markOrigin = [0, 0];
  g.userData.vRange = [0, TILE];
  return g;
}

/** The cells (lower left corners) a view of half width hw and half height hh about the origin needs. */
export function cellsFor(hw: number, hh: number): [number, number][] {
  const out: [number, number][] = [];
  for (let j = Math.floor(-hh / TILE); j * TILE < hh; j++) for (let i = Math.floor(-hw / TILE); i * TILE < hw; i++) out.push([i * TILE, j * TILE]);
  return out;
}

/** A cover for a flat stage, each tile wearing a material made by `make` (as `() => createMaterial(preset)`). */
export function createCover(make: () => THREE.Material): Cover {
  const object = new THREE.Group(), tiles = new Map<string, THREE.Mesh>();
  const free = (t: THREE.Mesh) => (t.material as THREE.Material).dispose();
  object.userData.cover = (hw: number, hh: number) => {
    // (only the tiles in view are children, so the stage prepares and draws no others)
    object.clear();
    for (const [x, y] of cellsFor(hw, hh)) {
      const key = `${x},${y}`;
      let t = tiles.get(key);
      if (!t) tiles.set(key, (t = new THREE.Mesh(tileGeometry(x, y), make())));
      object.add(t);
    }
  };
  return {
    object,
    setMaterial(next) { make = next; for (const t of tiles.values()) { free(t); t.material = make(); } },
    dispose() { object.clear(); for (const t of tiles.values()) { free(t); t.geometry.dispose(); } tiles.clear(); },
  };
}
