import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { readApi } from '../api/surface.mjs';

const base = 'dist-demo/learn';
const index = JSON.parse(readFileSync(join(base, 'index.json'), 'utf8'));
const expected = Object.values(readApi().entries).reduce(
  (sum, entry) => sum + Object.keys(entry.supported).length + Object.keys(entry.experimental).length,
  0,
);
assert.equal(index.rows.length, expected);
const size = gzipSync(readFileSync(join(base, 'index.json'))).length;
assert.ok(size < 180 * 1024, 'Keep the search index under 180 KiB gzip');
const server = await preview({
  configFile: false,
  build: { outDir: 'dist-demo' },
  preview: { host: '127.0.0.1', port: 0 },
});
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/learn/';
const browser = await chromium.launch();
const errors = [];
try {
  const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 750 } });
  page.on('pageerror', (err) => errors.push(err.message));
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflow');
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: join(process.env.ROADMAP_SHOTS, 'learn-' + name + '.png') });
  };
  const opened = Date.now();
  await page.goto(url);
  const query = page.getByRole('searchbox');
  const first = page.locator('.result').first();
  await first.waitFor();
  console.log(
    'Phone viewport first results',
    Date.now() - opened,
    'ms. Index gzip',
    size,
    'bytes.',
    expected,
    'exports.',
  );
  assert.ok((await page.locator('.result').count()) <= 45);
  assert.ok(
    await page.evaluate(
      () => !performance.getEntriesByType('resource').some((r) => /three|core\.json|webgpu\.json/.test(r.name)),
    ),
  );
  await page.locator('#network', { hasText: 'Saved offline' }).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();
  await query.fill('gamepipeline');
  await page.getByLabel('Entry point').selectOption('fresnel-engine');
  await page.getByLabel('API status').selectOption('supported');
  await shot('results');
  await first.tap();
  await page.getByRole('heading', { name: 'GamePipeline', exact: true }).waitFor();
  await shot('detail');
  await page.getByText(/^Members \(/).tap();
  await page
    .locator('details[open]')
    .getByText(/^static create\(/)
    .waitFor();
  await page.locator('#back').tap();
  assert.equal(await query.inputValue(), 'gamepipeline');
  await page.getByText('Clear filters').tap();
  await page.getByLabel('API status').selectOption('experimental');
  await query.fill('gameproject');
  await first.tap();
  await page.getByRole('heading', { name: 'GameProject', exact: true }).waitFor();
  await page.locator('.meta .experimental').waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'GameProject', exact: true }).waitFor();
  await page.locator('#back').tap();
  await page.locator('aside .lesson').tap();
  await page.getByRole('heading', { name: 'Gold Rush' }).waitFor();
  await page.locator('.codebar').getByText('trail.mjs', { exact: true }).waitFor();
  await shot('guide');
  await page.setViewportSize({ width: 740, height: 355 });
  await page.goto(url + '#vehicles/vehicleSpeed');
  await page.getByRole('heading', { name: 'vehicleSpeed', exact: true }).waitFor();
  await shot('landscape');
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(url + '#home');
  await page.locator('.cover').waitFor();
  await shot('desktop');
  await query.fill('radar blip');
  await query.press('Enter');
  await page.getByRole('heading', { name: 'RadarBlip', exact: true }).waitFor();
  await shot('desktop-api');
  await query.fill('does-not-exist');
  await page.getByText(/No matches/).waitFor();
  assert.deepEqual(errors, []);
  console.log('Offline navigation, filters, tutorial, keyboard and deep links passed.');
} finally {
  await browser.close();
  await server.close();
}
