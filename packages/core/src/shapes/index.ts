// @natural-textures/core/shapes: the specimens a material is shown on beyond the plain sphere, slab and knot, shared by
// the studio and the <natural-texture> element so both draw one shape the same way: the hanging drape (still; the
// cloth simulation replaces it where a cloth hangs), a swatch of cloth on a board, a crystal cluster, a leaf, a flower,
// a fruit (and a strawberry, a crowned pomegranate), a fish, a card, a snail's shell, a cut stone (brilliant and step
// cut), a rough stone, a coiled shell, a mushroom (seen from above and from below), a pine cone, a long insect wing and
// a broad one, and the studio's sphere, mason's slab and knot. Their UVs are in world units (one UV unit is
// about one unit of the shape before the stage scales it), so a woven material's threadsPerUnit means the same on each,
// and each carries tangents along u for highlights that run with the threads. Also what the stage needs to know of
// them (which are thin sheets, which face the visitor, the swatch's tilt) and the raking key a relief panel is lit
// with (the panel itself is built by `@natural-textures/core/relief`). Registers nothing; the element imports it only
// for a shape that needs it, so a page showing a sphere does not download the fish.
import * as THREE from 'three';
import type { Stage, Lighting } from '../stage';

/** The shapes specimenGeometry makes. (`relief`, the carved panel, is made by `@natural-textures/core/relief`.) */
export const SPECIMEN_SHAPES = ['sphere', 'slab', 'knot', 'drape', 'swatch', 'crystal', 'leaf', 'flower', 'fruit', 'fish', 'card', 'berry', 'crowned', 'shell',
  'gem', 'gem-step', 'rough', 'coil', 'mushroom', 'mushroom-under', 'cone', 'wing', 'wing-broad'] as const;
export type SpecimenShape = (typeof SPECIMEN_SHAPES)[number];
/** Shapes made of thin sheets, seen from both sides (drawn double-sided). */
export const THIN: readonly string[] = ['drape', 'swatch', 'leaf', 'flower', 'wing', 'wing-broad'];
/** Shapes shown facing the visitor, not turning: a relief panel, and a swatch of cloth lying on its board. */
export const FACING: readonly string[] = ['relief', 'swatch'];
/** How far the camera looks down on a swatch (radians), as cloth is photographed lying on a board. */
export const SWATCH_TILT = 0.5;
/** How far the camera looks down on each shape that is not seen level (radians): the swatch, and the cut stones, so
 * their tables are seen as a jeweller photographs them. */
export const TILT: Readonly<Record<string, number>> = { swatch: SWATCH_TILT, gem: 0.45, 'gem-step': 0.45 };

// Joins shapes that carry the same attributes into one, as three's mergeGeometries does (attributes end to end,
// indices offset), without its options. Done here rather than importing BufferGeometryUtils: the element's standalone
// build shares that module with three's GLTFLoader, which would then load its merge with every page, shapes or not.
export function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(parts[0].attributes)) {
    const first = parts[0].attributes[name] as THREE.BufferAttribute, all = parts.map((p) => (p.attributes[name] as THREE.BufferAttribute).array);
    const out = new (first.array.constructor as Float32ArrayConstructor)(all.reduce((n, a) => n + a.length, 0));
    all.reduce((at, a) => { out.set(a, at); return at + a.length; }, 0);
    g.setAttribute(name, new THREE.BufferAttribute(out, first.itemSize, first.normalized));
  }
  if (parts[0].index) {
    const index: number[] = [];
    let offset = 0;
    for (const p of parts) { for (let i = 0; i < p.index!.count; i++) index.push(p.index!.getX(i) + offset); offset += p.attributes.position.count; }
    g.setIndex(index);
  }
  return g;
}

// A cloth hung from a rod along its top edge, still for now (the cloth simulation replaces it in M1). Each row is laid
// out by its heading angle along the cloth, so a row's length in the cloth is its length in space: u is true distance
// across, the threads keep their spacing over the folds, and nothing stretches. Near the rod the cloth is gathered in
// regular pleats; lower down they open out into fewer, broader folds that wander, so the hem flares.
function drape() {
  const W = 2.3, H = 2.1, nx = 180, ny = 150;
  const g = new THREE.PlaneGeometry(W, H, nx, ny), p = g.attributes.position, uv = g.attributes.uv;
  const ds = W / nx, row = new Float32Array((nx + 1) * 2);
  for (let iy = 0; iy <= ny; iy++) {
    const down = iy / ny, y = H / 2 - down * H;
    let x = 0, z = 0, mx = 0, mz = 0;
    for (let ix = 0; ix <= nx; ix++) {
      const s = ix * ds;
      row[ix * 2] = x; row[ix * 2 + 1] = z; mx += x; mz += z;
      // (pleats from the rod, a hand apart, give way down the cloth to fewer, broader folds that wander)
      const heading =
        1.1 * (1 - down) * Math.sin(s * 9 + 0.4 + Math.sin(s * 1.3) * 0.5) +
        (0.45 + 0.75 * down) * Math.sin(s * 4.4 + 1.2 + down * 0.8 + Math.sin(s * 1.9 + down * 2.0) * 0.7);
      x += Math.cos(heading) * ds; z += Math.sin(heading) * ds;
    }
    mx /= nx + 1; mz /= nx + 1;
    for (let ix = 0; ix <= nx; ix++) {
      const i = iy * (nx + 1) + ix;
      // (the lower part hangs a little toward the viewer and to one side, the hem lifts and dips with the folds, the
      // panel curves gently back at its sides, and along the rod the edge sags a little between the rings)
      const across = (ix / nx) * 2 - 1, ring = Math.abs(Math.sin(ix * ds * Math.PI / 0.46));
      const zz = row[ix * 2 + 1] - mz + 0.12 * down * down - 0.1 * across * across;
      p.setXYZ(i, row[ix * 2] - mx + 0.06 * down * down, y - 0.05 * ring * (1 - down) ** 6 + 0.025 * down ** 4 * Math.sin(ix * ds * 7.2 + 1.0), zz);
    }
  }
  // v: true distance up each column, from the hem.
  for (let ix = 0; ix <= nx; ix++) {
    let v = 0;
    for (let iy = ny; iy >= 0; iy--) {
      const i = iy * (nx + 1) + ix;
      if (iy < ny) { const j = i + nx + 1; v += Math.hypot(p.getX(i) - p.getX(j), p.getY(i) - p.getY(j), p.getZ(i) - p.getZ(j)); }
      uv.setXY(i, ix * ds, v);
    }
  }
  g.computeVertexNormals();
  return g;
}

