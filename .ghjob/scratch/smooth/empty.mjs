// Which materials draw nothing (a count of 0), on WebGPU: node empty.mjs --maps=city,lowkey --tier=phone
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const root = resolve(args.dir ?? 'dist-demo');
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try { const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await launchGpuBrowser('vulkan');
try {
  for (const map of (args.maps ?? 'city,sterling,lowkey,northridge').split(',')) {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    page.on('pageerror', (e) => console.log('[page error]', e.message));
    page.on('console', (m) => { if (/draw/i.test(m.text())) console.log('[console]', m.text().slice(0, 200)); });
    await page.addInitScript(() => {
      window.__empty = {};
      for (const [P, kind] of [[window.GPURenderPassEncoder, 'pass'], [window.GPURenderBundleEncoder, 'bundle']]) {
        const p = P.prototype, set = p.setPipeline;
        p.setPipeline = function (x) { this.__at = x.label; return set.call(this, x); };
        for (const name of ['draw', 'drawIndexed']) {
          const was = p[name];
          p[name] = function (n, inst = 1, ...rest) {
            if (n === 0 || inst === 0) {
              const k = `${window.curbsideDemo?.loop?.isRunning ? 'play' : 'boot'} ${kind} ${name}(${n}, ${inst}) ${this.__at} in ${this.label || 'unnamed pass'}`;
              window.__empty[k] = (window.__empty[k] ?? 0) + 1;
            }
            return was.call(this, n, inst, ...rest);
          };
        }
      }
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/curbside-city/index.html?map=${map}&play=1&tier=${args.tier ?? 'phone'}${args.query ? '&' + args.query : ''}`, { timeout: 120000 });
    await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning, null, { timeout: 600000, polling: 250 });
    await sleep(6000);
    console.log(`== ${map} ${args.tier}`, JSON.stringify(await page.evaluate(() => window.__empty), null, 1));
    await page.close();
  }
} finally { await browser.close(); server.close(); }
