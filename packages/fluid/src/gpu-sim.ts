// The pour's liquid on the GPU: the CPU solver's position based fluids (solver.ts; M. Macklin and M. Müller, "Position
// Based Fluids", SIGGRAPH 2013) as TSL compute, for tens of thousands of particles. The arithmetic is gpu-math.ts's,
// whose referenceStep is this file's dispatches written out in script and checked against the CPU solver
// (test/gpu-math.test.ts); the bowl, the floor's friction and the heat are the CPU solver's too.
//
// Storage: per particle its position and heat (vec4; heat < 0 marks an empty slot), velocity, the position before the
// step, the correction Δp, λ, its cell's number and up to NEIGHBOURS neighbours found once a step (as the CPU solver
// gathers them once). Neighbours come from a fixed-capacity spatial hash (gpu-math.ts says which and why): a counter
// per bucket, cleared each step, then each particle files itself with an atomic add.
//
// A new particle takes the next slot round the ring, so past capacity the oldest goes (the CPU solver chooses the
// oldest that has settled; that search has no cheap GPU form). The particles each step brings are worked out on the
// CPU (the same jitter as the CPU solver's) and copied up in a small buffer.
//
// Each step is one renderer.compute call of 14 dispatches: spawn, clear the table, predict and file, gather, (for a
// liquid with pair cohesion, mercury: its move and apply, 2 more,) three times (λ, Δp, apply and keep in the bowl),
// velocities, XSPH, finish (friction, heat). Cost per step: about 27 x 48
// table reads and 64 neighbours per particle for the gather, then 7 passes over the neighbour lists.
import { StorageInstancedBufferAttribute, Vector3, type WebGPURenderer } from 'three/webgpu';
import * as TSL from 'three/tsl';
import { constants, gridDims, bucketsFor, summarise, BOX, PRIMES, SLOTS, NEIGHBOURS, type Constants } from './gpu-math';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, Loop, Continue, instanceIndex, instancedArray, uniform, float, int, uint, vec3, vec4, ivec3, atomicAdd, atomicStore, atomicLoad, select, min, max, clamp, floor, sqrt, length, dot, exp } = TSL as N;

export interface GpuSimOptions {
  /** Most particles at once. */
  capacity: number;
  spacing: number;
  viscosity: number;
  cohesion: number;
  gravity: number;
  iterations?: number;
  bowl?: { radius: number; depth: number; lip: number };
  /** Most particles one step may bring (the spawn buffer's size). */
  spawnMax?: number;
  /** Solver passes per step of 1/90 s (default 1). Small particles need more: a particle may move only a fraction of
   * its spacing in one pass, or the density constraint cannot catch up and the liquid flies apart. */
  substeps?: number;
  /** The pair cohesion's strength γ (gpu-math's tensionFor), for a liquid that does not wet its dish and draws up
   * into a bead (mercury). Absent or 0: none, and two dispatches fewer a step. */
  tension?: number;
}

export class GpuSim {
  readonly capacity: number;
  readonly c: Constants;
  /** Positions and heat: read by the surface's passes (gpu-surface.ts). */
  readonly pos: N;
  /** Particles brought so far (the ring's head; capacity past it, all slots are in use). */
  head = 0;
  private readonly spawn: N;
  private readonly spawnArray: Float32Array;
  private readonly uSpawnN: N;
  private readonly uHead: N;
  private readonly uSpawnV: N;
  private readonly kernels: N[];
  private readonly buffers: N[];
  private readonly spawnMax: number;
  private readonly bCount: N;
  private readonly vel: N;

