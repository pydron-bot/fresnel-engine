// node load.mjs OLD NEW BACKEND TIER ROUNDS [THROTTLE]: first start of the City, main (OLD) against the branch (NEW)
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, normalize, resolve } from 'node:path';
const { launchGpuBrowser } = await import(resolve('scripts/headless-gpu.mjs'));
const [, , oldD, newD, backend, tier, rounds, throttle = '1'] = process.argv, all = { old: [], new: [] };
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
for (let r = 0; r < +rounds; r++) for (const which of r % 2 ? ['new', 'old'] : ['old', 'new']) {
  const root = resolve(which === 'old' ? oldD : newD), s = createServer(async (q, a) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { const b = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p)); a.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); a.end(b); } catch { a.writeHead(404).end(); } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' }); page.setDefaultTimeout(400_000);
    page.on('pageerror', (e) => console.log('PAGEERROR', which, e.message.slice(0, 300)));
    const cdp = await page.context().newCDPSession(page); if (+throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +throttle });
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start');
    await page.goto(`http://127.0.0.1:${s.address().port}/index.html?play=1&view=chase&seed=17&tier=${tier}&map=city&backend=${backend}`);
    await page.waitForFunction(() => window.curbsideBootTimings?.length);
    const { profile } = await cdp.send('Profiler.stop');
    const b = await page.evaluate(() => { const b = window.curbsideBootTimings[0]; return { total: Math.round(b.total), notes: b.notes, steps: b.steps.map((s) => [s.step.trim(), Math.round(s.ms)]) }; });
    // All time under a function called prepare (a class's method keeps its name), with whatever it called.
    const kids = new Map(profile.nodes.map((n) => [n.id, n])), ms = new Map(); profile.samples.forEach((id, i) => ms.set(id, (ms.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000));
    const under = (n) => (ms.get(n.id) ?? 0) + (n.children ?? []).reduce((a, c) => a + under(kids.get(c)), 0); let prep = 0;
    const seek = (n, inside) => { const hit = n.callFrame.functionName === 'prepare'; if (hit) prep += under(n); else (n.children ?? []).forEach((c) => seek(kids.get(c))); }; seek(profile.nodes[0]);
    await cdp.send('HeapProfiler.collectGarbage'); const heap = (await cdp.send('Runtime.getHeapUsage')); const gpu = await page.evaluate(() => { const m = window.curbsideDemo.pipeline.renderer.info.memory; return { g: m.geometries, mb: +((m.total ?? 0) / 1048576).toFixed(2), attr: +((m.attributesSize ?? 0) / 1048576).toFixed(2) }; });
    const at = (n) => b.steps.find(([s]) => s === n)?.[1] ?? 0, x = { total: b.total, props: at('asset: props'), waitAssets: at('wait for assets'), prewarm: at('prewarm'), pipelines: b.notes.pipelines, prepareMs: +prep.toFixed(1), heapMB: +(heap.usedSize / 1048576).toFixed(1), buffersMB: +((heap.backingStorageSize ?? 0) / 1048576).toFixed(1), gpuMB: gpu.mb, gpuAttrMB: gpu.attr, geometries: gpu.g };
    all[which].push(x); console.log(which, JSON.stringify(x));
  } finally { await browser.close(); s.close(); }
}
const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1]; for (const k of Object.keys(all.old[0])) console.log(k.padEnd(12), String(mid(all.old.map((x) => x[k]))).padStart(9), '->', mid(all.new.map((x) => x[k]))); process.exit(0);
