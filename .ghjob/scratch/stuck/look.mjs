import { createServer } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const backend = process.argv[2], out = '/tmp/scratch/stuck/shots';
process.chdir('/home/runner/work/fresnel-engine/fresnel-engine');
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', backend, ...a);
const server = await createServer({ configFile: 'vite.config.ts', cacheDir: '/tmp/scratch/stuck/vite-' + backend, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 393 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(400000);
  page.on('pageerror', (e) => console.error('PAGE', e.stack));
  page.on('console', (m) => { if (m.type() === 'error') console.error(m.text().slice(0, 400)); });
  await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=northridge&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=phone&backend=${backend}`);
  await page.waitForFunction(() => window.curbsideDemo && document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
  log('playing', await page.locator('body').getAttribute('data-backend'));
  const frames = (n) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await new Promise(requestAnimationFrame); }, n);
  const truck = () => page.evaluate(() => { const d = window.curbsideDemo; return [d.car.position.x, d.car.position.z, d.car.speed, d.car.yaw, d.carHealth].map((v) => +v.toFixed(2)); });
  const sit = (x, z, h, look = h + Math.PI) => page.evaluate(([px, pz, a, l]) => { const d = window.curbsideDemo; d.teleport(px, pz, a); d.setLook(l, 0.12); d.camRig.snap(); }, [x, z, h, look]);
  await page.evaluate(() => { const d = window.curbsideDemo; d.setWeather('clear'); d.setTime(16); d.applyArchetypeVehicle('tow_truck'); });
  // Where the owner's truck stood, and the drive out of there.
  const h = -1.0;
  await sit(10, -843, h);
  await frames(6);
  await page.screenshot({ path: `${out}/${backend}-spot.png` });
  for (const key of ['w', 's']) {
    await sit(10, -843, h);
    await frames(3);
    const a = await truck();
    await page.keyboard.down(key); await frames(45); await page.keyboard.up(key);
    const b = await truck();
    log('truck', key, a, b, 'moved', Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(1));
  }
  // Nose to nose with a fire engine that stands in its lane: does either free itself?
  const engine = await page.evaluate(() => {
    const d = window.curbsideDemo, g = d.graph, t = d.traffic;
    const e = g.edges.find((x) => x.length > 12 && Math.hypot((g.nodes[x.from].x + g.nodes[x.to].x) / 2 + 12, (g.nodes[x.from].z + g.nodes[x.to].z) / 2 + 670) < 25 && x.dz > 0);
    const a = t.agents.find((x) => x.archetype === 'firetruck') ?? t.agents.find((x) => !x.parked && x.archetype !== 'scooter');
    a.away = false; t.placeOnLane(a, e, 0.5); a.speed = 0;
    d.teleport(a.x + e.dx * 7.6 - e.dz * 1.5, a.z + e.dz * 7.6 + e.dx * 1.5, Math.atan2(-e.dx, -e.dz)); d.setLook(Math.atan2(e.dz, -e.dx), 0.2); d.camRig.snap();
    return { id: a.id, kind: a.archetype, x: a.x, z: a.z };
  });
  await frames(20);
  await page.screenshot({ path: `${out}/${backend}-nose.png` });
  for (const key of ['w', 's']) {
    const a = await truck();
    await page.keyboard.down(key); await frames(45); await page.keyboard.up(key);
    log('against', engine.kind, key, a, await truck(), await page.evaluate((id) => { const a = window.curbsideDemo.traffic.agents[id]; return [a.x, a.z, a.speed, a.loose]; }, engine.id));
  }
  // At the roadside before the barrier: a car drives up and turns round.
  for (const [n, kind] of [['car', 'pickup']]) {
    const info = await page.evaluate((k) => {
      const d = window.curbsideDemo, g = d.graph, t = d.traffic;
      const end = g.edges.find((e) => g.nodes[e.to].closed && Math.abs(g.nodes[e.to].z + 728) < 20);
      let from = end; for (let left = end.length; left < 60 && g.nodes[from.from].shape; left += from.length) from = g.edges.find((e) => e.to === from.from && e.from !== from.to);
      const a = t.agents.find((x) => x.archetype === k && !x.parked) ?? t.agents.find((x) => !x.parked && x.sim.body.reach < 2.6);
      a.away = false; t.placeOnLane(a, from, 0.2);
      d.teleport(16, -706, Math.PI * 0.75); d.setLook(0.72, 0.16); d.camRig.snap();
      window.probe = a;
      return { end: [g.nodes[end.to].x, g.nodes[end.to].z], kind: a.archetype, x: a.x, z: a.z };
    }, kind);
    log(JSON.stringify(info));
    let shot = 0, was = false, extra = 0;
    for (let i = 0; i < 60 && extra < 3; i++) {
      await frames(9);
      const s = await page.evaluate(() => { const a = window.probe; return [a.x, a.z, a.speed, a.yaw].map((v) => +v.toFixed(2)).concat(window.curbsideDemo.traffic.turningRound(a)); });
      const turning = s[4];
      if (turning || was) { await page.screenshot({ path: `${out}/${backend}-turn${shot++}.png` }); log(shot - 1, s.join(' ')); }
      if (was && !turning) extra++;
      was ||= turning;
    }
  }
  // The barriers from the front, near, and what hitting them does.
  await sit(-3, -722, Math.PI);
  await frames(8);
  await page.screenshot({ path: `${out}/${backend}-barrier.png` });
  await page.keyboard.down('w'); await frames(75); await page.keyboard.up('w');
  log('into the barrier', await truck());
  await page.screenshot({ path: `${out}/${backend}-hit.png` });
  log(JSON.stringify(await page.evaluate(() => window.__fresnel.stats())));
} finally { await browser.close(); await server.close(); }
