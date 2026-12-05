// Knitted cloth from the yarn up, in TSL: the same functions as KNIT in ../glsl/knit.ts, function for function and under
// the same names, checked against them by the parity harness (packages/core/test/parity/fabric.parity.ts).
//
// Each stitch a loop of plied yarn whose two legs lean together in a V, plump enough to overlap the stitch below,
// heathered fibre by fibre. The loop's shape follows F. T. Peirce, "Geometrical Principles Applicable to the Design of
// Functional Fabrics" (Textile Research Journal 17, 1947), as used for rendering by J. M. Kaldor, D. L. James &
// S. Marschner, "Simulating Knitted Cloth at the Yarn Level" (SIGGRAPH 2008): a stitch is one loop of yarn, its head an
// arc over the top, its two legs running down and inward to where they pass through the head of the loop below. Seen
// on the face of stockinette only the legs show, each leaning in from the wale's edge to its middle, so every wale is a
// column of V's; a leg's lower end comes forward over the loop below and its upper end goes back behind the stitch
// above. Each leg is a rounded yarn (an ellipse in the plane, a dome in height), tilted so its lower end stands higher
// than its upper end: where legs overlap, the higher one wins. Purl stitches show the loop's head and the sinker loop
// between stitches instead: arcs lying across the wale, bowed up and down. Rib (1 x 1) alternates knit and purl
// wales, the purl ones sunk between the knit ones; garter alternates knit and purl courses.
// The yarn is two plies twisted together; marl and heather: each ply spun from fibres of up to three colours (main,
// second, fleck), every fibre a short streak along its ply, so the colours mix at a distance and fleck up close.
// Written for this project from the papers cited; no third-party shader code.
//
// knitFn(kind) → knit(p, foot, main, second, fleck, shape, fibre) → Weave (tsl/weave.ts's struct). V1's float `kind`
// argument (1 stockinette, 2 rib, 3 garter, 4 all purl) is fixed when the graph is built: only that kind's code is made.
// Cost per pixel: up to 12 leg tests (an ellipse each, a dozen flops) and 3 hash21, one sqrt. The search over this wale
// and its nearer neighbour, each over three courses, is written out (a 2 x 3 cell search; every hash reads the
// cell's own index, worked out on the GPU).
import { Fn, If, float, vec2, dot, floor, fract, mix, mod, step, smoothstep, clamp, min, abs, sqrt, sin, cos, normalize, select, struct } from 'three/tsl';
import { hash21, vnoise } from './noise';
import { Weave } from './weave';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const V4 = (name: string) => ({ name, type: 'vec4' });

/** The best leg so far: its height, the point in its own frame (along, across), its direction in the cloth, its random
 * id and its half-width. */
export const Leg = struct({ h: 'float', q: 'vec2', dir: 'vec2', id: 'float', w: 'float' }, 'Leg') as N;

// One leg (or a purl arc when bow is not 0): an ellipse of half-length L and half-width W about q = 0, along dir, its
// height a dome raised by lift and tilted by tilt (lower end higher), bowed sideways by bow along its length.
// (V1's inout Leg: the leg kept, returned)
export const knitLeg = Fn(([k, q, dir, L, W, lift, tilt, bow, id]: N[]) => {
  const out = Leg(k.get('h'), k.get('q'), k.get('dir'), k.get('id'), k.get('w')).toVar();
  const a = vec2(dot(q, dir), dot(q, vec2(dir.y.negate(), dir.x))).toVar();
  a.y.subAssign(bow.mul(a.x.mul(a.x).div(L.mul(L)).sub(0.4)));
  const e = a.x.mul(a.x).div(L.mul(L)).add(a.y.mul(a.y).div(W.mul(W))).toVar();
  If(e.lessThan(1.0), () => {
    // (the yarn's round sides run down to the gap, so its outline is a slope rather than a cliff)
    const h = lift.add(sqrt(float(1.0).sub(e)).mul(0.6)).sub(tilt.mul(a.x).div(L)).mul(smoothstep(0.0, 0.3, float(1.0).sub(e))).toVar();
    If(h.greaterThan(k.get('h')), () => { out.assign(Leg(h, a, dir, id, W)); });
  });
  return out;
}).setLayout({
  name: 'knitLeg', type: 'Leg',
  inputs: [{ name: 'k', type: 'Leg' }, V2('q'), V2('dir'), F('L'), F('W'), F('lift'), F('tilt'), F('bow'), F('id')],
}) as N;

