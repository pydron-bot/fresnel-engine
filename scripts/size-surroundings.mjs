import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const [name, path] of [
    ['town', 'features/buildings/index.html?style=town&noon'],
    ['city', 'curbside-city/index.html?detail=1&sport=1&map=city&seed=17&hour=13'],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    page.on('pageerror', (e) => console.error(e));
    await page.goto(server.resolvedUrls.local[0] + path + '&tier=phone&backend=webgl');
    await page.waitForFunction(() => window.__district?.ready || window.__fresnel?.stats?.().frames >= 12, null, {
      timeout: 120000,
    });
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 91 });
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