// A swatch of cloth seen close, as cloth is photographed: a piece 2.1 by 1.6 units lying on a board tilted up
// toward the camera (the stage looks down on it a little, SWATCH_TILT), not quite flat (a long soft ripple across it, a lower one corner to corner, one corner lifting a
// little), dense enough (280 by 214 squares) for a cloth's creases to move its points. u and v run across and up it
// in true distance; all four edges are cut, for a preset that frays.
function swatch() {
  const W = 2.1, H = 1.6, g = new THREE.PlaneGeometry(W, H, 280, 214), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), cx = x / W + 0.5, cy = y / H + 0.5;
    const z = 0.05 * Math.sin(1.7 * x + 0.6) * Math.cos(1.5 * y - 0.4) + 0.025 * Math.sin(3.3 * x - 2.6 * y + 1.0)
      + 0.5 * Math.max(0, cx + cy - 1.5) ** 2 - 0.03 * Math.cos(Math.PI * cx) ** 8;
    p.setZ(i, z);
    uv.setXY(i, cx * W, cy * H);
  }
  g.rotateX(-1.0);
  g.computeVertexNormals();
  g.userData.clothEdges = [1, 1, 1, 1];
  return g;
}

// Scales a shape's 0..1 UVs to its size in world units.
function scaleUv(g: THREE.BufferGeometry, su: number, sv: number) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

// The knot's length along its tube (from the middles of its rings), rounded to a multiple of 3 so a weave whose
// threads per unit is a multiple of 20 closes up where the tube's UVs meet.
function knot(f = 1) {
  const tubular = Math.round(220 * f), radial = Math.round(36 * f), g = new THREE.TorusKnotGeometry(0.62, 0.24, tubular, radial), p = g.attributes.position;
  const mid = (i: number) => {
    const c = new THREE.Vector3();
    for (let j = 0; j <= radial; j++) c.add(new THREE.Vector3().fromBufferAttribute(p, i * (radial + 1) + j));
    return c.divideScalar(radial + 1);
  };
  let length = 0, last = mid(0);
  for (let i = 1; i <= tubular; i++) { const m = mid(i); length += m.distanceTo(last); last = m; }
  return scaleUv(g, Math.max(3, Math.round(length / 3) * 3), 1.5);
}

// A cluster of crystals growing from one point (the origin, so a shader can darken them towards their tips by distance
// from it): six-sided prisms with six-sided points at both ends, the larger upright, the smaller leaning out round
// it. Flat-shaded, so each face is one plane, as on quartz.
function crystal() {
  const parts: THREE.BufferGeometry[] = [];
  // (radius, length, lean from upright, turn about the upright, both in radians)
  for (const [r, len, lean, turn] of [[0.3, 1.7, 0.04, 0], [0.22, 1.25, 0.42, 0.3], [0.2, 1.05, 0.5, 2.4], [0.17, 0.9, 0.62, 4.1], [0.13, 0.7, 0.8, 5.3]]) {
    const prism = new THREE.CylinderGeometry(r, r, len, 6, 1, true).translate(0, len / 2, 0);
    const point = new THREE.ConeGeometry(r, r * 1.7, 6, 1, true).translate(0, len + r * 0.85, 0);
    const foot = new THREE.ConeGeometry(r, r * 0.8, 6, 1, true).rotateX(Math.PI).translate(0, -r * 0.4, 0);
    for (const g of [prism, point, foot]) parts.push(g.toNonIndexed().rotateY(turn * 0.37).rotateZ(lean).rotateY(turn));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

// A sheet of nu by nv quads over s in -1..1 (across) and t in 0..1 (along), placed by at(s, t); UVs (s/2 + 1/2, t),
// as the organic shader reads them (tsl/organic.ts).
function sheet(nu: number, nv: number, at: (s: number, t: number) => [number, number, number]) {
  const g = new THREE.PlaneGeometry(1, 1, nu, nv), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), t = uv.getY(i);
    p.setXYZ(i, ...at(u * 2 - 1, t));
  }
  g.computeVertexNormals();
  return g;
}
// The attached part (a stalk, a flower's middle): v set below zero, so the shader colours it apart.
function attached(g: THREE.BufferGeometry) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, -0.5);
  return g;
}

// One leaf blade, 2 long, standing up and leaning a little: rounded at the base, pointed at the tip (its half-width
// is the shader's ogLeafW), cupped across, its tip bending back, with a short stalk. u runs across, v base to tip.
function leaf() {
  const half = (t: number) => 0.55 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8);
  const blade = sheet(40, 96, (s, t) => {
    const x = s * half(t), y = t * 2;
    return [x + 0.06 * Math.sin(t * 3), y - 1, 0.32 * x * x - 0.28 * t * t + 0.05 * x * t];
  });
  const stalk = attached(new THREE.CylinderGeometry(0.018, 0.026, 0.4, 8, 1).rotateX(-0.12).translate(0, -1.18, -0.01));
  return mergeGeometries([blade, stalk])!.rotateZ(-0.3);
}

// An open bloom: five broad outer petals cupped up and out, five smaller inner ones between them standing more
// upright, round a small domed middle; tilted towards the viewer. Each petal's u runs across it, v from base to edge.
function flower() {
  const parts: THREE.BufferGeometry[] = [];
  const petal = (len: number, w: number, lift: number, turn: number, y0: number) =>
    sheet(24, 32, (s, t) => {
      const z = s * w * Math.sqrt(Math.max(t * (1 - t ** 4), 0)), r = 0.12 + t * len;
      return [r, y0 + lift * len * t * t + 0.9 * z * z - 0.08 * Math.sin(t * Math.PI) * len, z];
    }).rotateY(turn);
  for (let i = 0; i < 5; i++) parts.push(petal(1.0, 0.62, 0.32, (i * 2 * Math.PI) / 5, 0));
  for (let i = 0; i < 5; i++) parts.push(petal(0.72, 0.5, 0.95, ((i + 0.5) * 2 * Math.PI) / 5 + 0.1, 0.03));
  parts.push(attached(new THREE.SphereGeometry(0.2, 24, 12).scale(1, 0.55, 1).translate(0, 0.06, 0)));
  return mergeGeometries(parts)!.rotateX(0.85);
}

// A fruit: a ball a little flattened, dimpled where the stalk grows and, less, at the other end; a short stalk.
function fruit() {
  const g = new THREE.SphereGeometry(1, 128, 96), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), rho2 = x * x + z * z;
    const dent = y > 0 ? 0.2 * Math.exp(-rho2 / 0.06) : -0.08 * Math.exp(-rho2 / 0.04);
    p.setXYZ(i, x * (1 + 0.04 * y), y * 0.88 - dent, z * (1 + 0.04 * y));
  }
  g.computeVertexNormals();
  const stalk = attached(new THREE.CylinderGeometry(0.025, 0.035, 0.4, 8, 1).rotateZ(0.18).translate(-0.03, 0.82, 0));
  return mergeGeometries([g, stalk])!;
}

