// @natural-textures/core/timing: the stage's GPU time per frame, read from WebGPU timestamp queries. Off unless a
// page asks for it; nothing of it is in the base entry, which keeps only a hook (setStageTiming in stage.ts).
//
//   useTiming();                                   // once, before or after the stage is made
//   const stage = createStage(el, { timing: true }); // then stage.gpuMs
//
// Without useTiming(), `timing: true` still asks three for the queries but nothing reads them, and gpuMs stays null.
//
// What a pass's two timestamps are, as measured on Apple's GPU (Metal, a tile-based renderer): the first is written
// when the pass's vertex work starts, which is as soon as the frame is handed over, and the second when its pixels are
// finished, which waits behind every frame queued before it. So end minus begin is not what the pass cost: it is how
// long the frame was in the queue. On a page drawing as fast as it can that is one frame period for burlap and eleven
// for antique-brass (47 ms a pass at 250 frames a second), and a frame's passes cover the same stretch of time, so
// adding them counts it once per pass (a frame here has three: the sum read three times too high). The longest pass,
// which this file used to report, is the queue's depth and nothing else.
//
// What can be trusted is when passes end and whether the GPU was doing anything of ours in between. So the reading is
// the time during which at least one of our passes was under way, per frame, over a run of frames (frameGpuMs below).
// With the GPU kept busy that is exactly the time from one frame's end to the next, the GPU's own frame period, however
// deep the queue; with gaps between frames (a page held to the screen's rate, or held up by its own script) the gaps
// are left out and it is what the frames cost. It still includes any time another program had the GPU while a pass of
// ours was waiting: timestamps cannot tell that apart.
import type { WebGPURenderer } from 'three/webgpu';
// (from the base entry, so the stage stays in its file: imported from stage.ts, it would be split into a chunk of its own)
import { setStageTiming } from '../index';

/** One timed pass: the frame it belongs to, its two timestamps in milliseconds, and whether it is a compute pass. */
export type TimedPass = { frame: number; begin: number; end: number; compute?: boolean };

/** How many frames a reading needs: the first only marks where the measured stretch starts, the rest are measured. */
export const TIMING_FRAMES = 8;

// The total length covered by a set of [begin, end] stretches, each counted once where they overlap.
function covered(spans: [number, number][]): number {
  spans.sort((a, b) => a[0] - b[0]);
  let sum = 0, to = -Infinity;
  for (const [b, e] of spans) { if (e > to) { sum += e - Math.max(b, to); to = e; } }
  return sum;
}

/** The GPU milliseconds a frame, from the passes of a run of frames: the time during which at least one pass was under
 * way, counted from the end of the run's first frame (so what was queued before the run is left out), divided by the
 * frames after the first. `render` is the time covered by render passes, `compute` the time only compute passes
 * covered, so the two add up to the whole; `frames` is how many frames were measured. Null with fewer than two frames.
 * Passes with a missing or backward timestamp (a query the GPU never wrote) are left out. */
export function frameGpuMs(passes: TimedPass[]): { render: number; compute: number; frames: number } | null {
  const good = passes.filter((p) => p.begin > 0 && p.end >= p.begin);
  const ids = new Set(good.map((p) => p.frame));
  if (ids.size < 2) return null;
  const first = Math.min(...ids);
  let from = -Infinity;
  for (const p of good) if (p.frame === first && p.end > from) from = p.end;
  const spans = (which: (p: TimedPass) => boolean) => good.filter((p) => p.frame !== first && p.end > from && which(p)).map((p): [number, number] => [Math.max(p.begin, from), p.end]);
  const n = ids.size - 1, all = covered(spans(() => true)), render = covered(spans((p) => !p.compute));
  return { render: render / n, compute: (all - render) / n, frames: n };
}

// What this file uses of three's timestamp query pool and of WebGPU (three's types do not show the pool, and the
// project has no WebGPU type package).
type Pool = { querySet: unknown; queryOffsets: Map<string, number>; currentQueryIndex: number; isDisposed: boolean };
type Buf = { mapAsync(mode: number): Promise<void>; getMappedRange(): ArrayBuffer; unmap(): void; destroy(): void };
type Device = {
  createBuffer(d: { size: number; usage: number }): Buf;
  createCommandEncoder(): { resolveQuerySet(set: unknown, first: number, count: number, to: Buf, at: number): void; copyBufferToBuffer(a: Buf, ao: number, b: Buf, bo: number, n: number): void; finish(): unknown };
  queue: { submit(c: unknown[]): void };
};
// (GPUBufferUsage's MAP_READ, COPY_SRC, COPY_DST and QUERY_RESOLVE, and GPUMapMode.READ: fixed by the WebGPU standard)
const MAP_READ = 1, COPY_SRC = 4, COPY_DST = 8, QUERY_RESOLVE = 512;

/** Reads the frames timed since the last reading: their GPU milliseconds a frame (frameGpuMs), or null when fewer than
 * TIMING_FRAMES frames are waiting (they are left to gather; the stage keeps its last reading) or nothing is measured.
 * The pools' raw timestamps are read here and not through three's resolveTimestampsAsync, which keeps only each pass's
 * end minus begin. The render and the compute pool are taken at the same moment and their timestamps are of one clock.
 * Timestamps of two readings are not compared with each other: the browser rescales the clock now and then, which
 * moves every value by seconds. The two small buffers a reading needs are made for it and destroyed after it, so
 * nothing is left on the GPU when the stage goes. A reading answers some frames later. */
export async function readGpuMs(r: WebGPURenderer): Promise<{ render: number; compute: number; frames: number } | null> {
  const backend = (r as unknown as { backend: { device: Device; timestampQueryPool: Record<string, Pool | null | undefined> } }).backend;
  const pools = [backend.timestampQueryPool.render, backend.timestampQueryPool.compute].filter((p): p is Pool => !!p && !p.isDisposed && p.currentQueryIndex > 0);
  const frameOf = (uid: string) => Number(uid.slice(uid.lastIndexOf(':f') + 2));
  const frames = new Set<number>();
  for (const p of pools) for (const uid of p.queryOffsets.keys()) frames.add(frameOf(uid));
  if (frames.size < TIMING_FRAMES) return null;
  const device = backend.device, passes: TimedPass[] = [];
  await Promise.all(pools.map(async (pool) => {
    // (as three's own resolve does: the pool is emptied first, so the frames drawn meanwhile start it again from 0)
    const offsets = [...pool.queryOffsets], count = pool.currentQueryIndex, size = count * 8;
    pool.currentQueryIndex = 0; pool.queryOffsets.clear();
    const resolved = device.createBuffer({ size, usage: QUERY_RESOLVE | COPY_SRC }), result = device.createBuffer({ size, usage: COPY_DST | MAP_READ });
    try {
      const enc = device.createCommandEncoder();
      enc.resolveQuerySet(pool.querySet, 0, count, resolved, 0);
      enc.copyBufferToBuffer(resolved, 0, result, 0, size);
      device.queue.submit([enc.finish()]);
      await result.mapAsync(MAP_READ);
      const ns = new BigUint64Array(result.getMappedRange());
      for (const [uid, at] of offsets) passes.push({ frame: frameOf(uid), begin: Number(ns[at]) / 1e6, end: Number(ns[at + 1]) / 1e6, compute: uid.startsWith('c:') });
      result.unmap();
    } finally { resolved.destroy(); result.destroy(); }
  }));
  return frameGpuMs(passes);
}

/** Lets every stage made with `timing: true` read its GPU time (stage.gpuMs); `false` stops it. */
export function useTiming(on = true) { setStageTiming(on ? readGpuMs : null); }
