// The parity page (served by scripts/parity.mjs): evaluates each case's reference GLSL in a bare WebGL2 context and its
// TSL under three's WebGPURenderer, over the same grid, and compares them sample by sample. Results go to
// window.__list, __case and __wgsl, which the driver calls one file or case at a time.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { WebGPURenderer, NodeMaterial, QuadMesh, RenderTarget, FloatType, RGBAFormat, NoBlending, NoToneMapping, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { screenCoordinate, uniform, vec4 } from 'three/tsl';
import type { ParityCase } from '../../packages/core/test/parity/case';

const SIZE = 256;
// uv = pixel centre / 256 * 4 - 2: from -2 to 2 on both axes, row 0 at uv.y = -2 in both readbacks (WebGL reads
// rows from the bottom, where gl_FragCoord.y starts; WebGPU from the top, where its fragment position starts)
const UV_GLSL = 'gl_FragCoord.xy / 256.0 * 4.0 - 2.0';
const uvNode = () => screenCoordinate.xy.div(SIZE).mul(4.0).sub(2.0);

// Case files are loaded one at a time, on request (a lazy glob), so a file that throws on import fails only itself.
const loaders = import.meta.glob('../../packages/core/test/parity/*.parity.ts') as Record<string, () => Promise<{ default: ParityCase[] }>>;
const fileKey = (file: string) => `../../packages/core/test/parity/${file}.parity.ts`;
const loaded = new Map<string, ParityCase[]>();
async function casesOf(file: string) {
  let list = loaded.get(file);
  if (!list) {
    const load = loaders[fileKey(file)];
    if (!load) throw new Error(`no case file ${file}`);
    list = (await load()).default;
    loaded.set(file, list);
  }
  return list;
}

const glslType = (v: number | number[]) => (typeof v === 'number' ? 'float' : `vec${v.length}`);

// ---- the reference: a bare WebGL2 context, one full-screen triangle into an RGBA32F target ----
const canvas = document.createElement('canvas');
canvas.width = canvas.height = SIZE;
const gl = canvas.getContext('webgl2')!;
if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('parity: WebGL2 has no EXT_color_buffer_float');
const tex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, tex);
gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SIZE, SIZE);
const fbo = gl.createFramebuffer();
gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
gl.viewport(0, 0, SIZE, SIZE);
const VERT = '#version 300 es\nvoid main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; gl_Position = vec4(p, 0.0, 1.0); }';

function compile(type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`GLSL: ${gl.getShaderInfoLog(s)}\n${src}`);
  return s;
}

function runGlsl(c: ParityCase): Float32Array {
  const u = c.uniforms ?? {};
  const frag = ['#version 300 es', 'precision highp float;', 'precision highp int;',
    ...Object.entries(u).map(([k, v]) => `uniform ${glslType(v)} ${k};`), c.glsl,
    'out vec4 parityOut;', `void main() { vec2 uv = ${UV_GLSL}; parityOut = ${c.expr}; }`].join('\n');
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`GLSL link: ${gl.getProgramInfoLog(prog)}`);
  gl.useProgram(prog);
  for (const [k, v] of Object.entries(u)) {
    const at = gl.getUniformLocation(prog, k);
    if (typeof v === 'number') gl.uniform1f(at, v);
    else (gl as any)[`uniform${v.length}fv`](at, v);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const out = new Float32Array(SIZE * SIZE * 4);
  gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.FLOAT, out);
  return out;
}

// ---- the TSL: three's WebGPURenderer, a QuadMesh with the case's node into a float RenderTarget ----
// (made once, on the first case: the page serves every case of every file the driver gives it)
let renderer: WebGPURenderer, target: RenderTarget;
async function ready() {
  if (renderer) return;
  renderer = new WebGPURenderer({ antialias: false });
  await renderer.init();
  if (!(renderer.backend as any).isWebGPUBackend) throw new Error('parity: no WebGPU device (WebGPURenderer fell back to WebGL2)');
  renderer.toneMapping = NoToneMapping;
  target = new RenderTarget(SIZE, SIZE, { type: FloatType, format: RGBAFormat, depthBuffer: false });
}

function quadOf(c: ParityCase) {
  const u: Record<string, any> = {};
  for (const [k, v] of Object.entries(c.uniforms ?? {})) {
    u[k] = uniform(typeof v === 'number' ? v : v.length === 2 ? new Vector2(...v) : v.length === 3 ? new Vector3(...v) : new Vector4(...v));
  }
  const material = new NodeMaterial();
  material.fragmentNode = vec4(c.node(uvNode(), u));
  material.blending = NoBlending;
  material.toneMapped = false;
  return new QuadMesh(material);
}

async function runTsl(c: ParityCase): Promise<Float32Array> {
  const quad = quadOf(c);
  renderer.setRenderTarget(target);
  quad.render(renderer);
  renderer.setRenderTarget(null);
  const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE);
  quad.material.dispose();
  return new Float32Array(px.buffer, px.byteOffset, SIZE * SIZE * 4);
}

// ---- comparison, in units of 1/255 ----
function compare(c: ParityCase, a: Float32Array, b: Float32Array) {
  const d = new Float32Array(a.length);
  let max = 0, at = 0;
  for (let i = 0; i < a.length; i++) {
    const e = Math.abs(a[i] - b[i]) * 255;
    d[i] = Number.isNaN(e) ? Infinity : e;
    if (d[i] > max) { max = d[i]; at = i; }
  }
  d.sort();
  const p999 = d[Math.floor(0.999 * (d.length - 1))];
  const tol = c.tolerance ?? { p999: 2, max: 8, reason: '' };
  const s = at >> 2, uv = [((s % SIZE) + 0.5) / 64 - 2, (Math.floor(s / SIZE) + 0.5) / 64 - 2];
  return { name: c.name, max, p999, pass: p999 <= tol.p999 && max <= tol.max, tol, worst: { uv, channel: at & 3, glsl: a[at], tsl: b[at] } };
}

async function wgslOf(c: ParityCase) {
  const quad = quadOf(c) as any;
  renderer.setRenderTarget(target);
  const { fragmentShader } = await renderer.debug.getShaderAsync(quad, quad.camera, quad);
  return fragmentShader;
}

// The driver's calls. Each returns { error } instead of throwing, so one bad case never stops the page.
const guard = async (f: () => Promise<any>) => { try { return await f(); } catch (e: any) { return { error: String(e?.stack ?? e) }; } };
Object.assign(window, {
  // the case names of one file, with whether each states its own bounds
  __list: (file: string) => guard(async () => ({ cases: (await casesOf(file)).map((c) => ({ name: c.name, widened: !!c.tolerance })) })),
  // one case: both sides drawn and compared, with the milliseconds each took
  __case: (file: string, name: string) => guard(async () => {
    const c = (await casesOf(file)).find((x) => x.name === name);
    if (!c) return { error: `no case named ${name}` };
    await ready();
    const t0 = performance.now();
    const a = runGlsl(c);
    const t1 = performance.now();
    const b = await runTsl(c);
    return { result: compare(c, a, b), glslMs: t1 - t0, tslMs: performance.now() - t1 };
  }),
  __wgsl: (file: string, name: string) => guard(async () => {
    const c = (await casesOf(file)).find((x) => x.name === name);
    if (!c) return { error: `no case named ${name}` };
    await ready();
    return { wgsl: await wgslOf(c) };
  }),
  __parityReady: true,
});
