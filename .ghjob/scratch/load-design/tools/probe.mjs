// node lt-probe.mjs <dist> <backend> <map> <tier> <lt flags> <out.json>
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [dist, backend, map, tier, lt, out, more = ''] = process.argv.slice(2);
const twins = { same: 0, different: 0 };
const { launchGpuBrowser } = await import(pathToFileURL(resolve('scripts/headless-gpu.mjs')).href);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try { const body = await readFile(join(dist, path)); res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }).end(body); } catch { res.writeHead(404).end(); }
});
await new Promise((d) => server.listen(0, '127.0.0.1', d));
const browser = await launchGpuBrowser();
let code = 0;
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  page.on('pageerror', (e) => console.error('page error:', e.message.slice(0, 300)));
  page.on('console', (m) => { const x = m.text(); if (x.startsWith('[instanceTwins]')) { if (x.includes('DIFFERENT')) { if (twins.different++ < 25) console.log(x.slice(0, 3000)); } else twins.same++; return; } if (m.type() === 'error' || /TSL|prewarm \(/.test(m.text())) console.log(`[${m.type()}]`, m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html?play=1&view=chase&tier=${tier}&map=${map}&seed=17&backend=${backend}&fresneldev=1&lt=${lt}${more}`);
  const t0 = Date.now();
  const cdp = await page.context().newCDPSession(page);
  // What it built is there when the build is over, whether or not the software GPU has caught up.
  await page.waitForFunction(() => window.curbsideBootTimings?.length, null, { timeout: 1500000, polling: 2000 });
  const boot = await page.evaluate(() => window.curbsideBootTimings[0]);
  const report = await page.evaluate(() => window.__loadTrace.report());
  await writeFile(out, JSON.stringify({ backend, map, tier, lt, boot, ...report }));
  if (more) console.log('TWIN CHECK', JSON.stringify(twins));
  console.log(backend, map, tier, lt, `${((Date.now() - t0) / 1000).toFixed(0)} s wall`, JSON.stringify(boot.notes), boot.steps.filter((s) => s.step.includes('prewarm')).map((s) => `${s.step.trim()} ${Math.round(s.ms)}`).join('; '));
} catch (e) { console.error('FAILED', String(e).slice(0, 500)); code = 1; }
await browser.close(); server.closeAllConnections(); server.close();
process.exit(code);
