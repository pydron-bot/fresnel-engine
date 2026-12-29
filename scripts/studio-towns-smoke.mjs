import assert from 'node:assert/strict';
import { createServer, preview } from 'vite';
import { chromium } from 'playwright';
import { join } from 'node:path';
const prod = process.argv.includes('--preview');
const local = { port: 0, host: '127.0.0.1' };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await server.listen();
  browser = await chromium.launch();
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 990 },
      hasTouch: phone,
      isMobile: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls.local[0] + 'town-study/index.html');
    const maps = page.locator('figure');
    await maps.nth(2).waitFor();
    const first = await maps.first().boundingBox(),
      last = await maps.last().boundingBox();
    assert.ok(phone ? last.y >= first.y + 2 * first.height : last.x >= first.x + 2 * first.width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const start = await maps.allTextContents();
    assert.equal(new Set(start).size, 3);
    for (const map of await maps.all()) assert.ok((await map.locator('circle').count()) > 11);
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({
        path: join(process.env.ROADMAP_SHOTS, (phone ? 'phone' : 'desktop') + '-towns.png'),
        fullPage: true,
      });
    const act = (id) => page.locator(id)[phone ? 'tap' : 'click']();
    await act('#next');
    assert.notDeepEqual(await maps.allTextContents(), start);
    await act('#reset');
    assert.deepEqual(await maps.allTextContents(), start);
    assert.deepEqual(errors, []);
    console.log(phone ? 'Touch' : 'Desktop', start.map((s) => s.trim().split('\n')[0]).join(' / '));
    await page.close();
  }
} finally {
  await browser?.close();
  if (prod) server.httpServer.close();
  else await server.close();
}
