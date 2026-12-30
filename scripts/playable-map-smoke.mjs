// Pass the two directories produced from the examples in studio-playable-maps.md.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const browser = await launchGpuBrowser();
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
try {
  for (const game of ['tether', 'curbside']) {
    const site = await preview({
      configFile: false,
      build: { outDir: resolve(process.argv[game === 'tether' ? 2 : 3]) },
      preview: { host: '127.0.0.1', port: 0 },
    });
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    page.setDefaultTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    try {
      const url = site.resolvedUrls.local[0];
      await page.goto(
        url + '?tier=phone&seed=1&backend=' + (process.argv.includes('--webgl') ? 'webgl' : 'webgpu'),
      );
      if (game === 'tether') {
        await page.waitForFunction(() => window.__tether?.match?.world?.map);
        await page.locator('#deploy').tap();
        await page.waitForFunction(() => window.__tether.match.world.tick > 30);
        const state = await page.evaluate(() => {
          const m = window.__tether.match.world.map;
          return [m.id, m.teamSize, m.scoreLimit, localStorage.getItem('tethered.maps')];
        });
        console.log(game, state);
        assert.deepEqual(state, ['custom:beacon', 1, 7, null]);
      } else {
        await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3);
        await page.locator('.dlg-ok').first().tap();
        await page.waitForFunction(() => window.curbsideDemo.getActiveJob()?.job.id === 'job1');
        assert.equal(await page.evaluate(() => sessionStorage.getItem('fresnel-curbside-custom-map')), null);
        console.log(game, 'job accepted');
      }
      assert.deepEqual(errors, []);
    } finally {
      if (shots) await page.screenshot({ path: resolve(shots, game + '.png') });
      await page.close();
      await site.close();
    }
  }
} finally {
  await browser.close();
}
