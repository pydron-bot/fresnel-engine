// Stills in software rendering: node shoot.mjs out-dir view[,view] [extra=query&...]. Its own browser, closed at the end.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import config, { ENGINE, MODULES } from './vite.config.mjs';
const { createServer } = await import(pathToFileURL(MODULES + '/vite/dist/node/index.js').href);
const { gpuLaunchOptions } = await import(pathToFileURL(ENGINE + '/scripts/headless-gpu.mjs').href);
const { chromium } = createRequire(MODULES + '/')('playwright');
const [out, views, extra = ''] = process.argv.slice(2), size = (process.env.SIZE ?? '960x540').split('x').map(Number);
mkdirSync(out, { recursive: true });
const server = await createServer(config); await server.listen();
const browser = await chromium.launch(gpuLaunchOptions('vulkan'));
try {
  for (const view of views.split(',')) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    page.on('pageerror', (e) => console.log('ERROR', e.message)); page.on('console', (m) => { if (m.type() !== 'debug' && !/vite/.test(m.text())) console.log(m.type(), m.text().slice(0, 900)); });
    const t = Date.now();
    await page.goto(`${server.resolvedUrls.local[0]}?view=${view}&${extra}`);
    await page.waitForFunction(() => window.nightDone, null, { timeout: 170000 });
    console.log(view, Date.now() - t, 'ms', JSON.stringify(await page.evaluate(() => window.nightDone)));
    await page.screenshot({ path: `${out}/${view}${process.env.TAG ?? ''}.png` });
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
