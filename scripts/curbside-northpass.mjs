/**
 * Tours Northpass in a browser: the places worth stopping at, by day, dusk, night and in the rain, on one renderer.
 * Checks that each draws within the phone's budget and that nothing goes wrong; saves pictures with ROADMAP_SHOTS set.
 *
 *   ROADMAP_SHOTS=/some/dir node scripts/curbside-northpass.mjs [--webgpu] [--tier=high] [--only=lodge,arch] [--budget]
 *
 * --budget: drive every road instead, and measure the ten heaviest views on it; nothing may be compiled on the way.
 * Run it on the phone tier.
 * Serves the sources; no build needed. NORTHPASS_CACHE: where Vite keeps its work.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const has = (f) => process.argv.includes(`--${f}`), arg = (f) => process.argv.find((a) => a.startsWith(`--${f}=`))?.split('=')[1];
const backend = has('webgpu') ? 'webgpu' : 'webgl', tier = arg('tier') ?? 'phone', phone = tier === 'phone';
/** The phone's: draw calls, triangles. */
const DRAWS = 165, TRIANGLES = 310000;

/** From (x, z), `up` m over the ground, at (x, z), `up` m over the ground there; the hour and the weather. */
const VIEWS = {
  lodge: { eye: [-250, 214, 6], at: [-326, 296, 5], hour: 17.4 },
  'lodge-dawn': { eye: [-392, 190, 3], at: [-320, 296, 9], hour: 6.4 },
  'lodge-night': { eye: [-300, 236, 3], at: [-326, 300, 9], hour: 21.5 },
  jetty: { eye: [-318, 268, 2.6], at: [-338, 190, 0], hour: 18.1 },
  mirror: { eye: [-300, 246, 2.2], at: [-430, -120, 40], hour: 16.8 },
  arch: { eye: [272, -312, 26], at: [331, -408, 24], hour: 16.5 },
  falls: { eye: [396, -520, 9], at: [458, -604, 26], hour: 15.5 },
  covered: { eye: [84, -88, 5], at: [50, -58, 5], hour: 17.2 },
  main: { eye: [170, 331, 3.2], at: [70, 326, 4], hour: 17.8 },
  'main-night': { eye: [110, 330, 2.4], at: [20, 330, 4], hour: 22 },
  motel: { eye: [222, 566, 2.6], at: [196, 530, 5], hour: 20.6 },
  switchbacks: { eye: [430, 120, 40], at: [640, 90, 50], hour: 16.4 },
  lookout: { eye: [778, 44, 9], at: [748, 10, 9], hour: 18.3 },
  view: { eye: [752, 20, 13.2], at: [-400, 100, 0], hour: 17.6 },
  grove: { eye: [-592, -372, 2.4], at: [-560, -392, 6], hour: 17 },
  birch: { eye: [-206, -408, 2.2], at: [-120, -360, 4], hour: 16.2 },
  burnt: { eye: [664, -210, 3], at: [670, -300, 6], hour: 18.6 },
  camp: { eye: [-361.5, -191.5, 1.9], at: [-369.5, -201, 1.2], hour: 20.3 },
  mill: { eye: [-560, 452, 5], at: [-520, 492, 4], hour: 17.1 },
  trestle: { eye: [-742, 286, 3], at: [-800, 332, 4], hour: 16.9 },
  springs: { eye: [-890, -78, 3], at: [-914, -98, 1], hour: 6.7 },
  tunnel: { eye: [262, 676, 4], at: [276, 730, 8], hour: 12 },
  rain: { eye: [200, 420, 3], at: [170, 330, 3], hour: 15, weather: 'rain' },
  'rain-lake': { eye: [-190, 200, 4], at: [-330, 290, 6], hour: 17, weather: 'rain' },
  stars: { eye: [40, 210, 2], at: [-200, -500, 160], hour: 23.6 },
  noon: { eye: [-60, 250, 5], at: [200, -300, 60], hour: 12 },
};