// The same sheet turned the other way (each triangle's winding reversed, its normals flipped), nudged a little along
// them: joined to the first it makes a thin leaf seen from both sides without drawing the whole specimen two-sided.
function flipped(g: THREE.BufferGeometry, by = 0.004) {
  const f = g.clone(), p = f.attributes.position, n = f.attributes.normal, ix = f.index!;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) - by * n.getX(i), p.getY(i) - by * n.getY(i), p.getZ(i) - by * n.getZ(i));
    n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); }
  return f;
}
// A strawberry: a cone with rounded shoulders, widest a third of the way down from its top and drawn to a blunt point
// below (the swollen receptacle, Hancock 1999), flattened a little where the calyx sits, lumpy; and the calyx: ten
// narrow pointed sepals lying out from the top over the shoulders, curling up a little at their tips, each a thin
// leaf seen from both sides, with a short stalk. Its top is at y 0.75, where the orchard shader greens the calyx.
function berry() {
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, y = -1.15 + 1.9 * t;
    // (radius along the height: a cone rounding into the shoulder, closing at the top round the calyx's dimple)
    const r = 0.78 * Math.pow(t, 0.62) * Math.sqrt(Math.max(0, 1 - Math.pow(t, 5))) + (t > 0.98 ? 0 : 0.0);
    prof.push(new THREE.Vector2(Math.max(r, 1e-3), y - 0.06 * Math.pow(t, 8)));
  }
  const g = new THREE.LatheGeometry(prof, 128), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    // (lumpy below; the top under the calyx kept true to the profile, which the orchard shader reads to tell the
    // sepals from the fruit)
    const lump = 1 + (0.035 * Math.sin(3 * a + 1.3 * y) + 0.025 * Math.sin(5 * a - 2.1 * y + 1.0)) * (1 - Math.min(1, Math.max(0, (y + 0.1) / 0.4)));
    p.setXYZ(i, x * lump, y, z * lump);
  }
  g.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [g];
  // (the height of the body's top at a distance from the axis, from the profile, for laying the sepals on it)
  const topAt = (rho: number) => {
    for (let i = prof.length - 1; i > 0; i--) if (prof[i].x >= rho) return prof[i].y;
    return prof[0].y;
  };
  for (let k = 0; k < 10; k++) {
    const a0 = (k / 10) * 2 * Math.PI + 0.25 * Math.sin(k * 2.3), len = 0.62 + 0.12 * Math.sin(k * 1.7);
    const leaf = sheet(4, 16, (s, t) => {
      const rho = 0.06 + len * t, w = 0.085 * Math.sin(Math.PI * Math.pow(t, 0.6)) * (1 - 0.3 * t);
      const a = a0 + (s * w) / Math.max(rho, 0.08);
      const y = (rho < 0.54 ? topAt(rho) : topAt(0.54) - (rho - 0.54) * 0.9) + 0.04 + 0.1 * t * t * t + 0.012 * (1 - s * s);
      return [rho * Math.cos(a), y, rho * Math.sin(a)];
    });
    parts.push(leaf, flipped(leaf));
  }
  parts.push(attached(new THREE.CylinderGeometry(0.028, 0.04, 0.2, 8, 1).rotateZ(0.15).translate(-0.015, 0.8, 0)));
  return mergeGeometries(parts);
}
// A pomegranate: a ball a little flattened and faintly six-sided, the rind drawn up at the top into the calyx's
// tube, which flares into a crown of six thick pointed sepals round a hollow (Holland, Hatib & Bar-Ya'akov 2009).
// The crown's teeth point along the angles the orchard shader puts its sepals at (0, 60, 120 degrees ... round y).
function crowned() {
  const g = new THREE.SphereGeometry(1, 128, 96), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), rho2 = x * x + z * z;
    const hex = 1 + 0.03 * Math.cos(6 * a + 0.4 * y) * (1 - y * y);
    const dent = y < 0 ? -0.06 * Math.exp(-rho2 / 0.04) : 0;
    // (the top drawn up into the calyx tube's foot)
    const neck = y > 0 ? 0.12 * Math.exp(-rho2 / 0.05) : 0;
    p.setXYZ(i, x * hex, y * 0.9 - dent + neck, z * hex);
  }
  g.computeVertexNormals();
  // (the tube and its crown: a lathed wall, open at the top, flaring; then six teeth on its rim, each a thick
  // triangle bent outward)
  const wall: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; wall.push(new THREE.Vector2(0.19 - 0.04 * Math.sin(Math.PI * t) + 0.03 * t * t, 0.9 + 0.22 * t)); }
  const tube = new THREE.LatheGeometry(wall, 48);
  const inner = flipped(tube, 0.025);
  const parts: THREE.BufferGeometry[] = [g, tube, inner];
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * 2 * Math.PI;
    const tooth = sheet(6, 10, (s, t) => {
      const rr = 0.215 + 0.13 * t * t, w = 0.17 * (1 - t) * (1 - 0.15 * t);
      const a = a0 + (s * w) / rr;
      return [rr * Math.cos(a), 1.11 + 0.16 * t - 0.05 * t * t * t, rr * Math.sin(a)];
    });
    parts.push(tooth, flipped(tooth, 0.02));
  }
  return mergeGeometries(parts);
}
// A snail's shell (as Cepaea or Helix): a tube swept along a logarithmic helicospiral, Raup's model of coiling
// ("Geometric analysis of shell coiling: general problems", J. Paleontology 1966): about y, the tube's centre at
// radius R(T) = 0.6 e^(bT) at angle T, sinking c R(T) below the apex at (0, 0.62, 0), its own radius k R(T), so each
// whorl is a copy of the one before it scaled by W = e^(2 pi b) = 2.1 and the next laps over it in a spiral suture.
// The shell has a thickness: an inner wall turned the other way and a lip joining the two at the aperture, so the
// mouth shows the inside, not a hole. tsl/shell.ts's spiral reads the same constants (apex, b) to lay its bands along
// the coil; a whorl's suture lies where log(d) / (2 pi b) - T / (2 pi) + 0.688 is whole, d the distance to the apex.
function shell() {
  const b = Math.log(2.1) / (2 * Math.PI), c = 1.25, k = 0.68, h0 = 0.62, T0 = -4.3 * 2 * Math.PI;
  // (the last tenth of a turn flares a little into the lip, as the snail thickened it when it stopped growing)
  const at = (T: number, ph: number, kk: number): [number, number, number] => {
    const R = 0.6 * Math.exp(b * T), r = kk * R * (1 + 0.14 * Math.max(0, 1 + T / 0.6) ** 2), er = Math.cos(ph) * r;
    return [(R + er) * Math.cos(T), h0 - c * R + r * Math.sin(ph), (R + er) * Math.sin(T)];
  };
  const T = (t: number) => T0 * (1 - t);
  const outer = sheet(64, 520, (s, t) => at(T(t), Math.PI * s, k));
  const inner = sheet(64, 520, (s, t) => at(T(t), -Math.PI * s, k * 0.9));
  const lip = sheet(64, 2, (s, t) => at(0, Math.PI * s, k * (1 - 0.1 * t)));
  return mergeGeometries([outer, inner, lip]);
}
// A slab of stone or wood as a mason leaves it: a box 1.5 by 1.9 by 0.34 whose edges are rounded off unevenly (a
// chamfer worn soft, wider in some places than others), its faces not quite flat, and dense enough everywhere (a
// vertex about every 0.012) for the depth layer to displace its relief, so a rough face has a rough outline.
// Each point of a finely divided box is pulled to an inner box shrunk by the edge radius and pushed back out by that
// radius along the way it came: on a face this changes nothing, along an edge or a corner it rounds it. The radius
// and the faces wander with a smooth noise. UVs stay per face, in world units.
function slab(f = 1) {
  const W = 1.5, H = 1.9;
  return scaleUv(roundedBox(W, H, 0.34, [125 * f, 158 * f, 28 * f].map(Math.round), [0.045, 0.025, 0.004]), W, H);
}
// (the box with its edges rounded off by a radius r0 wandering by r1, its faces bowing by `bow`: see slab())
function roundedBox(W: number, H: number, D: number, [sx, sy, sz]: number[], [r0, r1, bow0]: number[]) {
  const g = new THREE.BoxGeometry(W, H, D, sx, sy, sz), p = g.attributes.position, n = g.attributes.normal;
  // (a smooth noise: a few sines, enough for a soft wander along an edge)
  const wave = (x: number, y: number, z: number) => Math.sin(x * 5.1 + y * 1.7) * 0.5 + Math.sin(y * 4.3 - z * 7.0 + 1.3) * 0.3 + Math.sin(z * 9.0 + x * 3.1 + 2.1) * 0.2;
  const half = new THREE.Vector3(W / 2, H / 2, D / 2), v = new THREE.Vector3(), c = new THREE.Vector3(), out = new THREE.Vector3();
  const place = (x: number, y: number, z: number, into: THREE.Vector3) => {
    const r = r0 + r1 * wave(x * 1.3, y * 1.1, z * 2.0);
    c.set(x, y, z).clamp(out.copy(half).multiplyScalar(-1).addScalar(r), v.copy(half).subScalar(r));
    into.set(x, y, z).sub(c);
    const len = into.length();
    if (len > 1e-9) into.multiplyScalar(r / len);
    // (the faces bow and wander by a millimetre or two, along the way out)
    const bow = (bow0 * wave(y * 2.0 + 3.0, z * 3.0, x * 2.0 + 1.0)) / r;
    return into.multiplyScalar(1 + bow).add(c);
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3(), e = 0.002;
  const out3 = new Float32Array(p.count * 3), nrm = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), fn = new THREE.Vector3().fromBufferAttribute(n, i);
    place(x, y, z, q);
    // (the normal from two small steps across the box face, carried through the same mapping)
    const t1 = Math.abs(fn.x) > 0.5 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), t2 = new THREE.Vector3().crossVectors(fn, t1);
    place(x + t1.x * e, y + t1.y * e, z + t1.z * e, a).sub(q);
    place(x + t2.x * e, y + t2.y * e, z + t2.z * e, b).sub(q);
    const nn = new THREE.Vector3().crossVectors(a, b).normalize();
    if (nn.dot(fn) < 0) nn.negate();
    out3.set([q.x, q.y, q.z], i * 3); nrm.set([nn.x, nn.y, nn.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(out3, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

// A card: a sheet of paper or leather with some body, 1.45 by 1.9 by 0.045, its edges rounded soft (as a thick card's
// or a leather panel's are, burnished), built as the slab is but coarse (a vertex about every 0.06): a sheet's relief
// is shallow, so the depth layer marches it rather than moving the mesh (displacing the dense card cost two thirds of
// the frame rate in uv-space materials, for an outline no one sees). Its UVs are the sheet's plane, x and y in world units from its corner, on both faces and round the rim
// alike, so a pattern runs on over the edge without a seam and the UVs' box is the sheet (sheetEdges: the paper's
// deckle runs round it, the foil is stamped in its middle).
function card() {
  const W = 1.45, H = 1.9, g = roundedBox(W, H, 0.045, [24, 32, 4], [0.018, 0.003, 0.001]), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + W / 2, p.getY(i) + H / 2);
  g.userData.sheetEdges = true;
  // (turned a little from the visitor and leaning back, so the key light rakes across the face and the relief shows)
  g.rotateY(-0.5).rotateX(-0.22);
  return g;
}

// A fish's body seen side-on, for scales: streamlined, deepest a third of the way back, tapering to a point at the
// snout and at the tail (no fins: they carry no scales), flattened side to side, bent gently as if swimming, the head to the left.
// u runs head to tail in true distance along the body; v runs round it from the belly over the back and down the
// far side, in units of the body's girth at its deepest, so the rows of scales run head to tail, about sixteen
// scales from back to belly on the near flank at scale 1.6, smaller toward the tail as on a real fish. Dense enough
// (a vertex about every 0.012) for the depth layer to displace the scales, so the outline is stepped.
function fish() {
  const L = 2.8, nu = 260, nv = 220;
  // (half the body's depth at t along it: a rounded snout, deepest about a third back, narrowing to the tail's root)
  const depth = (t: number) => 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.65)), 0.72);
  const g = new THREE.PlaneGeometry(1, 1, nu, nv), p = g.attributes.position, uv = g.attributes.uv;
  const girth = Math.PI * (0.6 + 0.6 * 0.42) * 1.05;
  for (let i = 0; i < p.count; i++) {
    const t = uv.getX(i), a = uv.getY(i) * Math.PI * 2;
    const h = depth(t), w = h * 0.42 * (1 - 0.25 * t);
    const x = (t - 0.5) * L, bend = 0.22 * (t - 0.45) ** 2;
    // (a little fuller below than above: the belly)
    const y = -h * Math.cos(a) * (Math.cos(a) > 0 ? 1.05 : 0.92) + 0.06 * Math.sin(Math.PI * t);
    p.setXYZ(i, x, y, -w * Math.sin(a) - bend);
    uv.setXY(i, t * L, uv.getY(i) * girth);
  }
  g.computeVertexNormals();
  return g;
}

