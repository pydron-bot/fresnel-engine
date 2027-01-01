import assert from 'node:assert/strict';
import { join } from 'node:path';
import { preview, createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await server.listen();
  browser = await launchGpuBrowser();
  for (const phone of [false, true]) {
    const device = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 790 },
      hasTouch: phone,
      isMobile: phone,
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const slug of ['rooms', 'towns']) {
      await page.goto(server.resolvedUrls.local[0] + 'features/index.html');
      await page.getByRole('searchbox').fill('diner');
      const cards = page.locator('#list a');
      await cards.filter({ hasText: 'A town at Exit 195' }).waitFor();
      await cards.filter({ hasText: 'Rooms from rules' }).waitFor();
      if (slug === 'rooms' && process.env.ROADMAP_SHOTS)
        await page.screenshot({ path: join(process.env.ROADMAP_SHOTS, device + '-catalog.png') });
      const link = page.locator('#list a[href="./' + slug + '/index.html"]');
      await link[phone ? 'tap' : 'click']();
      if (slug === 'rooms') await page.locator('#next', { hasText: '17' }).waitFor({ timeout: 60000 });
      else await page.locator('body[data-view="above"] canvas').waitFor({ timeout: 60000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
      assert.deepEqual(errors, []);
      console.log(device, slug, 'opened from the filtered catalog');
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
