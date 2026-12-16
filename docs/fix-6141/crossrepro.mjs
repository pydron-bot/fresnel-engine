// Repeated crossings City -> Low Key -> City ... in headless Chromium (SwiftShader WebGPU), watching device loss,
// errors, JS heap, the GPU process's memory and renderer.info.
// node crossrepro.mjs --port=4377 --n=6 [--backend=webgl] [--lose=1] [--shots=DIR] [--tier=phone]
import { spawn, execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const ROOT = process.env.REPO;
const { launchGpuBrowser } = await import(`${ROOT}/scripts/headless-gpu.mjs`);
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const port = Number(args.port ?? 4377);
const N = Number(args.n ?? 4);
const tier = args.tier ?? 'phone';
const backend = args.backend === 'webgl' ? '&backend=webgl' : '';
if (args.shots) mkdirSync(args.shots, { recursive: true });

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch {} };
process.on('exit', stop);
for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch {} await sleep(200); }

const browser = await launchGpuBrowser('vulkan');
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: false });
const page = await ctx.newPage();
const log = [];
const t0 = Date.now();
const say = (s) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`; log.push(l); console.log(l); };
page.on('console', (m) => {
  const t = m.text();
  if (/GPU stall|AudioContext|software WebGL/i.test(t)) return;
  if (m.type() === 'error' || m.type() === 'warning' || /lost|Render frame|Curbside\]/i.test(t)) say(`console.${m.type()}: ${t.slice(0, 400)}`);
});
page.on('pageerror', (e) => say(`pageerror: ${e.message.slice(0, 300)}`));
page.on('framenavigated', (f) => { if (f === page.mainFrame()) say(`navigated: ${f.url().replace(/^.*\?/, '?')}`); });

const gpuRss = () => {
  try {
    const out = execSync("ps -eo rss,args | grep -E 'type=gpu-process' | grep -v grep", { encoding: 'utf8' });
    return out.trim().split('\n').reduce((s, l) => s + Number(l.trim().split(/\s+/)[0]) / 1024, 0).toFixed(0) + ' MB';
  } catch { return '?'; }
};
let peakGpu = 0;
const sampler = setInterval(() => { const v = parseFloat(gpuRss()); if (v > peakGpu) peakGpu = v; }, 250);

const waitPlaying = async (label) => {
  await page.waitForFunction(() => {
    const d = globalThis.curbsideDemo; const p = globalThis.curbsideDemo?.pipeline;
    return d && p && d.crossing && (globalThis.__fresnel?.stats?.().frames ?? 0) > 2 && !document.getElementById('crossing-mist')?.classList.contains('solid-never');
  }, null, { timeout: 300_000, polling: 1000 });
  await sleep(4000);
  const st = await page.evaluate(() => {
    const p = globalThis.curbsideDemo?.pipeline; const r = p.renderer; const d = globalThis.curbsideDemo;
    const mem = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : '?';
    const pos = { x: d.playerPhys.x.toFixed(0), z: d.playerPhys.z.toFixed(0) };
    let onBridge = 0;
    const cw = new Set(d.graph.edges.filter((e) => e.style === 'causeway'));
    for (const a of d.traffic.agents) if (!a.away && a.edge && cw.has(a.edge) && Math.hypot(a.x - d.playerPhys.x, a.z - d.playerPhys.z) < 160) onBridge++;
    return { heap: mem, geo: r.info.memory.geometries, tex: r.info.memory.textures, stats: globalThis.__fresnel?.stats?.(), pos, onBridge, active: d.traffic.agents.filter((a) => !a.away).length, rings: d.phase6.bodies.length };
  });
  say(`${label}: ${JSON.stringify(st)} gpuProc=${gpuRss()} peak=${peakGpu.toFixed(0)} MB`);
  if (args.shots) await page.screenshot({ path: `${args.shots}/${label}.png` });
};

const drive = async () => {
  // Put the player's car on the crossing road 6 m short of the cut, heading out, and let the crossing take it.
  const to = await page.evaluate(() => {
    const d = globalThis.curbsideDemo; const c = d.crossing; const road = c.d.roads[0];
    let k = 1; while (k + 1 < road.xs.length && road.ds[k] < 6) k++;
    const x = road.xs[k], z = road.zs[k];
    const h = Math.atan2(road.xs[k - 1] - x, road.zs[k - 1] - z);
    const p = d.playerPhys; p.x = x; p.z = z; p.heading = h; p.vx = Math.sin(h) * 12; p.vz = Math.cos(h) * 12;
    d.car.position.set(x, 0, z); d.car.yaw = h; d.player.position.set(x, 0, z);
    return road.to;
  });
  say(`crossing to ${to}`);
  await page.waitForEvent('framenavigated', { timeout: 60_000 });
};

const url = `http://localhost:${port}/curbside-city/index.html?tier=${tier}&play=1&map=city&hour=22${backend}`;
await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
await waitPlaying('boot city');
for (let i = 0; i < N; i++) {
  await drive();
  await waitPlaying(`arrived #${i + 1}`);
  if (args.lose && i === Number(args.lose) - 1) {
        const mode = args.mode ?? 'destroy';
    say(`simulating GPU failure: ${mode}`);
    await page.evaluate((mode) => {
      const r = globalThis.curbsideDemo.pipeline.renderer; const dev = r.backend.device;
      if (mode === 'throw') { dev.createCommandEncoder = () => { throw new TypeError('createCommandEncoder (simulated)'); }; return; }
      dev ? dev.destroy() : r.backend.gl.getExtension('WEBGL_lose_context').loseContext();
    }, mode);
    await sleep(15000);
    const st = await page.evaluate(() => ({ url: location.search, pres: [...document.querySelectorAll('pre')].map((p) => p.textContent.slice(0, 160)), frames: globalThis.__fresnel?.stats?.().frames }));
    say(`after loss: ${JSON.stringify(st)}`);
    if (!/navigated/.test(log.at(-2) ?? '')) {}
    await waitPlaying('after-loss');
  }
}
clearInterval(sampler);
say(`done; GPU process peak ${peakGpu.toFixed(0)} MB`);
await browser.close();
stop();
process.exit(0);
