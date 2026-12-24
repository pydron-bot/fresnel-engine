// node pics.mjs <dist> <backend> <map> <flags...>: the high tier's pictures with each set of flags against the first set's.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const at = (p) => pathToFileURL(resolve(p)).href;
const [dist, backend, map, ...sets] = process.argv.slice(2);
const { launchGpuBrowser } = await import(at('scripts/headless-gpu.mjs'));
const { serve, open } = await import(at('scripts/visual/run.mjs'));
const { compare } = await import(at('scripts/visual/compare.mjs'));
const { grab, reseed, step } = await import(at('scripts/visual/still.mjs'));
const server = await serve(dist);
const browser = await launchGpuBrowser();
const first = new Map();
for (const lt of sets) {
  const t0 = Date.now();
  const scene = { path: 'curbside-city/index.html', query: `map=${map}&tier=high&play=1&fresneldev=1&lt=${lt}`, ready: () => window.__fresnel?.stats?.().frames >= 1 };
  const { page, errors, close } = await open(browser, server.url, scene, backend, { before: (p) => p.on('console', (m) => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); }) });
  await reseed(page);
  const shot = async (name) => {
    if (process.env.COUNT) console.log('PIC   ', lt || 'base', name, 'random numbers drawn since', await page.evaluate(() => window.__drawn?.n));
    const p = await grab(page, 480);
    if (p.backend !== backend) throw new Error(`${p.backend} drew this`);
    let sum = 0; for (const v of p.data) sum += v;
    if (!first.has(name)) { first.set(name, p); console.log('PIC', backend, map, lt || 'base', name, 'kept, mean', (sum / p.data.length).toFixed(1)); return; }
    const a = first.get(name), r = compare(a, p, {}); let worst = 0, off = 0;
    for (let i = 0; i < p.data.length; i++) { const d = Math.abs(a.data[i] - p.data[i]); worst = Math.max(worst, d); off += d; }
    console.log('PIC', backend, map, lt || 'base', name, 'area', r.area.toFixed(5), 'block', r.block.toFixed(3), 'mean byte difference', (off / p.data.length).toFixed(4), 'worst', worst);
  };
  const view = async (v) => {
    await page.evaluate((x) => window.__fresnelPipeline.set('view', x), v);
    // The game does a little on every frame: the same number of them, however long the new chain takes to build.
    await step(page, 2, 0);
    let waited = 0;
    while (await page.evaluate(() => window.__fresnelPipeline.applying)) { await page.waitForTimeout(250); if (++waited > 1200) throw new Error('never applied'); }
    // Building draws random numbers too (three's uuids): the game goes on from the same one.
    if (process.env.RESEED) await reseed(page);
    if (process.env.COUNT) await page.evaluate((extra) => {
      if (!window.__drawn) { const own = Math.random; window.__drawn = { n: 0 }; Math.random = () => { window.__drawn.n++; return own(); }; }
      window.__drawn.n = 0;
      if (extra) Math.random();
    }, lt.includes('extra'));
    await step(page, 6);
  };
  await page.evaluate(() => { const g = window.curbsideDemo; g.setHeat(0); g.setWeather('clear'); g.setTime(16); g.setCameraMode('chase'); g.setAutoDemo(true); });
  await step(page, 45); await shot('driving, day');
  await page.evaluate(() => { const g = window.curbsideDemo; g.setWeather('rain'); g.setTime(21); });
  await step(page, 45); await shot('driving, wet night');
  for (const v of ['velocity', 'normals', 'roughness', 'final']) { await view(v); await shot(`view ${v}`); }
  if (process.env.LATER) for (const n of [6, 12, 24, 48]) { if (process.env.EACH) { await reseed(page); await page.evaluate(() => void (window.__drawn && (window.__drawn.n = 0))); } await step(page, n); await shot(`view final, ${n} frames later still`); }
  console.log('PIC', lt || 'base', 'page errors', errors.length, errors.slice(0, 3).join('; '), ((Date.now() - t0) / 1000).toFixed(0), 's');
  await close();
}
await browser.close(); await server.close();
