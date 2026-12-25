// Production browser exercise. Drive the start of each route then inject gate arrivals.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';

const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const standalone = process.argv.includes('--standalone');
const folder = standalone ? 'curbside/' : 'curbside-city/';
const backend = process.argv.includes('--webgl') ? '&backend=webgl' : '';
const regions = (process.env.REGIONS || 'testlake,lowkey,northridge,sterling,northpass,palmera').split(',');
let browser;
try {
  browser = await launchGpuBrowser();
  const page = await browser.newPage({
    viewport: { width: 852, height: 330 },
    deviceScaleFactor: checkScale,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(240000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text().slice(0, 220));
      errors.push(m.text().slice(0, 100));
    }
  });
  const shot = async (name) => {
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + name + '.png' });
  };
  let first = true;
  for (const map of regions) {
    if (first)
      await page.goto(base + folder + 'index.html?afterhours=1&map=' + map + '&tier=phone&seed=1234' + backend);
    else await page.tap('.night-regions a[data-map="' + map + '"]');
    first = false;
    await page.waitForSelector('#night-radio[data-region="' + map + '"][open]');
    await page.waitForSelector('#night-go');
    await shot(map);
    assert.equal(await page.locator('.night-tabs button:disabled').count(), 2);
    assert.equal(await page.locator('.night-regions a').count(), 7);
    assert.equal(await page.evaluate(() => window.curbsideDemo.nightRun.mapId), map);
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    assert.equal(await page.evaluate(() => window.curbsideDemo.detail.coachwork), true, map + ' Blender cars');
    console.log(map, await page.evaluate(() => window.__fresnel.stats().backend));
    for (let i = 0; i < 3; i++) {
      await page.tap('#night-go');
      await page.waitForSelector('#night-hud');
      const start = await page.evaluate(() => {
        const d = window.curbsideDemo;
        return {
          x: d.playerPhys.x,
          z: d.playerPhys.z,
          route: d.nightRun.route,
          gates: d.nightRun.mission.gates.length,
        };
      });
      assert.equal(start.route, i);
      await page.keyboard.down('KeyW');
      try {
        await page.waitForFunction(
          ({ x, z }) => {
            const d = window.curbsideDemo;
            return Math.hypot(d.playerPhys.x - x, d.playerPhys.z - z) > 3;
          },
          start,
          { timeout: 60000 },
        );
      } finally {
        await page.keyboard.up('KeyW');
      }
      await shot(map + i);
      if (map === 'testlake' && i === 0) {
        // Check actual water physics in both lanes before injecting the remaining gates.
        for (const x of [72, 78]) {
          const frame = await page.evaluate((x) => {
            window.curbsideDemo.teleport(x, 75, 0);
            return window.__fresnel.stats().frames;
          }, x);
          await page.waitForFunction((n) => window.__fresnel.stats().frames > n + 4, frame);
          assert.equal(await page.evaluate(() => window.curbsideDemo.waterState().carSinking), false);
          assert.equal(await page.evaluate(() => window.curbsideDemo.onFoot), false);
        }
      }
      for (let g = 0; g < start.gates; g++) {
        await page.evaluate(() => {
          const d = window.curbsideDemo,
            r = d.nightRun;
          d.teleport(...r.target, 0);
          if (r.speedGate) d.playerPhys.vz = (r.mission.minSpeed + 12) / 3.6;
        });
        await page.waitForFunction(
          (g) => {
            const r = window.curbsideDemo.nightRun;
            return r.gate > g || r.phase !== 'drive';
          },
          g,
          { timeout: 30000 },
        );
      }
      await page.waitForSelector('#night-go');
      const result = await page.evaluate(() => {
        const r = window.curbsideDemo.nightRun;
        return { name: r.mission.name, phase: r.phase, reason: r.reason, count: r.records.length, saved: r.saved };
      });
      console.log(result);
      assert.equal(result.phase, 'won');
      assert.equal(result.count, i + 1);
      assert.ok(result.saved);
    }
    assert.deepEqual(errors, []);
  }
  if (!standalone) {
    for (const map of regions) {
      await page.goto(base + 'replay/index.html?game=city&map=' + map + backend);
      await page.waitForSelector('#load', { state: 'hidden' });
      await page.waitForSelector('canvas');
      const region = { city: 'City', lowkey: 'Low Key', northridge: 'Northridge', testlake: 'Test Lake', sterling: 'Port Sterling', northpass: 'Northpass', palmera: 'Palmera' }[map];
      assert.equal(await page.textContent('#source'), region + ' · Your fastest run');
      await page.waitForTimeout(700);
      await shot(map + '-replay');
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