// A flat-shaded solid from its faces, each a convex planar polygon in either winding: each is turned to face away
// from c, a point inside. A facet's UVs are its own plane in world units (u level along it, v up it), so a pattern
// keeps its size on every facet and the facets' edges are the seams, as they are on a cut stone.
function faceted(faces: THREE.Vector3[][], c: THREE.Vector3) {
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let f of faces) {
    n.crossVectors(a.subVectors(f[1], f[0]), b.subVectors(f[2], f[0])).normalize();
    const mid = f.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(f.length);
    if (n.dot(mid.sub(c)) < 0) { f = [...f].reverse(); n.negate(); }
    e1.set(-n.z, 0, n.x);
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0);
    e2.crossVectors(n, e1.normalize());
    for (let i = 1; i + 1 < f.length; i++) for (const p of [f[0], f[i], f[i + 1]]) { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(p.dot(e1), p.dot(e2)); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
const ring8 = (r: number, a: number, y: number) => new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a));
// A round brilliant, 2 across the girdle, in the proportions Tolkowsky worked out for the most light returned with
// fire ("Diamond Design", 1919): crown angle 34.5 degrees, pavilion angle 40.75, a table 53% of the width (here
// across its corners), so the crown stands 16.2% of the width and the pavilion 43.1%; a thin girdle. Its 57 facets:
// the table, 8 stars and 8 kite-shaped bezels round it, 16 upper girdle facets; below, 8 pavilion mains and 16 lower
// girdle facets running three quarters of the way to the culet. Each bezel's plane is fixed by the crown angle
// through its girdle point; the star tips are where neighbouring bezels meet half way up the crown, the lower girdle
// facets' points where neighbouring mains meet; every facet is flat. It lies on its pavilion, resting on the culet
// and the girdle, tipped toward the visitor by the pavilion angle, so the table and crown face the light.
function gem() {
  const tc = Math.tan((34.5 * Math.PI) / 180), dp = Math.tan((40.75 * Math.PI) / 180), gd = 0.03, rT = 0.53, hc = (1 - rT) * tc;
  const c8 = Math.cos(Math.PI / 8), A = (k: number) => (k * Math.PI) / 4, M = (k: number) => A(k) + Math.PI / 8;
  const T: THREE.Vector3[] = [], S: THREE.Vector3[] = [], G: THREE.Vector3[] = [], H: THREE.Vector3[] = [], G2: THREE.Vector3[] = [], H2: THREE.Vector3[] = [], P: THREE.Vector3[] = [];
  for (let k = 0; k < 8; k++) {
    T.push(ring8(rT, A(k), hc));
    S.push(ring8((1 - hc / 2 / tc) / c8, M(k), hc / 2));
    G.push(ring8(1, A(k), 0)); H.push(ring8(1, M(k), 0));
    G2.push(ring8(1, A(k), -gd)); H2.push(ring8(1, M(k), -gd));
    P.push(ring8(0.25 / c8, M(k), -gd - 0.75 * dp));
  }
  const C = new THREE.Vector3(0, -gd - dp, 0), faces = [T];
  for (let k = 0; k < 8; k++) {
    const n = (k + 1) % 8, p = (k + 7) % 8;
    faces.push([T[k], T[n], S[k]], [T[k], S[k], G[k], S[p]], [S[k], G[k], H[k]], [S[k], H[k], G[n]],
      [G[k], H[k], H2[k], G2[k]], [H[k], G[n], G2[n], H2[k]], [P[k], G2[k], H2[k]], [P[k], H2[k], G2[n]], [C, P[k], G2[k], P[p]]);
  }
  return faceted(faces, new THREE.Vector3(0, -0.3, 0)).rotateX(Math.atan(dp));
}
// A step cut (an emerald cut): an octagon 2 by 1.4 with its corners cut, the crown three steps up to a broad table,
// the pavilion three steps down to a small flat; each ring of facets the girdle's octagon scaled about the middle, so
// every facet is a flat trapezium. Lying on its pavilion as the brilliant does, tipped across its width.
function gemStep() {
  const oct = (s: number, y: number) => {
    // (the corners of the octagon whose sides lie at 1 and 0.7 from the middle, its cut corners at 1.08)
    const h = [1, 1.08, 0.7, 1.08, 1, 1.08, 0.7, 1.08], out: THREE.Vector3[] = [];
    for (let j = 0; j < 8; j++) {
      const a0 = (j * Math.PI) / 4, a1 = a0 + Math.PI / 4, h0 = h[j] * s, h1 = h[(j + 1) % 8] * s, det = Math.sin(a1 - a0);
      out.push(new THREE.Vector3((h0 * Math.sin(a1) - h1 * Math.sin(a0)) / det, y, (h1 * Math.cos(a0) - h0 * Math.cos(a1)) / det));
    }
    return out;
  };
  const rings = [[0.6, 0.21], [0.75, 0.15], [0.88, 0.08], [1, 0], [1, -0.03], [0.7, -0.27], [0.42, -0.5], [0.12, -0.7]].map(([s, y]) => oct(s, y));
  const faces = [rings[0], rings[rings.length - 1]];
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < 8; j++) faces.push([rings[i][j], rings[i][(j + 1) % 8], rings[i + 1][(j + 1) % 8], rings[i + 1][j]]);
  return faceted(faces, new THREE.Vector3(0, -0.25, 0)).rotateX(Math.atan((0.7 - 0.03) / (0.7 - 0.084)));
}

