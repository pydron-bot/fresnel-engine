import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { join, extname, normalize } from 'node:path';
const [dir, out] = process.argv.slice(2);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = createServer(async (q, r) => { try { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); const b = await readFile(join(dir, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await launchGpuBrowser('vulkan');
try {
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?map=lowkey&play=1&view=chase&tier=phone`);
  await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 200000 });
  const at = (to, d, inward) => page.evaluate(([to, d, inward]) => {
    const D = window.curbsideDemo, r = D.crossing.roads.find((x) => x.to === to);
    let k = r.ds.findIndex((v) => v >= d); const ox = r.xs[k - 1] - r.xs[k], oz = r.zs[k - 1] - r.zs[k], l = Math.hypot(ox, oz) * (inward ? -1 : 1);
    const hx = ox / l, hz = oz / l; D.teleport(r.xs[k] - hz * 3.2, r.zs[k] + hx * 3.2, Math.atan2(hx, hz));
  }, [to, d, inward]);
  for (const [n, to, d, inward, h] of [['ahead-day', 'northridge', 312, false, 15], ['ahead-night', 'northridge', 312, false, 23], ['welcome-day', 'city', 72, true, 15]]) {
    await page.evaluate((h) => window.curbsideDemo.setTime(h), h);
    await at(to, d, inward); await page.waitForTimeout(14000); await page.screenshot({ path: `${out}/sign-${n}.png` });
  }
} finally { await b.close(); srv.close(); }