const made = new Map<number, N>();
/** knit for one kind (1 stockinette, 2 rib, 3 garter, 4 all purl): (p, foot, c0, c1, c2, shape, fib) → Weave. */
export function knitFn(kind: number): N {
  let f = made.get(kind);
  if (f) return f;
  f = Fn(([p, foot, c0, c1, c2, shape, fib]: N[]) => {
    const relief = shape.x, slub = shape.z, twist = shape.w, fuzz = fib.x, vary = fib.y;
    const detail = float(1.0).sub(smoothstep(0.22, 0.55, foot)).toVar(), fine = float(1.0).sub(smoothstep(0.06, 0.2, foot)).toVar();
    // (a course is 0.72 of a wale wide: stockinette has more rows than columns to the inch)
    const C = 0.72;
    const wi = floor(p.x).toVar(), cj = floor(p.y.div(C)).toVar(), side = select(fract(p.x).lessThan(0.5), float(-1.0), float(1.0)).toVar();
    const k = Leg(0.0, vec2(0.0), vec2(0.0, 1.0), 0.0, 0.25).toVar();
    const lean = normalize(vec2(0.3, 1.0));
    // (this wale and the nearer neighbour, each over the course here and those above and below: legs reach across)
    for (let n = 0; n < 2; n++) {
      const w = n ? wi.add(side).toVar() : wi;
      const purlWale: N = kind === 2 ? mod(w, 2.0) : float(0.0);
      for (let m = -1; m <= 1; m++) {
        const c = m ? cj.add(float(m)).toVar() : cj;
        const purlRow: N = kind === 3 ? mod(c, 2.0) : float(kind >= 3.5 ? 1.0 : 0.0);
        const o = p.sub(vec2(w.add(0.5), c.add(0.5).mul(C))).toVar();
        const id = hash21(vec2(w, c).add(0.5)).toVar();
        // (thickness variation: each stitch's yarn a little plumper or thinner)
        const th = float(1.0).add(slub.mul(0.4).mul(id.sub(0.5))).toVar();
        const purl = () => {
          // purl: the loop's head over the wale's middle, bowed up, and the sinker loop at its edge, bowed down, sunk
          // behind the knit wales in a rib, standing as a ridge in garter
          const lift = kind === 2 ? -0.05 : 0.22;
          k.assign(knitLeg(k, o.sub(vec2(0.0, 0.1 * C)), vec2(1.0, 0.0), 0.52, th.mul(0.2), lift, 0.0, -0.09, id));
          k.assign(knitLeg(k, o.sub(vec2(0.5, -0.12 * C)), vec2(1.0, 0.0), 0.5, th.mul(0.18), lift - 0.04, 0.0, 0.09, id.add(0.3)));
        };
        const knitted = () => {
          // knit: two legs leaning in to the V's point at the bottom of the stitch, overlapping the stitch below
          const lift = kind === 2 ? 0.22 : kind === 3 ? -0.08 : 0.12;
          k.assign(knitLeg(k, o.sub(vec2(-0.25, -0.02 * C)), vec2(lean.x.negate(), lean.y), 0.76 * C, th.mul(0.24), lift, 0.14, 0.0, id));
          k.assign(knitLeg(k, o.sub(vec2(0.25, -0.02 * C)), lean, 0.76 * C, th.mul(0.24), lift, 0.14, 0.0, id.add(0.5)));
        };
        // (stockinette has no purl stitches and all-purl no knit ones: only the kind's own branch is built)
        if (kind === 1) knitted();
        else if (kind >= 3.5) purl();
        else If(purlWale.add(purlRow).greaterThan(0.5), purl).Else(knitted);
      }
    }
    const kq = k.get('q').toVar(), kw = k.get('w').toVar(), kid = k.get('id').toVar(), kh = k.get('h').toVar(), kd = k.get('dir').toVar();
    const on = step(0.001, kh);
    // Two plies: bands slanting across the leg (a Z twist), each ply its own colour in a marl, grooves between them.
    const b = kq.x.mul(2.4).add(kq.y.mul(1.1).div(kw)).mul(float(0.6).add(twist.mul(0.8))).toVar(), ply = step(0.5, fract(b)).toVar();
    const groove = float(1.0).sub(abs(sin(b.mul(6.2832)))).toVar();
    groove.assign(groove.mul(groove).mul(groove));
    // Fibres: thin streaks along each ply band, a few to a band, short (wool's staple), each one of three colours.
    const fid = floor(b.mul(9.0)).toVar();
    const seg = floor(dot(kq, vec2(float(-1.1).div(kw), 2.4)).mul(1.6).add(hash21(vec2(fid, kid)).mul(4.0))).toVar();
    const r = hash21(vec2(fid.add(kid.mul(131.0)), seg)).toVar();
    // (heather in patches a few stitches across, as the dyed fibres were unevenly blended)
    const mottle = vary.mul(0.5).mul(vnoise(p.mul(vec2(0.22, 0.3)).add(7.0)).sub(0.4)).toVar();
    const plyC = mix(c0, c1, clamp(ply.mul(vary).mul(0.6).add(mottle), 0.0, 1.0)).toVar();
    const pFleck = vary.mul(0.08).toVar(), pSecond = vary.mul(0.32);
    const fibreC = select(r.lessThan(pFleck), c2, select(r.lessThan(pFleck.add(pSecond)), c1, plyC)).toVar();
    fibreC.mulAssign(hash21(vec2(seg, fid).add(7.0)).mul(0.32).add(0.84));
    // (the mean of all that, for the distance: what the eye mixes)
    const mean = mix(mix(c0, c1, vary.mul(0.3).add(mottle)), c2, pFleck.mul(0.8)).toVar();
    const yarn = mix(mean, mix(plyC, fibreC, fine), detail).mul(float(1.0).add(slub.mul(0.25).mul(kid.sub(0.5))));
    // Height: the dome of the leg, the grooves between plies, loose fibres softening both; between stitches the loop
    // heads deep behind. Shade: the bottom of the gaps nearly black, the sides of a leg a little darker.
    const h = on.mul(kh.sub(twist.mul(0.12).mul(groove).mul(fine))).toVar();
    const ao = mix(0.3, 1.0, smoothstep(0.02, 0.62, h.add(fuzz.mul(0.12))));
    const color = mix(mean.mul(mix(0.86, 0.62, relief)), yarn.mul(mix(1.0, ao, relief)), detail);
    const wh = mix(0.45, h, detail);
    // (the fibres run along the leg, slanted by the twist; a purl arc's run across)
    const fd = kd.mul(cos(twist.mul(0.5))).add(vec2(kd.y.negate(), kd.x).mul(sin(twist.mul(0.5))));
    const fibre = normalize(mix(vec2(0.0, 1.0), fd, detail).add(1e-4));
    const aniso = min(0.9, fib.z.mul(1.4)).mul(detail).mul(on);
    const spread = float(1.0).sub(detail).mul(relief).mul(relief).mul(0.4);
    return Weave(color, wh, fibre, aniso, spread);
  }).setLayout({ name: `knit${kind}`, type: 'Weave', inputs: [V2('p'), F('foot'), V3('c0'), V3('c1'), V3('c2'), V4('shape'), V4('fib')] }) as N;
  made.set(kind, f);
  return f;
}
