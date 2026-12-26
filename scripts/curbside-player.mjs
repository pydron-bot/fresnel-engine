#!/usr/bin/env node
/**
 * How Curbside's player moves, in the game itself: walks, runs, falls, gets in and out of every vehicle and a boat, breaks
 * off half way, drives off while getting in, at 60 and at 20 frames a second.
 *
 *   node scripts/curbside-player.mjs [--dist=dist/examples] [--map=city] [--backend=webgl] [--tier=phone]
 *
 * Fails when the body is not where the game has it once things have settled, when it jumps, when a door stays, when a
 * pipeline is compiled for the player or a door, or when the page reports an error.
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const { map = 'city', backend = 'webgl', tier = 'phone', dist = 'dist/examples' } = args;
const server = await preview({ root: resolve(dist, '..'), configFile: false, build: { outDir: resolve(dist) }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser('vulkan');
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?play=1&smoke&view=chase&tier=${tier}&seed=17&hour=13&rain=0&pace=fixed&map=${map}&backend=${backend}`, { timeout: 180_000 });
  await page.waitForFunction(() => window.curbsideDemo?.glbModelsLoaded, null, { timeout: 400_000 });
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  await page.waitForFunction(() => window.__fresnel.stats().frames > 5, null, { timeout: 400_000 });
  await page.evaluate(() => {
    const d = window.curbsideDemo, draw = d.pipeline.render.bind(d.pipeline);
    d.loop.stop();
    // One frame in six is drawn: enough to see whether anything is compiled.
    const P = (window.P = { t: performance.now() + 50, n: 0, fps: 60, last: null, most: 0, hurry: 0, where: '', what: '', draws: 0, tris: 0 });
    d.pipeline.render = (dt, sun) => {
      if (P.n++ % 6 && !P.see) return;
      draw(dt, sun);
      const s = window.__fresnel.stats();
      P.draws = Math.max(P.draws, s.draws);
      P.tris = Math.max(P.tris, s.triangles);
    };
    // What is compiled from here on, and what for.
    P.made = [];
    P.count = () => {
      const pipelines = d.pipeline.renderer._pipelines, get = pipelines._getRenderPipeline;
      pipelines._getRenderPipeline = function (o, ...rest) {
        const n = this.caches.size, made = get.call(this, o, ...rest);
        if (this.caches.size > n) {
          let own = o.object === d.playerBody.cars.door.mesh;
          o.object.traverseAncestors((a) => { own ||= a === d.playerBody.model; });
          P.made.push(`${own ? 'OWN ' : ''}${P.what}: ${o.object.name || o.object.type}, ${o.material.name || o.material.type}`);
        }
        return made;
      };
    };
    P.run = (seconds) => {
      for (let n = Math.round(seconds * P.fps); n > 0; n--) {
        d.loop.step((P.t += 1000 / P.fps));
        const b = d.playerBody, m = b?.model;
        if (!m?.visible) { P.last = null; continue; }
        const e = m.getObjectByName('hips');
        e.updateWorldMatrix(true, false);
        const [x, y, z] = e.matrixWorld.elements.slice(12, 15);
        if (![x, y, z].every(Number.isFinite)) throw new Error(`the body is nowhere: ${P.what}`);
        const now = { x, y, z, foot: d.onFoot, falls: !!d.player.ragdoll, state: b.state, step: b.cars.step, hurry: b.cars.hurry >= 0, game: (d.onFoot ? d.player.renderPosition : d.car.position).clone(), moved: 0 };
        if (P.last) {
          // Faster than the game moves them or their bike: also by a car that shoves them, or to a hospital. In a fall it is the fall's.
          // The body may be a frame behind.
          now.moved = now.foot === P.last.foot ? now.game.distanceTo(P.last.game) : 0;
          const v = (Math.hypot(x - P.last.x, y - P.last.y, z - P.last.z) - Math.max(now.moved, P.last.moved)) * P.fps, falls = now.falls && P.last.falls;
          // At the pedals they are in at once.
          if (now.hurry) P.hurry = Math.max(P.hurry, v);
          else if (v > P.most && !falls) { P.most = v; P.where = `${P.what}, ${JSON.stringify([P.last, now])}`; }
        }
        P.last = now;
      }
    };
    P.settled = () => {
      const b = d.playerBody, c = b.character, at = d.onFoot ? d.player.renderPosition : null;
      return { foot: d.onFoot, seen: b.model.visible, off: at ? Math.hypot(c.x - at.x, c.z - at.z) : 0, door: b.cars.door.mesh.visible, step: b.cars.step, state: b.state, late: { ...b.late }, falls: !!d.player.ragdoll, health: d.playerHealth.health };
    };
  });
  const play = (what, seconds) => page.evaluate(([what, seconds]) => { window.P.what = what; window.P.run(seconds); }, [what, seconds]);
  const key = (k) => page.keyboard.press(k);
  const settled = async (what) => {
    // Somebody a car ran over in the meantime gets up first.
    await page.evaluate(() => { for (let i = 0; i < 20 && (window.curbsideDemo.player.ragdoll || window.P.lay); i++) { window.P.lay = !!window.curbsideDemo.player.ragdoll; window.P.run(0.5); } });
    const s = await page.evaluate(() => window.P.settled());
    assert.ok(s.off < 0.02, `${what}: the body is ${s.off.toFixed(2)} m from where the game has the player: ${JSON.stringify(s)}`);
    assert.equal(s.door, false, `${what}: a door stays open`);
    assert.equal(s.step, 'none', what);
    return s;
  };
  const hold = async (k, what, seconds) => { await page.keyboard.down(k); await play(what, seconds); await page.keyboard.up(k); };

  await play('begin', 1);
  if (!(await page.evaluate(() => window.curbsideDemo.onFoot))) { await key('KeyE'); await play('out', 1.5); }
  await page.evaluate(() => window.P.count());
  for (const fps of [60, 20]) {
    await page.evaluate((fps) => { window.P.fps = fps; window.P.last = null; }, fps);
    await hold('KeyW', `walk at ${fps}`, 1.5);
    await page.keyboard.down('ShiftLeft');
    await hold('KeyD', `run at ${fps}`, 1.2);
    await page.keyboard.up('ShiftLeft');
    await hold('KeyS', `about at ${fps}`, 0.6);
    await key('Space');
    await play(`jump at ${fps}`, 1.2);
    await page.evaluate(() => window.curbsideDemo.triggerRagdoll());
    await play(`fall at ${fps}`, 4.5);
    await settled('up again');
  }
  await page.evaluate(() => { window.P.fps = 60; });
  // Every vehicle: in, out at once, in and off, out and away.
  const all = await page.evaluate(() => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); return ['compact', 'sedan', 'taxi', 'sports', 'muscle', 'limo', 'police', 'police_suv', 'wagon', 'van', 'pickup', 'ambulance', 'swat', 'firetruck', 'garbage_truck', 'tow_truck', 'ice_cream_van', 'logging_truck', 'snowplough', 'rv', 'bus', 'scooter', 'cop_bike', 'atv', 'snowmobile']; });
  const used = [];
  for (const [i, arch] of all.entries()) {
    await page.evaluate(([arch, fps]) => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle(arch); window.P.fps = fps; window.P.last = null; d.playerBody.elsewhere(); }, [arch, i % 4 === 3 ? 20 : 60]);
    await play(`${arch}: sit`, 0.3);
    await key('KeyE');
    await play(`${arch}: out`, 1.6);
    if ((await settled(`${arch}: out`)).foot !== true) continue;
    await key('KeyE');
    await play(`${arch}: in`, 0.4);
    const step = await page.evaluate(() => window.curbsideDemo.playerBody.cars.step);
    if (step !== 'none') used.push(arch);
    if (i % 3 === 0) { await key('KeyE'); await play(`${arch}: broken off`, 1.6); await settled(`${arch}: broken off`); await key('KeyE'); }
    if (i % 3 === 1) await hold('KeyW', `${arch}: off at once`, 0.5);
    await play(`${arch}: in the seat`, 2);
    await settled(`${arch}: in`);
    if (i % 5 === 0) { await key('KeyE'); await hold('KeyW', `${arch}: out and away`, 1.2); await settled(`${arch}: out and away`); }
  }
  const r = await page.evaluate(() => { const { most, hurry, where, draws, tris, made } = window.P; return { most, hurry, where, draws, tris, made }; });
  console.log(`${map} ${backend} ${tier}: fastest ${r.most.toFixed(1)} m/s (${r.where}), in a hurry ${r.hurry.toFixed(1)}; doors used: ${used.join(', ') || 'none'}; ${r.made.length} pipelines compiled (${r.made.join('; ')}); at most ${r.draws} draws, ${r.tris} triangles`);
  assert.deepEqual(errors, []);
  assert.ok(r.most < 16, `the body jumps: ${r.most.toFixed(1)} m/s at "${r.where}"`);
  assert.ok(used.length >= 10, 'cars are got into by their doors');
  assert.deepEqual(r.made.filter((m) => m.startsWith('OWN')), [], 'something was compiled in play');
} finally {
  await browser.close();
  await server.close();
}