// Smooth normals that ignore UV seams: the faces round each point summed (area-weighted) over every vertex at that
// place, so a shape built from pieces whose edges meet (a box's faces, a lathe's first and last columns) has no crease.
function weldNormals(g: THREE.BufferGeometry) {
  const p = g.attributes.position, ix = g.index!, at = new Map<string, number>(), of = new Int32Array(p.count), acc: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
    let j = at.get(k);
    if (j === undefined) { j = at.size; at.set(k, j); acc.push(0, 0, 0); }
    of[i] = j;
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < ix.count; t += 3) {
    const i = ix.getX(t), j = ix.getX(t + 1), k = ix.getX(t + 2);
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j).sub(a); c.fromBufferAttribute(p, k).sub(a);
    b.cross(c);
    for (const v of [i, j, k]) { acc[of[v] * 3] += b.x; acc[of[v] * 3 + 1] += b.y; acc[of[v] * 3 + 2] += b.z; }
  }
  const n = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    a.set(acc[of[i] * 3], acc[of[i] * 3 + 1], acc[of[i] * 3 + 2]).normalize();
    n.set([a.x, a.y, a.z], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}
// A rough stone as it comes from the ground, not cut or tumbled: a lump a little longer than it is wide, rounded in
// some places (a few broad swellings) and broken flat in others, where it parted along cleavage planes; it lies on
// one of them. Seeded in code, so it is the same stone every time. A ball of a finely divided box, so its UVs are
// the box's six faces in world units (no poles), the seams along the box's edges.
function rough(f = 1) {
  const g = new THREE.BoxGeometry(2, 2, 2, Math.round(40 * f), Math.round(40 * f), Math.round(40 * f)), p = g.attributes.position, v = new THREE.Vector3();
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dir = () => new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
  const lumps = Array.from({ length: 7 }, () => [dir(), 0.06 + 0.12 * rnd()] as const);
  const cuts: [THREE.Vector3, number][] = [[new THREE.Vector3(0.1, -1, 0.05).normalize(), 0.6]];
  for (let i = 0; i < 5; i++) cuts.push([dir(), 0.72 + 0.12 * rnd()]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 0.92 + 0.03 * Math.sin(v.x * 7.1 + v.y * 3.3) * Math.sin(v.z * 5.3 - v.y * 2.1);
    for (const [d, a] of lumps) r += a * Math.max(0, v.dot(d)) ** 3;
    v.multiplyScalar(r).multiply(new THREE.Vector3(1.18, 0.82, 0.96));
    for (const [n, d] of cuts) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o); }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return scaleUv(weldNormals(g), 1.7, 1.7);
}

