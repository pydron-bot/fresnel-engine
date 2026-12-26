cat > /tmp/scratch/o.mjs <<'J'
const W = process.cwd() + '/';
const { createServer } = await import(W + 'node_modules/vite/dist/node/index.js');
const { launchGpuBrowser } = await import(W + 'scripts/headless-gpu.mjs');
const server = await createServer({ configFile: W + 'vite.config.ts', logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
let bad = 0;
for (const [b, tier] of [['webgpu', 'phone'], ['webgpu', 'medium'], ['webgpu', 'high'], ['webgl', 'high']]) {
  const t = Date.now(), browser = await launchGpuBrowser(b === 'webgl' ? 'swiftshader' : 'vulkan'), page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
  page.on('console', (m) => { if ((m.type() === 'error' || /WGSL|shader|device lost/i.test(m.text())) && !/Failed to load resource/.test(m.text())) { bad++; console.log('CON', m.text().slice(0, 600)); } });
  page.setDefaultTimeout(900000);
  try {
    await page.goto(server.resolvedUrls.local[0] + `features/post-optics/index.html?backend=${b}&tier=${tier}`);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 20);
    const r = await page.evaluate(async () => {
      const f = window.__fresnel, l = f.flares, p = f.pipeline.renderer;
      const lum = async () => { const c = document.querySelector('canvas'), o = new OffscreenCanvas(160, 90), x = o.getContext('2d'); await new Promise(requestAnimationFrame); x.drawImage(c, 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / d.length / 0.75; };
      const a = await p.readRenderTargetPixelsAsync(l.strip, 0, 0, l.strip.width, 1), half = (h) => { const e = (h >> 10) & 31, m = h & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024); };
      return { backend: f.stats().backend, frames: f.stats().frames, on: l.active, drawn: l.drawn, seen: Array.from({ length: 3 }, (_, s) => +(a instanceof Uint16Array ? half(a[s * 4]) : a[s * 4]).toFixed(2)), draws: f.stats().draws, light: +(await lum()).toFixed(2) };
    });
    console.log(b, tier, Math.round((Date.now() - t) / 1000) + ' s', JSON.stringify(r)); if (!r.on || r.drawn < 2) bad++;
  } catch (e) { bad++; console.log(b, tier, 'FAILED', e.message.slice(0, 300)); }
  await browser.close();
}
await server.close(); process.exit(bad ? 1 : 0);
J
node /tmp/scratch/o.mjs
