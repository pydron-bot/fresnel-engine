#!/usr/bin/env node
/**
 * Curbside's world effects and map edges in the running game (7.2.0): shots of each effect and live counts.
 * Build first (`npm run build:demo`), then on a real GPU (headed Chromium; on a headless box under Xvfb, e.g.
 * `Xvfb :97 & DISPLAY=:97 VK_ICD=/usr/share/vulkan/icd.d/nvidia_icd.json`):
 *
 *   node scripts/world-fx-probe.mjs [--views=fireworks,searchlights,sprinklers,fountain,flyover,steam,snow,spray,edges]
 *     [--tier=phone] [--size=1280x720] [--port=4231] [--out=dir] [--edgeMaps=city,lowkey] [--query=backend=webgl]
 *
 * Each view sets the hour, weather and place, lets it run, then reads the effect's counters (shells set off, drops
 * thrown, steam puffs, flakes, the flyover's shadow uniform) and saves a shot. `edges` stands the player on each
 * bridge of the City and Low Key for 40 s and counts walkers on a causeway's deck (the sidewalk network has none
 * there; a driver who got out of a car may stand on it, as in the original), walkers on a deck heading for a sidewalk
 * out of reach (a stale walk: should be 0), and bridge cars braking to a stop at a shape node with nothing ahead
 * (should be 0).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
// Phone tier by default: on the P1000 the high tier loses its WebGPU device in play (as before 7.2.0).
const tier = args.tier ?? 'phone';
const [W, H] = (args.size ?? '1280x720').split('x').map(Number);
const views = (args.views ?? 'fireworks,searchlights,sprinklers,fountain,flyover,steam,spray,snow,edges').split(',');
const port = Number(args.port ?? 4231);
const out = resolve(args.out ?? 'world-fx-probe');
mkdirSync(out, { recursive: true });

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
}
if (!ready) { stop(); throw new Error('vite preview did not start (build dist-demo first)'); }

const browser = await chromium.launch({
  executablePath: process.env.CHROME || chromium.executablePath(),
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
});

/** Each view: the map, a setup run in the page, seconds to run, and what to read back. */
const PREP = `const g = curbsideDemo; g.setAutoDemo?.(false); g.setHeat?.(0);`;
const V = {
  fireworks: {
    map: 'city',
    setup: `${PREP} g.setWeather('clear'); g.setTime(23.95); g.setCameraStyle('overhead'); g.teleport(0, 0); if (!g.onFoot) g.toggleOnFoot();`,
    run: 6,
    frames: 12,
    read: `({ shells: curbsideDemo.worldFireworks.shells })`,
  },
  searchlights: {
    map: 'city',
    setup: `${PREP} g.setWeather('clear'); g.setTime(22); const s = g.worldSearchlights.lights[0]; g.setCameraStyle('overhead'); g.teleport(s.x + 30, s.z + 20); if (g.onFoot) g.toggleOnFoot();`,
    frames: 3,
    run: 4,
    read: `({ lights: curbsideDemo.worldSearchlights.lights.map((s) => [Math.round(s.x), Math.round(s.y * 10) / 10, Math.round(s.z)]) })`,
  },
  sprinklers: {
    map: 'city',
    // A sprinkler running now (45 of every 75 s), by day, dry.
    setup: `${PREP} g.setWeather('clear'); g.setTime(11); const w = g.worldParkWater; window.__probeDrops0 = w.drops; g.setCameraStyle('overhead'); const s = w.sprinklers[0]; g.teleport(s.x + 3, s.z + 3); if (!g.onFoot) g.toggleOnFoot();`,
    run: 6,
    read: `({ sprinklers: curbsideDemo.worldParkWater.sprinklers.length, drops: curbsideDemo.worldParkWater.drops - window.__probeDrops0 })`,
  },
  fountain: {
    map: 'city',
    setup: `${PREP} g.setWeather('clear'); g.setTime(21.5); const w = g.worldParkWater; const f = w.fountains[0]; g.setCameraStyle('overhead'); g.teleport(f.x + 7, f.z + 7); if (!g.onFoot) g.toggleOnFoot();`,
    run: 5,
    read: `({ fountains: curbsideDemo.worldParkWater.fountains.map((f) => [f.x, f.z]) })`,
  },
  flyover: {
    map: 'city',
    setup: `${PREP} g.setWeather('clear'); g.setTime(12); g.setCameraStyle('overhead'); g.teleport(g.spawn.x, g.spawn.z); if (!g.onFoot) g.toggleOnFoot(); g.worldFlyovers.flyovers.sendNow('plane', g.spawn.x, g.spawn.z, Math.PI / 4, 30);`,
    run: 1.2,
    read: `({ shadow: { ...curbsideDemo.worldFlyovers.flyovers.shadow } })`,
  },
  steam: {
    map: 'city',
    setup: `${PREP} g.setWeather('clear'); g.setTime(23); window.__probePuffs0 = g.phase6.puffs; const v = g.phase6.steam.vents.reduce((b, v) => (Math.hypot(v.x - g.spawn.x, v.z - g.spawn.z) < Math.hypot(b.x - g.spawn.x, b.z - g.spawn.z) ? v : b)); g.setCameraStyle('overhead'); g.teleport(v.x + 6, v.z + 6); if (!g.onFoot) g.toggleOnFoot();`,
    run: 5,
    read: `({ puffs: curbsideDemo.phase6.puffs - window.__probePuffs0, vents: curbsideDemo.phase6.steam.vents.length })`,
  },
  snow: {
    map: 'northridge',
    setup: `${PREP} g.setWeather('snow'); g.setTime(13); g.setCameraStyle('overhead'); g.teleport(g.spawn.x, g.spawn.z); if (!g.onFoot) g.toggleOnFoot();`,
    run: 4,
    read: `({ flakes: curbsideDemo.weather.snowMesh.count, visible: curbsideDemo.weather.snowMesh.visible })`,
  },
  spray: {
    map: 'city',
    // A wet road at full storm: the traffic's tyres throw spray (carFx `sprayRate`), seen from the chase view.
    setup: `${PREP} g.setWeather('storm'); g.setTime(14); g.teleport(g.spawn.x, g.spawn.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraStyle('chase');`,
    run: 6,
    read: `({ wetness: curbsideDemo.curbsideWeather.wetness, particles: curbsideDemo.particles.activeCount })`,
  },
};

