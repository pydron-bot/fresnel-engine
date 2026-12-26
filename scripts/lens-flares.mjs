/**
 * Lens flares in both games, in a browser: the same view with and without them, on one renderer and level. Checks that
 * the light a view is about glares in the open and not behind something, nor once it is broken, that the top-down picture
 * has none, that nothing compiles once the game runs, and says what they cost. Pictures with ROADMAP_SHOTS set.
 *
 *   ROADMAP_SHOTS=/some/dir node scripts/lens-flares.mjs <city|palmera|storm> [--webgpu] [--tier=high] [--only=sun,oncoming]
 *
 * Serves the sources; no build needed. LENS_CACHE: where Vite keeps its work.
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const what = process.argv[2] ?? 'city', has = (f) => process.argv.includes(`--${f}`), arg = (f) => process.argv.find((a) => a.startsWith(`--${f}=`))?.split('=')[1];
const backend = has('webgpu') ? 'webgpu' : 'webgl', tier = arg('tier') ?? 'phone', phone = tier === 'phone', shots = process.env.ROADMAP_SHOTS, only = arg('only')?.split(',');
const DRAWS = 165, TRIANGLES = 310000;
const root = fileURLToPath(new URL('..', import.meta.url)), storm = what === 'storm';
const src = (f) => `${root}src/${f}`;

/**
 * Curbside. `eye`/`at`: x, z, height over the ground. `sunward`: look toward the sky's disc, so many degrees off it.
 * `drive`: the game's own camera, the car turned toward the sun (`road`: x, z and heading, along a road). `car`: this far in front of a car of the traffic, `side` m off its line.
 * `lamp`: beside a street lamp (`down`: which was just knocked over). `need`: the light the view is about glares (false: it doesn't);
 * that is the car, the lamp, or else the sun.
 */
const CITY = {
  // One street: in the open, a house's edge over half of the sun, and behind the house.
  sun: { eye: [61.4, -66, 1.7], sunward: 10, hour: 18.3, need: true },
  'sun-half': { eye: [61.4, -61.3, 1.7], sunward: 10, hour: 18.3 },
  'sun-hidden': { eye: [61.4, -57, 1.7], sunward: 10, hour: 18.3, need: false },
  'drive-sun': { drive: 'chase', hour: 18.3 },
  'drive-sun-first': { drive: 'firstPerson', hour: 18.3 },
  noon: { eye: [61.4, -66, 1.7], sunward: 180, hour: 12.5, need: false },
  oncoming: { car: 13, side: 2.6, hour: 22, need: true },
  'oncoming-near': { car: 6.5, side: 1.6, hour: 22, need: true },
  'oncoming-rain': { car: 13, side: 2.6, hour: 22, weather: 'rain', need: true },
  lamps: { car: -9, side: 1.5, hour: 22 },
  'lamp-stands': { lamp: true, hour: 22, weather: 'rain', need: true },
  'lamp-down': { lamp: true, down: true, hour: 22, weather: 'rain', need: false },
  chase: { hour: 22 },
  above: { above: true, hour: 22, same: true },
  'above-day': { above: true, hour: 17.5, same: true },
  'lights-out': { car: 13, side: 2.6, hour: 22, dark: true, need: true },
};
const PALMERA = {
  sunset: { eye: [-243, -28, 2.8], sunward: 8, hour: 18.9, need: true },
  // On the long bridge, as the driver sees it.
  'drive-sun-first': { drive: 'firstPerson', road: [-276.8, -561.5, -1.5885], hour: 18.6, need: true },
  parade: { eye: [-199, 96, 2.6], sunward: 0, hour: 18.6, need: true },
  boats: { eye: [326, -40, 3], at: [226, -120, 8], hour: 20.9 },
};
/** Storm Rescue. `beam`: degrees the lighthouse points off the camera. */
const STORM = {
  title: { title: true, mood: { hour: 17.6, sea: 0.2, rain: 0 } },
  'light-1': { eye: [60, 260], light: true, beam: 24, mood: { hour: 18.6, sea: 0.4, rain: 0.1 } },
  'light-2': { eye: [60, 260], light: true, beam: 8, mood: { hour: 18.6, sea: 0.4, rain: 0.1 } },
  'light-3': { eye: [60, 260], light: true, beam: 0, mood: { hour: 18.6, sea: 0.4, rain: 0.1 }, about: 'light', need: true },
  'light-storm': { eye: [60, 260], light: true, beam: 0, mood: { hour: 20, sea: 0.85, rain: 0.8 }, about: 'light', need: true },
  sunset: { sun: true, mood: { hour: 16.6, sea: 0.16, rain: 0 }, about: 'sun' },
  searchlight: { bow: true, mood: { hour: 19, sea: 0.3, rain: 0.1 }, about: 'searchlight', need: true },
  distress: { flare: true, mood: { hour: 19.6, sea: 0.6, rain: 0.4 }, about: 'flare', need: true },
};

