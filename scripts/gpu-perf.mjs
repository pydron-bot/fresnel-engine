#!/usr/bin/env node
/**
 * Real-GPU frame-rate harness (docs/WEBGPU_PERF_INVESTIGATION.md): headed Chromium on the machine's GPU (run on a real
 * display, or `Xvfb :97 & DISPLAY=:97`), measures rAF frame times over a window, optionally after toggling pipeline
 * settings through the `?fresneldev` hook (`globalThis.__fresnelPipeline`).
 *
 *   node scripts/gpu-perf.mjs '<url with ?fresneldev>' '<steps json>' [uncap|vsync]
 *   steps: [{ "name": "base", "seconds": 6 }, { "name": "no AO", "eval": "__fresnelPipeline.set('ao', false)", "settle": 25000 }]
 *   env: CHROME=<chrome binary>, VK_ICD=<vulkan ICD json> (e.g. /usr/share/vulkan/icd.d/nvidia_icd.json)
 *
 * On hive1 (NVIDIA 580 driver) Chromium's VA-API probe crashes the GPU process: hence --disable-features=Vaapi.
 * WebGPU settles slowly after a settings change (a chain rebuild compiles synchronously): give it ~25 s.
 */
import { chromium } from 'playwright';

const [url, stepsJson, uncap = 'uncap'] = process.argv.slice(2);
const steps = JSON.parse(stepsJson);
const args = ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--disable-features=Vaapi,VaapiVideoDecoder'];
if (uncap === 'uncap') args.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || chromium.executablePath(),
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(url);
await page.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 240000 });
await page.waitForTimeout(6000);
const results = [];
for (const st of steps) {
  if (st.eval) await page.evaluate(st.eval);
  await page.waitForTimeout(st.settle ?? 2500);
  const r = await page.evaluate(async ({ seconds, gpu }) => {
    const p = globalThis.__fresnelPipeline;
    const r = p?.renderer;
    const pool = () => r?.backend?.timestampQueryPool?.render;
    const sums = new Map();
    let gpuFrames = 0;
    let gpuTotal = 0;
    if (gpu && r) { try { await r.resolveTimestampsAsync('render'); } catch {} }
    const times = [];
    let last = performance.now();
    const end = last + seconds * 1000;
    let resolving = false;
    await new Promise((done) => {
      const tick = (t) => {
        times.push(t - last);
        last = t;
        if (gpu && r && !resolving) {
          resolving = true;
          const before = new Map(pool()?.timestamps ?? []);
          r.resolveTimestampsAsync('render').then((ms) => {
            resolving = false;
            const ts = pool()?.timestamps;
            if (!ts || !(ms > 0)) return;
            const frames = new Set();
            for (const [uid, v] of ts) {
              const m = uid.match(/^(.*):f(\d+)$/);
              const name = (m ? m[1] : uid).replace(/\d+/g, '#');
              frames.add(m ? m[2] : '0');
              sums.set(name, (sums.get(name) ?? 0) + v);
            }
            gpuFrames += frames.size;
            gpuTotal += ms;
          }, () => { resolving = false; });
        }
        if (t < end) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
    times.shift();
    const sorted = [...times].sort((a, b) => a - b);
    const q = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
    const passes = [...sums].map(([k, v]) => [k, +(v / Math.max(1, gpuFrames)).toFixed(3)]).sort((a, b) => b[1] - a[1]).slice(0, 30);
    return {
      fps: +(times.length / (times.reduce((a, b) => a + b, 0) / 1000)).toFixed(1),
      p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2),
      stats: globalThis.__fresnel.stats(),
      gpuFrames, gpuMsPerFrame: gpuFrames ? +(gpuTotal / gpuFrames).toFixed(2) : null, passes,
    };
  }, { seconds: st.seconds ?? 8, gpu: !!st.gpu });
  results.push({ name: st.name, ...r });
  console.log(JSON.stringify({ name: st.name, ...r }));
}
if (errors.length) console.log('errors', errors.length, errors.slice(0, 5).join(' | '));
await browser.close();
