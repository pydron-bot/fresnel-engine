import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
const base = process.env.NIGHT_SITE;
const server = base
  ? null
  : await preview({
      configFile: false,
      appType: 'mpa',
      build: { outDir: resolve(process.env.CURBSIDE_DIST || 'dist-curbside') },
      preview: { host: '127.0.0.1', port: 0 },
    });
const browser = await chromium.launch({
  headless: !process.env.CITY_GPU,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const p = await browser.newPage({
    viewport: { width: 852, height: 330 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  p.setDefaultTimeout(120000);
  p.on('crash', () => console.error('Curbside page crashed'));
  p.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 240));
  });
  await p.goto((base || server.resolvedUrls.local[0]) + 'index.html?afterhours=1&tier=phone&seed=1234');
  const shot = async (name) => {
    if (process.env.NIGHT_SHOTS) await p.screenshot({ path: process.env.NIGHT_SHOTS + '/' + name + '.png' });
  };
  await p.waitForSelector('#night-go');
  await p.waitForTimeout(600);
  await shot('brief');
  assert.equal(await p.locator('.night-tabs button:disabled').count(), 2);
  assert.ok(
    await p.evaluate(() => document.querySelector('#night-go').getBoundingClientRect().bottom <= innerHeight),
  );
  await p.tap('#night-go');
  await p.waitForSelector('#night-hud');
  await p.waitForTimeout(900);
  await shot('drive');
  const start = await p.evaluate(() => {
    const c = window.curbsideDemo;
    return [c.playerPhys.x, c.playerPhys.z, c.nightRun.phase, c.nightRun.target];
  });
  console.log('start', start);
  assert.equal(start[2], 'drive');
  await p.keyboard.down('KeyW');
  await p.waitForTimeout(1400);
  await p.keyboard.up('KeyW');
  await shot('racing');
  await p.waitForFunction((z) => Math.abs(window.curbsideDemo.playerPhys.z - z) > 1, start[1]);
  // Inject gate arrivals into the running world, preserving the real scoring and UI path.
  for (let g = 0; g < 5; g++) {
    await p.evaluate(() => {
      const d = window.curbsideDemo;
      d.teleport(...d.nightRun.target);
    });
    await p.waitForFunction((g) => {
      const r = window.curbsideDemo.nightRun;
      return r.gate > g || r.phase !== 'drive';
    }, g);
  }
  await p.waitForSelector('#night-go');
  await shot('finish');
  assert.equal(await p.evaluate(() => window.curbsideDemo.nightRun.phase), 'won');
  assert.equal(await p.locator('.night-tabs button:disabled').count(), 1);
  await p.tap('#night-go');
  await p.waitForSelector('#night-hud');
  assert.equal(await p.evaluate(() => window.curbsideDemo.nightRun.route), 1);
  await p.reload();
  await p.waitForSelector('#night-go');
  assert.equal(await p.locator('.night-tabs button:disabled').count(), 1);
  await p.tap('#night-back');
  await p.waitForFunction(() => !window.curbsideDemo.nightRun.active);
  if (process.env.REPLAY_URL) {
    await p.goto(process.env.REPLAY_URL + '?game=city');
    await p.waitForSelector('canvas');
    assert.equal(await p.textContent('#source'), 'City · Your fastest run');
  }
  assert.deepEqual(errors, []);
  console.log(
    'Night circuit briefing, driving, five injected gates, payout screen, unlock, resume and exit passed',
  );
} finally {
  await browser.close();
  await server?.close();
}
