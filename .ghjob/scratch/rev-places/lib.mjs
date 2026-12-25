import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const W = process.env.WT || '/home/runner/work/fresnel-engine/fresnel-engine';
export const DIST = process.env.DIST || '/tmp/scratch/rev-places/dist';
const { launchGpuBrowser } = await import(`${W}/scripts/headless-gpu.mjs`);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
export async function boot({ map, backend, tier, extra = '', init }) {
  const srv = createServer(async (q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    try { const b = await readFile(join(DIST, p.endsWith('/') ? p + 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p)] ?? (p.endsWith('/') ? 'text/html' : 'application/octet-stream') }); r.end(b); } catch { r.writeHead(404); r.end(); }
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const phone = tier === 'phone', errors = [];
  const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
  const page = await browser.newPage(phone ? { isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(400000);
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message.slice(0, 400)); });
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) { errors.push(m.text().slice(0, 200)); console.log('CONSOLE', m.text().slice(0, 400)); } });
  page.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
  if (init) await page.addInitScript(init);
  const t = Date.now();
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?map=${map}&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=${tier}&backend=${backend}${extra}`);
  await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
  console.log(`${map} ${backend} ${tier}: booted in ${((Date.now() - t) / 1000) | 0} s`);
  return { page, errors, close: async () => { await browser.close(); srv.close(); } };
}
export const frames = (page, n) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await new Promise(requestAnimationFrame); }, n);
