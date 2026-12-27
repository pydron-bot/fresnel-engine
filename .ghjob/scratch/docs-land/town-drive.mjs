// "Make a town of your own", followed: import the page's town, take the job, drive both steps, get the money.
import { readFileSync, copyFileSync } from 'node:fs';
import { createServer } from 'vite';
const { launchGpuBrowser } = await import(process.cwd() + '/scripts/headless-gpu.mjs');
const here = process.env.TOWN + '/';
copyFileSync(here + 'town.json', 'examples/public/assets/curbside/maps/town-gull-point.json');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: { overlay: false } }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0) + 's', ...a);
const context = await browser.newContext({ viewport: { width: 640, height: 320 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await context.newPage(); page.setDefaultTimeout(60000);
page.on('pageerror', (e) => log('ERR', e.message));
let failed = 0;
page.on('dialog', (d) => { log('asks:', d.message()); void d.accept(); });
try {
  // Another device: nothing in this browser yet, the file comes in through Import.
  await page.goto(base + 'studio/curbside.html');
  await page.waitForSelector('#catalog button');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'town-gull-point.json', mimeType: 'application/json', buffer: Buffer.from(readFileSync(here + 'town.json')) });
  await page.waitForTimeout(1500);
  log('imported', await page.innerText('#status'), page.url(), await page.evaluate(() => Object.keys(localStorage)));
  await page.goto(base + 'studio/curbside.html?play=town-gull-point');
  await page.waitForURL('**/curbside-city/**');
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 400000 });
  log('served file plays', page.url());
  await page.goto(base + 'studio/curbside.html?map=' + (await page.evaluate(() => (localStorage.getItem('studio:curbside:1:town-gull-point') ? 'town-gull-point' : 'import'))));
  await page.waitForSelector('#catalog button');
  await page.locator('#check').tap(); log('town', await page.locator('#world').inputValue().catch(() => '?'), 'check', await page.innerText('#status'));
  await page.locator('#drive').tap();
  await page.waitForURL('**/curbside-city/**');
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 400000 });
  await page.locator('.dlg-ok').tap();
  await page.waitForFunction(() => window.curbsideDemo.getActiveJob());
  log('job taken');
  const go = (way, done, secs) => page.evaluate(([way, done, secs]) => new Promise((end) => {
    const d = window.curbsideDemo, held = new Set(), until = performance.now() + secs * 1000;
    let i = 0, seen = performance.now(), last = { ...d.carPosition }, back = 0, mark = performance.now(), at = { ...d.carPosition }, frames = 0;
    const trail = [];
    const key = (code, on) => { if (held.has(code) === on) return; on ? held.add(code) : held.delete(code); window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code.slice(3).toLowerCase(), bubbles: true })); };
    const loop = () => {
      frames++;
      const { x, z } = d.carPosition, now = performance.now();
      const v = Math.hypot(x - last.x, z - last.z); last = { x, z };
      if (frames % 40 === 0) trail.push([Math.round(x), Math.round(z)]);
      const over = done === 'first' ? (d.getActiveJob()?.stepIndex ?? d.getActiveJob()?.step ?? 0) > 0 || (Math.hypot(x - 5, z + 60) < 5) : d.storySave.missions.includes('job1');
      if (over || now > until) { for (const c of [...held]) key(c, false); return end({ over, i, x, z, frames, trail: trail.slice(-60), job: JSON.stringify(d.getActiveJob() ?? null).slice(0, 500) }); }
      while (i < way.length - 1 && Math.hypot(way[i][0] - x, way[i][1] - z) < 8) i++;
      const [tx, tz] = way[i];
      let e = Math.atan2(tx - x, tz - z) - d.car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
      // Stuck behind something: back off, then on.
      if (now - mark > 15000) { if (Math.hypot(x - at.x, z - at.z) < 1.5) back = frames + 25; mark = now; at = { x, z }; }
      if (frames < back) { key('KeyW', false); key('KeyS', true); key('KeyA', e < 0); key('KeyD', e > 0); }
      else {
        const step = Math.max(v, 0), cap = Math.abs(e) > 0.4 ? 0.18 : 0.42; // metres a frame
        key('KeyS', false); key('KeyW', step < cap); key('KeyA', e > 0.08); key('KeyD', e < -0.08);
      }
      requestAnimationFrame(loop);
    };
    loop();
  }), [way, done, secs]);
  const one = await go([[-50, 4], [-39, -8], [-37, -48], [-28, -57], [5, -58]], 'first', 900); log('first step', one);
  const two = await go([[30, -57], [44, -50], [47, -12], [56, 2], [80, 4]], 'done', 900); log('second step', two);
  if (!two.over) failed = 1;
  log('missions', await page.evaluate(() => JSON.stringify(window.curbsideDemo.storySave.missions)));
  log((await page.innerText('body')).slice(-400).replace(/\n+/g, ' / '));
  if (await page.locator('.dlg-ok').isVisible()) await page.locator('.dlg-ok').tap();
  await page.getByText('‹ Edit town').tap(); await page.waitForURL('**/studio/curbside.html**'); log('back in the editor', page.url());
} catch (e) { failed = 1; console.log(e.stack); }
await browser.close(); await server.close();
process.exit(failed);
