// Use the whole site so the iframe can start a real game.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const server = await preview({
  configFile: false,
  build: { outDir: 'dist-demo' },
  preview: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0] + 'docs/frame.html');
  const run = page.locator('.inline-scene button').first();
  assert.equal(await page.locator('iframe').count(), 0);
  await run.click();
  const scene = page.frameLocator('.inline-scene iframe');
  await scene.locator('canvas').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);
  if (process.env.DOCS_SHOTS) await page.screenshot({ path: join(process.env.DOCS_SHOTS, 'in-page.png') });
  await run.click();
  assert.equal(await page.locator('iframe').count(), 0);
  await run.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await run.waitFor({ state: 'hidden' });
  await page.locator('iframe').waitFor({ state: 'detached' });
  assert.ok(await page.locator('.card').first().isVisible());
  assert.deepEqual(errors, []);
  console.log('Frame Lab started on demand, stopped and released on resize.');
} finally {
  await browser?.close();
  server.httpServer.close();
}
