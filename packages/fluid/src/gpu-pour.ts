// `@natural-textures/fluid/gpu`: the pour's liquid on the GPU, opt-in. gpuEngine() makes an engine for createPour's
// `engine` option: position based fluids in compute (gpu-sim.ts, the CPU solver's model and constants) at many more
// particles, drawn by screen-space fluid rendering (gpu-surface.ts) instead of the CPU's marched skin. Without it
// the pour is the CPU's, unchanged. WebGPU only (three's WebGPURenderer, as the stage).
//
// When it runs: the pour hands the engine its fixed steps (90 a second, at most 3 a frame, from the stage's frame
// loop) and the particles each brings; they are queued, and run on the GPU just before the liquid is drawn (the
// surface's onBeforeRender, which has the renderer), then the surface's passes. So a still stage runs the scripted
// pour once, in its first frame, and draws; a stage off screen or stopped draws nothing and steps nothing; disposing
// frees every buffer and target. A lost device: the stage makes a new renderer, and the first frame drawn with it
// runs the scripted pour again from the start (the liquid's state lived on the lost device). Reduced motion: a step
// that brings no new liquid is skipped, so the liquid stands still unless it is being poured (by a press).
// At rest: twice a second, while the liquid is stepped and not being poured, its particles are read back (1.6 MB at
// 50,000) for their mean speed and heat; once gpu-math's atRest says the pool has settled and cooled (mercury and
// honey: some eight to ten seconds after the scripted pour) the engine sleeps: no steps, no read-backs, and the surface's
// passes only when the camera or the view changes. Pouring again wakes it.
//
// Cost: see gpu-sim.ts (14 dispatches a step, 16 for mercury, up to 3 steps a frame) and gpu-surface.ts (2 particle
// passes, 6 blur passes, the surface). To be measured with `npm run fps` / GPU timing; the scripted pour (450 steps) runs in one
// frame when the pour is made, a pause of a fraction of a second at 50,000 particles.
import { motionOff } from '@natural-textures/core';
import type { WebGPURenderer } from 'three/webgpu';
import type { PourEngine, PourEngineMaker } from './pour';
import { GpuSim } from './gpu-sim';
import { GpuSurface } from './gpu-surface';
import { spacingFor, discOffsets, tensionFor, atRest, MERCURY_TENSION, CPU_COUNT, BOX } from './gpu-math';

export interface GpuFluidOptions {
  /** Most particles (default 50,000; particlesFor gives the tier's). */
  particles?: number;
  /** The spheres drawn, in rest spacings (default 0.8). */
  radius?: number;
}

/** True on a software adapter (SwiftShader, the gate's), where the full count would be far too slow. Asked from the
 * WebGPU device when it has started; a pour is often made before it has, so otherwise from a throwaway WebGL context's
 * renderer name (the same software rasteriser serves both in the gate's browser). */