// A coiled shell, planispiral as a nautilus's or an ammonite's, from Raup's model of coiling ("Geometric analysis of
// shell coiling: general problems", J. Paleontology 40, 1966): the generating curve (the whorl's section, an oval S as
// wide across the coil as it is deep) swept round the axis with its centre at R = R1 e^(b T) and its size in
// proportion, so each whorl is the one before scaled by W = e^(2 pi b) per turn; D, the share of the axis-to-outer-edge
// distance left open inside, sets how far the whorls overlap; T = 0, no translation along the axis. W 3, D 0.05 and
// S 0.72 are about Nautilus pompilius's (Raup's figures), so each whorl hides the one before (involute). The aperture
// is open, and the shell has a wall: an inner surface turned the other way and a lip, as on the snail shell. Coiled
// about z, facing the visitor, standing on its outer edge. u runs along the coil, true distance along the whorl's
// centre from the aperture inward; v round the whorl, true distance round the section from the outer edge (the
// venter), the seam at the inner edge hidden in the coil; the inside wall's v is moved on by 8, so a shader can tell it.
function coil() {
  const W = 3, D = 0.05, S = 0.72, b = Math.log(W) / (2 * Math.PI), R1 = 0.6, k = (1 - D) / (1 + D), turns = 2.1, nph = 48;
  // (the distance round the oval from the venter, for the angle round it: the same for every section, by its size)
  const round = new Float32Array(nph + 1);
  for (let i = 1; i <= nph; i++) { const f = Math.PI * ((i - 0.5) / nph); round[i] = round[i - 1] + (Math.PI / nph) * Math.hypot(Math.sin(f), S * Math.cos(f)); }
  const along = (R1 * Math.sqrt(1 + b * b)) / b;
  const make = (kk: number, sign: number, nv: number, place: (t: number) => number, dv: number) => {
    const g = sheet(nph * 2, nv, (s, t) => {
      const T = place(t), R = R1 * Math.exp(b * T), a = kk * R, ph = sign * Math.PI * s, rr = R + a * Math.cos(ph);
      return [rr * Math.cos(T), rr * Math.sin(T), a * S * Math.sin(ph)];
    });
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const s = uv.getX(i) * 2 - 1, T = place(uv.getY(i)), a = kk * R1 * Math.exp(b * T), j = Math.round(Math.abs(s) * nph);
      uv.setXY(i, along * (1 - Math.exp(b * T)), Math.sign(s) * a * round[j] + dv);
    }
    return g;
  };
  // (the inside wall only as far in as can be seen through the aperture)
  const outer = make(k, -1, 270, (t) => -turns * 2 * Math.PI * (1 - t), 0), inner = make(k * 0.93, 1, 90, (t) => -1.6 * Math.PI * (1 - t), 8);
  // (the lip: the band at the aperture from the outer wall's rim in to the inner's)
  const lip = sheet(nph * 2, 2, (s, t) => {
    const a = R1 * k * (1 - 0.07 * t), ph = Math.PI * s, rr = R1 + a * Math.cos(ph);
    return [rr, 0, a * S * Math.sin(ph)];
  }), lu = lip.attributes.uv;
  for (let i = 0; i < lu.count; i++) { const s = lu.getX(i) * 2 - 1; lu.setXY(i, -0.03 * lu.getY(i), Math.sign(s) * R1 * k * round[Math.round(Math.abs(s) * nph)]); }
  return mergeGeometries([outer, inner, lip]).rotateZ(-2.2);
}

// A lathe round y from a profile (points from the bottom up), with its own UVs set by uvAt(radius, height along,
// angle round, index along) afterward.
function lathe(prof: THREE.Vector2[], segs: number, uvAt: (r: number, j: number, phi: number) => [number, number]) {
  const g = new THREE.LatheGeometry(prof, segs), uv = g.attributes.uv, n = prof.length;
  for (let i = 0; i < uv.count; i++) {
    const j = i % n, phi = (Math.floor(i / n) / segs) * 2 * Math.PI;
    uv.setXY(i, ...uvAt(prof[j].x, j, phi));
  }
  return weldNormals(g);
}
// A mushroom: a domed cap a little flattened on top, its margin rolled under, the gills' surface beneath it rising
// to the stem; a stem a little thicker at its foot and gently bent. Made upright; `mushroom` stands on its foot leaning
// toward the visitor, so the cap's top and the stem are seen; `mushroom-under` lies on the cap's rim and the stem's foot
// turned away, so the gills face the visitor (and either shows the other side as it turns). UVs in world units: the cap's top is a polar chart, x and z by the distance over the cap from its middle,
// so radial fibres run out from the middle with no seam; the underside is a second polar chart, by the distance from
// the stem, moved along u by 5 (a shader drawing gills tells the two apart by u above 3); the stem is unrolled from
// u 8 on.
function mushroom() {
  const top: THREE.Vector2[] = [], under: THREE.Vector2[] = [], stem: THREE.Vector2[] = [], rs = 0.17, Rm = 0.95;
  for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + (i / 10) * (Math.PI / 2); top.push(new THREE.Vector2(Rm + 0.05 * Math.cos(a), 0.02 + 0.05 * Math.sin(a))); }
  for (let i = 1; i <= 48; i++) { const f = (i / 48) * (Math.PI / 2); top.push(new THREE.Vector2(Math.max(Math.cos(f), 1e-4), 0.02 + 0.6 * Math.sin(f) ** 1.3)); }
  // (the distance over the cap from its middle, for each point of the profile)
  const over = new Float32Array(top.length);
  for (let j = top.length - 2; j >= 0; j--) over[j] = over[j + 1] + top[j].distanceTo(top[j + 1]);
  // (the underside from the stem out to the rolled margin, so it faces down)
  for (let i = 40; i >= 0; i--) { const t = i / 40, r = Rm - (Rm - rs) * t; under.push(new THREE.Vector2(r, -0.03 + 0.19 * t ** 1.4)); }
  for (let i = 0; i <= 40; i++) { const t = i / 40; stem.push(new THREE.Vector2(i ? 0.17 + 0.07 * (1 - t) ** 3 + 0.01 * Math.sin(t * 9) : 1e-4, -1.25 + 1.42 * t)); }
  stem.splice(1, 0, new THREE.Vector2(0.2, -1.25));
  const cap = lathe(top, 128, (_r, j, phi) => [over[j] * Math.sin(phi), over[j] * Math.cos(phi)]);
  const gills = lathe(under, 128, (r, _j, phi) => [5 + r * Math.sin(phi), r * Math.cos(phi)]);
  const foot = lathe(stem, 48, (_r, j, phi) => [8 + phi * 0.19, stem[j].y + 1.25]);
  // (the stem bent a little, its foot out to one side)
  const fp = foot.attributes.position;
  for (let i = 0; i < fp.count; i++) fp.setX(i, fp.getX(i) + 0.16 * ((0.17 - fp.getY(i)) / 1.42) ** 2);
  return mergeGeometries([cap, gills, foot]);
}

