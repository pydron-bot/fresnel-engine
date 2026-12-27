// The tour of docs/roadmap/planet.md in steps: up from the beach, a look at the ball, down into the city at dusk, up again.
import { preview } from 'vite';
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
const [, , tier, w, h, backend = 'webgl'] = process.argv;
const server = await preview({ configFile: false, build: { outDir: 'dist-demo' }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
page.on('pageerror', (e) => console.log('ERROR', e.message.slice(0, 200)));
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/features/planet/index.html?tier=${tier}&auto=0${backend === 'webgl' ? '&backend=webgl' : ''}`);
await page.waitForFunction(() => globalThis.__fresnel?.stats().frames > 1, null, { timeout: 400_000 });
const out = await page.evaluate(async () => {
  const f = globalThis.__fresnel, most = {}, note = (s, where) => { for (const k of ['draws', 'all', 'triangles', 'standing', 'squares', 'pictures']) if (!(s[k] <= most[k]?.[0])) most[k] = [s[k], where, Math.round(s.altitude)]; };
  f.hold(true);
  const end = performance.now() + 700_000; let n = 0;
  const go = async (what, seconds, dt) => { for (let t = 0; t < seconds && performance.now() < end; t += dt) { note(f.go(dt), what); n++; if (n % 4 === 0) await new Promise((r) => setTimeout(r)); } };
  f.takeOff(); await go('up', 18, 0.2);
  await go('ball', 2, 0.5);
  f.visit('city'); await go('down to the city', 24, 0.2);
  f.takeOff(); await go('up again', 18, 0.2);
  return { n, ran: performance.now() < end, most, last: f.stats() };
});
console.log(tier, w, h, backend, JSON.stringify(out));
await browser.close(); await server.close();
