#!/usr/bin/env node
/**
 * What one step of Curbside's simulation costs the game's own page, without the drawing (after `npm run build:curbside`).
 *
 *   node scripts/curbside-steps.mjs [--dir=dist-curbside] [--tiers=phone,high] [--maps=city,sterling] [--seconds=60] [--json=FILE] [--profile=DIR]
 *
 * `npm run bench:sim` times traffic, people, police and bodies by themselves. This starts the game and times its whole
 * fixed update (1/60 s), with the missions, sounds, boats and all else that hangs on it: standing in the car, and in a
 * chase with five stars along the roads, the car mended so that it goes on. The
 * page draws a frame after every 30 steps, as the simulation looks at what is on screen, but nothing is sent to the GPU.
 * At 60 frames a second a frame holds one step. Prints ms a step: median, 95th and 99th percentile, the longest and the
 * share over 5 ms, and what shows that it was a chase. A busy machine makes the figures larger, never smaller: `sum` is
 * how long one and the same sum took after every step (shortest, median, 95th and 99th percentile, longest), for telling
 * the two apart.
 * --profile writes a CPU profile of each scene for Chrome DevTools; the figures are a little higher with it.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split(/=(.*)/s); return [k, v ?? 'true']; }));
const root = resolve(args.dir ?? 'dist-curbside'), seconds = Number(args.seconds ?? 60);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try {
    const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
    // The two headers make the page's clock exact to 5 µs instead of 100.
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? (path.endsWith('/') ? 'text/html' : 'application/octet-stream'), 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' });
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

/** In the page: `seconds` of play, every step timed. In a chase the keys are held as a player would who follows the roads. */
async function play({ seconds, chase }) {
  const d = window.curbsideDemo, car = d.playerPhys, { graph } = d.traffic, times = [], sums = [], held = new Set();
  const hold = (...keys) => {
    for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
      if (keys.includes(code) === held.has(code)) continue;
      held.has(code) ? held.delete(code) : held.add(code);
      window.dispatchEvent(new KeyboardEvent(held.has(code) ? 'keydown' : 'keyup', { code, bubbles: true }));
    }
  };
  let sum = 0;
  let road = graph.nearestLane(car.x, car.z, 400).edge, slow = 0, back = 0, far = 0, police = 0, k = 0, since = 0, from = { x: car.x, z: car.z };
  const drive = () => {
    let end = graph.nodes[road.to];
    if (Math.hypot(end.x - car.x, end.z - car.z) < 12) {
      const on = graph.edges.filter((e) => e.from === road.to && e.to !== road.from);
      road = on[k++ % on.length] ?? graph.reverseOf(road) ?? road;
      end = graph.nodes[road.to];
    }
    const off = Math.atan2(end.x - car.x, end.z - car.z) - car.heading, turn = Math.atan2(Math.sin(off), Math.cos(off));
    const ahead = Math.hypot(end.x - car.x, end.z - car.z), speed = Math.hypot(car.vx, car.vz);
    slow = speed < 1.5 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 60 && back <= 0) back = 60;
    // Shut in by the police for three seconds: on, elsewhere on the same road.
    if (++since === 180) {
      if (Math.hypot(car.x - from.x, car.z - from.z) < 6) {
        const at = graph.lanePosition(road, 0.3, undefined, { x: 0, z: 0 });
        d.teleport(at.x, at.z, Math.atan2(road.dx, road.dz));
        slow = back = 0;
      }
      from = { x: car.x, z: car.z };
      since = 0;
    }
    const left = (turn > 0.06) === back <= 0;
    const side = Math.abs(turn) < 0.06 ? [] : [left ? 'KeyA' : 'KeyD'];
    hold(...(back-- > 0 ? ['KeyS'] : speed > 9 + ahead * 0.35 || (Math.abs(turn) > 0.6 && speed > 9) ? ['KeyS'] : ['KeyW']), ...side);
  };
  for (let i = 0; i < seconds * 60 && !d.ended && !d.onFoot; i++) {
    if (chase) {
      if (i % 30 === 0) d.setHeat(5);
      car.damage.health = car.damage.maxHealth;
      drive();
    }
    const { x, z } = car, t = performance.now();
    d.loop.onFixedUpdate(1 / 60);
    times.push(performance.now() - t);
    // The same sum after every step: how far apart its times are is the machine's doing, not the game's.
    const u = performance.now();
    for (let n = 0; n < 60_000; n++) sum = Math.sin(sum + n);
    sums.push(performance.now() - u);
    far += Math.min(2, Math.hypot(car.x - x, car.z - z));
    police = Math.max(police, d.policeForce.slots.filter((s) => s.inDuty).length);
    if (i % 30 === 29) {
      d.loop.step(performance.now());
      await new Promise((r) => setTimeout(r));
    }
  }
  hold();
  return { times, sums, sum, far: Math.round(far), police, ended: d.ended || d.onFoot };
}

const at = (sorted, p) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2);
const all = [];
if (args.profile) mkdirSync(args.profile, { recursive: true });
let bad = 0;
const browser = await launchGpuBrowser();
try {
  for (const map of (args.maps ?? 'city,sterling').split(',')) for (const tier of (args.tiers ?? 'phone,high').split(',')) {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    page.on('pageerror', (e) => (bad++, console.error('[page error]', e.message)));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html?map=${map}&play=1&tier=${tier}&seed=17`, { timeout: 120_000 });
    await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600_000, polling: 250 });
    await page.evaluate(async () => {
      await window.curbsideDemo.curbsideAssetsReady;
      window.curbsideDemo.loop.stop();
      GPUQueue.prototype.submit = () => {};
    });
    for (const chase of [false, true]) {
      // Ten seconds first, so that the code is compiled and the police are there.
      const first = await page.evaluate(play, { seconds: 10, chase }), cdp = args.profile && (await page.context().newCDPSession(page));
      if (cdp) (await cdp.send('Profiler.enable'), await cdp.send('Profiler.start'));
      const r = first.ended ? first : await page.evaluate(play, { seconds, chase });
      if (cdp) writeFileSync(join(args.profile, `${map}-${tier}-${chase ? 'chase' : 'standing'}.cpuprofile`), JSON.stringify((await cdp.send('Profiler.stop')).profile));
      const s = r.times.slice().sort((a, b) => a - b);
      const row = { map, tier, scene: chase ? 'chase' : 'standing', steps: s.length, median: at(s, 0.5), p95: at(s, 0.95), p99: at(s, 0.99), longest: at(s, 1), sum: [0, 0.5, 0.95, 0.99, 1].map((p) => at(r.sums.sort((a, b) => a - b), p)), over5: +((100 * s.filter((t) => t > 5).length) / s.length).toFixed(2), metres: r.far, police: r.police, ended: r.ended };
      if (r.ended || (chase && (r.far < 5 * seconds || !r.police))) (bad++, console.error('That was no chase:', JSON.stringify(row)));
      all.push(row);
      console.log(JSON.stringify(row));
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (args.json) writeFileSync(args.json, JSON.stringify(all, null, 2));
process.exitCode = bad ? 1 : 0;
