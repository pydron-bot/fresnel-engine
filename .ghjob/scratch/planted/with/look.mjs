import { readFileSync, writeFileSync } from 'node:fs';
import { serve, open } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/run.mjs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const maps = '/home/runner/work/fresnel-engine/fresnel-engine/examples/public/assets/curbside/maps/';
const server = await serve(), browser = await launchGpuBrowser();
for (const name of ['shipped', 'edited', 'oldfile']) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  if (name !== 'shipped') await page.route('**/curbside/maps/city.json*', (r) => r.fulfill({ contentType: 'application/json', body: readFileSync('/tmp/scratch/city-' + name + '.map', 'utf8') }));
  await page.goto(server.url + 'curbside-city/index.html?map=city&tier=medium&play=1&fresneldev=1&backend=webgl');
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2, undefined, { timeout: 400000 });
  console.log(name, JSON.stringify(await page.evaluate(() => ({ pose: window.curbsideDemo.pose, spawn: window.curbsideDemo.spawn }))));
  await page.evaluate(() => { const g = window.curbsideDemo; g.setHeat(0); g.setWeather('clear'); g.setTime(14); g.setCameraMode('chase'); g.teleport(-4, -58, Math.PI); g.setLook(2 * Math.PI, 0.1); g.camRig.snap(); });
  await page.waitForTimeout(45000);
  const b = (await page.screenshot({ type: 'jpeg', quality: 72 })).toString('base64');
  writeFileSync('/tmp/scratch/pic-' + name + '.txt', b.match(/.{1,900}/g).join('\n') + '\n');
  await page.close();
}
await browser.close(); server.close();
