// node play.mjs <webgl|webgpu> <label>: Curbside's City on the phone tier with the three.js that is installed.
import { createServer } from 'vite'; import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [backend, label] = process.argv.slice(2);
const server = await createServer({ configFile: 'vite.config.ts', cacheDir: '/tmp/vc-' + label, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } }); await server.listen();
const b = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan'), errs = new Map(), logs = [];
for (const run of ['warm', 1, 2]) {
  const page = await b.newPage({ isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' }), t0 = Date.now();
  const note = (m) => errs.set(m.slice(0, 260), (errs.get(m.slice(0, 260)) || 0) + 1);
  page.on('pageerror', (e) => note('PAGE ' + e.message)); page.on('console', (m) => { const t = m.text(); if (/error|warn/.test(m.type())) note(m.type() + ' ' + t); if (run !== 'warm' && /prewarm|boot/i.test(t)) logs.push(t.slice(0, 300)); });
  try {
    await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=city&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=phone&backend=${backend}`, { timeout: 200000 });
    await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo?.loop.isRunning, null, { timeout: 300000 });
    const s = Date.now() - t0;
    const r = await page.evaluate(async () => { const d = curbsideDemo, p = d.pipeline; d.setAutoDemo?.(true); const t = performance.now(); let n = 0; while (performance.now() - t < 10000) { await new Promise(requestAnimationFrame); n++; } const q = p.perf.snapshot(); return { frames10s: n, draws: p.stats.draws, tris: p.stats.triangles, pipelines: q.pipelines, inPlay: p.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length, boot: window.curbsideBootTimings?.slice?.(-1), heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6) }; });
    console.log(label, backend, run, 'start', (s / 1000).toFixed(1) + 's', JSON.stringify(r).slice(0, 1500));
  } catch (e) { console.log(label, backend, run, 'FAILED', e.message.slice(0, 400)); }
  await page.close();
}
console.log(logs.join('\n')); for (const [m, n] of [...errs].slice(0, 25)) console.log(n + 'x', m); await b.close(); process.exit(0);
