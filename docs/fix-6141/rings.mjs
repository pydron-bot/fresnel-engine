// Phone chase-view captures on Low Key's bridge to the City at night: on the deck (no rings) and off it in the sea.
// REPO=... node rings.mjs --port=4379 --out=DIR
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const ROOT = process.env.REPO;
const { launchGpuBrowser } = await import(`${ROOT}/scripts/headless-gpu.mjs`);
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const port = Number(args.port ?? 4379);
mkdirSync(args.out, { recursive: true });
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch {} };
process.on('exit', stop);
for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch {} await sleep(200); }
const browser = await launchGpuBrowser('vulkan');
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await page.goto(`http://localhost:${port}/curbside-city/index.html?tier=phone&play=1&map=lowkey&hour=22&rain=0`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => globalThis.curbsideDemo?.crossing && (globalThis.__fresnel?.stats?.().frames ?? 0) > 2, null, { timeout: 300000, polling: 1000 });
await page.evaluate(() => globalThis.curbsideDemo.setCameraStyle('chase'));
const place = (lat, d) => page.evaluate(([lat, d]) => {
  const D = globalThis.curbsideDemo; const road = D.crossing.d.roads.find((r) => r.to === 'city');
  // A point d m in from the cut (inward), `lat` m off the centreline, heading inward.
  let k = 0; while (k + 2 < road.xs.length && road.ds[k + 1] < d) k++;
  const t = (d - road.ds[k]) / (road.ds[k + 1] - road.ds[k]);
  let ix = road.xs[k + 1] - road.xs[k], iz = road.zs[k + 1] - road.zs[k]; const L = Math.hypot(ix, iz); ix /= L; iz /= L;
  const x = road.xs[k] + (road.xs[k + 1] - road.xs[k]) * t + iz * lat, z = road.zs[k] + (road.zs[k + 1] - road.zs[k]) * t - ix * lat;
  const h = Math.atan2(ix, iz);
  const p = D.playerPhys; p.x = x; p.z = z; p.heading = h; p.vx = Math.sin(h) * 3; p.vz = Math.cos(h) * 3;
  D.car.position.set(x, 0, z); D.car.yaw = h; D.player.position.set(x, 0, z);
  return { x, z };
}, [lat, d]);
const report = () => page.evaluate(() => {
  const D = globalThis.curbsideDemo;
  return { bodies: D.phase6.bodies.map((b) => b.id), wakeOn: D.phase6.water?.activeBodyCount ?? null, fps: globalThis.__fresnel?.stats?.() };
});
const shoot = async (name, lat, d, hold) => {
  const at = await place(lat, d);
  for (let i = 0; i < hold; i++) { await sleep(1000); if (lat === 0) await place(lat, d); }
  console.log(name, JSON.stringify(at), JSON.stringify(await report()));
  await page.screenshot({ path: `${args.out}/${name}.png` });
};
await shoot('bridge-deck', 0, 160, 8);
await shoot('in-the-sea', 22, 160, 8);
await browser.close();
stop();
process.exit(0);
