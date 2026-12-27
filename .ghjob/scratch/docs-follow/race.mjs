// "Make a town of your own" by its words on a phone, race included; then the race with the job still open.
import { createServer } from 'vite';
const { launchGpuBrowser } = await import(process.cwd() + '/scripts/headless-gpu.mjs');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: { overlay: false } }, logLevel: 'error' }); await server.listen();
const base = server.resolvedUrls.local[0], browser = await launchGpuBrowser(), T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0) + 's', ...a);
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await context.newPage(); page.setDefaultTimeout(60000);
page.on('pageerror', (e) => log('ERR', e.message)); page.on('dialog', (d) => { log('DIALOG', d.message()); d.accept(); });
const text = (s) => page.getByText(s, { exact: true }).filter({ visible: true }).first(), st = () => page.innerText('#status');
const plan = async (x, z) => { const b = await page.locator('#map').boundingBox(), u = 0.8 * Math.min(b.width / 270, b.height / 171); await page.touchscreen.tap(b.x + b.width / 2 + u * x, b.y + b.height / 2 + u * (z + 9.5)); await page.waitForTimeout(80); };
const town = () => page.evaluate(() => JSON.parse(localStorage.getItem('studio:curbside:1:town-gull-point')));
let failed = 0;
try {
  await page.goto(base + 'studio/curbside.html'); await page.waitForSelector('#catalog button');
  await text('New town').tap(); await page.fill('#townName', 'Gull Point'); await text('Create town').tap();
  await text('Build').tap(); for (const p of [[-40, 0], [-40, -60], [50, -60], [50, 0]]) await plan(...p); await text('Finish').tap(); log('road', await st());
  await text('Activities').tap(); await text('Add job').tap(); await plan(5, -60); await text('Add step').tap(); await plan(80, 3); log('job', await st());
  await page.getByLabel('Category').selectOption('1'); await text('Add race').tap(); await plan(5, -60); log('race', JSON.stringify((await town()).content.races));
  await page.getByLabel('Checkpoint').selectOption('1'); await text('Fit').tap(); await text('Move on map').tap(); await plan(-40, -30);
  await text('Add checkpoint').tap(); await plan(-28, -60); log('race mended', JSON.stringify((await town()).content.races[0]));
  await text('Check').tap(); log('check', await st());
  await page.setViewportSize({ width: 844, height: 390 }); await text('▶ Test drive').tap(); await page.waitForURL('**/curbside-city/**');
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 400000 });
  log('call', (await page.innerText('body')).slice(-200).replace(/\n+/g, ' / '));
  await page.locator('.dlg-ok').tap(); await page.waitForFunction(() => window.curbsideDemo.getActiveJob());
  await page.locator('.hud-pause').tap(); await page.waitForTimeout(3000); log('pause', (await page.innerText('body')).slice(-500).replace(/\n+/g, ' / '));
  for (const size of [[667, 331], [740, 360], [844, 390]]) { await page.setViewportSize({ width: size[0], height: size[1] }); await page.waitForTimeout(1500); log('under Edit town at', size.join('x'), await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent === '‹ Edit town').getBoundingClientRect(); return JSON.stringify([b.x, b.y, b.right, b.bottom].map(Math.round)) + ' ' + [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !e.textContent.includes('Edit town')).map((e) => [e.textContent.trim().slice(0, 16), e.getBoundingClientRect()]).filter(([t, r]) => t && r.x < b.right && r.right > b.x && r.y < b.bottom && r.bottom > b.y).map(([t, r]) => t + ' ' + [r.x, r.y, r.right, r.bottom].map(Math.round)).join(' | '); })); }
  await text('Story & Modes').tap(); await page.waitForTimeout(2000); log('modes', (await page.innerText('body')).slice(-900).replace(/\n+/g, ' / '));
  await page.locator('button.pm-btn').filter({ hasText: /^Watch$/ }).tap(); await page.waitForTimeout(2000); log('watch', (await page.innerText('body')).slice(-700).replace(/\n+/g, ' / '), 'Race visible', await page.locator('button.obs-chip').filter({ hasText: /^Race$/ }).isVisible());
  await page.locator('button.obs-chip').filter({ hasText: /^Race$/ }).tap(); await page.waitForTimeout(3000);
  log('race on', (await page.innerText('body')).slice(-400).replace(/\n+/g, ' / '), 'job', await page.evaluate(() => JSON.stringify(window.curbsideDemo.getActiveJob())?.slice(0, 300)));
  const go = (way, secs) => page.evaluate(([way, secs]) => new Promise((end) => {
    const d = window.curbsideDemo, held = new Set(), until = performance.now() + secs * 1000; let i = 0, last = { ...d.carPosition }, back = 0, mark = performance.now(), at = { ...d.carPosition }, frames = 0; const trail = [];
    const key = (code, on) => { if (held.has(code) === on) return; on ? held.add(code) : held.delete(code); window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code.slice(3).toLowerCase(), bubbles: true })); };
    const loop = () => {
      frames++; const { x, z } = d.carPosition, now = performance.now(), v = Math.hypot(x - last.x, z - last.z); last = { x, z }; if (frames % 40 === 0) trail.push([Math.round(x), Math.round(z)]);
      const over = d.storySave.raceTimes.race1 > 0; if (over || now > until) { for (const c of [...held]) key(c, false); return end({ over, i, x, z, frames, trail: trail.slice(-40), times: d.storySave.raceTimes, missions: d.storySave.missions }); }
      while (i < way.length - 1 && Math.hypot(way[i][0] - x, way[i][1] - z) < 6) i++;
      const [tx, tz] = way[i]; let e = Math.atan2(tx - x, tz - z) - d.car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
      if (now - mark > 15000) { if (Math.hypot(x - at.x, z - at.z) < 1.5) back = frames + 25; mark = now; at = { x, z }; }
      if (frames < back) { key('KeyW', false); key('KeyS', true); key('KeyA', e < 0); key('KeyD', e > 0); }
      else { const cap = Math.abs(e) > 0.4 ? 0.18 : 0.42; key('KeyS', false); key('KeyW', v < cap); key('KeyA', e > 0.08); key('KeyD', e < -0.08); }
      requestAnimationFrame(loop);
    }; loop();
  }), [way, secs]);
  const one = await go([[-50, 4], [-40, -8], [-40, -30], [-38, -48], [-28, -60], [5, -60]], 900); log('race driven', JSON.stringify(one)); if (!one.over) failed = 1;
  log((await page.innerText('body')).slice(-400).replace(/\n+/g, ' / '));
} catch (e) { failed = 1; console.log(e.stack); }
await browser.close(); await server.close(); process.exit(failed);