const server = await createServer({ configFile: 'vite.config.ts', cacheDir: process.env.NORTHPASS_CACHE, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const errors = [];
try {
  const page = await browser.newPage(phone ? { isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(600000);
  page.on('pageerror', (e) => { errors.push(e.message); console.error(e); });
  page.on('console', (m) => {
    if ((m.type() === 'error' || /unavailable|device lost|WGSL|shader/i.test(m.text())) && !/favicon|Failed to load resource/.test(m.text())) { errors.push(m.text().slice(0, 300)); console.error(m.text().slice(0, 1200)); }
  });
  await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=northpass&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=${tier}&backend=${backend}`);
  await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
  // Playing: what the loading screen compiles is not a hitch in play.
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
  console.log(backend, await page.evaluate(() => ({ ...window.__fresnel.stats(), foliage: window.curbsideDemo.foliage?.stats })));
  const measure = () => page.evaluate(async () => {
    for (let i = 0; i < 14; i++) await new Promise(requestAnimationFrame);
    const s = window.__fresnel.stats();
    return { draws: s.draws, triangles: s.triangles };
  });
  if (has('budget')) {
    const { graphFromMap } = await server.ssrLoadModule(fileURLToPath(new URL('../examples/curbside-city/island/islandMap.ts', import.meta.url)));
    const map = JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/maps/northpass.json', import.meta.url), 'utf8'));
    const stops = graphFromMap(map).edges.flatMap((E) => Array.from({ length: Math.ceil((E.xs.length - 2) / 20) }, (_, k) => {
      const i = 2 + k * 20;
      return [E.xs[i], E.zs[i], Math.atan2(E.xs[i] - E.xs[i - 1], E.zs[i] - E.zs[i - 1])];
    }));
    assert.ok(stops.length > 150, `only ${stops.length} stops on the park's roads`);
    const seen = [];
    // What is compiled from here on would have been a hitch in play. (Not what is compiled beside it: near the road to
    // Northridge that place is got ready, in the same renderer, `travel/nextPlace.ts`.)
    await page.evaluate(() => {
      const p = window.curbsideDemo.pipeline.renderer._pipelines, { getForRender } = p;
      window.__compiled = [];
      p.getForRender = function (o, ...rest) {
        const n = this.caches.size, out = getForRender.call(this, o, ...rest);
        if (this.caches.size > n && !Array.isArray(rest[0])) window.__compiled.push(`${o.object.name || o.object.type} / ${o.material.name || o.material.type} (${window.__at})`);
        return out;
      };
    });
    for (const [x, z, h] of stops) for (const turn of [0, Math.PI]) {
      const r = await page.evaluate(async ([px, pz, a]) => {
        // Near Northridge's road, StandbyPage can briefly stand in for the real document between tasks.
        while (!document.body?.isConnected || !window.curbsideDemo) await new Promise((done) => setTimeout(done, 10));
        const d = window.curbsideDemo;
        window.__at = `${px | 0}, ${pz | 0}`;
        d.teleport(px, pz, a); d.setLook(a + Math.PI, 0.1); d.camRig.snap();
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        const s = window.__fresnel.stats();
        return { draws: s.draws, triangles: s.triangles };
      }, [x, z, h + turn]);
      seen.push({ x: Math.round(x), z: Math.round(z), turn: +(h + turn).toFixed(2), ...r });
    }
    const worst = [...new Set([...[...seen].sort((a, b) => b.triangles - a.triangles).slice(0, 10), ...[...seen].sort((a, b) => b.draws - a.draws).slice(0, 10)])];
    console.table(worst);
    const compiled = await page.evaluate(() => window.__compiled);
    console.log(`${stops.length * 2} views, ${compiled.length} pipelines compiled in play`, compiled);
    if (phone) assert.deepEqual(compiled, []);
    if (phone) for (const w of worst) assert.ok(w.draws <= DRAWS && w.triangles <= TRIANGLES, `over budget at ${w.x}, ${w.z}: ${w.draws} draws, ${w.triangles} triangles`);
  } else {
    await page.evaluate(() => {
      const d = window.curbsideDemo;
      d.camRig.update = () => {};
      d.lift.carry = (camera) => {
        const v = window.__view;
        if (!v) return;
        const up = ([x, z, h]) => [x, Math.max(d.lift.at(x, z), d.lift.ground(x, z) - d.lift.base) + h, z];
        camera.position.set(...up(v.eye));
        camera.lookAt(...up(v.at));
        // The hand and what it holds hang on the camera, for the first-person view.
        for (const o of camera.children) o.traverse((q) => q.layers.disableAll());
        camera.updateMatrixWorld();
      };
    });
    const only = arg('only')?.split(','), wrong = [];
    for (const [name, v] of Object.entries(VIEWS)) {
      if (only && !only.includes(name)) continue;
      await page.evaluate((view) => {
        const d = window.curbsideDemo;
        d.setWeather(view.weather ?? 'clear');
        d.setTime(view.hour);
        // The player waits behind the camera, or as near to there as is dry.
        const [ex, ez] = view.eye, dx = ex - view.at[0], dz = ez - view.at[1], back = Math.atan2(dz, dx), wet = (px, pz) => d.waterQuery.wet(px, pz);
        let x = ex, z = ez;
        for (let i = 0; i < 40; i++) {
          const a = back + Math.ceil(i / 2) * (i % 2 ? 0.45 : -0.45), r = 9 + Math.floor(i / 7) * 6;
          x = ex + Math.cos(a) * r;
          z = ez + Math.sin(a) * r;
          if (!wet(x, z)) break;
        }
        d.teleport(x, z, Math.atan2(-dx, -dz));
        window.__view = view;
      }, v);
      const s = await measure();
      if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: `${process.env.ROADMAP_SHOTS}/${name}-${backend}-${tier}.png` });
      console.log(name, s);
      if (phone && (s.draws > DRAWS || s.triangles > TRIANGLES)) wrong.push(`${name} is over the phone's budget`);
      // One flat colour, clear of the HUD: nothing was drawn.
      const { width, height } = page.viewportSize(), clip = { x: width * 0.35, y: height * 0.2, width: width * 0.3, height: height * 0.25 };
      if ((await page.screenshot({ clip })).length < 2000) wrong.push(`${name} is blank`);
    }
    assert.deepEqual(wrong, []);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
