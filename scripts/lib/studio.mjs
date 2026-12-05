// The built studio served and photographed the way the gate does it, shared by scripts/gate.mjs and
// scripts/material.mjs (`shot`) so a material looks the same in both: Vite's preview server over apps/studio/dist,
// Chromium on the software renderer, and a still stage photographed once it says it is ready.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** The studio window: the gate's posters, its look at the studio's own layout (`studio-ui`) and its live checks. */
export const SHOT = { width: 900, height: 640 };
/** The gate's material screenshots: the specimen alone (?solo, no panels) in a window a little taller than SHOT,
 * the camera a quarter closer, so the specimen fills most of the picture and a small regression still shows. */
export const SPECIMEN_SHOT = { width: 900, height: 700, zoom: 1.25 };

/** Serves apps/studio/dist (build it first). Returns its address and a close(). */
export async function serveStudio({ port = 5184 } = {}) {
  const { preview } = await import('vite');
  const server = await preview({ root: join(ROOT, 'apps/studio'), preview: { port, strictPort: false }, logLevel: 'silent' });
  return { url: server.resolvedUrls.local[0], close: () => new Promise((r) => server.httpServer.close(r)) };
}

/** Chromium on the software renderer, so the picture is the same on any machine's graphics card. The last flag gives
 * the page a WebGPU device on the same software renderer (without it headless Chromium offers no adapter and three's
 * WebGPURenderer quietly draws with WebGL2 instead); what WebGL draws is unchanged by it. */
export async function launchBrowser() {
  const { chromium } = await import('playwright');
  return chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });
}

/** What WebGPU the page's browser offers: `{ adapter: false }`, or the adapter's vendor and architecture
 * ("swiftshader" for the gate's software renderer) and whether it is a software (fallback) adapter. */
export async function webgpuOf(page) {
  return page.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter();
    return a ? { adapter: true, vendor: a.info?.vendor ?? '', architecture: a.info?.architecture ?? '', software: !!(a.info?.isFallbackAdapter ?? a.isFallbackAdapter) } : { adapter: false };
  });
}

/** The studio's address for one material held still: `{ m, shape, light, zoom, solo }`, in the gate's order. */
export function stillUrl(base, { m, shape, light = 'studio', zoom, solo }) {
  return `${base}?m=${m}${shape ? `&shape=${shape}` : ''}&light=${light}&still=1${solo ? '&solo=1' : ''}${zoom && zoom !== 1 ? `&zoom=${zoom}` : ''}`;
}

/** Opens a page at a still stage and waits until it has drawn (the studio sets window.__ready), plus a moment. */
export async function openStill(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await page.waitForTimeout(150);
}
