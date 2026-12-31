// Compare two local, standalone Curbside builds. A fresh browser per map avoids disk and shader cache carryover.
import { serve } from './curbside-drive.mjs';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const towns = ['city', 'sterling', 'palmera', 'lowkey', 'northridge', 'northpass'];
const [before, after = 'dist-curbside', list = towns.join(',')] = process.argv.slice(2);
if (!before) throw Error('Pass the baseline dist-curbside directory, then optionally the candidate and maps');
async function first(dir, map) {
  await stat(join(dir, 'index.html'));
  const { server, origin } = await serve(dir);
  let browser;
  try {
    browser = await launchGpuBrowser('vulkan');
    const page = await browser.newPage({
      viewport: { width: 844, height: 390 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 0.5,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (!r.ok()) errors.push(r.status() + ' ' + new URL(r.url()).pathname);
    });
    await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
    const query = new URLSearchParams({
      play: '1',
      map,
      tier: 'phone',
      seed: '17',
      hour: '14',
      rain: '0',
      backend: 'webgpu',
      view: 'chase',
    });
    await page.goto(origin + '/index.html?' + query, { timeout: 120000, waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.curbsideBootTimings?.some((r) => r.how === 'first'), null, {
      timeout: 600000,
      polling: 500,
    });
    const result = await page.evaluate(() => {
      const boot = window.curbsideBootTimings.find((r) => r.how === 'first');
      const resources = performance
        .getEntriesByType('resource')
        .filter((r) => r.name.startsWith(location.origin + '/'));
      const sizes = {};
      for (const r of resources) {
        const path = new URL(r.name).pathname;
        sizes[path] = (sizes[path] ?? 0) + r.encodedBodySize;
      }
      return { map: boot.map, ms: Math.round(boot.total), notes: boot.notes, sizes };
    });
    assert.equal(result.map, map);
    assert.deepEqual(errors, []);
    const jsBytes = Object.entries(result.sizes).reduce(
      (s, [path, n]) => (path.endsWith('.js') ? s + n : s),
      0,
    );
    return { ...result, jsBytes };
  } finally {
    await browser?.close();
    server.close();
  }
}
for (const map of list.split(',')) {
  // Alternate order to spread the effect of a busy host.
  const builds = [
    ['baseline', before],
    ['candidate', after],
  ];
  if (towns.indexOf(map) % 2 === 1) builds.reverse();
  for (const [label, dir] of builds) console.log(JSON.stringify({ label, ...(await first(dir, map)) }));
}
