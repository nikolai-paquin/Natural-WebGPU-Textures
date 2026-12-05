// The feather under a barb, for ?strands=1 (W4-07): what a feather material's own shading says at a point of the
// specimen, handed to the strands (@natural-textures/core/strands, createSurfaceStrands' `tint` and `grainAt`), so a
// loose barb takes the colour of the vane it grows from, lies the way that vane's barbs run, and does not grow from a
// split, a gap between feathers or a rachis. The functions are the materials' own (tsl/plumage.ts, tsl/nature.ts),
// called with the material's own uniforms (userData.living, userData.nature), once per barb in the strands' compute
// pass: nothing is worked out a second way here but the barbs' direction, which the shading has only as stripes.
import type * as THREE from 'three';
import { vec2, vec3, vec4, float, normalize, dot, sign, abs, step, select, length } from 'three/tsl';
import { plumageFns } from '../../../packages/core/src/tsl/plumage';
import { natureFns } from '../../../packages/core/src/tsl/nature';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

// (the footprint the shading is read at: fine enough that it keeps its barbs and splits)
const PX = 0.002;

// (a direction in the surface's plane from one given across and up the layout the shading reads: what is left of it
// square to the normal, at full length; nothing where that is nearly nothing)
const inPlane = (v: N, n: N): N => {
  const t: N = v.sub(n.mul(dot(n, v))).toVar();
  return select(length(t).greaterThan(0.05), normalize(t), vec3(0.0));
};

/** `tint` and `grainAt` for a feather material on a mesh, or null when it is not one this knows (a bed of down). */
export function barbsOf(material: THREE.Material, structure: { type?: string; kind?: string; bars?: number }): { tint: (p: N, n: N) => N; grainAt: (p: N, n: N) => N } | null {
  const ud = (material as N).userData ?? {};
  if (structure.type === 'plumage' && structure.kind === 'vane' && ud.living?.uniforms) {
    const u = ud.living.uniforms, f = plumageFns('vane', (structure.bars ?? 0) > 0, u);
    return {
      // (the vane's colour seen square on; a barb grows where there is vane (a over a half: not in a split or between
      // feathers) and not on the rachis)
      tint: (p, n) => {
        const c: N = f.lvAt(p, float(PX)).toVar();
        return vec4(f.lvColourOf(c, p, float(0.0), n, n).get('color'), c.get('a').mul(float(1.0).sub(step(0.5, c.get('b')))));
      },
      // (tsl/plumage.ts: a feather is a lane along the turned plane's second axis, its tip that way; a barb is a line
      // of constant y - a - a²/2, a the distance from the rachis, so along it y rises by 1 + a for each step of 1 out
      // from the rachis, on either side; turned back by the material's direction (uLvD) into the plane the shading
      // reads the mesh in (lvPlane: x across, y up, near enough on a face that looks out))
      grainAt: (p, n) => {
        const e: N = f.lvAt(p, float(PX)).get('e'), d: N = u.uLvD.xy;
        const q: N = normalize(vec2(sign(e.x), abs(e.x).add(1.0)));
        return inPlane(vec3(d.mul(q.x).add(vec2(d.y.negate(), d.x).mul(q.y)), 0.0), n);
      },
    };
  }
  if (structure.type === 'nature' && structure.kind === 'feather' && ud.nature?.uniforms) {
    const u = ud.nature.uniforms, f = natureFns('feather', u);
    return {
      // (a: how far along its feather the point is, under 0 between feathers; c: the rachis)
      tint: (p, n) => {
        const c: N = f.naAt(p, float(PX)).toVar();
        return vec4(f.natureColourOf(c, p, float(PX), float(0.5), n, n, float(0.0)).get('color'), step(0.0, c.get('a')).mul(float(1.0).sub(step(0.5, c.get('c')))));
      },
      // (tsl/nature.ts: feathers are laid out round the upright axis, arc length across and height up, turned by the
      // material's direction (uNaD); in a feather s runs base to tip and a barb is a line of constant s - 0.9 |y| / L,
      // so along it s rises by 0.9 for each step of 1 out from the rachis, to the side b says. Each feather's own
      // small turn (up to 17 degrees) is left out: the shading does not hand it on)
      grainAt: (p, n) => {
        const c: N = f.naAt(p, float(PX)).toVar(), d: N = u.uNaD.xy;
        const q: N = normalize(vec2(0.9, sign(c.get('b'))));
        const w: N = d.mul(q.x).add(vec2(d.y.negate(), d.x).mul(q.y));
        const round: N = normalize(vec3(p.z, 0.0, p.x.negate()).add(vec3(1e-6, 0.0, 0.0)));
        return inPlane(round.mul(w.x).add(vec3(0.0, w.y, 0.0)), n).mul(step(0.0, c.get('a')));
      },
    };
  }
  return null;
}