// A pine cone, closed enough to keep its outline: an ovoid widest a little below its middle, blunt at its foot and
// drawn to a rounded tip, its surface the exposed ends of its scales, which stand in two families of spirals, 8 one
// way and 13 the other (consecutive Fibonacci numbers, as on nearly every cone: Jean, "Phyllotaxis: A Systemic Study
// in Plant Morphogenesis", Cambridge 1994). Each scale is a real bump in the mesh, a rhomb thickened toward its outer,
// lower edge, with deep gaps between. The lattice is the one tsl/grove.ts's cone draws at its scale 4.5 (a scale per
// cell of (8 a / 2 pi + 4.5 y, 13 a / 2 pi - 7.2 y), a the angle round y), so the shader's scales lie on these bumps.
// UVs: u round it (4 to a turn, about its girth), v true distance up it; the poles are at its foot and tip.
function cone() {
  const K = 4.5, nu = 240, nv = 180, y0 = -1.05, y1 = 1.1;
  const g = new THREE.PlaneGeometry(1, 1, nu, nv), p = g.attributes.position, uv = g.attributes.uv;
  const rad = (t: number) => 0.62 * Math.sin(Math.PI * Math.min(1, t ** 0.85)) ** 0.62;
  for (let i = 0; i < p.count; i++) {
    const a = uv.getX(i) * 2 * Math.PI, t = 1 - uv.getY(i), y = y0 + (y1 - y0) * t;
    const fx = ((((a / (2 * Math.PI)) * 8 + y * K) % 1) + 1) % 1 - 0.5, fy = ((((a / (2 * Math.PI)) * 13 - 1.6 * y * K) % 1) + 1) % 1 - 0.5;
    const hx = Math.max(Math.abs(fx), Math.abs(fy)) * 0.8 + 0.2 * (Math.abs(fx) + Math.abs(fy));
    const m = 1 - THREE.MathUtils.smoothstep(hx, 0.36, 0.47), down = -(fx + fy);
    const r = rad(t) * (1 + 0.13 * m * (0.55 + 0.45 * down) * Math.sin(Math.PI * t) ** 0.4);
    p.setXYZ(i, r * Math.cos(a), y, r * Math.sin(a));
    uv.setXY(i, uv.getX(i) * 4, 0);
  }
  // (v: true distance up each column)
  for (let ix = 0; ix <= nu; ix++) {
    let v = 0;
    for (let iy = nv; iy >= 0; iy--) {
      const i = iy * (nu + 1) + ix;
      if (iy < nv) { const j = i + nu + 1; v += Math.hypot(p.getX(i) - p.getX(j), p.getY(i) - p.getY(j), p.getZ(i) - p.getZ(j)); }
      uv.setY(i, v);
    }
  }
  return weldNormals(g);
}

// An insect's wing, a thin membrane seen from both sides with no stalk: `wing` a dragonfly's forewing, long and
// narrow (2.4 by 0.44), the leading edge nearly straight; `wing-broad` a moth's forewing, 2 long, a narrow base
// fanning to a broad outer margin that runs back from a pointed apex. Each is laid out along x from the base, the
// leading edge on top; it curves a little across (a camber) and stands leaning back. UVs are its own plane in world
// units (u along it from the base, v across), from which tsl/insect.ts finds its place across and along the outline
// with the same width functions (ikWd, ikLead there).
const WINGS = {
  wing: { L: 2.4, lead: (t: number) => 0.02 * Math.sin(Math.PI * t), wd: (t: number) => 0.44 * Math.sin(Math.PI * Math.min(1, t ** 0.55)) ** 0.75 + 0.05 * (1 - t) },
  'wing-broad': { L: 2, lead: (t: number) => 0.05 * Math.sin(Math.PI * t), wd: (t: number) => 1.1 * Math.sin((Math.PI / 2) * Math.min(1, t / 0.74)) ** 0.8 * Math.cos((Math.PI / 2) * Math.max(0, (t - 0.74) / 0.26)) ** 0.55 + 0.06 * (1 - t) },
};
function wing(kind: keyof typeof WINGS) {
  const { L, lead, wd } = WINGS[kind];
  const g = sheet(48, 160, (s, t) => {
    const y = lead(t) - (wd(t) / 2) * (1 + s);
    return [t * L - L / 2, y + wd(0.5) * 0.3, 0.05 * L * (1 - s * s) * Math.sin(Math.PI * t) * (wd(t) / 0.5)];
  });
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const s = uv.getX(i) * 2 - 1, t = uv.getY(i); uv.setXY(i, t * L, lead(t) - (wd(t) / 2) * (1 + s)); }
  return g.rotateX(-0.35).rotateZ(0.32);
}