const server = await createServer({
  configFile: storm ? false : `${root}vite.config.ts`, ...(storm ? { root: `${root}external/storm-rescue` } : {}), cacheDir: process.env.LENS_CACHE, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } },
  ...(storm ? { define: { __VERSION__: '"0"' }, build: { target: 'es2022' }, optimizeDeps: { esbuildOptions: { target: 'es2022' } }, resolve: { alias: [
    ...['webgpu', 'offline'].map((n) => ({ find: `fresnel-engine/${n}`, replacement: src(`${n}/index.ts`) })),
    ...['vehicles', 'characters', 'combat', 'urban', 'stylized'].map((n) => ({ find: `fresnel-engine/${n}`, replacement: src(`kits/${n}/index.ts`) })),
    { find: /^fresnel-engine$/, replacement: src('index.ts') },
  ] } } : {}),
});
await server.listen();
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const errors = [], wrong = [], costs = [];
try {
  const page = await browser.newPage(phone ? { isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(600000);
  page.on('pageerror', (e) => { errors.push(e.message); console.error(e); });
  page.on('console', (m) => {
    if ((m.type() === 'error' || /unavailable|device lost|WGSL|shader/i.test(m.text())) && !/favicon|Failed to load resource/.test(m.text())) { errors.push(m.text().slice(0, 300)); console.error(m.text().slice(0, 1200)); }
  });
  const base = server.resolvedUrls.local[0], began = Date.now();
  if (storm) {
    await page.goto(`${base}index.html?tier=${tier}&backend=${backend}&governor=0`);
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  } else {
    await page.goto(`${base}curbside-city/index.html?${what === 'palmera' ? 'map=palmera&' : ''}play=1&smoke&view=chase&seed=1234&pace=fixed&tier=${tier}&backend=${backend}`);
    await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
  }
  // The title card would hide half of what there is to see.
  if (storm) await page.addStyleTag({ content: 'body > :not(#game) { visibility: hidden !important }' });
  console.log(what, backend, tier, `loaded in ${Math.round((Date.now() - began) / 1000)} s`);

  await page.evaluate((isStorm) => {
    const d = isStorm ? window.stormRescue.game : window.curbsideDemo, { pipeline } = d;
    const p = pipeline.renderer._pipelines, { getForRender } = p;
    const w = (window.__lens = {
      compiled: [], view: null, eye: null,
      flares: () => (isStorm ? d.glare.lens : d.flares.lens),
      frames: async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); },
      stats: () => {
        const f = w.flares(), s = pipeline.stats;
        const quads = Array.from({ length: f.drawn }, (_, i) => f.quadAt(i));
        return { on: f.active, lights: quads.filter((q) => q.shape === 0).length, quads: f.drawn, most: Math.max(0, ...quads.map((q) => q.r)), coverage: +f.coverage.toFixed(3), draws: s.draws, triangles: s.triangles };
      },
      /** What the view is about, as the flares know it: their keys. */
      about: () => {
        if (isStorm) return [w.view.about === 'flare' ? d.effects.flares[0]?.lamp : w.view.about];
        if (w.view.lamp) return [w.lamp];
        return w.view.car ? [...(d.flares.lamps.get(w.car) ?? []), ...(d.flares.lamps.get(w.car.sim) ?? [])].slice(0, 3) : ['sky'];
      },
      /** Whether it is among the lights drawn, in sight or not. */
      drawn: () => { const f = w.flares(), keys = w.about(); return Array.from({ length: f.drawn }, (_, i) => f.quadAt(i)).some((q) => keys.includes(f.bySlot[q.slot])); },
      /** Its glow, how strong it is times how much of its light is seen. (After `seen`.) */
      shown: () => { const f = w.flares(), keys = w.about(); return Math.max(0, ...Array.from({ length: f.drawn }, (_, i) => f.quadAt(i)).filter((q) => q.shape === 0 && keys.includes(f.bySlot[q.slot])).map((q) => q.r * w.strip[q.slot])); },
      /** How much of each light in use the strip says is seen. */
      seen: async () => {
        const f = w.flares(), a = await pipeline.renderer.readRenderTargetPixelsAsync(f.strip, 0, 0, f.strip.width, 1), half = (h) => { const e = (h >> 10) & 31, m = h & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024); };
        w.strip = Array.from({ length: f.strip.width }, (_, s) => +(a instanceof Uint16Array ? half(a[s * 4]) : a[s * 4]).toFixed(3));
        return [...new Set(Array.from({ length: f.drawn }, (_, i) => f.quadAt(i).slot))].map((s) => w.strip[s]);
      },
    });
    p.getForRender = function (o, ...rest) {
      const n = this.caches.size, out = getForRender.call(this, o, ...rest);
      if (this.caches.size > n && !Array.isArray(rest[0])) w.compiled.push(`${o.object.name || o.object.type} / ${o.material.name || o.material.type}`);
      return out;
    };
    if (isStorm) return;
    // The camera where the view says, in place of the game's own.
    const own = d.camRig.update.bind(d.camRig), at = (x, z) => d.lift?.at(x, z) ?? 0, carry = d.lift?.carry.bind(d.lift);
    const place = (camera) => {
      const v = w.view;
      if (!v || v.above || !(v.eye || v.car || v.lamp)) return false;
      let eye = v.eye, look = v.at;
      if (v.car) {
        const a = w.car.sim ?? w.car, s = Math.sin(a.yaw ?? a.heading), c = Math.cos(a.yaw ?? a.heading);
        eye = [a.x + s * v.car + c * v.side, a.z + c * v.car - s * v.side, 1.35];
        look = [a.x - s * v.car * 2, a.z - c * v.car * 2, 1.3];
      } else if (v.lamp) {
        // (From along the pavement: nothing drives between.)
        const s = Math.sin(w.pole.heading), c = Math.cos(w.pole.heading);
        eye = [w.pole.x + c * 10 - s * 0.6, w.pole.z - s * 10 - c * 0.6, 1.7];
        look = [w.pole.x, w.pole.z, 4.5];
      }
      camera.position.set(eye[0], at(eye[0], eye[1]) + eye[2], eye[1]);
      if (v.sunward !== undefined) {
        const l = d.sky.skyState.lightDir, a = Math.atan2(l[0], l[2]) + (v.sunward * Math.PI) / 180, up = Math.min(0.42, Math.max(0.1, Math.asin(l[1]) - 0.2));
        camera.lookAt(eye[0] + Math.sin(a) * 50, camera.position.y + Math.tan(up) * 50, eye[1] + Math.cos(a) * 50);
      } else camera.lookAt(look[0], at(look[0], look[1]) + look[2], look[1]);
      camera.updateMatrixWorld();
      return true;
    };
    d.camRig.update = (...a) => { own(...a); place(d.camera); };
    if (carry) d.lift.carry = (camera, up) => { if (!place(camera)) carry(camera, up); };
  }, storm);

  const VIEWS = storm ? STORM : what === 'palmera' ? PALMERA : CITY;
  for (const [name, v] of Object.entries(VIEWS)) {
    if (only && !only.includes(name)) continue;
    await page.evaluate((isStorm) => { if (isStorm) window.stormRescue.game.glare.share = 1; else window.curbsideDemo.flares.strength = 1; }, storm);
    if (storm) await page.evaluate(async (view) => {
      const w = window.__lens, { game: g, loop } = window.stormRescue, { world, rig } = g, c = rig.camera;
      w.view = view;
      loop.timeScale = 1;
      world.jump({ lightning: 0, ...view.mood });
      g.advance(0.05);
      const own = (w.rig ??= rig.update.bind(rig));
      rig.update = (...a) => {
        own(...a);
        const top = world.lightAt, s = world.sky.sunDir, b = g.boat.searchlight;
        if (view.light) {
          c.position.set(view.eye[0], 4.5, view.eye[1]);
          c.lookAt(top.x, top.y * 0.45, top.z);
          world.beamYaw = Math.atan2(c.position.x - top.x, c.position.z - top.z) + (view.beam * Math.PI) / 180;
        } else if (view.sun) c.lookAt(c.position.x + s.x * 50, c.position.y + Math.max(2, s.y * 40), c.position.z + s.z * 50);
        else if (view.bow) {
          // (Near: she lies at the pier, and its posts would hide the lamp.)
          c.position.copy(b.at).addScaledVector(b.dir, 9);
          c.position.y = Math.max(c.position.y, 2.4);
          c.position.x += b.dir.z;
          c.position.z -= b.dir.x;
          c.lookAt(b.at.x, b.at.y, b.at.z);
        } else if (view.flare) {
          if (!w.flared) { w.flared = true; g.effects.flare(world, c.position.x - 30, c.position.z - 90); }
          const f = g.effects.flares[0];
          if (f) { if (f.age > 6) f.age = 3; c.lookAt(f.lamp.position.x + 12, f.lamp.position.y * 0.6, f.lamp.position.z); }
        }
        c.updateMatrixWorld();
      };
      // (Another hour: the land's light needs a while to follow.)
      for (let i = 0; i < 100; i++) world.present(0.1, c);
      await w.frames(60);
      // Both pictures at the same moment, as good as.
      loop.timeScale = 0.001;
      await w.frames(4);
    }, v);
    else await page.evaluate(async (view) => {
      // Both pictures at the same moment, as good as.
      const slow = () => { window.curbsideDemo.loop.timeScale = 0.02; };
      window.curbsideDemo.loop.timeScale = 1;
      const d = window.curbsideDemo, w = window.__lens, car0 = () => d.car.position;
      d.setWeather(view.weather ?? 'clear');
      d.setTime(view.hour);
      if (view.weather === 'rain') d.weather.wetness = 1;
      if (view.dark && !w.dark) { w.dark = true; d.powerGrid.failAll(car0().x, car0().z, 9999); for (let i = 0; i < 80; i++) d.powerGrid.step(0.1); }
      const here = (w.home ??= d.car.position.clone());
      if (!view.car && !view.eye) d.teleport(...(view.road?.slice(0, 2) ?? [here.x, here.z]), 0);
      w.view = view;
      if (view.car) {
        const { agents } = d.traffic, far = (a) => Math.hypot(a.x - here.x, a.z - here.z);
        // The nearest car with nothing in front of its lamps.
        const clear = (x, z, r, but) => agents.every((b) => b === but || Math.hypot(b.x - x, b.z - z) > r);
        const open = (a) => {
          const p = a.sim ?? a, s = Math.sin(p.yaw ?? p.heading), c = Math.cos(p.yaw ?? p.heading), out = view.car, k = view.side / Math.abs(out);
          for (let m = 3; m <= Math.abs(out) + 3; m += 2) if (!clear(p.x + Math.sign(out) * s * m + c * m * k, p.z + Math.sign(out) * c * m - s * m * k, 3.5, a)) return false;
          return true;
        };
        const pick = () => agents.filter((a) => a.occupied && !a.parked && !a.wrecked && !a.away && !a.lightsOut && a.archetype !== 'motorbike').sort((a, b) => far(a) - far(b));
        // (None of them in clear sight, behind each other in a queue say: the traffic drives on a while, and once more.)
        looking: for (let round = 0; round < 5; round++, await w.frames(90)) for (const a of ((cars) => [...cars.filter(open), ...cars.filter((a) => !open(a))].slice(0, 8))(pick())) {
          w.car = a;
          // The player near it, in nobody's way: the lights of cars far from them are not worked out.
          const spot = [[7, 7], [-7, 7], [7, -7], [-7, -7], [12, 0], [-12, 0], [0, 12], [0, -12]].find(([x, z]) => clear(a.x + x, a.z + z, 5)) ?? [7, 7];
          d.teleport(a.x + spot[0], a.z + spot[1], 0);
          await w.frames(view.dark ? 60 : 24);
          if (!view.need) break looking;
          // (Held first: the traffic drives on, and through where the camera stands.)
          slow();
          await w.frames(4);
          const f = w.flares(), keys = w.about();
          await w.seen();
          if (f.bySlot.some((key, slot) => keys.includes(key) && w.strip[slot] > 0.8)) return;
          d.loop.timeScale = 1;
        }
      }
      if (view.lamp) {
        const posts = d.streetDamage.poles.items.filter((p) => p.kind === 'streetlamp'), far = (p) => Math.hypot(p.x - here.x, p.z - here.z);
        const p = (w.pole ??= posts.sort((a, b) => far(a) - far(b))[0]);
        d.teleport(p.x + 9, p.z + 12, 0);
        await w.frames(24);
        // Which of the street's lamps it is, by where its head is on the picture.
        const f = w.flares(), head = d.camera.position.clone().set(p.x + Math.sin(p.heading) * 1.85, (d.lift?.at(p.x, p.z) ?? 0) + 6.2, p.z + Math.cos(p.heading) * 1.85).project(d.camera);
        w.lamp ??= f.bySlot[Array.from({ length: f.drawn }, (_, i) => f.quadAt(i)).find((q) => q.shape === 0 && Math.hypot(q.x - head.x, q.y - head.y) < 0.03)?.slot];
        if (view.down) { d.streetDamage.poleFx.topple(p, 1, 0); await w.frames(40); }
        return slow();
      }
      if (view.eye) d.teleport(view.eye[0] + 6, view.eye[1] + 6, 0);
      d.setCameraMode(view.above ? 'overhead' : view.drive ?? 'chase');
      if (view.drive) { await w.frames(2); const l = d.sky.skyState.lightDir; d.teleport(...(view.road ?? [here.x, here.z, Math.atan2(l[0], l[2])])); d.camRig.snap(); }
      await w.frames(view.dark ? 60 : 24);
      slow();
    }, v);
    let s;
    for (const on of [true, false]) {
      await page.evaluate(async ([yes, isStorm]) => {
        const w = window.__lens, f = isStorm ? window.stormRescue.game.glare : window.curbsideDemo.flares;
        if (isStorm) f.share = yes ? 1 : 0; else f.strength = yes ? 1 : 0;
        await w.frames(yes ? 3 : 8);
      }, [on, storm]);
      s ??= await page.evaluate(async () => ({ ...window.__lens.stats(), seen: await window.__lens.seen(), shown: window.__lens.shown(), drawn: window.__lens.drawn(), power: window.curbsideDemo?.powerGrid?.powerFraction(), eye: window.__lens.view?.eye?.map((n) => +n.toFixed(2)).join(' ') }));
      if (shots) await page.screenshot({ path: `${shots}/${what}-${name}-${backend}-${tier}-${on ? 'after' : 'before'}.png` });
    }
    console.log(name, JSON.stringify(s));
    costs.push({ name, ...s, seen: s.seen.join(' ') });
    // (A street lamp's is faint; so is a headlight's where bloom spreads its light already. Hidden, either is 0.)
    const least = v.lamp ? 0.01 : v.car && (tier === 'high' || tier === 'ultra') ? 0.015 : 0.03;
    if (v.need === true && !(s.on && s.shown > least)) wrong.push(`${name}: no glare`);
    if (v.need === false && s.on && (s.shown > 0.03 || (v.down && s.drawn))) wrong.push(`${name}: a glare that shouldn't be there`);
    if (v.dark && s.power > 0.1) wrong.push(`${name}: the power is still on`);
    if (v.same && s.on) wrong.push(`${name}: the picture from above has a glare`);
    if (phone && !storm && (s.draws > DRAWS || s.triangles > TRIANGLES)) wrong.push(`${name} is over the phone's budget`);
  }
  console.table(costs);
  const compiled = await page.evaluate(() => window.__lens.compiled);
  console.log(`${compiled.length} pipelines compiled in play`, compiled);
  if (compiled.some((c) => /flare/i.test(c))) wrong.push('a flare shader was compiled in play');
  assert.deepEqual(wrong, []);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