  constructor(o: GpuSimOptions) {
    const n = (this.capacity = o.capacity), c = (this.c = constants(o.spacing)), it = o.iterations ?? 3, spawnMax = (this.spawnMax = o.spawnMax ?? 256);
    const bowl = o.bowl ?? { radius: 1, depth: 0.3, lip: 0.06 }, dims = gridDims(c.h), buckets = bucketsFor(n), mask = buckets - 1;
    // (with substeps: each a share of the step; the viscosity's and the floor's per-pass shares chosen so a whole step
    // smooths and slows as much as one pass of the CPU solver)
    const sub = Math.max(1, Math.round(o.substeps ?? 1)), dt = 1 / 90 / sub;
    const viscosity = 1 - (1 - o.viscosity) ** (1 / sub), keep = (1 - 0.1 - 0.5 * o.viscosity) ** (1 / sub);
    // (every slot empty at first: heat -1)
    const posAttr = new StorageInstancedBufferAttribute(new Float32Array(n * 4), 4);
    for (let i = 0; i < n; i++) posAttr.array[i * 4 + 3] = -1;
    const pos = (this.pos = TSL.storage(posAttr, 'vec4', n) as N);
    const vel = (this.vel = instancedArray(n, 'vec4')), old = instancedArray(n, 'vec4'), delta = instancedArray(n, 'vec4'), lambda = instancedArray(n, 'float');
    const cell = instancedArray(n, 'uint'), nCount = instancedArray(n, 'uint'), nList = instancedArray(n * NEIGHBOURS, 'uint');
    const bCount = (this.bCount = instancedArray(buckets, 'uint').toAtomic()), bSlot = instancedArray(buckets * SLOTS, 'uint');
    this.spawnArray = new Float32Array(spawnMax * 4);
    this.spawn = instancedArray(this.spawnArray, 'vec4');
    this.buffers = [pos, vel, old, delta, lambda, cell, nCount, nList, bCount, bSlot, this.spawn];
    this.uSpawnN = uniform(0, 'uint'); this.uHead = uniform(0, 'uint'); this.uSpawnV = uniform(new Vector3());

    const h = float(c.h), h2 = float(c.h * c.h), rest = float(c.rest), poly = float(c.poly), spiky = float(c.spiky);
    const box0 = vec3(BOX.x0, BOX.y0, BOX.z0), dimsMax = vec3(dims[0] - 1, dims[1] - 1, dims[2] - 1);
    const R = float(bowl.radius), D = float(bowl.depth), lip = float(bowl.lip), half = float(c.spacing * 0.5);

    // (the kernel: poly6, 0 beyond h)
    const W = (r2: N): N => { const d = max(h2.sub(r2), 0.0); return poly.mul(d).mul(d).mul(d); };
    // (a point's cell, clamped to the grid; its number; Teschner's hash of it into the table)
    const cellAt = (p: N): N => ivec3(clamp(floor(p.sub(box0).div(h)), vec3(0.0), dimsMax));
    const number = (q: N): N => uint(q.z.mul(dims[1]).add(q.y).mul(dims[0]).add(q.x));
    const hash = (q: N): N => uint(q.x).mul(uint(PRIMES[0])).bitXor(uint(q.y).mul(uint(PRIMES[1]))).bitXor(uint(q.z).mul(uint(PRIMES[2]))).bitAnd(uint(mask));
    // (the bowl's floor under (x, z): its paraboloid inside the rim, far below outside it)
    const floorAt = (xz: N): N => { const q = dot(xz, xz).div(R.mul(R)); return select(q.lessThan(1.0), D.negate().mul(q.oneMinus()), float(-1e9)); };
    const alive = (i: N): N => pos.element(i).w.greaterThanEqual(0.0);

    // Spawn: the step's new particles into the next slots round the ring, moving at the stream's speed, heat 1.
    const spawnK = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(this.uSpawnN), () => {
        const slot = this.uHead.add(i).mod(uint(n));
        pos.element(slot).assign(vec4(this.spawn.element(i).xyz, 1.0));
        vel.element(slot).assign(vec4(this.uSpawnV, 0.0));
      });
    })().compute(spawnMax);

    const clearK = Fn(() => { atomicStore(bCount.element(instanceIndex), uint(0)); })().compute(buckets);

    // Predict (gravity, then the move), drop any that left the box or fell past the bowl, and file the rest in the table.
    const predictK = Fn(() => {
      const i = instanceIndex, P = pos.element(i).toVar();
      If(P.w.greaterThanEqual(0.0), () => {
        const v = vel.element(i).xyz.toVar();
        v.y.subAssign(float(o.gravity * dt));
        old.element(i).assign(P);
        const p = P.xyz.add(v.mul(dt)).toVar();
        const inBox = p.y.greaterThan(D.negate().sub(0.6)).and(p.y.lessThan(BOX.y1)).and(p.x.abs().lessThan(BOX.x1)).and(p.z.abs().lessThan(BOX.z1));
        vel.element(i).assign(vec4(v, 0.0));
        pos.element(i).assign(vec4(p, select(inBox, P.w, float(-1.0))));
        If(inBox, () => {
          const q = cellAt(p);
          cell.element(i).assign(number(q));
          const b = hash(q), s = atomicAdd(bCount.element(b), uint(1));
          If(s.lessThan(uint(SLOTS)), () => { bSlot.element(b.mul(SLOTS).add(s)).assign(uint(i)); });
        });
      });
    })().compute(n);

    // Gather: the 27 cells round each particle, from the table, each bucket's entries checked against the cell they
    // belong to (two cells can share a bucket), kept if within h: at most NEIGHBOURS, itself included.
    const gatherK = Fn(() => {
      const i = instanceIndex, m = uint(0).toVar();
      If(alive(i), () => {
        const p = pos.element(i).xyz.toVar(), c0 = cellAt(p).toVar();
        Loop({ start: int(0), end: int(27), type: 'int', condition: '<', name: 'k' }, ({ k }: N) => {
          const q = c0.add(ivec3(k.mod(3).sub(1), k.div(3).mod(3).sub(1), k.div(9).sub(1))).toVar();
          If(q.x.lessThan(0).or(q.y.lessThan(0)).or(q.z.lessThan(0)).or(q.x.greaterThan(dims[0] - 1)).or(q.y.greaterThan(dims[1] - 1)).or(q.z.greaterThan(dims[2] - 1)), () => { Continue(); });
          const b = hash(q).toVar(), id = number(q).toVar(), cnt = min(atomicLoad(bCount.element(b)), uint(SLOTS)).toVar();
          Loop({ start: uint(0), end: cnt, type: 'uint', condition: '<', name: 'e' }, ({ e }: N) => {
            const j = bSlot.element(b.mul(SLOTS).add(e)).toVar();
            If(cell.element(j).equal(id).and(m.lessThan(uint(NEIGHBOURS))), () => {
              const d = p.sub(pos.element(j).xyz);
              If(dot(d, d).lessThan(h2), () => { nList.element(uint(i).mul(NEIGHBOURS).add(m)).assign(j); m.addAssign(1); });
            });
          });
        });
      });
      nCount.element(i).assign(m);
    })().compute(n);

    // Each neighbour j of i, as (j, the offset from j to i, its square length), in a loop over the list.
    const eachNeighbour = (i: N, fn: (j: N, d: N, r2: N) => void) => {
      const p = pos.element(i).xyz.toVar('fgP');
      Loop({ start: uint(0), end: nCount.element(i), type: 'uint', condition: '<', name: 'e' }, ({ e }: N) => {
        const j = nList.element(uint(i).mul(NEIGHBOURS).add(e)).toVar('fgJ');
        const d = p.sub(pos.element(j).xyz).toVar('fgD');
        fn(j, d, dot(d, d).toVar('fgR2'));
      });
    };

    // λ = -C / (Σ|∇C|² + ε), C = ρ/ρ0 - 1 (pulled in by the cohesion's share where below rest).
    const lambdaK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => {
        const rho = float(0).toVar(), g = vec3(0).toVar(), g2 = float(0).toVar();
        eachNeighbour(i, (j, d, r2) => {
          rho.addAssign(W(r2));
          If(j.notEqual(uint(i)).and(r2.lessThan(h2)), () => {
            const r = max(sqrt(r2), 1e-6), hr = h.sub(r), s = spiky.mul(hr).mul(hr).div(r).div(rest).toVar();
            g.addAssign(d.mul(s)); g2.addAssign(s.mul(s).mul(r2));
          });
        });
        const C = rho.div(rest).sub(1.0).toVar();
        If(C.lessThan(0.0), () => { C.mulAssign(o.cohesion); });
        lambda.element(i).assign(C.negate().div(g2.add(dot(g, g)).add(c.eps)));
      });
    })().compute(n);

    // Δp = Σ (λi + λj + s_corr) ∇W / ρ0, capped at a third of the spacing.
    const deltaK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => {
        const sum = vec3(0).toVar(), li = lambda.element(i).toVar();
        eachNeighbour(i, (j, d, r2) => {
          If(j.notEqual(uint(i)).and(r2.lessThan(h2)), () => {
            const r = max(sqrt(r2), 1e-6), q = W(r2).div(c.wq), q2 = q.mul(q), hr = h.sub(r);
            const s = li.add(lambda.element(j)).sub(q2.mul(q2).mul(c.k)).mul(spiky).mul(hr).mul(hr).div(r).div(rest);
            sum.addAssign(d.mul(s));
          });
        });
        const l = length(sum), cap = float(c.spacing / 3);
        delta.element(i).assign(vec4(sum.mul(select(l.greaterThan(cap), cap.div(l), 1.0)), 0.0));
      });
    })().compute(n);

    // The pair cohesion (gpu-math's tensionMove; Akinci, Akinci and Teschner 2013, the cohesion term alone): each
    // particle drawn towards its neighbours by the spline of their distance, as a move γ dt² Σ into Δp (capped at a
    // third of the spacing), applied by the same kernel as the constraint's corrections before they are worked out.
    const tensionK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => {
        const sum = vec3(0).toVar();
        eachNeighbour(i, (j, d, r2) => {
          If(j.notEqual(uint(i)).and(r2.lessThan(h2)), () => {
            const r = max(sqrt(r2), 1e-6), q = r.div(h), a = q.oneMinus().mul(q), a3 = a.mul(a).mul(a);
            sum.subAssign(d.mul(select(q.greaterThan(0.5), a3, a3.mul(2.0).sub(1 / 64)).div(r)));
          });
        });
        const move = sum.mul((o.tension ?? 0) * dt * dt).toVar(), l = length(move), cap = float(c.spacing / 3);
        delta.element(i).assign(vec4(move.mul(select(l.greaterThan(cap), cap.div(l), 1.0)), 0.0));
      });
    })().compute(n);

    // Apply Δp, then keep the particle in the bowl: inside its wall below the lip (only if it was inside before the
    // step), and on or above its floor.
    const applyK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => {
        const P = pos.element(i).toVar(), p = P.xyz.add(delta.element(i).xyz).toVar(), d = length(p.xz), was = length(old.element(i).xz);
        If(p.y.lessThan(lip).and(d.greaterThan(R.sub(half))).and(d.lessThan(R.add(0.06))).and(was.lessThanEqual(R.sub(half).add(1e-4))), () => {
          p.xz.assign(p.xz.mul(R.sub(half).div(d)));
        });
        const f = floorAt(p.xz).add(half);
        If(p.y.lessThan(f).and(p.y.greaterThan(f.sub(0.25))), () => { p.y.assign(f); });
        pos.element(i).assign(vec4(p, P.w));
      });
    })().compute(n);

    const velocityK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => { vel.element(i).assign(vec4(pos.element(i).xyz.sub(old.element(i).xyz).div(dt), 0.0)); });
    })().compute(n);

    // XSPH: v_i += c Σ (v_j - v_i) W_ij / Σ W_ij (into Δp, applied by finish once every velocity is read).
    const xsphK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => {
        const sum = vec3(0).toVar(), wsum = float(0).toVar(), vi = vel.element(i).xyz.toVar();
        eachNeighbour(i, (j, _d, r2) => {
          If(j.notEqual(uint(i)), () => { const w = W(r2); sum.addAssign(vel.element(j).xyz.sub(vi).mul(w)); wsum.addAssign(w); });
        });
        delta.element(i).assign(vec4(select(wsum.greaterThan(0.0), sum.mul(viscosity).div(max(wsum, 1e-30)), vec3(0.0)), 0.0));
      });
    })().compute(n);

    // Finish: the viscosity's change, friction on the floor (more for a thicker liquid), heat lost.
    const finishK = Fn(() => {
      const i = instanceIndex;
      If(alive(i), () => {
        const P = pos.element(i).toVar(), v = vel.element(i).xyz.add(delta.element(i).xyz).toVar();
        If(P.y.lessThanEqual(floorAt(P.xz).add(half).add(1e-4)), () => {
          v.x.mulAssign(keep); v.z.mulAssign(keep); v.y.assign(max(v.y, 0.0));
        });
        vel.element(i).assign(vec4(v, 0.0));
        const heat = P.w.mul(exp(float(-dt).mul(max(float(1.0).sub(length(v)), 0.0).mul(0.5).add(0.08))));
        pos.element(i).assign(vec4(P.xyz, heat));
      });
    })().compute(n);

    const iteration = [lambdaK, deltaK, applyK];
    const pass = [clearK, predictK, gatherK, ...(o.tension ? [tensionK, applyK] : []), ...Array.from({ length: it }, () => iteration).flat(), velocityK, xsphK, finishK];
    this.kernels = [spawnK, ...Array.from({ length: sub }, () => pass).flat()];
  }

  /** Particles queued for the next step (at most spawnMax a step; more are dropped). */
  private queued = 0;
  private velocity = [0, 0, 0];
  /** Adds a particle to the next step's spawn. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    if (this.queued >= this.spawnMax) return;
    const k = this.queued++ * 4;
    this.spawnArray[k] = x; this.spawnArray[k + 1] = y; this.spawnArray[k + 2] = z; this.spawnArray[k + 3] = 1;
    this.velocity = [vx, vy, vz];
  }

  /** Runs one step on the renderer: the queued particles in, then the solver. */
  step(renderer: WebGPURenderer) {
    this.uSpawnN.value = this.queued;
    this.uHead.value = this.head % this.capacity;
    (this.uSpawnV.value as Vector3).fromArray(this.velocity);
    if (this.queued) { const a = this.spawn.value; a.needsUpdate = true; }
    this.head += this.queued;
    this.queued = 0;
    renderer.compute(this.kernels);
  }

  /** For checking: how many buckets hold more particles than they have room for (read back from the GPU; slow, for
   * tests and debugging only), and the fullest. */
  async overflow(renderer: WebGPURenderer) {
    const a = new Uint32Array(await renderer.getArrayBufferAsync(this.bCount.value));
    let over = 0, most = 0;
    for (const c of a) { if (c > SLOTS) over++; if (c > most) most = c; }
    return { over, most, slots: SLOTS };
  }

  /** The liquid as a whole, for knowing when it has come to rest: live particles, mean speed, mean heat and their box
   * (gpu-math's summarise), read back from the GPU: two buffers of 16 bytes a particle, so asked for only now and then. */
  async state(renderer: WebGPURenderer) {
    const [p, v] = await Promise.all([renderer.getArrayBufferAsync(this.pos.value), renderer.getArrayBufferAsync(this.vel.value)]);
    return summarise(new Float32Array(p), new Float32Array(v), this.capacity);
  }

  /** Live particles (the ring's fill: some may have been dropped since). */
  get count() { return Math.min(this.head, this.capacity); }

  dispose() {
    for (const k of this.kernels) k.dispose?.();
    for (const b of this.buffers) b.value?.dispose?.();
  }
}
