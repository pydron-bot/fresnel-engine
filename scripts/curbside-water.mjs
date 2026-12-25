// Run after build:demo. A dry physics position alone cannot detect a submerged model.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';

const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const backend = process.argv.includes('--webgl') ? '&backend=webgl' : '';
const map = process.env.CITY_MAP || 'city';
const sea = { city: [700, 700], lowkey: [350, 250], northridge: [1500, 1500], testlake: [96, 75] }[map];
assert.ok(sea, 'Unknown CITY_MAP');
const game = process.argv.includes('--standalone') ? 'curbside' : 'curbside-city';
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE'],
  });
  const page = await browser.newPage({
    viewport: { width: 852, height: 330 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(90000);
  await page.goto(base + game + '/index.html?play=1&view=chase&tier=phone&seed=1234&map=' + map + backend);
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 10);
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  assert.deepEqual(await page.evaluate(() => {
    const d = window.curbsideDemo;
    return [d.detail.coachwork, d.detail.enabled, !!d.sportDrive];
  }), [true, false, false], 'regular launch uses Blender cars with ordinary handling');
  const state = () => page.evaluate(() => {
    const d = window.curbsideDemo;
    const { x, y, z } = d.player.position;
    return { x, y, z, offset: d.player.group.position.y, wet: d.waterState().swimming || d.waterState().wading };
  });
  const swim = async () => {
    await page.evaluate(([x, z]) => {
      const d = window.curbsideDemo;
      if (!d.onFoot) d.toggleOnFoot();
      d.player.position.set(x, 0, z);
      d.player.resetInterpolation();
    }, sea);
    await page.waitForFunction(() => window.curbsideDemo.waterState().swimming);
    const wet = await state();
    console.log('Offshore', wet);
    assert.ok(wet.offset < -1);
  };
  const checkDry = async () => {
    const dry = await state();
    console.log('Dry', dry);
    assert.equal(dry.wet, false);
    assert.equal(dry.y, 0);
    assert.equal(dry.offset, 0);
    return dry;
  };
  await swim();
  await page.evaluate(() => window.curbsideDemo.playerHealth.hurt(1e6));
  await page.waitForFunction(() => window.curbsideDemo.playerHealth.alive && !window.curbsideDemo.waterState().swimming);
  await page.waitForFunction(() => window.curbsideDemo.player.renderPosition.y === 0);
  if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/respawn.png' });
  const start = await checkDry();
  const hospital = await page.evaluate(() => window.curbsideDemo.life.spawns.hospitalSteps);
  assert.ok(Math.hypot(start.x - hospital.x, start.z - hospital.z) < 4);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(({ x, z }) => {
    const p = window.curbsideDemo.player.position;
    return Math.hypot(p.x - x, p.z - z) > 1;
  }, start);
  await page.keyboard.up('KeyW');
  await checkDry();
  await swim();
  await page.evaluate(({ x, z }) => {
    const { player } = window.curbsideDemo;
    player.position.set(x, 0, z);
    player.resetInterpolation();
  }, start);
  await page.waitForFunction(() => !window.curbsideDemo.waterState().swimming);
  await checkDry();
  // A car that comes down in the sea: its driver gets out, it goes on sinking without them, and the map has it again.
  await page.evaluate(([x, z]) => {
    const d = window.curbsideDemo;
    if (d.onFoot) d.toggleOnFoot();
    d.teleport(x, z);
  }, sea);
  await page.waitForFunction(() => window.curbsideDemo.onFoot && window.curbsideDemo.waterState().swimming);
  const afloat = await page.evaluate(() => window.curbsideDemo.waterState().carY);
  await page.waitForFunction(() => window.curbsideDemo.waterState().carY < -1.5);
  await page.waitForFunction(() => {
    const { car, spawn, waterState } = window.curbsideDemo;
    return !waterState().carSinking && Math.hypot(car.position.x - spawn.x, car.position.z - spawn.z) < 3;
  });
  console.log('Car', { afloat }, 'sank and is back');
  assert.deepEqual(errors, []);
  console.log(game, map, await page.evaluate(() => window.__fresnel.stats().backend), 'respawn, walking and leaving water passed');
} finally {
  await browser?.close();
  await server?.close();
}
