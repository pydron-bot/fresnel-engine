// As an iPhone (no word about memory): one town at a time over a round of roads. Heap, arrays and every GPU byte. Not part of the suite.
import { readFileSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
const route = (process.argv[2] ?? 'city,sterling,palmera').split(','), out = process.argv[3] ?? 'dist-one', shots = process.argv[4];
const server = await preview({ configFile: false, root: '.', build: { outDir: out }, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await launchGpuBrowser('vulkan');
const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1' });
await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined }));
await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => undefined })); let page = await ctx.newPage(); const listen = (page) => { page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' || /in this page/.test(m.text())) console.log('  ·', m.text().slice(0, 230)); });
}; listen(page);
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

const url = (m) => server.resolvedUrls.local[0] + `curbside-city/index.html?map=${m}&backend=webgpu${m === route[0] ? '&play=1' : ''}`;
const here = () => page.evaluate(() => ({ map: window.curbsidePage?.map, sw: window.curbsidePage?.switching, phase: window.curbsideDemo?.crossing?.phase, title: !!document.querySelector('.front-door, #front-door')?.offsetParent, x: Math.round(window.curbsideDemo?.playerPhys?.x ?? 0), z: Math.round(window.curbsideDemo?.playerPhys?.z ?? 0), kept: (localStorage.getItem('curbside.playing') ?? '').slice(0, 60), toast: document.body.innerText.includes('closed the game to free memory') }));
const kill = async () => { const c = await ctx.newCDPSession(page), u = page.url(); c.send('Page.crash').catch(() => {}); await new Promise((r) => page.once('crash', r)); await page.close().catch(() => {}); page = await ctx.newPage(); listen(page); await page.goto(u.replace(/&?play=1/, ''), { waitUntil: 'domcontentloaded' }); return u.slice(-50); };
const up = async (label) => { await page.waitForFunction(() => window.curbsidePage?.map && !window.curbsidePage.switching && window.curbsideDemo?.loop?.isRunning, null, { timeout: 90000, polling: 200 }); await page.waitForTimeout(1500); console.log(label, JSON.stringify(await here())); };
await page.goto(url(route[0]), { waitUntil: 'domcontentloaded' });
// In the middle of a replacement.
await page.evaluate(() => localStorage.removeItem('curbside.takenUp')); await page.goto(url(route[0]), { waitUntil: 'domcontentloaded' }); await up('playing again');
await page.evaluate((to) => { const d = window.curbsideDemo, { xs, zs, ds } = d.crossing.roads.find((r) => r.to === to), k = ds.findIndex((v) => v > -60), len = ds[k] - ds[k - 1], x = (xs[k - 1] - xs[k]) / len, z = (zs[k - 1] - zs[k]) / len; d.teleport(xs[k] + x * (ds[k] + 60) - 3.2 * z, zs[k] + z * (ds[k] + 60) + 3.2 * x, Math.atan2(x, z)); d.playerPhys.vx = x * 19; d.playerPhys.vz = z * 19; }, route[1]);
await page.keyboard.down('KeyW'); for (let k = 0; k < 600; k++) { if (await page.evaluate((to) => window.curbsidePage.switching && location.search.includes('map=' + to), route[1])) break; await page.waitForTimeout(60); }
await page.waitForTimeout(+(process.env.INTO ?? 2500));
console.log('killed on the way', await kill()); await up('opened after that'); if (shots) await page.screenshot({ path: `${shots}/overthere.png` });
await browser.close(); server.httpServer.close(); process.exit(0);