let softGL: boolean | null = null;
export function softwareAdapter(renderer: unknown): boolean {
  const info = (renderer as { backend?: { device?: { adapterInfo?: { isFallbackAdapter?: boolean; architecture?: string; vendor?: string; description?: string } } } })?.backend?.device?.adapterInfo;
  if (info) return !!info.isFallbackAdapter || /swiftshader/i.test(`${info.architecture} ${info.vendor} ${info.description}`);
  if (softGL === null) {
    softGL = false;
    try {
      const gl = typeof document !== 'undefined' ? document.createElement('canvas').getContext('webgl') : null, ext = gl?.getExtension('WEBGL_debug_renderer_info');
      softGL = !!gl && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { softGL = false; }
  }
  return softGL;
}

/** The particle count for a stage: 50,000 on the high tier, the CPU's 1,200 on the low tier or a software adapter. */
export const particlesFor = (stage: { low: boolean; renderer: unknown }) => (stage.low || softwareAdapter(stage.renderer) ? CPU_COUNT : 50000);

interface Step { spawn: number[]; v: [number, number, number] }

export function gpuEngine(o: GpuFluidOptions = {}): PourEngineMaker {
  return ({ viscosity, cohesion, gravity, seed, material, liquid }): PourEngine => {
    const n = Math.max(64, Math.round(o.particles ?? 50000)), spacing = spacingFor(n);
    // (one solver pass per step, as the CPU's; GpuSim's substeps were tried for the small particles and did not steady
    // the thin liquids: see the row's report)
    // (mercury does not wet the dish: pair cohesion draws its pool's edge up into a rim; the others wet it and have none)
    const sim = new GpuSim({ capacity: n, spacing, viscosity, cohesion, gravity, tension: liquid === 'mercury' ? tensionFor(spacing, MERCURY_TENSION) : 0 });
    const surface = new GpuSurface(sim, material, liquid, spacing * (o.radius ?? 0.8));
    // (the same small jitter as the CPU solver's new particles, from the same kind of seed)
    let s = seed, emitted = 0, discs = 0;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
    let spawn: number[] = [], v: [number, number, number] = [0, 0, 0];
    // (steps waiting for the GPU; the first frame's are the scripted pour, kept to run again on a new device)
    let queue: Step[] = [], scripted: Step[] | null = null, renderer: unknown = null;
    // (rest: every 45 steps run (half a second) the liquid's mean speed and heat are read back; once gpu-math's atRest
    // says it has settled the liquid sleeps: no more steps, and the surface's passes only when the camera moves, over
    // the pool's own box. Pouring again, or a new device, wakes it. `turn` tells a late read-back it is out of date.)
    let asleep = false, reading = false, ran = 0, turn = 0;
    const speeds: number[] = [];
    const everywhere = () => { surface.bounds.min.set(BOX.x0, -0.9, BOX.z0); surface.bounds.max.set(BOX.x1, BOX.y1, BOX.z1); };
    const wake = () => { if (asleep || speeds.length) { asleep = false; speeds.length = 0; turn++; everywhere(); } };
    everywhere();
    surface.mesh.onBeforeRender = (r, _scene, camera) => {
      const gl = r as unknown as WebGPURenderer;
      if (r !== renderer) {
        // (a first frame, or a new renderer after a lost device: the scripted pour from the start)
        if (scripted) queue = [...scripted, ...queue];
        else scripted = queue.slice();
        renderer = r;
        sim.head = 0;
        wake();
      }
      const moved = queue.length > 0, fed = queue.some((st) => st.spawn.length > 0);
      for (const st of queue) {
        for (let k = 0; k < st.spawn.length; k += 3) sim.add(st.spawn[k], st.spawn[k + 1], st.spawn[k + 2], st.v[0], st.v[1], st.v[2]);
        sim.step(gl);
      }
      ran += queue.length;
      queue = [];
      if (moved && !fed && !asleep && !reading && ran >= 45) {
        const mine = turn;
        ran = 0; reading = true;
        sim.state(gl).then((st) => {
          reading = false;
          if (mine !== turn || !st.live) return;
          speeds.push(st.speed);
          if (!atRest(speeds, st.heat)) return;
          asleep = true;
          surface.bounds.min.fromArray(st.min); surface.bounds.max.fromArray(st.max);
        }, () => { reading = false; });
      }
      surface.draw(gl, camera, surface.mesh.matrixWorld, moved);
    };
    return {
      spacing,
      object: surface.mesh,
      emit(p, vel, radius) {
        // (a disc square to the stream: two directions across it, as the CPU solver's emit finds them)
        const sp = Math.hypot(...vel) || 1, d = [vel[0] / sp, vel[1] / sp, vel[2] / sp];
        let ax = -d[2], ay = 0, az = d[0];
        if (Math.hypot(ax, ay, az) < 0.1) { ax = 0; ay = d[2]; az = -d[1]; }
        const al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
        const bx = d[1] * az - d[2] * ay, by = d[2] * ax - d[0] * az, bz = d[0] * ay - d[1] * ax, e = spacing * 0.02;
        // (a second disc in the same step, which the fast small-particle stream often asks for, goes a spacing further
        // on: the CPU solver puts both on the spout, where with 50 particles a disc they overlap and burst apart)
        const on = spacing * discs++;
        for (const [a, b] of discOffsets(radius, spacing, emitted * 0.37)) {
          spawn.push(p[0] + ax * a + bx * b + d[0] * on + e * rand(), p[1] + ay * a + by * b + d[1] * on + e * rand(), p[2] + az * a + bz * b + d[2] * on + e * rand());
          emitted++;
        }
        v = [vel[0], vel[1], vel[2]];
        wake();
      },
      step() {
        // (reduced motion: only a step that pours runs, once the scripted pour has been drawn; asleep: none)
        if (!(scripted && (motionOff() || asleep) && !spawn.length)) queue.push({ spawn, v });
        spawn = []; discs = 0;
      },
      frame() {},
      dispose() { turn++; sim.dispose(); surface.dispose(); queue = []; scripted = null; },
    };
  };
}
