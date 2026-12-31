// As an iPhone (no word about memory): one town at a time over a round of roads. Heap, arrays and every GPU byte. Not part of the suite.
import { readFileSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
const route = (process.argv[2] ?? 'city,sterling,palmera').split(','), out = process.argv[3] ?? 'dist-one', shots = process.argv[4];
const server = await preview({ configFile: false, root: '.', build: { outDir: out }, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await launchGpuBrowser('vulkan');
const page = await browser.newPage({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1' });
page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' || /in this page/.test(m.text())) console.log('  ·', m.text().slice(0, 230)); });
page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log('  page opened', f.url().slice(-60)); });
const src = readFileSync(new URL('./gpu.mjs', import.meta.url), 'utf8');
await page.addInitScript(`(${src.slice(src.indexOf('addInitScript(') + 14, src.indexOf('\n});\nconst cdp') + 2)})()`);
await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined }));
const cdp = await page.context().newCDPSession(page), mb = (v) => (v / 1048576).toFixed(0);
let top = 0, best = null, sampling = false;
const read = async () => { const h = await cdp.send('Runtime.getHeapUsage'), g = await page.evaluate(() => ({ tex: __gpu.tex, buf: __gpu.buf, lost: __gpu.lost })); return { ...h, ...g, all: h.usedSize + h.backingStorageSize + g.tex + g.buf }; };
const line = (l, m) => console.log(`${l}: heap ${mb(m.usedSize)} + arrays ${mb(m.backingStorageSize)} | gpu textures ${mb(m.tex)} buffers ${mb(m.buf)} (never destroyed ${mb(m.lost)}) | all ${mb(m.all)} MiB, peak on the way ${mb(top)}${best ? ` = heap ${mb(best.usedSize)} + arrays ${mb(best.backingStorageSize)} + tex ${mb(best.tex)} + buf ${mb(best.buf)}` : ''}`);
setInterval(async () => { if (sampling) try { if (process.env.GC) await cdp.send('HeapProfiler.collectGarbage'); const m = await read(); if (m.all > top) { top = m.all; best = m; } } catch {} }, 700);
const settled = async (map) => {
  await page.waitForFunction((m) => window.curbsidePage?.map === m && !window.curbsidePage.switching && window.curbsideDemo?.loop?.isRunning, map, { timeout: 200000, polling: 200 });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { document.title = 'x'; });
  if (shots) await page.screenshot({ path: `${shots}/one-${map}.png` });
  await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(500);
};
await page.goto(server.resolvedUrls.local[0] + `curbside-city/index.html?map=${route[0]}&play=1&backend=webgpu`, { waitUntil: 'domcontentloaded' });
sampling = true; await settled(route[0]); line('settled ' + route[0], await read());
for (let i = 1; i < route.length; i++) {
  const to = route[i]; top = 0;
  console.log('driving to', to, await page.evaluate((to) => {
    const d = window.curbsideDemo, { xs, zs, ds } = d.crossing.roads.find((r) => r.to === to), k = ds.findIndex((v) => v > -60), len = ds[k] - ds[k - 1], x = (xs[k - 1] - xs[k]) / len, z = (zs[k - 1] - zs[k]) / len;
    d.teleport(xs[k] + x * (ds[k] + 60) - 3.2 * z, zs[k] + z * (ds[k] + 60) + 3.2 * x, Math.atan2(x, z)); d.playerPhys.vx = x * 19; d.playerPhys.vz = z * 19;
    return [d.pipeline.tier, d.crossing.phase].join(' ');
  }, to));
  await page.keyboard.down('KeyW'); const t0 = Date.now(); let seen = '';
  for (;;) { const s = await page.evaluate(() => [window.curbsidePage?.map, window.curbsidePage?.switching, window.curbsideDemo?.crossing?.phase, window.curbsidePage?.next?.map ?? '-'].join(' ')).catch(() => 'gone'); if (s !== seen) console.log('  ', ((Date.now() - t0) / 1000).toFixed(1), (seen = s)); if (s.startsWith(to + ' ')) break; if (Date.now() - t0 > 150000) { console.log('STUCK'); process.exit(1); } if (shots && s.includes('true')) await page.screenshot({ path: `${shots}/mist-${to}.png` }).catch(() => {}); await page.waitForTimeout(150); }
  await page.keyboard.up('KeyW'); await settled(to); line('settled ' + to, await read());
}
await browser.close(); server.httpServer.close(); process.exit(0);
