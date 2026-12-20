// Production build. Accept a payphone job through the UI, inject vehicle and character
// damage, then let the live traffic, scoring and save paths run.
import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage({
    viewport: { width: 812, height: 390 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  page.setDefaultTimeout(90000);
  await page.goto(
    base +
      'curbside-city/index.html?play=1&view=chase&tier=phone&seed=17&backend=' +
      (process.env.BACKEND || 'webgpu'),
  );
  await page.waitForFunction(() => window.__fresnel?.stats().frames > 5);
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  const accept = async (id) => {
    assert(await page.evaluate((id) => window.curbsideDemo.triggerPayphoneJob(id), id));
    await page.locator('.dlg-ok:visible').tap();
    await page.waitForFunction((id) => window.curbsideDemo.getActiveJob()?.job.id === id, id);
  };
  await accept('s5-ribbon');
  console.log('Ribbon accepted');
  await page.waitForFunction(() =>
    window.curbsideDemo.traffic.agents.some((a) => a.sceneLocked && a.x === -102 && a.z === 5.5),
  );
  const wrong = await page.evaluate(() => {
    const d = window.curbsideDemo;
    const a = d.traffic.agents.find(
      (c) => !c.away && !c.wrecked && !c.sceneLocked && Math.hypot(c.x + 102, c.z - 5.5) > 40,
    );
    d.traffic.damageAgent(a, 10000, 0, true);
    return a.id;
  });
  await page.waitForFunction((id) => window.curbsideDemo.traffic.agents[id].wrecked, wrong);
  assert.equal(await page.evaluate(() => window.curbsideDemo.getActiveJob()?.progress), 0);
  const info = await page.evaluate(() => {
    const d = window.curbsideDemo;
    const a = d.traffic.agents.find((c) => c.sceneLocked && c.x === -102 && c.z === 5.5);
    d.traffic.damageAgent(a, 10000, 0, true);
    return { id: a.id, model: a.archetype, gps: d.getActiveJob().targetPos };
  });
  console.log('Unrelated wreck ignored. Target', info);
  await page.waitForFunction(() => !window.curbsideDemo.getActiveJob());
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('fresnel:curbside-city:curbside.save'))?.missions.includes('s5-ribbon'),
  );
  await page.locator('.dlg-ok:visible').tap();
  await page.waitForFunction((id) => !window.curbsideDemo.traffic.agents[id].sceneLocked, info.id);
  await accept('s3-quiet');
  await page.waitForFunction(
    () => window.curbsideDemo.crowd.pedestrians.filter((p) => p.sceneLocked && p.suspect).length >= 2,
  );
  const positions = await page.evaluate(() =>
    window.curbsideDemo.crowd.pedestrians.filter((p) => p.sceneLocked && p.suspect).map((p) => [p.x, p.z]),
  );
  console.log('Wreck saved, vehicle released, wardens staged', positions);
  assert.equal(positions.length, 2);
  const blast = ([x, z]) =>
    page.evaluate(([x, z]) => window.curbsideDemo.weapons.blastPeople(x, z, 'grenade', true), [x, z]);
  assert(await blast(positions[1]));
  await page.waitForFunction(() => window.curbsideDemo.getActiveJob()?.progress === 1);
  assert.deepEqual(await page.evaluate(() => window.curbsideDemo.getActiveJob().targetPos), {
    x: positions[0][0],
    z: positions[0][1],
  });
  assert(await blast(positions[0]));
  await page.waitForFunction(() => window.curbsideDemo.getActiveJob()?.stepIdx >= 1);
  console.log(
    'Both named targets counted in reverse order',
    await page.evaluate(() => window.__fresnel.stats().backend),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server?.httpServer.close();
}
