// Reproduce the paired bot matches in the weapon tuning guide.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const out = process.env.ROADMAP_SHOTS || mkdtempSync(join(tmpdir(), 'studio-pages-'));
mkdirSync(out, { recursive: true });
const host = await createServer({
  configFile: 'vite.config.ts',
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await host.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 945 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(host.resolvedUrls.local[0] + 'tethered/lab.html');
  await page.selectOption('#f-map', 'rift');
  for (const [id, value] of Object.entries({ size: 3, len: 60, n: 2, seed: 1, workers: 1 }))
    await page.fill('#f-' + id, String(value));
  await page.selectOption('#f-ta', 'none');
  await page.check('#f-ab');
  await page.selectOption('#f-tb', 'json');
  await page.fill('#f-jb', '{"carbine.refire":0.15}');
  await page.click('#b-run');
  await page.waitForFunction(() => document.querySelector('#p-text').textContent.includes('done'), null, {
    timeout: 180000,
  });
  console.log(await page.textContent('#p-text'), (await page.innerText('#results')).slice(0, 500));
  await page.screenshot({ path: join(out, 'paired.png') });
  const [f] = await Promise.all([page.waitForEvent('download'), page.click('#b-json')]);
  await f.saveAs(join(out, 'paired.json'));
  const report = JSON.parse(readFileSync(await f.path(), 'utf8'));
  assert.deepEqual(report.config.seeds, [1, 2]);
  assert.deepEqual(
    report.variants.map((v) => v.tuning),
    [{}, { 'carbine.refire': 0.15 }],
  );
  assert.deepEqual(
    report.variants.map((v) => v.reports.length),
    [2, 2],
  );
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await host.close();
}
