import assert from 'node:assert/strict';
import { trackedPage, sample } from './check.mjs';

async function boot(browser, base, backend, map) {
  const session = await trackedPage(browser),
    { page } = session;
  const q = new URLSearchParams({ map, play: '1', tier: 'phone', backend });
  if (process.env.STERLING_MARKS === '1') q.set('decals', '1');
  console.log('Opening', backend, map, q.toString());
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
  if (process.env.STERLING_MARKS === '1') {
    const marks = await page.evaluate(() => window.curbsideDemo.decals());
    console.log(map, 'placed marks', marks);
    if (map === 'sterling') assert(marks?.count > 100 && marks.drawCalls > 0 && marks.drawCalls <= 2);
    else assert.equal(marks, null);
  }
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.teleport(d.spawn.x, d.spawn.z);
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
  if (d.onFoot) throw Error('Already on foot before leaving ' + from + ' ' + JSON.stringify(d.waterState()));
  for (const key of ['city', 'scene', 'pipeline']) window.__placeCheck.mark(from + '_' + key, d[key]);
  if (from === 'sterling' && d.decals()) {
    const group = d.scene.getObjectByName('sterling-wear');
    window.__placeCheck.mark('sterling_marks', group);
    group.children.forEach((mesh, i) => {
      window.__placeCheck.mark('sterling_surface_' + i, mesh.material);
      window.__placeCheck.mark('sterling_triangles_' + i, mesh.geometry);
    });
  }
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
// At software frame rates a real keyboard turn overshoots the lane. As in the travel probe,
// steer on the road centreline offset by one lane. Speed and handover stay with the game.
// Hold only the two strings between frames, never the old demo or one of its roads.
function followLane({ from, to }) {
  function steer() {
    if (window.curbsidePage.map !== from || window.curbsidePage.switching) return;
    const game = window.curbsideDemo;
    const road = game?.crossing?.roads.find((r) => r.to === to);
    if (!road || game.onFoot) return;
    requestAnimationFrame(steer);
    const p = game.playerPhys;
    const { xs, zs, ds } = road;
    let best = Infinity,
      x,
      z,
      dx,
      dz;
    for (let i = 1; i < xs.length && ds[i - 1] < 100; i++) {
      const a = xs[i - 1] - xs[i],
        b = zs[i - 1] - zs[i];
      const len = Math.hypot(a, b);
      if (!len) continue;
      const along = Math.max(0, Math.min(1, ((p.x - xs[i]) * a + (p.z - zs[i]) * b) / (len * len)));
      const px = xs[i] + along * a,
        pz = zs[i] + along * b;
      const dist = Math.hypot(p.x - px, p.z - pz);
      if (dist < best) {
        best = dist;
        x = px;
        z = pz;
        dx = a / len;
        dz = b / len;
      }
    }
    if (best > 30) return;
    // Keep the lane clear as in travel-probe. A collision can eject the driver
    // while the renderer is busy compiling the next town.
    for (const a of game.traffic.agents) {
      if (a.away) continue;
      const ax = a.x - p.x,
        az = a.z - p.z;
      const ahead = ax * dx + az * dz;
      if (ahead > -4 && ahead < 45 && Math.abs(-ax * dz + az * dx) < 3)
        game.traffic.recycleAgentNear(a, p.x, p.z, 220, 900);
    }
    const speed = Math.hypot(p.vx, p.vz);
    game.car.position.x = p.x = x - dz * 3.2;
    game.car.position.z = p.z = z + dx * 3.2;
    game.car.yaw = p.heading = Math.atan2(dx, dz);
    p.vx = dx * speed;
    p.vz = dz * speed;
  }
  steer();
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
      await page.evaluate(followLane, { from, to: map });
      await page.keyboard.down('KeyW');
      const since = performance.now();
      let lastProgress = since,
        best = 0;
      while (true) {
        const { current, goal, progress, phase, health, going, driver } = await page.evaluate(() => {
          const p = window.curbsidePage,
            d = window.curbsideDemo;
          return {
            current: p.map,
            goal: p.next?.map,
            progress: p.next?.progress,
            phase: d?.crossing.phase,
            health: d?.carHealth,
            going: p.going,
            driver: d && [d.onFoot, d.playerPhys?.x, d.playerPhys?.z, d.playerPhys?.vx, d.playerPhys?.vz],
          };
        });
        if (current === map) break;
        if (driver?.[0]) {
          const state = await page.evaluate(() => window.curbsideDemo.waterState());
          throw Error('The driver is on foot before ' + map + ' ' + JSON.stringify({ driver, state }));
        }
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
              JSON.stringify({ current, goal, progress, phase, health, going, driver, errors: tab.errors }),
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