// Tangents along u for the anisotropic highlights. Where a tangent cannot be found (a sphere's poles), any direction
// in the surface will do.
function withTangents(g: THREE.BufferGeometry) {
  if (!g.index) return g; // (a shape without an index: three finds its tangents from the UVs per pixel instead)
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

// Dense specimens (W4-03, off by default). The depth layer moves a mesh's points by the baked relief only where the
// mesh is fine enough to carry it (depth/node-layer.ts, meshSpacing against DENSE), and the relief it moves them by is
// read from the map filtered to the mesh's spacing; everything finer is parallax, which leaves the outline smooth.
// So on the high tier a page may ask for the shapes that show rough solids made finer: each made with `f` times the
// divisions along each of its two directions (f squared times the triangles), from the same function, so the shape,
// its UVs and its normals are the same surface sampled more finely. Not the thin sheets (cloth, leaf, wing: their
// relief is shading), not the cut stones and crystals (flat polished facets whose points are not shared between
// facets, so moving them would open the edges), not the cloth, fur, pool or pour (their own meshes).
//
// How fine: what a dense specimen costs is its points, drawn twice a frame (the picture and the shadow map): the
// depth layer's work per pixel is the same or less (dense/index.ts). Read on the M4 Max, 2026-12-01, 1440 by 900 at
// 2x, frames per second, the usual mesh and then the dense one with the dense extra on, by the factor along each
// direction (the GPU and the machine were shared with other work: readings, the steadiest of three or four):
//   slab (56 600 points)            granite 368: 318 at 4/3 (100 100 points), 219 at 2 (223 900)
//   relief panel (123 400 points)   carved-limestone 258: 257 at 1, 199 at 4/3, 163 at 1.5, 110 at 2
//   sphere (28 000 points)          coral 331: 212 at 2 (111 300)
// So a thousand more points cost 10 to 20 microseconds a frame, and a material that draws in 2 to 3 ms can take some
// 30 000 more before it falls under 85% of its usual rate (the line a dense specimen is held to, with the library's
// 240 frames a second). The factors below add about that many and no more: the slab 31 500 (it was made twice as
// fine each way, 167 000 more), the sphere 21 600 (twice, 83 000), the knot 24 000 and the rough stone 29 000 (three
// times, 64 000 and 78 000), the relief panel none (twice, 359 000). Not read again on a quiet machine at these
// factors, and a material that draws in under 2 ms will still lose more than 15%.
// What the finer slab bought was measured too, as how far the specimen's outline departs from its own moving average
// (over 21 pixels) in the gate's window: at factor 2 against the usual mesh, brick 0.16 against 0.06 of a pixel (0.10
// against 0.07 with the camera 4 times closer), bark 0.21 against 0.19, granite 0.07 against 0.07. Their fine relief
// is too shallow, and finer than any mesh a page can afford, to show in the outline; what a dense specimen does show
// is its seams closed and the large relief read at every point instead of from the map's texels.
/** Divisions along each direction of a shape made dense, against its usual mesh (triangles grow by the square; a
 * factor need not be whole: the divisions are rounded). The relief panel (`@natural-textures/core/relief`) is made
 * dense by its resolution: DENSE_RELIEF times the usual. */
export const DENSE_SHAPES: Readonly<Partial<Record<SpecimenShape, number>>> = { sphere: 4 / 3, slab: 1.25, knot: 2, rough: 2 };
export const DENSE_RELIEF = 1;

// Where one surface's points are written twice (a UV seam: the sphere's back meridian and its poles, the slab's and the
// rough stone's box edges, the knot's first and last rings), the copies are made to agree exactly: the same position
// and the normal averaged over them. The layer moves each point along its normal by the height at its position, so
// copies that agree move together and the seam cannot open (a crack) when the mesh is displaced. Copies are points
// within `eps` of each other, found in a grid of cells 20 times that size (each point checked against the cell it is
// in and the neighbours on the sides it is nearer, which holds every point within eps of it; shapes under 13 units).
export function matchSeams(g: THREE.BufferGeometry, eps = 1e-5) {
  const p = g.attributes.position, n = g.attributes.normal, cells = new Map<number, number[]>(), rep = new Int32Array(p.count);
  const h = eps * 20, K = 1 << 16, key = (x: number, y: number, z: number) => ((x + K) * 2 * K + (y + K)) * 2 * K + (z + K);
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const fx = v.x / h, fy = v.y / h, fz = v.z / h, cx = Math.floor(fx), cy = Math.floor(fy), cz = Math.floor(fz);
    const ox = fx - cx < 0.5 ? -1 : 1, oy = fy - cy < 0.5 ? -1 : 1, oz = fz - cz < 0.5 ? -1 : 1;
    let found = -1;
    for (let m = 0; m < 8 && found < 0; m++) {
      for (const j of cells.get(key(cx + (m & 1 ? ox : 0), cy + (m & 2 ? oy : 0), cz + (m & 4 ? oz : 0))) ?? []) {
        if (w.fromBufferAttribute(p, j).distanceTo(v) <= eps) { found = j; break; }
      }
    }
    if (found < 0) {
      const k = key(cx, cy, cz), list = cells.get(k);
      if (list) list.push(i); else cells.set(k, [i]);
      rep[i] = i;
    } else rep[i] = found;
  }
  const sum = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const r = rep[i]; sum[r * 3] += n.getX(i); sum[r * 3 + 1] += n.getY(i); sum[r * 3 + 2] += n.getZ(i); }
  for (let i = 0; i < p.count; i++) {
    const r = rep[i];
    if (r !== i) p.setXYZ(i, p.getX(r), p.getY(r), p.getZ(r));
    v.set(sum[r * 3], sum[r * 3 + 1], sum[r * 3 + 2]);
    // (copies whose normals cancel, as the two sides of a thin sheet would: left as they were)
    if (v.lengthSq() > 1e-12) { v.normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  }
  p.needsUpdate = n.needsUpdate = true;
  return g;
}

/** A new geometry for a shape (the caller keeps and disposes it). With `dense` (the high tier only: the caller decides),
 * a shape in DENSE_SHAPES is made finer and its seams matched (see above); any other shape is made as usual. `dense`
 * as a number is the factor to use in place of the shape's own (1: the usual divisions, with the seams matched). */
export function specimenGeometry(shape: SpecimenShape, { dense = false }: { dense?: boolean | number } = {}): THREE.BufferGeometry {
  const f = dense && shape in DENSE_SHAPES ? (typeof dense === 'number' ? dense : DENSE_SHAPES[shape]) : undefined;
  if (f) {
    const g = shape === 'sphere' ? scaleUv(new THREE.SphereGeometry(1, Math.round(192 * f), Math.round(144 * f)), 6, 3) : shape === 'slab' ? slab(f) : shape === 'knot' ? knot(f) : rough(f);
    return withTangents(matchSeams(g));
  }
  return withTangents(
    // (the sphere: 6 by 3 rather than 2π by π, so the seam at the back closes for the same weaves as the knot's)
    shape === 'sphere' ? scaleUv(new THREE.SphereGeometry(1, 192, 144), 6, 3)
    : shape === 'slab' ? slab()
    : shape === 'knot' ? knot()
    : shape === 'crystal' ? crystal()
    : shape === 'leaf' ? leaf()
    : shape === 'flower' ? flower()
    : shape === 'fruit' ? fruit()
    : shape === 'fish' ? fish()
    : shape === 'swatch' ? swatch()
    : shape === 'card' ? card()
    : shape === 'berry' ? berry()
    : shape === 'crowned' ? crowned()
    : shape === 'shell' ? shell()
    : shape === 'gem' ? gem()
    : shape === 'gem-step' ? gemStep()
    : shape === 'rough' ? rough()
    : shape === 'coil' ? coil()
    : shape === 'mushroom' ? mushroom().rotateX(0.5)
    : shape === 'mushroom-under' ? mushroom().rotateX(Math.atan(1.25)).rotateY(Math.PI)
    : shape === 'cone' ? cone()
    : shape === 'wing' || shape === 'wing-broad' ? wing(shape)
    : drape());
}

// A relief panel faces the visitor, so the rig's key, high and to the side for a round specimen, would light its
// face almost head-on together with the pointer's spotlight and flatten it. For a relief the key is brought round
// to rake across the face (about 70 degrees from its normal), made stronger to make up for the slant, and the
// spotlight and the room are turned down, so each level throws its shadow on the next, as in a photograph of a
// carving. (direction the key comes from, and the factor on its strength, per lighting; candle keeps its own)
const RAKE: Partial<Record<Lighting, [number, number, number, number]>> = {
  studio: [0.8, 0.5, 0.34, 2.0], raking: [0.95, 0.16, 0.27, 1.5], daylight: [-0.66, 0.62, 0.42, 1.6],
};
/** Sets the stage's lighting, raked across a relief panel's face when `on`. The stage aims its key again on each
 * lighting or specimen change, so call this after both. */
export function rake(stage: Stage, light: Lighting, on: boolean) {
  stage.setLighting(light);
  const d = RAKE[light];
  if (!on || !d) return;
  const lights = stage.scene.children, key = lights.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight | undefined;
  const spot = lights.find((o) => (o as THREE.SpotLight).isSpotLight) as THREE.SpotLight | undefined;
  if (key) {
    const far = key.position.distanceTo(key.target.position);
    key.position.set(d[0], d[1], d[2]).normalize().multiplyScalar(far).add(key.target.position);
    key.intensity *= d[3];
  }
  if (spot) spot.intensity *= 0.45;
  stage.scene.environmentIntensity *= 0.6;
}
