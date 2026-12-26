// Time of the frame's sound step in a police chase, on whatever sources are checked out.
import { createServer } from 'vite'; import { launchGpuBrowser } from './headless-gpu.mjs';
const name = process.argv[2];
const s = await createServer({ server: { port: 5398, host: '127.0.0.1', hmr: false, watch: null }, logLevel: 'error' });
await s.listen(); const base = s.resolvedUrls.local[0];
for (const map of ['city', 'sterling']) {
  const b = await launchGpuBrowser('vulkan', { extraArgs: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 640, height: 300 }, deviceScaleFactor: 0.5, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  p.setDefaultTimeout(300000); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(base + `curbside-city/index.html?play=1&view=chase&tier=phone&seed=17&map=${map}&demo=auto`);
  await p.waitForFunction(() => window.__fresnel?.stats?.().frames > 10);
  await p.touchscreen.tap(320, 150); await p.waitForTimeout(25000);
  await p.evaluate(() => { curbsideDemo.setAutoDemo?.(true); curbsideDemo.setHeat(4); window.__snd = []; });
  const beat = setInterval(() => p.evaluate(() => curbsideDemo.setHeat(4)).catch(() => {}), 10000);
  await p.waitForTimeout(75000); clearInterval(beat);
  console.log(name, map, JSON.stringify(await p.evaluate(() => { const a = window.__snd.map((x) => x[0]).slice(20), n = a.length, sum = a.reduce((x, y) => x + y, 0); const q = [...a].sort((x, y) => x - y); const c = curbsideDemo; return { frames: n, meanMs: +(sum / n).toFixed(4), p95: q[Math.floor(n * 0.95)], max: q[n - 1], audio: window.__snd.at(-1)[1], stars: c.wantedDirector?.stars, voices: window.__kit?.space?.count ?? null }; })));
  await b.close();
}
await s.close();
