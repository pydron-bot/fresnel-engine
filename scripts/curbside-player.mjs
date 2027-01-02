#!/usr/bin/env node
/**
 * How Curbside's player moves, in the game itself: walks, runs, falls, gets in and out of every vehicle and a boat, breaks
 * off half way, drives off while getting in, at 60 and at 20 frames a second.
 *
 *   node scripts/curbside-player.mjs [--dist=dist-demo] [--map=city] [--backend=webgl] [--tier=phone]
 *
 * Then the police: they climb out by their cars' doors, and an arrest is seen. People near the camera get a body of their own.
 *
 * Fails when the body is not where the game has it once things have settled, when it jumps, when a door stays, when the
 * round shadow is not under the body, when a pipeline is compiled for the player or a door, or when the page reports an
 * error.
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const { map = 'city', backend = 'webgl', tier = 'phone', dist = 'dist-demo' } = args;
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
    // The game stands still when the player dies, in the middle of any movement.
    d.playerHealth.invulnerable = true;
    // One frame in six is drawn: enough to see whether anything is compiled.
    const P = (window.P = { t: performance.now() + 50, n: 0, fps: 60, last: null, most: 0, hurry: 0, shade: 0, shadeAt: '', where: '', what: '', draws: 0, tris: 0 });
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
          // (The car too, which is drawn with its cabin open meanwhile.)
          let own = o.object === d.playerBody.cars.door.mesh || (d.playerBody.cars.step !== 'none' && o.object === d.playerBody.cars.at?.children[0]);
          o.object.traverseAncestors((a) => { own ||= a === d.playerBody.model; });
          P.made.push(`${own ? 'OWN ' : ''}${P.what}: ${o.object.name || o.object.type}, ${o.material.name || o.material.type}`);
        }
        return made;
      };
    };
    P.run = (seconds) => {
      for (let n = Math.round(seconds * P.fps); n > 0; n--) {
        d.loop.step((P.t += 1000 / P.fps));
        // Let go by the police or the hospital: they stand on its steps at once, and the body may be a frame behind.
        const caught = d.life.machine.phase !== 'alive';
        if (P.caught && !caught) P.steps = 2;
        P.caught = caught;
        if (P.steps > 0) { P.steps--; P.last = null; }
        const b = d.playerBody, m = b?.model;
        if (!m?.visible) { P.last = null; continue; }
        const e = m.getObjectByName('hips');
        e.updateWorldMatrix(true, false);
        const [x, y, z] = e.matrixWorld.elements.slice(12, 15);
        if (![x, y, z].every(Number.isFinite)) throw new Error(`the body is nowhere: ${P.what}`);
        const now = { x, y, z, foot: d.onFoot, falls: !!d.player.ragdoll, state: b.state, step: b.cars.step, hurry: b.cars.hurry >= 0, game: (d.onFoot ? d.player.renderPosition : d.car.position).clone(), car: d.car.group.position.clone(), moved: 0 };
        if (P.last) {
          // Faster than the game moves them or their bike: also by a car that shoves them, or to a hospital. In a fall it is the fall's.
          // The body may be a frame behind. Whoever lies there and gets on something is on it at once.
          now.moved = now.foot === P.last.foot ? now.game.distanceTo(P.last.game) : 0;
          // In it and on the way in or out they belong to the car: when something moves it, they go with it. (As it is
          // seen, a frame behind the game: what moved it just before the first look is in no `moved`.)
          if ((now.step !== 'none' && P.last.step !== 'none') || (!now.foot && !P.last.foot)) now.moved = Math.max(now.moved, now.car.distanceTo(P.last.car));
          const v = (Math.hypot(x - P.last.x, y - P.last.y, z - P.last.z) - Math.max(now.moved, P.last.moved)) * P.fps, falls = P.last.falls && (now.falls || !now.foot);
          // At the pedals they are in at once.
          if (now.hurry) P.hurry = Math.max(P.hurry, v);
          else if (v > P.most && !falls) { P.most = v; P.where = `${P.what}, ${JSON.stringify([P.last, now])}`; }
        }
        P.last = now;
        // On a phone the round shadow is all there is, also while they get in and out: under the one who is seen.
        P.disc ??= d.scene.getObjectByName('flourish:ped-shadows');
        if (P.disc && (now.foot || now.step !== 'none') && !now.falls && d.pipeline.tier === 'phone' && !d.waterState().swimming) {
          const c = b.character, e = P.disc.instanceMatrix.array, off = P.disc.count ? Math.hypot(e[12] - c.x, e[14] - c.z) : Infinity;
          if (off > P.shade) { P.shade = off; P.shadeAt = `${P.what}, ${now.step}`; }
        }
      }
    };
    P.settled = () => {
      const b = d.playerBody, c = b.character, at = d.onFoot ? d.player.renderPosition : null;
      // (A car or somebody that touches them just now has them lean and sway.)
      return { foot: d.onFoot, seen: b.model.visible, off: at ? Math.hypot(c.x - b.shove.x - at.x, c.z - b.shove.z - at.z) : 0, sways: Math.hypot(b.shove.x, b.shove.z), door: b.cars.door.mesh.visible, step: b.cars.step, state: b.state, late: { ...b.late }, falls: !!d.player.ragdoll, health: d.playerHealth.health };
    };
  });
  const play = (what, seconds) => page.evaluate(([what, seconds]) => { window.P.what = what; window.P.run(seconds); }, [what, seconds]);
  const key = (k) => page.keyboard.press(k);
  const settled = async (what) => {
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
  // (Nobody in a hurry is out of a car in 1.5 s, and a stroll of a second later clear of its door: `FILMED` and `STROLLS` in doors.ts.)
  const OUT = 2.7;
  const all = await page.evaluate(() => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); return ['compact', 'sedan', 'taxi', 'sports', 'muscle', 'limo', 'police', 'police_suv', 'wagon', 'van', 'pickup', 'ambulance', 'swat', 'firetruck', 'garbage_truck', 'tow_truck', 'ice_cream_van', 'logging_truck', 'snowplough', 'rv', 'bus', 'scooter', 'cop_bike', 'atv', 'snowmobile']; });
  const used = [];
  for (const [i, arch] of all.entries()) {
    await page.evaluate(([arch, fps]) => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle(arch); window.P.fps = fps; window.P.last = null; d.playerBody.elsewhere(); }, [arch, i % 4 === 3 ? 20 : 60]);
    await play(`${arch}: sit`, 0.3);
    await key('KeyE');
    await play(`${arch}: out`, OUT);
    if ((await settled(`${arch}: out`)).foot !== true) continue;
    await key('KeyE');
    await play(`${arch}: in`, 0.4);
    const step = await page.evaluate(() => window.curbsideDemo.playerBody.cars.step);
    if (step !== 'none') used.push(arch);
    if (i % 3 === 0) { await key('KeyE'); await play(`${arch}: broken off`, OUT); await settled(`${arch}: broken off`); await key('KeyE'); }
    if (i % 3 === 1) await hold('KeyW', `${arch}: off at once`, 0.5);
    await play(`${arch}: in the seat`, 2.6);
    await settled(`${arch}: in`);
    if (i % 5 === 0) { await key('KeyE'); await hold('KeyW', `${arch}: out and away`, 1.2); await settled(`${arch}: out and away`); }
  }
  // Into the first person while they climb out: the door shuts all the same, and stays so in the chase view.
  // (Where the game begins: there is room to open a door.)
  await page.evaluate(() => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle('sedan'); d.teleport(d.spawn.x, d.spawn.z); window.P.fps = 60; window.P.last = null; d.playerBody.elsewhere(); });
  // Out as far as this many seconds take them; again a little further on when somebody's car stands in the way of the door.
  const half = async (what, seconds) => {
    for (let n = 0; n < 12; n++) {
      await play(`${what}: sit`, 0.5);
      await key('KeyE');
      await play(`${what}: out`, seconds);
      if (await page.evaluate(() => window.curbsideDemo.playerBody.cars.step === 'out')) return;
      await page.evaluate(() => { const d = window.curbsideDemo, { position: { x, z }, yaw } = d.car; if (d.onFoot) d.toggleOnFoot(); d.teleport(x + Math.sin(yaw) * 9, z + Math.cos(yaw) * 9); window.P.last = null; d.playerBody.elsewhere(); });
      await play(`${what}: no room`, 1);
      await page.evaluate(() => { window.P.last = null; });
    }
    assert.fail(`${what}: never any room at the door`);
  };
  await half('first person', 0.13);
  await page.evaluate(() => window.curbsideDemo.setCameraMode('firstPerson'));
  await play('first person', 1);
  const shut = () => page.evaluate(() => { const { step, door, at } = window.curbsideDemo.playerBody.cars; return { step, visible: door.mesh.visible, angle: door.angle, car: at !== null }; });
  assert.deepEqual(await shut(), { step: 'none', visible: false, angle: 0, car: false }, 'the door shuts in the first person');
  await page.evaluate(() => { window.curbsideDemo.setCameraMode('chase'); window.P.last = null; });
  await play('chase view again', 1);
  // Another car in place of the one whose door is open.
  await page.evaluate(() => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); window.P.last = null; d.playerBody.elsewhere(); });
  await half('other car', 0.4);
  await page.evaluate(() => { window.curbsideDemo.applyArchetypeVehicle('compact'); });
  await play('other car', 1.2);
  assert.deepEqual(await shut(), { step: 'none', visible: false, angle: 0, car: false }, 'a car that is gone takes its door along');

  // Among people: the nearest have a body of their own, never more than the tier allows.
  const near = await page.evaluate(() => {
    const d = window.curbsideDemo, P = window.P, at = d.player.position, q = d.crowd.pedestrians.filter((p) => !p.dormant && p.mode === 'walk' && !p.sceneLocked).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0];
    P.what = 'among people';
    d.player.position.set(q.x + 1.5, 0, q.z + 1.5);
    d.player.resetInterpolation();
    P.last = null;
    d.playerBody.elsewhere();
    let most = 0;
    for (let n = 0; n < 180; n++) {
      P.run(1 / 60);
      most = Math.max(most, d.nearPeople.count);
    }
    return most;
  });
  assert.ok(near > 0 && near <= { phone: 4, low: 6, medium: 8, high: 12, ultra: 16 }[tier], `${near} people near the camera have a body of their own`);

  // The police, by their doors. Begin at the open spawn road rather than wherever the `near` scene left the player
  // (a narrow corridor beside a pedestrian leaves neither cruiser door room to swing open, so officers step out beside
  // the car instead — `hasRoom` in `people/doors.ts`).
  const police = await page.evaluate(() => {
    const d = window.curbsideDemo, P = window.P, was = new Map(), r = { seated: 0, out: 0, open: 0, most: 0, where: '' };
    P.what = 'police';
    if (!d.onFoot) d.toggleOnFoot();
    d.player.position.set(d.spawn.x, 0, d.spawn.z);
    d.player.resetInterpolation();
    P.last = null;
    d.playerBody.elsewhere();
    P.run(0.5);
    d.simulateCrossingWanted(2);
    for (let n = 0; n < 60 * 30 && r.out < 2; n++) {
      P.run(1 / 60);
      r.open = Math.max(r.open, d.carExits.opened);
      for (const o of d.crew.officers) {
        const w = was.get(o), v = w && o.shown && w.shown ? Math.hypot(o.x - w.x, o.z - w.z) * 60 : 0;
        if (o.way && !w?.way) r.seated++;
        if (!o.way && w?.way && o.shown) r.out++;
        if ((o.way || o.behind) && v > r.most) { r.most = v; r.where = `${o.id} at ${n}`; }
        was.set(o, { x: o.x, z: o.z, way: o.way !== null, shown: o.shown });
      }
    }
    for (let n = 0; n < 90; n++) P.run(1 / 60);
    r.left = d.carExits.opened;
    return r;
  });
  console.log(`${map}: ${near} near people at most; police ${JSON.stringify(police)}`);
  // (Not by a door with a wall or somebody's car in front of it.)
  assert.ok(police.seated >= 1 && police.out >= 1, 'officers climb out of their cars');
  assert.ok(police.most < 14, `an officer jumps: ${police.most.toFixed(1)} m/s, ${police.where}`);

  // The police of the last scene may have caught them on foot by now. That arrest is let go by, and they walk back to
  // their car: this one begins in the seat.
  const free = await page.evaluate(() => {
    const d = window.curbsideDemo, P = window.P;
    P.what = 'caught before';
    if (d.life.machine.phase === 'alive') return true;
    for (let n = 0; n < 60 * 40 && d.life.machine.phase !== 'alive'; n++) P.run(1 / 60);
    if (d.onFoot) {
      d.player.position.set(d.car.position.x + 2.5, 0, d.car.position.z);
      d.player.resetInterpolation();
    }
    return d.life.machine.phase === 'alive';
  });
  assert.ok(free, 'a player caught by the police is let go again');

  // Arrested in the car: hauled out, then seen on their knees until the time is up.
  const arrest = await page.evaluate(() => {
    const d = window.curbsideDemo, P = window.P, r = { out: false, falls: false, kneels: 0, unseen: 0, hips: 9 };
    if (d.onFoot) d.toggleOnFoot();
    P.what = 'arrest';
    P.last = null;
    d.playerBody.elsewhere();
    P.run(0.3);
    d.startArrest();
    for (let n = 0; n < 60 * 6 && (d.life.inCustody || !n); n++) {
      P.run(1 / 60);
      r.out ||= d.onFoot;
      r.falls ||= !!d.player.ragdoll;
      if (!d.life.kneeling) continue;
      if (!P.last) r.unseen++;
      if (!P.last || d.playerBody.state !== 'kneel') continue;
      r.kneels += 1 / 60;
      r.hips = Math.min(r.hips, P.last.y);
    }
    return r;
  });
  console.log(`${map}: arrest ${JSON.stringify(arrest)}`);
  assert.ok(arrest.out && arrest.falls && arrest.kneels > 1 && !arrest.unseen && arrest.hips < 0.7, `an arrest is seen: ${JSON.stringify(arrest)}`);

  const r = await page.evaluate(() => { const { most, hurry, where, draws, tris, made, shade, shadeAt } = window.P; return { most, hurry, where, draws, tris, made, shade, shadeAt }; });
  console.log(`${map} ${backend} ${tier}: fastest ${r.most.toFixed(1)} m/s (${r.where}), in a hurry ${r.hurry.toFixed(1)}; shadow at most ${r.shade.toFixed(2)} m off (${r.shadeAt}); doors used: ${used.join(', ') || 'none'}; ${r.made.length} pipelines compiled (${r.made.join('; ')}); at most ${r.draws} draws, ${r.tris} triangles`);
  assert.deepEqual(errors, []);
  assert.ok(r.most < 16, `the body jumps: ${r.most.toFixed(1)} m/s at "${r.where}"`);
  assert.ok(r.shade < 0.35, `the shadow is not under the player: ${r.shade.toFixed(2)} m, ${r.shadeAt}`);
  assert.ok(used.length >= 10, 'cars are got into by their doors');
  assert.deepEqual(r.made.filter((m) => m.startsWith('OWN')), [], 'something was compiled in play');
} finally {
  await browser.close();
  await server.close();
}
