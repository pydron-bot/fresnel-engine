import assert from 'node:assert/strict';
import { trackedPage, sample } from './check.mjs';

async function boot(browser, base, backend, map) {
  const session = await trackedPage(browser),
    { page } = session;
  const q = new URLSearchParams({ map, play: '1', tier: 'phone', backend });
  console.log('Opening', backend, map);
  await page.goto(base + 'curbside-city/index.html?' + q, { waitUntil: 'domcontentloaded' });
  await waitForTown(page, map);
  const identity = await page.evaluate(() => [
    window.curbsideDemo.pipeline.backendName,
    window.curbsideDemo.pipeline.tier,
  ]);
  assert.deepEqual(identity, [backend === 'webgl' ? 'WebGL 2' : 'WebGPU', 'phone']);
  return session;
}
async function waitForTown(page, map) {
  await page.waitForFunction(
    (map) =>
      window.curbsidePage?.map === map &&
      !window.curbsidePage.switching &&
      window.curbsideDemo?.loop?.isRunning,
    map,
    { timeout: 150000, polling: 150 },
  );
  await page.evaluate(() => {
    window.curbsideDemo.teleport(0, 0);
    window.curbsidePage.letGo();
  });
  await page.waitForFunction(() => !window.curbsidePage.going && !window.curbsidePage.next, null, {
    timeout: 90000,
    polling: 150,
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

// Start in the last lane of the connecting road. Cross its handover line
// under throttle, using the real approach, streaming, arrival and retirement.
function approach(to) {
  const d = window.curbsideDemo;
  const from = window.curbsidePage.map;
  for (const key of ['city', 'scene', 'pipeline']) window.__placeCheck.mark(from + '_' + key, d[key]);
  const { xs, zs, ds } = d.crossing.roads.find((r) => r.to === to);
  const distance = -10;
  const k = ds.findIndex((v) => v > distance);
  if (k < 1) throw Error('Missing road to ' + to);
  const len = ds[k] - ds[k - 1],
    x = (xs[k - 1] - xs[k]) / len,
    z = (zs[k - 1] - zs[k]) / len;
  d.teleport(
    xs[k] + x * (ds[k] - distance) - 3.2 * z,
    zs[k] + z * (ds[k] - distance) + 3.2 * x,
    Math.atan2(x, z),
  );
  d.playerPhys.vx = x * 19;
  d.playerPhys.vz = z * 19;
}
export async function towns(browser, base, backend) {
  const route = ['sterling', 'palmera'];
  const cold = {};
  for (const map of route) {
    const tab = await boot(browser, base, backend, map);
    try {
      cold[map] = await sample(tab, backend + ' ' + map);
    } finally {
      await tab.page.close();
    }
  }
  const tab = await boot(browser, base, backend, 'city'),
    { page } = tab;
  try {
    await sample(tab, backend + ' city');
    let from = 'city';
    for (const map of route) {
      console.log('Driving to', map);
      await page.evaluate(approach, map);
      await page.keyboard.down('KeyW');
      const since = performance.now();
      let lastProgress = since,
        best = 0;
      while (true) {
        const { current, goal, progress, phase, health, going } = await page.evaluate(() => {
          const p = window.curbsidePage,
            d = window.curbsideDemo;
          return {
            current: p.map,
            goal: p.next?.map,
            progress: p.next?.progress,
            phase: d?.crossing.phase,
            health: d?.carHealth,
            going: p.going,
          };
        });
        if (current === map) break;
        // A software GPU can spend minutes compiling the next town. Detect a stopped
        // loader independently of wall time, and bound the whole crossing as well.
        const now = performance.now();
        if (goal === map && progress > best) {
          best = progress;
          lastProgress = now;
          if (process.env.TRACE_ROAD) console.log(current, phase, goal, progress.toFixed(3), health, going);
        }
        if (tab.errors.length || now - lastProgress > 150000 || now - since > 420000)
          throw Error(
            'Road to ' +
              map +
              ' stalled ' +
              JSON.stringify({ current, goal, progress, phase, health, going, errors: tab.errors }),
          );
        await page.waitForTimeout(200);
      }
      await page.keyboard.up('KeyW');
      await waitForTown(page, map);
      const arrival = await page.evaluate(() => window.curbsidePage.crossings.at(-1));
      assert.equal(arrival?.how, 'crossing', 'Expected the live road handover');
      assert.equal(arrival.from, from);
      assert.equal(arrival.to, map);
      console.log('Arrival', from, map, Math.round(arrival.readyInMs), 'ms to prepare');
      from = map;
      await sample(tab, backend + ' after road to ' + map, cold[map]);
    }
  } finally {
    await page.close();
  }
}
