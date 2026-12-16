#!/usr/bin/env node
/**
 * Uniform upload merging check (6.17.1, `src/webgpu/core/uniformUploads.ts`) on a real GPU: `writeBuffer` calls and
 * main-thread ms inside them, and the frame interval, with merging on and off in alternating blocks of frames.
 * WebGPU only (it hooks the device queue). Run after `npm run build:demo` (headed Chromium; on a headless box under
 * `Xvfb :97 & DISPLAY=:97`, VK_ICD=/usr/share/vulkan/icd.d/nvidia_icd.json).
 *
 *   node scripts/uniform-upload-check.mjs [--page=render-lab|curbside-city] [--size=320x180] [--port=4395]
 *     [--blocks=6] [--frames=60] [--query=tier=phone]
 *
 * A small canvas keeps the GPU from being the bottleneck: at a size the GPU can't keep up with, the main thread
 * blocks inside `writeBuffer` waiting for it and the times measure the GPU, not the uploads.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const port = Number(args.port ?? 4395);
const page = args.page ?? 'render-lab';
const [W, H] = (args.size ?? '320x180').split('x').map(Number);
const blocks = Number(args.blocks ?? 6);
const frames = Number(args.frames ?? 60);

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
}
if (!ready) { console.error('vite preview did not start'); stop(); process.exit(1); }
const browser = await chromium.launch({
  executablePath: process.env.CHROME || chromium.executablePath(),
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});
try {
  const pg = await browser.newPage({ viewport: { width: W, height: H } });
  await pg.goto(`http://localhost:${port}/${page}/index.html?${args.query ?? (page === 'curbside-city' ? 'tier=phone' : '')}`, { timeout: 120_000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300_000, polling: 500 });
  await pg.waitForTimeout(3000);
  const r = await pg.evaluate(async ([blocks, frames]) => {
    const f = globalThis.__fresnel;
    const renderer = f.renderer ?? globalThis.curbsideDemo?.pipeline?.renderer;
    const q = renderer.backend.device?.queue;
    if (!q) return { error: 'not WebGPU' };
    const orig = q.writeBuffer.bind(q);
    let calls = 0, ms = 0;
    q.writeBuffer = (...a) => { calls++; const t0 = performance.now(); const x = orig(...a); ms += performance.now() - t0; return x; };
    const acc = { on: { calls: 0, ms: 0, iv: [] }, off: { calls: 0, ms: 0, iv: [] } };
    for (let b = 0; b < blocks; b++) {
      const mode = b % 2 === 0 ? 'off' : 'on';
      f.uniformUploadMerge.enabled = mode === 'on';
      for (let i = 0; i < 10; i++) await new Promise((res) => requestAnimationFrame(() => res()));
      calls = 0; ms = 0;
      let last = performance.now();
      for (let i = 0; i < frames; i++) {
        await new Promise((res) => requestAnimationFrame(() => res()));
        const n = performance.now(); acc[mode].iv.push(n - last); last = n;
      }
      acc[mode].calls += calls; acc[mode].ms += ms;
    }
    f.uniformUploadMerge.enabled = true;
    q.writeBuffer = orig;
    const n = (blocks / 2) * frames;
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return +s[s.length >> 1].toFixed(2); };
    const out = {};
    for (const m of ['off', 'on']) out[m] = { writeCallsPerFrame: Math.round(acc[m].calls / n), writeMsPerFrame: +(acc[m].ms / n).toFixed(2), medianFrameMs: med(acc[m].iv) };
    return out;
  }, [blocks, frames]);
  console.log(`${page} ${W}x${H}`, JSON.stringify(r));
} finally {
  await browser.close();
  stop();
}
