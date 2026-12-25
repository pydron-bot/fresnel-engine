/**
 * Tours Palmera in a browser: the places worth stopping at, by day, dusk, night and in the rain, on one renderer.
 * Checks that each draws within the phone's budget and that nothing goes wrong; saves pictures with ROADMAP_SHOTS set.
 *
 *   ROADMAP_SHOTS=/some/dir node scripts/curbside-palmera.mjs [--webgpu] [--tier=high] [--only=pier,casino] [--meshes] [--budget]
 *
 * --meshes: say what the triangles of each view are (with --events, of the two heaviest).
 * --budget: drive every road instead, and measure the ten heaviest views on it, and the police helicopter coming down in
 * the road (what happens in the street with the most draws of its own). Run it on the phone tier. --events: only that.
 * Serves the sources; no build needed. PALMERA_CACHE: where Vite keeps its work.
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
  parade: { eye: [-196, -8, 3], at: [-172, -120, 9], hour: 12.4 },
  'parade-sunset': { eye: [-199, 96, 2.6], at: [-170, -30, 9], hour: 18.7 },
  'parade-night': { eye: [-190, -30, 2.2], at: [-168, -130, 9], hour: 21.6 },
  'parade-rain': { eye: [-184, 40, 2], at: [-172, -80, 7], hour: 21.8, weather: 'rain' },
  'parade-rain-day': { eye: [-184, 200, 2.6], at: [-172, 90, 7], hour: 15, weather: 'rain' },
  cafe: { eye: [-164, 182, 2], at: [-110, 178, 3], hour: 17.4 },
  beach: { eye: [-283, -84, 2.6], at: [-256, -160, 1.6], hour: 13.2 },
  'beach-sunset': { eye: [-243, -28, 2.8], at: [-330, -4, 4], hour: 18.9 },
  bandstand: { eye: [-290, 168, 2.4], at: [-262, 160, 4], hour: 20.3 },
  boardwalk: { eye: [-231, -250, 2.4], at: [-224, -150, 3], hour: 10.6 },
  pier: { eye: [-268, 128, 7], at: [-440, 62, 14], hour: 18.6 },
  'pier-night': { eye: [-300, 104, 4], at: [-470, 60, 16], hour: 21.4 },
  'pier-deck': { eye: [-392, 60, 2.6], at: [-480, 60, 12], hour: 20.2 },
  casino: { eye: [-84, 26, 3], at: [-44, 0, 13], hour: 21.2 },
  canal: { eye: [116, 90, 2.4], at: [116, 180, 3], hour: 17.6 },
  'canal-bridge': { eye: [98, 40, 3.4], at: [120, 62, 2.6], hour: 11.4 },
  'canal-night': { eye: [117, -112, 1.6], at: [115, -180, 4], hour: 20.7 },
  marina: { eye: [250, -8, 5], at: [310, -126, 2], hour: 16.2 },
  'marina-night': { eye: [326, -40, 3], at: [226, -120, 20], hour: 20.9 },
  garden: { eye: [-74, -198, 3], at: [-36, -242, 6], hour: 15.6 },
  market: { eye: [-70, 252, 2.4], at: [-34, 222, 3], hour: 17.2 },
  coral: { eye: [-88, -70, 2.2], at: [-90, -190, 7], hour: 19.6 },
  palm: { eye: [22, 226, 2.4], at: [18, 90, 12], hour: 9.2 },
  hill: { eye: [40, 404, 4], at: [96, 372, 6], hour: 18.4 },
  overlook: { eye: [-46, 506, 5], at: [-40, 0, 4], hour: 18.8 },
  'overlook-night': { eye: [-30, 474, 6], at: [-60, 40, 6], hour: 22 },
  corniche: { eye: [-262, 520, 4], at: [-236, 420, 10], hour: 18.5 },
  skyway: { eye: [150, -544, 4], at: [300, -520, 3], hour: 18.8 },
  arrival: { eye: [-420, -560, 5], at: [-120, -300, 0], hour: 19.4 },
  air: { eye: [-420, 330, 110], at: [-60, -40, 5], hour: 12.6 },
  dawn: { eye: [-250, -360, 3], at: [-330, -240, 2], hour: 6.2 },
};

const server = await createServer({ configFile: 'vite.config.ts', cacheDir: process.env.PALMERA_CACHE, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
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
  await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=palmera&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=${tier}&backend=${backend}`);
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
  /** What the triangles of the view are, by mesh. */
  const meshes = () => page.evaluate(() => window.__meshes()), made = new Map();
  if (has('meshes')) await page.evaluate(() => { window.__meshes = () => {
    const { scene, camera } = window.curbsideDemo, eye = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse), all = new Map();
    const seen = (o) => {
      if (!o.frustumCulled || !o.geometry.boundingSphere) return true;
      const { center, radius } = o.geometry.boundingSphere, c = center.clone().applyMatrix4(o.matrixWorld), [a, b, , w] = [0, 1, 2, 3].map((r) => eye.elements[r] * c.x + eye.elements[r + 4] * c.y + eye.elements[r + 8] * c.z + eye.elements[r + 12]);
      return w > -radius && Math.abs(a) < w * 1 + radius * 2.2 && Math.abs(b) < w + radius * 2.6;
    };
    scene.traverseVisible((o) => {
      if (!o.isMesh || !o.count && o.isInstancedMesh || !seen(o)) return;
      const g = o.geometry, n = Math.min(g.drawRange.count, (g.index ?? g.attributes.position).count) / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? Math.min(g.instanceCount, 1e6) : 1), k = o.name || o.material.name || o.parent?.name || '?';
      const at = all.get(k) ?? { draws: 0, triangles: 0 };
      at.draws++; at.triangles += Math.round(n); all.set(k, at);
    });
    return Object.fromEntries([...all].sort((a, b) => b[1].triangles - a[1].triangles).slice(0, 26));
  }; });
  if (has('budget') || has('events')) {
    const { graphFromMap } = await server.ssrLoadModule(fileURLToPath(new URL('../examples/curbside-city/island/islandMap.ts', import.meta.url)));
    const map = JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/maps/palmera.json', import.meta.url), 'utf8'));
    const stops = graphFromMap(map).edges.flatMap((E) => Array.from({ length: Math.ceil((E.xs.length - 2) / 20) }, (_, k) => {
      const i = 2 + k * 20;
      return [E.xs[i], E.zs[i], Math.atan2(E.xs[i] - E.xs[i - 1], E.zs[i] - E.zs[i - 1])];
    }));
    assert.ok(stops.length > 150, `only ${stops.length} stops on Palmera's roads`);
    const seen = [];
    // What is compiled from here on would have been a hitch in play. (Not what is compiled beside it: near the roads to
    // Port Sterling and Low Key the next place is got ready, in the same renderer, `travel/nextPlace.ts`.)
    await page.evaluate(() => {
      const p = window.curbsideDemo.pipeline.renderer._pipelines, { getForRender } = p;
      window.__compiled = [];
      p.getForRender = function (o, ...rest) {
        const n = this.caches.size, out = getForRender.call(this, o, ...rest);
        if (this.caches.size > n && !Array.isArray(rest[0])) window.__compiled.push(`${o.object.name || o.object.type} / ${o.material.name || o.material.type} (${window.__at})`);
        return out;
      };
    });
    if (!has('events')) for (const [x, z, h] of stops) for (const turn of [0, Math.PI]) {
      const r = await page.evaluate(async ([px, pz, a]) => {
        const d = window.curbsideDemo;
        window.__at = `${px | 0}, ${pz | 0}`;
        d.teleport(px, pz, a); d.setLook(a + Math.PI, 0.1); d.camRig.snap();
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        const s = window.__fresnel.stats();
        return { draws: s.draws, triangles: s.triangles };
      }, [x, z, h + turn]);
      seen.push({ x: Math.round(x), z: Math.round(z), turn: +(h + turn).toFixed(2), ...r });
    }
    // Its crew, its barriers and its smoke as well, from the hotel front to the hill: as it falls, down, and put out.
    let down = 0;
    for (const [i, j] of [[51, 444], [-172, -20], [-90, -120], [-164, 182]].entries()) {
      await page.evaluate(([x, z, k]) => { const d = window.curbsideDemo; window.__at = 'the helicopter'; d.setTime(13 + k * 3); d.teleport(x, z, 0); }, [...j, i]);
      const from = await page.evaluate(async () => {
        for (let n = 0; n < 8; n++) {
          for (let f = 0; f < 4; f++) await new Promise(requestAnimationFrame);
          if (window.curbsideDemo.events.start('helicopter-down')) return true;
        }
        return false;
      });
      if (!from) continue;
      down++;
      for (const seconds of [6, 12, 16]) {
        const views = await page.evaluate(async (sec) => {
          const d = window.curbsideDemo, e = d.events, views = [], l = { ...d.livingCity.deps, dt: 1 / 60 };
          for (let t = 0; t < sec; t += l.dt) { l.simTime += l.dt; e.world.deps = l; e.director.step(l.dt, e.world); }
          for (let k = 0; k < 4; k++) {
            const w = e.where('helicopter-down');
            if (!w) break;
            const a = k * Math.PI / 2, x = w.x + Math.sin(a) * 13, z = w.z + Math.cos(a) * 13;
            d.teleport(x, z, a + Math.PI); d.setLook(a, 0.1); d.camRig.snap();
            for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
            const s = window.__fresnel.stats();
            views.push({ x: Math.round(x), z: Math.round(z), turn: `helicopter ${k}`, draws: s.draws, triangles: s.triangles, meshes: window.__meshes?.() });
          }
          return views;
        }, seconds);
        for (const { meshes: of, ...v } of views) { seen.push(v); if (of) made.set(v, of); }
      }
      await page.evaluate(() => window.curbsideDemo.events.stop());
    }
    assert.ok(down > 1, `the helicopter came down ${down} times`);
    console.log('the helicopter:', Math.max(...seen.filter((v) => String(v.turn).startsWith('heli')).map((v) => v.draws)), 'draws at most');
    const worst = [...new Set([...[...seen].sort((a, b) => b.triangles - a.triangles).slice(0, 10), ...[...seen].sort((a, b) => b.draws - a.draws).slice(0, 10)])];
    console.table(worst);
    for (const v of worst.filter((w) => made.has(w)).slice(0, 2)) { console.log(`${v.x}, ${v.z}, ${v.turn}: ${v.triangles}`); console.table(made.get(v)); }
    const compiled = await page.evaluate(() => window.__compiled);
    console.log(`${seen.length} views, ${compiled.length} pipelines compiled in play`, compiled);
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
        // As after an hour of it, not at the first drop.
        if (view.weather === 'rain') d.weather.wetness = 1;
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
      if (has('meshes')) console.table(await meshes());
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
