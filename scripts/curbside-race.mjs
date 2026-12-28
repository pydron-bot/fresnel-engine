// Production build. A payphone job half done, then street races over it: won, left for a place picked on the map,
// lost, and cut off by a reload. The job, its marker and its clock must be found as they were left.
import { preview } from 'vite';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
let browser;
try {
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 812, height: 390 }, deviceScaleFactor: checkScale, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  page.setDefaultTimeout(240000);
  const ready = async () => {
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 5);
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  };
  await page.goto(base + 'curbside-city/index.html?play=1&view=chase&tier=phone&seed=17&map=lowkey&backend=' + (process.env.BACKEND || 'webgpu'));
  await ready();
  assert(await page.evaluate(() => window.curbsideDemo.triggerPayphoneJob('lk1-coolers')));
  await page.locator('.dlg-ok:visible').tap();
  await page.waitForFunction(() => window.curbsideDemo.getActiveJob());
  // The steps are the game's own; only the drawing between them is left out (a software card needs seconds for each).
  await page.evaluate(() => window.curbsideDemo.loop.stop());
  const at = (x, z) =>
    page.evaluate(([x, z]) => {
      const d = window.curbsideDemo;
      d.warpTo(x, z);
      d.fastForward(0.1);
    }, [x, z]);
  const state = () =>
    page.evaluate(() => {
      const d = window.curbsideDemo;
      const j = d.getActiveJob();
      return { job: j && { id: j.job.id, step: j.stepIdx, progress: j.progress, timer: j.timer, to: j.targetPos }, marker: d.marker, race: d.streetRace.race?.id ?? null, times: { ...d.storySave.raceTimes } };
    });
  await at(-242.1, 66.8);
  const open = await state();
  console.log('One cooler of three', JSON.stringify(open));
  assert.equal(open.job.progress, 1);
  assert.deepEqual(open.marker, open.job.to);
  const race = async (i) => {
    await page.evaluate((i) => {
      window.curbsideDemo.startRace(i);
      window.curbsideDemo.fastForward(0.1);
    }, i);
    return page.evaluate(() => window.curbsideDemo.streetRace.race.points);
  };
  const asItWas = async (what) => {
    const now = await state();
    console.log(what, JSON.stringify(now));
    assert.equal(now.race, null);
    assert.deepEqual({ ...now.job, timer: 0 }, { ...open.job, timer: 0 });
    // (What passed since it was over: a step or two.)
    assert(now.job.timer - open.job.timer < 1, 'the clock of the job stood still');
    return now;
  };

  // Won, right over a cooler of the job on the way.
  const gates = await race(0);
  assert.deepEqual((await state()).marker, { x: gates[1][0], z: gates[1][1] });
  await at(open.job.to.x, open.job.to.z);
  const over = await state();
  assert.deepEqual(over.marker, { x: gates[1][0], z: gates[1][1] }, 'the next gate stays the next gate');
  assert.deepEqual(over.job, open.job);
  for (const [x, z] of gates.slice(1)) await at(x, z);
  const won = await asItWas('Won');
  assert.deepEqual(won.marker, open.marker);
  assert(won.times[over.race] > 0);

  // Left, for a place picked on the map. There, the job has the marker again.
  await race(1);
  await page.evaluate(() => window.curbsideDemo.worldMap.opts.onPick(100, 80, false));
  const left = await asItWas('Left');
  assert.notDeepEqual(left.marker, open.marker);
  await at(left.marker.x, left.marker.z);
  assert.deepEqual((await state()).marker, open.marker);

  // Lost: wasted on the way.
  await race(1);
  await page.evaluate(() => window.curbsideDemo.triggerEndRun('WASTED'));
  assert.deepEqual((await asItWas('Lost')).marker, open.marker);
  await page.evaluate(() => window.curbsideDemo.respawnRun());
  assert.equal((await state()).job.id, open.job.id);

  // Another job from the list while racing: one thing at a time.
  await race(1);
  await page.evaluate(() => window.curbsideDemo.triggerPayphoneJob('lk2-hotwheels'));
  await page.locator('.dlg-ok:visible').tap();
  const other = await state();
  assert.equal(other.race, null);
  assert.equal(other.job.id, 'lk2-hotwheels');

  // A reload keeps what is saved, and no half of either: a payphone has the job again.
  await race(1);
  const saved = (await state()).times;
  await page.reload();
  await ready();
  const again = await state();
  console.log('After a reload', JSON.stringify(again));
  assert.deepEqual({ job: again.job, race: again.race, times: again.times }, { job: null, race: null, times: saved });
  assert(Math.hypot(again.marker.x, again.marker.z) > 1);
  assert.deepEqual(errors, []);
  console.log('A race leaves the job as it was');
} finally {
  await browser?.close();
  server?.httpServer.close();
}
