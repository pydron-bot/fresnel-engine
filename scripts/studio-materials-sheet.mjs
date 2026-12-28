import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
const browser = await launchGpuBrowser();
try {
  await server.listen();
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 1800));
  });
  page.on('pageerror', (e) => console.error(e));
  await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
  const url = await page.evaluate(async () => (await import('/studio/shell/swatch.ts')).draw());
  if (!url.startsWith('data:image/webp;base64,')) throw Error('Atlas render failed');
  writeFileSync('examples/studio/shell/finishes.webp', Buffer.from(url.split(',')[1], 'base64'));
} finally {
  await browser.close();
  await server.close();
}