const results = {};
async function openMap(map) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.error('[navigated]', f.url()); });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || process.env.PROBE_VERBOSE) console.error(`[console ${m.type()}]`, m.text().slice(0, 600)); });
  await page.goto(`http://localhost:${port}/curbside-city/index.html?map=${map}&play=1&tier=${tier}&fresneldev${args.query ? `&${args.query}` : ''}`, { waitUntil: 'load', timeout: 180_000 });
  await page.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60 && !!window.curbsideDemo, null, { timeout: 600_000, polling: 500 });
  await sleep(2000);
  return page;
}

const pages = new Map();
/** One map's page at a time (two game pages at once run the box out of GPU memory). */
const pageFor = async (map) => {
  if (!pages.has(map)) {
    for (const [m, p] of pages) {
      await p.close();
      pages.delete(m);
    }
    pages.set(map, await openMap(map));
  }
  return pages.get(map);
};

try {
  for (const name of views) {
    if (name === 'edges') continue;
    const v = V[name];
    if (!v) { console.error(`unknown view ${name}`); continue; }
    const page = await pageFor(v.map);
    await page.evaluate(v.setup);
    await sleep(v.run * 1000);
    const r = await page.evaluate(v.read);
    results[name] = r;
    console.log(name, JSON.stringify(r));
    await page.screenshot({ path: `${out}/${name}.png` });
    // A burst of frames for the short-lived ones (a shell's flash lasts 0.9 s).
    for (let k = 1; k < (v.frames ?? 1); k++) {
      await sleep(250);
      await page.screenshot({ path: `${out}/${name}-${k}.png` });
    }
  }
  if (views.includes('edges')) {
    for (const map of (args.edgeMaps ?? 'city,lowkey').split(',')) {
      const page = await pageFor(map);
      const r = await page.evaluate(async () => {
        const g = window.curbsideDemo;
        g.setAutoDemo?.(false);
        g.setWeather('clear');
        g.setTime(15);
        const graph = g.graph;
        const cw = graph.edges.filter((e) => e.style === 'causeway');
        const segDist = (x, z, a, b) => {
          const vx = b.x - a.x, vz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1)));
          return Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
        };
        const onDeck = (x, z) => cw.some((e) => {
          const a = graph.nodes[e.from], b = graph.nodes[e.to];
          if (segDist(x, z, a, b) > e.roadWidth / 2) return false;
          if ((!a.shape && Math.hypot(x - a.x, z - a.z) < 14) || (!b.shape && Math.hypot(x - b.x, z - b.z) < 14)) return false;
          return true;
        });
        // Stand on the bridge's middle, on foot (the walkers and traffic come and go round the player).
        const mid = cw[Math.floor(cw.length / 2)];
        const mx = (graph.nodes[mid.from].x + graph.nodes[mid.to].x) / 2, mz = (graph.nodes[mid.from].z + graph.nodes[mid.to].z) / 2;
        g.teleport(mx + 12, mz + 12);
        if (!g.onFoot) g.toggleOnFoot();
        let pedsOnDeck = 0, samples = 0, bridgeCars = 0, phantom = 0, strays = 0;
        const deckPeds = new Map();
        const fast = new Map();
        const t0 = performance.now();
        while (performance.now() - t0 < 40_000) {
          await new Promise((res) => setTimeout(res, 100));
          samples++;
          for (const p of g.crowd.pedestrians) {
            if (!onDeck(p.x, p.z)) continue;
            pedsOnDeck++;
            // On the deck and walking for a sidewalk out of reach (more than 240 m off): a stale walk.
            const wk = p.mode === 'walk' && p.walk.walk >= 0 ? g.crowd.network.walks[p.walk.walk] : null;
            if (wk && Math.hypot(wk.xs[p.walk.i] - p.x, wk.zs[p.walk.i] - p.z) > 240) strays++;
            if (!deckPeds.has(p.id)) deckPeds.set(p.id, { at: [Math.round(p.x), Math.round(p.z)], mode: p.mode, walk: p.walk, hp: p.hp, t: samples });
          }
          for (const a of g.traffic.agents) {
            if (a.parked || !a.occupied || a.wrecked || a.away || a.edge?.style !== 'causeway') { fast.delete(a.id); continue; }
            bridgeCars++;
            if (a.speed > 5) fast.set(a.id, true);
            if (!graph.nodes[a.edge.to].shape || a.speed > 1 || !fast.get(a.id)) continue;
            fast.set(a.id, false);
            const ahead = (x, z) => Math.hypot(x - a.x, z - a.z) < 20 && (x - a.x) * Math.sin(a.yaw) + (z - a.z) * Math.cos(a.yaw) > 0;
            const p = g.player.position;
            if (!ahead(p.x, p.z) && !g.traffic.agents.some((b) => b !== a && ahead(b.x, b.z))) phantom++;
          }
        }
        return { causewayPieces: cw.length, samples, pedsOnDeck, strayWalkerSamples: strays, deckPeds: [...deckPeds.values()].slice(0, 10), player: [Math.round(mx + 12), Math.round(mz + 12)], bridgeCarSamples: bridgeCars, phantomStops: phantom };
      });
      await (await pageFor(map)).screenshot({ path: `${out}/edges-${map}.png` });
      results[`edges-${map}`] = r;
      console.log(`edges-${map}`, JSON.stringify(r));
    }
  }
} finally {
  writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
  await browser.close();
  stop();
}
