cat > scripts/leak.mjs <<'EOLEAK'
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';
const root = process.argv[2];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = createServer(async (q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { const b = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404).end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
let bad = 0;
try {
  const context = await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 0.5, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => { bad++; console.log('pageerror', e.message); });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html?map=city&play=1&tier=phone&hour=14`, { timeout: 120000 });
  await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600000, polling: 500 });
  const cdp = await context.newCDPSession(page);
  const look = async (what) => {
    for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(500); }
    const s = await page.evaluate(() => {
      const perf = window.curbsideDemo.pipeline.perf, kept = Object.keys(localStorage).filter((k) => k.startsWith('fresnel.session')).map((k) => JSON.parse(localStorage[k]));
      return { ears: perf.frameListeners.length, hitchEars: perf.hitchListeners.length, mb: Math.round(performance.memory.usedJSHeapSize / 1048576), kept: kept.map((k) => ({ closed: k.closed, towns: [...new Set((k.report.spots ?? []).map((s) => s.map))], seconds: k.report.total.seconds })) };
    });
    console.log(what, JSON.stringify(s));
    if (s.ears !== 1 || s.hitchEars !== 1 || s.kept.some((k) => k.towns.some((t) => t !== 'city'))) { bad++; console.log('  FAILED'); }
    return s;
  };
  await page.waitForTimeout(35000);
  await look('before');
  for (let round = 1; round <= 5; round++) {
    const at = await page.evaluate(() => new Promise((done, fail) => {
      const demo = window.curbsideDemo, road = demo.crossing.roads.find((r) => r.to === 'sterling');
      const k = road.ds.findIndex((d) => d > 20), t0 = Date.now();
      const x = road.xs[k], z = road.zs[k], yaw = Math.atan2(road.xs[k - 1] - x, road.zs[k - 1] - z);
      const tick = () => {
        const next = window.curbsidePage.next;
        const w = next?.work ?? {};
        if ('HUD: buttons' in w) { window.curbsidePage.letGo(); demo.teleport(0, 0); return done({ map: next.map, state: next.state, progress: next.progress, last: Object.keys(w).at(-1) }); }
        if (Date.now() - t0 > 300000) return fail(new Error(JSON.stringify([next?.state, next?.progress, Object.keys(w).slice(-3), x, z])));
        demo.teleport(x, z, yaw);
        setTimeout(tick, 30);
      };
      tick();
    }));
    console.log(`round ${round}: let go at`, JSON.stringify(at));
    await page.waitForTimeout(round === 5 ? 35000 : 8000);
    await look(`after ${round}`);
  }
} finally { await browser.close(); server.close(); }
process.exit(bad ? 1 : 0);
EOLEAK
npx vite build --config vite.curbside.config.ts --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
timeout 1200 node scripts/leak.mjs /tmp/head 2>&1 | cut -c1-400; exit ${PIPESTATUS[0]}
