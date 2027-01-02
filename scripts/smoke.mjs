#!/usr/bin/env node
/**
 * Headless smoke test for every demo page (run after `npm run build:demo`).
 *
 *   node scripts/smoke.mjs [--backend=webgpu|webgl|both] [--seconds=10] [--shots=DIR] [--only=curbside] [--shard=1/2] [--viewport=640x360] [--phone] [--port=4199]
 *
 * Serves dist-demo/ with `vite preview`, opens each page in Chromium (WebGPU via SwiftShader when no
 * hardware adapter exists), drives a short scripted input sequence, and fails on any console error,
 * uncaught exception, failed request or WebGPU validation error. Exit code 1 on failure.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { checkScene, watchScene } from './scene-check.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);
const backendArg = args.backend ?? 'both';
const backends = backendArg === 'both' ? ['webgpu', 'webgl'] : [backendArg];
const seconds = Number(args.seconds ?? 10);
const shots = args.shots;
const blank = args.blank === 'true';
const explicitPort = args.port !== undefined;
const requestedPort = Number(args.port ?? 4199);
if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65535) {
  console.error(`Invalid --port=${args.port} (expected an integer 1..65535)`);
  process.exit(2);
}

/** Probe whether a TCP port is free on localhost (IPv4 + IPv6). Returns the bound port or null if busy. */
function probePort(p) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.unref();
    srv.once('error', () => resolve(null));
    srv.listen(p, () => {
      const addr = srv.address();
      const bound = typeof addr === 'object' && addr ? addr.port : p;
      srv.close(() => resolve(bound));
    });
  });
}

let port = await probePort(requestedPort);
if (port === null) {
  if (explicitPort) {
    console.error(`Port ${requestedPort} is already in use by another process. Stop that process or pass a different --port.`);
    process.exit(1);
  }
  port = await probePort(0);
  if (port === null) {
    console.error('Could not allocate a free port for vite preview.');
    process.exit(1);
  }
  console.log(`note: default port ${requestedPort} is in use; using free port ${port}`);
}
const shardArg = args.shard ? args.shard.split('/').map(Number) : null;
if (shardArg && (shardArg.length !== 2 || !Number.isInteger(shardArg[0]) || !Number.isInteger(shardArg[1]) || shardArg[0] < 1 || shardArg[0] > shardArg[1])) {
  console.error(`Invalid --shard=${args.shard} (expected 1-based i/n, e.g. 1/2)`);
  process.exit(2);
}
const viewportOverride = args.viewport
  ? (() => {
      const [w, h] = args.viewport.toLowerCase().split('x').map(Number);
      if (!w || !h) {
        console.error(`Invalid --viewport=${args.viewport} (expected WxH, e.g. 640x360)`);
        process.exit(2);
      }
      return { width: w, height: h };
    })()
  : null;

/** The physics playground on its other solver: Rapier arrives, the yard is built again and moves. */
async function rapierSmoke(page, _vp, errors) {
  await page.evaluate(() => globalThis.__fresnel.lab.set('solver', 'rapier'));
  await page.waitForFunction(() => {
    const s = globalThis.__fresnel.stats();
    return s.solver === 'rapier' && s.tick > 30;
  }, null, { timeout: 120_000, polling: 500 }).catch(() => errors.push('the yard never ran on Rapier'));
  const s = await page.evaluate(() => globalThis.__fresnel.stats());
  if (s.solver !== 'rapier' || !s.bodies || !s.contacts) errors.push(`Rapier did not take over: ${JSON.stringify(s)}`);
}

/**
 * Things that break, on a phone's limits: a shot at the crate, one at a piece of it, a cut through the vase and a shot at the
 * cat. Every piece made is drawn, and nothing is made for it in play.
 */
async function fractureSmoke(page, _vp, errors) {
  const stats = () => page.evaluate(() => globalThis.__fresnel.stats());
  const till = (what, f, arg) => page.waitForFunction(f, arg, { timeout: 60_000, polling: 100 }).then(() => true, async () => { errors.push(`${what}: ${JSON.stringify(await stats())}`); return false; });
  await page.evaluate(() => globalThis.__fresnel.putBack());
  if (!(await till('not whole again', () => globalThis.__fresnel.stats().whole === 4))) return;
  const act = async (what, id, cut) => {
    const { made } = await stats(), at = await page.evaluate((id) => globalThis.__fresnel.spot(id), id);
    if (!at) return void errors.push(`${what}: the ${id} is nowhere on the screen`);
    if (cut) {
      await page.evaluate(() => globalThis.__fresnel.lab.set('tool', 'cut'));
      await page.mouse.move(at[0] - 90, at[1] - 8);
      await page.mouse.down();
      await page.mouse.move(at[0] + 90, at[1] + 8, { steps: 4 });
      await page.mouse.up();
      await page.evaluate(() => globalThis.__fresnel.lab.set('tool', 'shoot'));
    } else await page.mouse.click(at[0], at[1]);
    if (!(await till(`${what}: nothing broke`, (was) => { const s = globalThis.__fresnel.stats(); return s.made > was && !s.waiting; }, made))) return;
    const s = await stats();
    if (s.pieces !== s.made) errors.push(`${what}: ${s.made} pieces made, ${s.pieces} drawn`);
  };
  await act('a shot', 'crate');
  await act('a shot at a piece', 'crate');
  await act('a cut', 'vase', true);
  await act('a shot at a round thing', 'cat');
}

/** The planet: the ground is drawn as high as `planetHeight` says, and the sea at nought, near and far. */
async function planetSmoke(page, _vp, errors) {
  // From over the islands (their sea is 50 to 200 m deep), and from a meadow at 2,500 m, where a half float has steps of 2 m.
  for (const [what, pose] of [['the sea', { id: 'isles', height: 500, tilt: -8 }], ['high ground', { lat: 21.94399, lon: 133.17373, heading: 200, hour: 15.5, tilt: -12 }]]) {
    const off = await page.evaluate(async (at) => {
      const f = globalThis.__fresnel;
      f.pose(at);
      const { planet, renderer } = f, { target, view } = planet, w = target.width, h = target.height, gpu = renderer.backend.isWebGPUBackend, flip = gpu ? -1 : 1;
      // WebGPU's rows run from the top and are filled up to 256 bytes.
      const data = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h), row = gpu ? Math.ceil(w / 32) * 128 : w * 4, R = planet.radius, up = view.up.value, c = R + view.altitude.value;
      const half = (v) => (v >> 10 & 31 ? (1 + (v & 1023) / 1024) * 2 ** ((v >> 10 & 31) - 15) : (v & 1023) * 2 ** -24), sea = [], land = [];
      for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
          const a = ((x + 0.5) / w) * 2 - 1, b = flip * (((y + 0.5) / h) * 2 - 1), way = up.clone().set(0, 0, 0).addScaledVector(view.right.value, a).addScaledVector(view.over.value, b).add(view.ahead.value).normalize();
          const far = half(data[y * row + x * 4 + 3]) * 1000;
          if (far > 20_000) continue;
          const p = way.multiplyScalar(far).addScaledVector(up, c), m = p.length();
          p.divideScalar(m);
          const asked = f.heightAt(p.x, p.y, p.z);
          if (asked < -5 && far > 1000) sea.push(m - R);
          else if (asked > 0 && far < 40) land.push(m - R - asked);
        }
      }
      // How far off nine pixels in ten are at most; the tenth may be grass, a stone or a far ridge.
      const worst = (l) => (l.length < 50 ? null : l.map(Math.abs).sort((p, q) => p - q)[Math.floor(l.length * 0.9)]);
      return { sea: worst(sea), land: worst(land) };
    }, pose);
    const [metres, most] = what === 'the sea' ? [off.sea, 3] : [off.land, 0.3];
    console.log(`     ${what}: drawn within ${metres?.toFixed(2)} m of where it lies`);
    if (metres === null || metres > most) errors.push(`${what} is drawn at the wrong height: ${JSON.stringify(off)}`);
  }
  await page.evaluate(() => globalThis.__fresnel.hold(false));
}

/** Flocks: both places are drawn in a few draws, and the shark comes when it is sent. */
async function flocksSmoke(page, _vp, errors) {
  const stats = () => page.evaluate(() => globalThis.__fresnel.stats());
  const lake = await stats();
  if (lake.place !== 'lake' || lake.draws > 10) errors.push(`the lake: ${JSON.stringify(lake)}`);
  await page.evaluate(() => { globalThis.__fresnel.lab.set('scene', 'sea'); globalThis.__fresnel.hunt(); });
  await page.waitForFunction((was) => globalThis.__fresnel.stats().frames > was + 3, lake.frames, { timeout: 60_000, polling: 100 }).catch(() => {});
  const sea = await stats();
  if (sea.place !== 'sea' || !sea.hunting || sea.draws > 6 || sea.frames <= lake.frames + 3) errors.push(`under water: ${JSON.stringify(sea)}`);
}

/** The dressing room: every thing changes hands, and the hand is at its handle. */
async function dressingRoomSmoke(page, _vp, errors) {
  const room = (js) => page.evaluate(js);
  const held = async (what, wanted, by) => {
    const s = await room(() => { globalThis.__fresnel.finish(); return globalThis.__fresnel.stats(); });
    if (s.busy || String(s.held) !== wanted || s.actor !== by) errors.push(`${what}: ${JSON.stringify(s)}`);
  };
  await held('the mug taken', 'mug', 'Dock worker');
  for (const [move, wanted, by] of [['walk', 'mug', 'Dock worker'], ['give', 'mug', 'Crane operator'], ['put', '', 'Crane operator']]) {
    await page.evaluate((m) => globalThis.__fresnel.start(m), move);
    await held(move, wanted, by);
  }
  await room(() => { globalThis.__fresnel.choose('he'); globalThis.__fresnel.lab.set('thing', 'crate'); globalThis.__fresnel.start('take'); });
  await held('a crate', 'crate', 'Curbside, he');
  await room(() => globalThis.__fresnel.start('fall'));
  await held('a fall', '', 'Curbside, he');
  const far = await room(() => globalThis.__fresnel.stats().gaps.filter((g) => !(g.mm < 6)));
  if (far.length) errors.push(`a hand away from its handle: ${JSON.stringify(far)}`);
}

/** Faces: the four nearest and the one in front have one, the mouth opens in speech, and the switch gives the still heads back. */
async function facesSmoke(page, _vp, errors) {
  const after = (js, seconds) => page.evaluate(([o, s]) => { globalThis.__fresnel.set(o); globalThis.__fresnel.run(s); return globalThis.__fresnel.stats(); }, [js, seconds]);
  const calm = await after({ mood: 'calm', talk: false }, 0.5);
  if (calm.lively !== 5) errors.push(`${calm.lively} lively faces instead of 5`);
  const other = await page.evaluate(() => { globalThis.__fresnel.another(); globalThis.__fresnel.run(0.1); return globalThis.__fresnel.stats(); });
  if (other.draws !== calm.draws || other.triangles !== calm.triangles) errors.push(`somebody else's hair: ${other.draws} draws, ${other.triangles} triangles, before ${calm.draws}, ${calm.triangles}`);
  let open = 0;
  for (let i = 0; i < 12; i++) open = Math.max(open, (await after({ talk: true }, 0.1)).shapes[4]);
  if (open < 0.2) errors.push(`the mouth stays shut in speech: ${open}`);
  const afraid = await after({ mood: 'afraid', talk: false }, 1);
  if (afraid.shapes[11] < 0.6) errors.push(`no fear to be seen: ${JSON.stringify(afraid.shapes)}`);
  const still = await after({ lively: false }, 0.1);
  if (still.lively !== 1 || still.draws !== calm.draws) errors.push(`switched off: ${still.lively} faces, ${still.draws} draws, before ${calm.draws}`);
}

/** The courtyard of the documentation: the keys have to move you, not only a tap. */
async function courtyardSmoke(page, _vp, errors) {
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => globalThis.__fresnel.stats().you.x > -4.9, null, { timeout: 60_000, polling: 100 })
    .catch(() => errors.push('the D key does not move you'));
  await page.keyboard.up('KeyD');
}

/** The night drive: it draws, goes on after a jump down the road, and the travel stop at exit 84 can be entered. */
async function nightDriveSmoke(page, _vp, errors) {
  const frames = (more) => page.waitForFunction((n) => (globalThis.__nightDriveFrames ?? 0) >= n, more, { timeout: 180_000, polling: 500 });
  await frames(3).catch(() => errors.push('night drive: no pictures'));
  // On a phone the menu starts folded, opens at its button and folds away again.
  const menu = await page.evaluate(() => { const m = document.getElementById('menu'), b = document.getElementById('menuBtn'), seen = [m.hidden]; for (let i = 0; i < 2; i++) { b.click(); seen.push(m.hidden); } return seen.join(); });
  if (menu !== 'true,false,true') errors.push(`night drive: the menu is folded ${menu}`);
  const from = await page.evaluate(() => { globalThis.__nightDriveJump(300_000); return globalThis.__nightDriveFrames; });
  await frames(from + 3).catch(() => errors.push('night drive: stands still after a jump down the road'));
  if (!(await page.evaluate(() => globalThis.__nightDriveEnterLot('84-wb', true)))) errors.push('night drive: no way into the travel stop at exit 84');
  // (Counted from here: pictures went by while the stop was being made ready.)
  const there = await page.evaluate(() => globalThis.__nightDriveFrames);
  await frames(there + 3).catch(() => errors.push('night drive: stands still at the pump'));
  const mode = await page.evaluate(() => globalThis.__nightDriveMode);
  if (mode !== 'lot') errors.push(`night drive: ${mode} instead of the lot`);
}

/** Ropes: all in one draw, the still ones asleep; the tractor takes the crate along, and a line that is cast off falls. */
async function ropesSmoke(page, _vp, errors) {
  const after = (js, seconds) => page.evaluate(([o, s]) => { const f = globalThis.__fresnel; if (o === 'drive') { f.harbour.reset(); f.harbour.drive(true); } if (o === 'cast') f.harbour.castOff(true); f.run(s); return { ...f.stats(), free: f.harbour.ropes.tight(f.harbour.mooring[1]), all: f.ropeView.mesh.count }; }, [js, seconds]);
  const start = await after('drive', 0.1), towed = await after('', 5);
  if (start.all !== start.ropes || start.ropes < 14) errors.push(`${start.all} of ${start.ropes} ropes drawn`);
  if (towed.crate < start.crate + 3) errors.push(`the crate went from ${start.crate} to ${towed.crate}`);
  const cast = await after('cast', 12);
  if (cast.awake > 8) errors.push(`${cast.awake} of ${cast.ropes} ropes awake`);
  if (!(cast.free < 1.02)) errors.push(`the line cast off is stretched: ${cast.free}`);
}

async function materialsSmoke(page, _vp, errors) {
  const result = await page.evaluate(() => {
    const shelf = window.matLab;
    const start = shelf.getStats().layers;
    shelf.setLayers({ wear: 0.6, dust: 0.2, wetness: 0.7 });
    shelf.renderOnce();
    const { layers, calls, triangles } = shelf.getStats();
    shelf.setLayers(start);
    return { recipes: new Set(shelf.recipes.map((r) => r.id)).size, layers, calls, triangles };
  });
  const { layers, recipes, calls, triangles } = result;
  if (recipes < 44 || layers.wear !== 0.6 || layers.dust !== 0.2 || layers.wetness !== 0.7 || !calls || !triangles)
    errors.push('Material layers: ' + JSON.stringify(result));
}

async function subsurfaceSmoke(page, _vp, errors) {
  const results = await page.evaluate(() => {
    const lab = window.sssLab;
    return [undefined, 'off', 'wrap', 'lut'].map((mode) => {
      if (mode) lab.setMode(mode);
      lab.renderOnce();
      return lab.getStats();
    });
  });
  if (results.map((s) => s.mode).join() !== 'lut,off,wrap,lut' ||
      results.some((s) => s.usePostBlur || s.burleyEnabled || !s.draws || !s.triangles))
    errors.push('Subsurface modes: ' + JSON.stringify(results));
}

async function animalsSmoke(page, _vp, errors) {
  await page.waitForFunction(() => Boolean(globalThis.__animals), null, { timeout: 90_000, polling: 200 }).catch(() => {
    errors.push('animals: __animals never initialized');
  });
  const s = await page.evaluate(() => globalThis.__animals?.stats?.());
  if (!s?.animals?.length || !s.animals[0].tris) errors.push('animals: empty mesh stats ' + JSON.stringify(s));
}

async function effectsSystemSmoke(page, _vp, errors) {
  await page.waitForFunction(() => Boolean(globalThis.__fxReady), null, { timeout: 90_000, polling: 200 }).catch(() => {
    errors.push('effects-system: __fxReady never initialized');
  });
  const s = await page.evaluate(() => {
    const r = globalThis.__fxReady;
    r?.stepFrames?.(4);
    return r ? { backend: r.backend, particles: r.particles, draws: r.draws, compilesAtReady: r.compilesAtReady } : null;
  });
  if (!s || !s.particles) errors.push('effects-system: invalid stats ' + JSON.stringify(s));
}

/** Cloth: all are drawn, the truck drives with its tarpaulin, a finger takes hold of the flag, and in still air everything goes to sleep. */
async function clothSmoke(page, _vp, errors) {
  const after = (js, seconds) => page.evaluate(([o, s]) => {
    const f = globalThis.__fresnel, c = f.waving.cloths, id = f.waving.flags[0];
    if (o === 'quay') { f.go('quay'); f.waving.wind = 7; f.waving.driving = true; }
    if (o === 'hold') c.hold(id, c.columns * 3 - 1, -9, 6, 0);
    if (o === 'calm') { c.letGo(id); f.waving.wind = 0; f.waving.driving = false; f.go('quay'); }
    f.run(s);
    const k = (id * c.columns * c.rows + c.columns * 3 - 1) * 3;
    return { ...f.stats(), all: f.clothView.mesh.count, z: c.now[k + 2], whole: c.now.every(Number.isFinite) };
  }, [js, seconds]);
  const start = await after('quay', 0.5), driven = await after('', 1);
  if (start.all < 3 || start.awake < 2) errors.push(`${start.all} cloths drawn, ${start.awake} awake`);
  if (Math.abs(driven.truck - start.truck) < 3) errors.push(`the truck went from ${start.truck} to ${driven.truck}`);
  const held = await after('hold', 1);
  if (!(held.z > -2)) errors.push(`the flag taken hold of is at ${held.z}`);
  const calm = await after('calm', 15);
  // The boat rocks on, and its sail with it.
  if (calm.awake > 1 || !calm.whole) errors.push(`in still air ${calm.awake} of ${calm.cloths} are awake`);
}

/** Fur, on a phone's limits: a stroke over the fox leaves its mark and rises again, water darkens it and it shakes itself dry. */
async function furSmoke(page, _vp, errors) {
  const stats = () => page.evaluate(() => globalThis.__fresnel.stats());
  // Time runs without drawing, or a software renderer would need minutes; then a frame is drawn as it is by then.
  const after = async (seconds, what, good) => {
    const { frames } = await stats();
    await page.evaluate((s) => globalThis.__fresnel.skip(s), seconds);
    await page.waitForFunction((n) => globalThis.__fresnel.stats().frames > n + 1, frames, { timeout: 60_000, polling: 100 }).catch(() => errors.push(`${what}: nothing is drawn any more`));
    const s = await stats();
    if (!good(s)) errors.push(`${what}: ${JSON.stringify(s)}`);
  };
  await page.evaluate(() => { const f = globalThis.__fresnel; f.touch(); f.lab.set('wet', 0); f.coat.field.clear(); });
  await after(4, 'not at rest', (s) => s.lying === 0 && s.shakes === -1);
  const [x, y] = await page.evaluate(() => globalThis.__fresnel.spot(0.02, 0.27, 0.11));
  await page.mouse.move(x, y - 20);
  await page.mouse.down();
  await page.mouse.move(x + 4, y + 50, { steps: 6 });
  await page.mouse.up();
  if (!(await stats()).lying) errors.push('a stroke left nothing');
  await after(9, 'it never rose again', (s) => s.lying === 0);
  await page.evaluate(() => globalThis.__fresnel.soak());
  await after(3, 'it did not get wet', (s) => s.wet > 0.9);
  await page.evaluate(() => globalThis.__fresnel.shake());
  await after(4, 'it did not get dry', (s) => s.wet < 0.05 && s.shakes === -1);
}

/** Baked light: the file matches its scene, the hours only change numbers, and "off" is lit by the lamps as real lights. */
async function bakedLightSmoke(page, _vp, errors) {
  const state = (opts) => page.evaluate((o) => { globalThis.bl.setState(o); return globalThis.bl.frameCount; }, opts);
  const drawn = (n) => page.waitForFunction((from) => globalThis.bl.frameCount > from + 1, n, { timeout: 120_000, polling: 250 }).catch(() => errors.push('no new pictures'));
  const nodes = () => page.evaluate(() => globalThis.__fresnel.stats().programs);
  for (const view of ['garage', 'room']) await drawn(await state({ view, time: 'noon', baked: true }));
  const before = await nodes();
  for (const opts of [{ time: 'dusk' }, { time: 'night' }, { blackout: true }, { blackout: false }]) await drawn(await state(opts));
  const after = await nodes();
  if (after !== before) errors.push(`${after - before} programs made when only the hour changed`);
  await drawn(await state({ baked: false }));
  const lit = await page.evaluate(() => { let n = 0; globalThis.bl.scene.traverse((o) => { if (o.isPointLight && o.visible && o.intensity > 0) n++; }); return n; });
  if (!lit) errors.push('with baked light off the lamps give no light');
  if (await page.evaluate(() => globalThis.bl.stale)) errors.push('the baked file does not match its scene');
}

/** Liquids: every material runs with an object in it, and nothing is compiled for it. */
async function liquidsSmoke(page, _vp, errors) {
  const stats = () => page.evaluate(() => globalThis.__fresnel.stats());
  for (const mat of ['honey', 'slime', 'snow', 'sand', 'water']) {
    await page.click(`[data-mat=${mat}]`);
    await page.click('#dropCrate');
    const { frames } = await stats();
    await page.waitForFunction((n) => globalThis.__fresnel.stats().frames >= n, frames + 3, { timeout: 120_000, polling: 250 }).catch(() => errors.push(`${mat}: no new pictures`));
    const s = await stats();
    if (s.material !== mat || s.floaters < 1) errors.push(`${mat}: ${JSON.stringify(s)}`);
    if (s.pipelinesCreatedOnSwitch) errors.push(`${mat}: ${s.pipelinesCreatedOnSwitch} pipelines made in play`);
  }
}

/** The meadow: blades are drawn, and no camera makes the page compile anything while someone watches. */
async function grassSmoke(page, _vp, errors) {
  const compiled = await page.evaluate(() => globalThis.__fresnel.pipeline.perf.compileSequence);
  for (const cam of ['eye', 'backlit', 'high', 'closeup', 'chase']) {
    const from = await page.evaluate((c) => { globalThis.__fresnel.lab.set('cam', c); return globalThis.__fresnel.stats().frames; }, cam);
    await page.waitForFunction((n) => globalThis.__fresnel.stats().frames >= n, from + 3, { timeout: 120_000, polling: 250 }).catch(() => errors.push(`${cam}: no new pictures`));
  }
  const { blades, made } = await page.evaluate(async (n) => ({
    blades: await globalThis.__fresnel.readCounts(),
    made: globalThis.__fresnel.pipeline.perf.compileEventsSince(n).map((e) => `${e.kind}:${e.label}`),
  }), compiled);
  if (!(blades.lod0Drawn && blades.lod1Drawn && blades.lod2Tufts && blades.underTufts)) errors.push(`a layer without blades: ${JSON.stringify(blades)}`);
  if (made.length) errors.push(`${made.length} compiled in play: ${made.slice(0, 4).join(', ')}`);
}

/** 3D sound: after a key it plays, a wall stands between you and the bar from outside, and none does inside. */
async function soundSpaceSmoke(page, _vp, errors) {
  const at = async (place, wanted) => {
    await page.evaluate((p) => globalThis.__fresnel.go(p), place);
    await page.waitForFunction((w) => {
      const s = globalThis.__fresnel.stats();
      return s.sound === 'running' && s.playing > 0 && s.behindWalls.includes('bar') === w;
    }, wanted, { timeout: 60_000, polling: 250 }).catch(async () => errors.push(`${place}: ${JSON.stringify(await page.evaluate(() => globalThis.__fresnel.stats()))}`));
  };
  await at('bar', false);
  await at('wall', true);
}

/** The sound studio: something is heard, its effects are at work, and switched off none of them is left in the chain. */
async function soundStudioSmoke(page, _vp, errors) {
  const wait = (what, on) => page.waitForFunction((want) => {
    const s = globalThis.__fresnel.stats(), n = s.running.reduce((a, b) => a + b, 0);
    return s.sound === 'running' && s.reading.momentary > -50 && !s.reading.over && (want ? n >= 7 : n === 0);
  }, on, { timeout: 60_000, polling: 250 }).catch(async () => errors.push(`${what}: ${JSON.stringify(await page.evaluate(() => globalThis.__fresnel.stats()))}`));
  await wait('as mixed', true);
  await page.evaluate(() => globalThis.__fresnel.lab.set('touched', false));
  await wait('as it came', false);
}

/**
 * Active-ragdoll lab: open the Fine Motor Inspector, take the XPBD rig over from a running DMS preset,
 * drag a limb with the Drag tool, show the rotate gizmo, drag a Verlet actor, then Reset. Fails if the
 * inspector compiled any shader/pipeline mid-session (its gizmos must be prewarmed) or if its state is wrong.
 */
async function fineMotorInspectorSmoke(page, vp, errors) {
  const seq = await page.evaluate(() => globalThis.__fresnel.pipeline.perf.compileSequence);
  await page.click('.fm-toggle-btn');
  await page.keyboard.press('KeyP'); // DMS preset on the XPBD dummy
  await sleep(600);
  // Edit a motor value through the inspector: must take the rig over from DMS
  await page.evaluate(() => {
    const inp = document.querySelector('.fm-panel .fm-row input[type=range]');
    inp.value = '25';
    inp.dispatchEvent(new Event('input'));
  });
  await sleep(300);
  const held = await page.evaluate(() => globalThis.__fresnel.inspector.holdsRig);
  if (!held) errors.push('inspector: editing a motor target did not take the XPBD rig over');
  // Drag tool + rotate gizmo, then drag across the dummy's pelvis on screen
  await page.evaluate(() => {
    for (const b of document.querySelectorAll('.fm-panel button')) {
      if (b.textContent === 'Drag' || b.textContent === 'Rotate gizmo') b.click();
    }
  });
  await sleep(300);
  const pt = await page.evaluate(() => {
    const f = globalThis.__fresnel;
    const cam = f.pipeline.camera ?? null;
    const sim = f.inspector.opts.xpbdSim;
    const p = sim.bodies[0].pos.clone();
    const c = cam ?? f.inspector.opts.camera;
    p.project(c);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
  });
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(pt.x + i * 6, pt.y - i * 8);
    await sleep(50);
  }
  await page.mouse.up();
  // Verlet: select the hero and nudge-drag it through the API path the Drag tool uses
  await page.evaluate(() => {
    const sel = document.querySelector('.fm-panel select');
    sel.value = 'hero';
    sel.dispatchEvent(new Event('change'));
  });
  await sleep(400);
  await page.keyboard.press('Digit0'); // lab Reset: must clear inspector state
  await sleep(400);
  const after = await page.evaluate((s) => {
    const f = globalThis.__fresnel;
    const sim = f.inspector.opts.xpbdSim;
    return {
      compiles: f.pipeline.perf.compileEventsSince(s).map((e) => `${e.kind}:${e.label}`),
      kinematic: sim.bodies.some((b) => b.kinematic),
      held: f.inspector.holdsRig,
    };
  }, seq);
  if (after.kinematic || after.held) errors.push(`inspector: Reset left puppet state (${JSON.stringify(after)})`);
  if (after.compiles.length) errors.push(`inspector: ${after.compiles.length} mid-session compiles: ${after.compiles.slice(0, 4).join(', ')}`);
}

/**
 * Page path, extra query, and a scripted input sequence that exercises gameplay code paths (`lead`: the key held
 * first, default W; `keys`: `Code` taps, `Code:ms` holds).
 */
const PAGES = [
  { name: 'hub', path: 'index.html', keys: [] },
  // Sign Off (WebGPU-native): fighters start in striking range (`gap=1.5`) and the lead key walks in (W would jump),
  // so hits land even at SwiftShader frame rates; heavy/light attacks → impact frames + shockwave, then the 3:33 a.m.
  // TV room twice (V, attack on the TV, V).
  { name: 'signoff', path: 'signoff/index.html', query: 'gap=1.5', lead: 'KeyD', keys: ['KeyK', 'KeyJ', 'KeyI', 'KeyK', 'KeyV', 'KeyJ', 'KeyV', 'KeyK'], vulkan: true, waitFrames: 2 },
  // Exo Genesis (WebGPU-native): rover cam on/off while the colony prints, patrols and lights up.
  { name: 'exogenesis', path: 'exogenesis/index.html', keys: ['KeyV', 'KeyW', 'KeyV'], vulkan: true, waitFrames: 2 },
  // Tethered (WebGPU-native): fire (Space held), ADS (Q held), weapon switches (scatter, arc blade slash, hydra rocket),
  // third-person (V) firing, back to first person (V), ADS fire.
  { name: 'tether-arena', path: 'tether-arena/index.html', query: 'seed=4242', keys: ['Space:900', 'KeyQ:900', 'Digit2', 'Space:900', 'Digit5', 'Space:700', 'Digit3', 'Space:600', 'KeyV', 'Space:900', 'KeyV', 'Digit1', 'KeyQ:500', 'Space:600'], vulkan: true, waitFrames: 2 },
  { name: 'curbside-city', path: 'curbside-city/index.html', query: 'tier=phone&smoke=1', keys: ['KeyW', 'KeyR', 'KeyR', 'KeyE', 'KeyV', 'KeyM', 'KeyM', 'KeyT', 'Escape'], vulkan: true, waitFrames: 2 },
  { name: 'curbside-front-door', path: 'curbside-front-door/index.html', keys: ['ArrowDown', 'ArrowUp'], vulkan: true, waitFrames: 2 },
  { name: 'alpine-sandbox', path: 'alpine-sandbox/index.html', keys: ['KeyW', 'KeyE', 'KeyF', 'KeyG', 'KeyV'], vulkan: true, waitFrames: 2 },
  { name: 'collision-arena', path: 'collision-arena/index.html', keys: ['KeyW', 'KeyA'], vulkan: true, waitFrames: 2 },
  { name: 'first-game', path: 'first-game/index.html', query: 'tier=phone', keys: ['KeyW', 'KeyE'], vulkan: true, waitFrames: 2 },
  // The small pages of the documentation: marbles, a courtyard, and a scene that leaves three.js in four steps.
  { name: 'frame-lab', path: 'frame-lab/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 3 },
  { name: 'courtyard', path: 'courtyard/index.html', query: 'tier=phone', keys: ['KeyD:600'], vulkan: true, waitFrames: 3, after: courtyardSmoke },
  { name: 'from-three-2', path: 'from-three/index.html', query: 'step=2&tier=phone', keys: [], vulkan: true, waitFrames: 3 },
  { name: 'from-three', path: 'from-three/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 3 },
  { name: 'gpu-starter', path: 'gpu-starter/index.html', query: 'tier=medium', keys: [], vulkan: true, waitFrames: 3 },
  { name: 'cloud-lab', path: 'cloud-lab/index.html', query: 'tier=medium&at=below', keys: ['KeyW', 'Space'], vulkan: true, waitFrames: 3 },
  // Explosions, fire and smoke (EffectsSystem in the late layer): the car explosion, the chain, the burning wreck and
  // the fire in the rain at night, on the high tier (heat haze: the scene-colour copy) — W is a no-op lead key.
  { name: 'feature-explosions', path: 'features/explosions/index.html', query: 'tier=high', keys: ['Digit1:900', 'Digit2:1500', 'Digit3:900', 'Digit4:1200'], vulkan: true, waitFrames: 2 },
  // SFX Lab 3-way VFX comparison (legacy vs procedural EffectsSystem vs SFX Lab flipbooks + volumetric hero).
  { name: 'vfx-sfxlab', path: 'vfx-sfxlab/index.html', query: 'tier=high', keys: ['Digit1:900', 'Digit2:900', 'Digit3:900', 'Digit4:900'], vulkan: true, waitFrames: 2 },
  { name: 'feature-water', path: 'features/water-interaction/index.html', keys: ['Space', 'Space'], vulkan: true, waitFrames: 2 },
  // A bay: from the sea to the boat, the beach and under water.
  { name: 'feature-open-water', path: 'features/open-water/index.html', query: 'tier=phone', keys: ['Digit2:900', 'Digit3:900', 'Digit4:1500', 'Digit1:600'], vulkan: true, waitFrames: 2 },
  { name: 'feature-night-streets', path: 'features/night-streets/index.html', keys: [], vulkan: true, waitFrames: 2 },
  { name: 'feature-weather', path: 'features/weather-wet-streets/index.html', keys: [], vulkan: true, waitFrames: 2 },
  { name: 'feature-colour-grade', path: 'features/colour-grade/index.html', keys: [], vulkan: true, waitFrames: 2 },
  // No click: the catalog's cards are links, and the click would open a feature page here under SwiftShader (the
  // feature pages' own entries run them on Vulkan), which fails with "Instance dropped in popErrorScope".
  { name: 'features-catalog', path: 'features/index.html', keys: [], click: false },
  { name: 'feature-clustered-lighting', path: 'features/clustered-lighting/index.html', query: 'tier=high&lights=128', keys: ['KeyH', 'KeyS', 'KeyS', 'KeyH'], vulkan: true, waitFrames: 2 },
  // Sky, day & night: night (stars, moon), a lightning strike, a plane, a fireball, the time-lapse, then noon.
  { name: 'feature-sky-day-night', path: 'features/sky-day-night/index.html', keys: ['Digit4', 'KeyL:600', 'KeyP', 'KeyF', 'Space', 'Digit2'], vulkan: true, waitFrames: 2 },
  { name: 'feature-foliage-wind', path: 'features/foliage-wind/index.html', keys: [], vulkan: true, waitFrames: 2 },
  { name: 'feature-hyper-foliage', path: 'features/hyper-foliage/index.html', keys: [], vulkan: true, waitFrames: 2 },
  { name: 'feature-physics', path: 'features/physics/index.html', query: 'debug=1', keys: ['KeyW:600', 'KeyF:500', 'KeyB:900', 'KeyK', 'Digit4:700', 'KeyL', 'KeyG', 'KeyR:500', 'Digit7:400', 'KeyE:500'], vulkan: true, waitFrames: 2, after: rapierSmoke },
  // Things that break: everything, all put back, everything again; then single shots and a cut.
  { name: 'feature-fracture', path: 'features/fracture/index.html', query: 'tier=phone', keys: ['KeyB:1500', 'KeyR', 'KeyB:900'], vulkan: true, waitFrames: 2, after: fractureSmoke },
  // A planet: up from the beach, down in the valley, up again; then the heights it draws.
  { name: 'feature-planet', path: 'features/planet/index.html', query: 'tier=phone&auto=0', keys: ['KeyT:2500', 'Digit2:2500', 'KeyT:1500'], vulkan: true, waitFrames: 2, after: planetSmoke },
  // A garden of splats: it gathers, then the car is driven through it.
  { name: 'feature-scans', path: 'features/scans/index.html', query: 'tier=phone', keys: ['KeyW:900', 'KeyA:500'], vulkan: true, waitFrames: 2 },
  // Flocks: a falcon, a bang, to roost; then under water with the shark.
  { name: 'feature-flocks', path: 'features/flocks/index.html', query: 'tier=phone&warm=2', keys: ['KeyF:900', 'KeyB:500', 'KeyR:500'], vulkan: true, waitFrames: 2, after: flocksSmoke },
  // Faces: the crowd, a blink, speech, and back to one.
  // The dressing room: dressed, a mug taken, walked with and handed over, then somebody falls with a crate.
  { name: 'feature-dressing-room', path: 'features/dressing-room/index.html', query: 'tier=phone', keys: ['KeyG:300', 'KeyB:300', 'KeyT'], vulkan: true, waitFrames: 2, after: dressingRoomSmoke },
  { name: 'feature-faces', path: 'features/faces/index.html', query: 'tier=phone', keys: ['KeyC:600', 'KeyB:300', 'KeyT:600', 'KeyO'], vulkan: true, waitFrames: 2, after: facesSmoke },
  // Ropes: tow, stern line off, the hook swings; then from the start again.
  { name: 'night-drive', path: 'night-drive/index.html', query: 'tier=phone&view=chase', keys: [], vulkan: true, click: false, after: nightDriveSmoke },
  { name: 'feature-world-roads', path: 'features/world-roads/index.html', query: 'tier=phone', keys: ['KeyW:800', 'KeyD:300', 'KeyT'], vulkan: true, waitFrames: 2 },
  { name: 'feature-ropes', path: 'features/ropes/index.html', query: 'tier=phone', keys: ['KeyT:900', 'KeyC:500', 'KeyH:500', 'KeyR'], vulkan: true, waitFrames: 2, after: ropesSmoke },
  // Cloth: through its views, the truck past, then held, and at rest in still air.
  { name: 'feature-cloth', path: 'features/cloth/index.html', query: 'tier=phone', keys: ['Digit2:300', 'Digit3:300', 'Digit4:300', 'Digit5:600', 'KeyB:300', 'KeyB'], vulkan: true, waitFrames: 2, after: clothSmoke },
  // Fur: every coat, wind, water, then a stroke, wet and dry again.
  { name: 'feature-fur', path: 'features/fur/index.html', query: 'tier=phone&coat=silky', keys: ['KeyW:600', 'KeyS:900', 'KeyR', 'KeyV'], vulkan: true, waitFrames: 2, after: furSmoke },
  // Animated people: walk to the car and get in, with the bones shown, then wave.
  { name: 'feature-animation', path: 'features/animation/index.html', query: 'bones=1', keys: ['KeyQ:300', 'KeyE:3500', 'KeyG', 'KeyQ:300'], vulkan: true, waitFrames: 2 },
  // 3D sound: walk, 3D and walls off and on, a horn, then a wall between you and the bar.
  // The living place: night, rain under an umbrella, a run round the pond, before and after.
  { name: 'feature-living-sound', path: 'features/living-sound/index.html', query: 'tier=phone&hour=22&rain=0.4', keys: ['KeyU:400', 'KeyR:900', 'KeyT:300', 'KeyT:300', 'Digit2:300'], vulkan: true, waitFrames: 2 },
  { name: 'feature-sound-space', path: 'features/sound-space/index.html', keys: ['KeyA:500', 'KeyT', 'KeyT', 'KeyM', 'KeyM', 'KeyH', 'Digit5:400'], vulkan: true, waitFrames: 2, after: soundSpaceSmoke },
  // The desk for sound: touched, as it came, and touched again. It has no graphics to wait for.
  { name: 'feature-listening-mix', path: 'features/listening-mix/index.html', query: 'tier=medium', keys: ['KeyT:300', 'KeyB:900', 'KeyR:200'], vulkan: true, waitFrames: 2 },
  { name: 'feature-sound-studio', canvas2d: '#sound-spectrum', path: 'features/sound-studio/index.html', keys: ['KeyB:400', 'KeyB:400', 'KeyS', 'KeyS'], vulkan: true, waitFrames: 2, after: soundStudioSmoke },
  // Liquids on a phone's limits: all five, each with a crate dropped in.
  { name: 'feature-liquids', path: 'features/liquids/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 4, after: liquidsSmoke },
  // Baked light in its garage and room, on and off, at three hours and in a blackout.
  { name: 'feature-baked-light', path: 'features/baked-light/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 2, after: bakedLightSmoke },
  // The meadow: the grass off and on again, then through all its cameras.
  { name: 'feature-materials', path: 'features/materials/index.html', keys: [], click: false, vulkan: true, waitFrames: 2, after: materialsSmoke },
  { name: 'feature-subsurface', path: 'features/subsurface/index.html', keys: [], click: false, vulkan: true, waitFrames: 2, after: subsurfaceSmoke },
  { name: 'feature-grass', path: 'features/grass/index.html', query: 'tier=phone', keys: ['KeyG', 'KeyG'], vulkan: true, waitFrames: 2, after: grassSmoke },
  { name: 'feature-terrain', path: 'features/terrain/index.html', keys: ['Digit3', 'KeyF', 'KeyV', 'Digit2'], vulkan: true, waitFrames: 2 },
  // Shadows & GI: the before/after wipe on and off, then GI flipped off (a post-chain rebuild).
  { name: 'feature-shadows-gi', path: 'features/shadows-gi/index.html', query: 'tier=medium', keys: ['KeyB', 'KeyB', 'KeyG'], vulkan: true, waitFrames: 2 },
  { name: 'feature-post-optics', path: 'features/post-optics/index.html', keys: [], vulkan: true, waitFrames: 2 },
  { name: 'fresnel-bay', path: 'bay/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 4, click: false },
  // The trial body: a fall down the steps on three bodies, arms overhead, then the ten builds.
  { name: 'feature-measured-body', path: 'features/measured-body/index.html', query: 'tier=medium', keys: ['Digit3:900', 'Digit6:400', 'Digit8:700'], vulkan: true, waitFrames: 2 },
  { name: 'feature-active-ragdoll', path: 'features/active-ragdoll/index.html', query: 'tier=medium', keys: ['Digit1:700', 'Digit2:900', 'Digit3:700', 'Digit5:600', 'Digit6:800', 'Digit7:800', 'Digit9:800'], vulkan: true, waitFrames: 2, after: fineMotorInspectorSmoke },
  // WebGPU-native Render Lab port. `vulkan`: SwiftShader WebGPU only presents to a canvas with ANGLE on Vulkan
  // (with --use-angle=swiftshader the device is destroyed after the first frame). `waitFrames`: the scene takes
  // ~1 min to build and compile under SwiftShader, so wait for rendered frames before driving input.
  { name: 'render-lab', path: 'render-lab/index.html', query: 'preset=Low', keys: ['KeyG', 'KeyD'], vulkan: true, waitFrames: 2 },
  // The orchard: 30 kinds grown and their distance pictures taken while it loads.
  { name: 'feature-tree-designer', path: 'features/tree-designer/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 2 },
  // Animals from rules: continuous SDF quadruped skin, projected eyes/nose, Froude gait and coat.
  { name: 'feature-animals', path: 'features/animals/index.html', query: 'tier=phone&species=deer&view=coat', keys: [], click: false, vulkan: true, after: animalsSmoke },
  // Effects system v1: validated EffectFile presets on WebGPU compute or CPU fallback.
  { name: 'feature-effects-system', path: 'features/effects-system/index.html', query: 'tier=phone&mode=all12', keys: [], click: false, vulkan: true, after: effectsSystemSmoke },
  // Take hold of time: deterministic physics replay tape with two crashing cars.
  { name: 'feature-rewind', path: 'features/rewind/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 2 },
  // Supercell storm: seeded wind field, prairie farmstead, barn collapse and funnel.
  { name: 'feature-storm', path: 'features/storm/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 2 },
  { name: 'feature-evening-street', path: 'features/evening-street/index.html', query: 'tier=phone', keys: [], vulkan: true, waitFrames: 2 },
  // Evening street: weathering, deep setts, portals, refracting glass and 35mm film grade.
]
  .filter((p) => !args.only || p.name.includes(args.only))
  .filter((_, idx) => !shardArg || (idx % shardArg[1]) === (shardArg[0] - 1));

if (!PAGES.length) {
  console.error(`No page matches --only=${args.only ?? ''}${shardArg ? ` --shard=${args.shard}` : ''}`);
  process.exit(2);
}

const IGNORE = [
  /Failed to load resource: the server responded with a status of/i, // reported by URL via page.on('response')
  /GPU stall due to ReadPixels/i, // SwiftShader perf notice, not an error
  /AudioContext was not allowed to start/i, // autoplay policy before first gesture
  /Automatic fallback to software WebGL has been deprecated/i,
];

let previewStderr = '';
let previewExit = null;
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], {
  stdio: ['ignore', 'ignore', 'pipe'],
  detached: true,
});
preview.stderr?.on('data', (chunk) => {
  if (previewStderr.length < 4000) previewStderr += chunk.toString();
});
preview.once('exit', (code, signal) => {
  previewExit = { code, signal };
});
// Kill the whole process group (npx → vite): killing npx alone leaves vite serving the port.
const stopPreview = () => {
  try { process.kill(-preview.pid); } catch { preview.kill(); }
};
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopPreview();
    process.exit(130);
  });
}
process.on('exit', stopPreview);

let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  if (previewExit) {
    console.error(`vite preview exited early (code=${previewExit.code}, signal=${previewExit.signal}) on port ${port}`);
    if (previewStderr.trim()) console.error(previewStderr.trim());
    process.exit(1);
  }
  try {
    ready = (await fetch(`http://localhost:${port}/index.html`)).ok;
  } catch {
    await sleep(200);
  }
}
if (!ready) {
  console.error('vite preview did not start (run `npm run build:demo` first)');
  if (previewStderr.trim()) console.error(previewStderr.trim());
  stopPreview();
  process.exit(1);
}

/** GPU-ready headless Chromium (SwiftShader WebGPU/WebGL; see scripts/headless-gpu.mjs for why). */
const launch = (angle) => launchGpuBrowser(angle);
// A fresh browser per page: a GPU-process crash or context loss in one demo (SwiftShader runs out of memory after
// many heavy pages in one process) must not poison the pages after it, so each result stands on its own.
if (shots) mkdirSync(shots, { recursive: true });

let failures = 0;
for (const backend of backends) {
  for (const pg of PAGES) {
    const b = await launch(pg.vulkan ? 'vulkan' : 'swiftshader');
    const vp = viewportOverride ?? (pg.vulkan ? { width: 960, height: 540 } : { width: 1280, height: 720 });
    const ctx = await b.newContext({
      viewport: vp,
      ...(args.phone === 'true' && { hasTouch: true, isMobile: true, deviceScaleFactor: 1 }),
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.split('\n')[0]}`));
    page.on('console', (m) => {
      const t = m.text();
      if (IGNORE.some((r) => r.test(t))) return;
      if (m.type() === 'error' || /validation error|WebGPU.*error|Shader.*error/i.test(t)) errors.push(`console: ${t.slice(0, 300)}`);
    });
    page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
    // HTTP errors by URL (the console's "Failed to load resource" line has no URL). The full Chromium build asks for
    // /favicon.ico, which the demos don't ship: that one is expected.
    page.on('response', (r) => {
      if (r.status() >= 400 && !new URL(r.url()).pathname.endsWith('/favicon.ico')) errors.push(`http ${r.status()}: ${r.url()}`);
    });
    await watchScene(page);
    const q = [pg.query, backend === 'webgl' ? 'backend=webgl' : ''].filter(Boolean).join('&');
    const url = `http://localhost:${port}/${pg.path}${q ? `?${q}` : ''}`;
    const t0 = Date.now();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
      await sleep(2500);
      if (pg.waitFrames) {
        await page.waitForFunction((n) => (globalThis.__fresnel?.stats?.().frames ?? 0) >= n, pg.waitFrames, { timeout: 240_000, polling: 1000 });
      }
      if (pg.click !== false) await page.mouse.click(Math.round(vp.width * 0.5), Math.round(vp.height * 0.56));
      const per = Math.max(250, ((seconds - 3) * 1000) / Math.max(1, pg.keys.length + 1));
      const lead = pg.lead ?? 'KeyW';
      await page.keyboard.down(lead);
      await sleep(per);
      await page.keyboard.up(lead);
      for (const k of pg.keys) {
        // `Code:ms` holds the key for that long (e.g. walking), plain `Code` taps it.
        const [code, hold] = k.split(':');
        if (hold) {
          await page.keyboard.down(code);
          await sleep(Number(hold));
          await page.keyboard.up(code);
        } else {
          await page.keyboard.press(code);
        }
        await sleep(per);
      }
      if (pg.after) await pg.after(page, vp, errors);
      const info = await page.evaluate(() => (globalThis.__fresnel ? globalThis.__fresnel.stats?.() : null)).catch(() => null);
      if (shots) await page.screenshot({ path: `${shots}/${pg.name}-${backend}.png`, timeout: 240_000 });
      // `--blank` puts the scene out, HUD and loop left running, to see this very check fail.
      if (blank) await page.addStyleTag({ content: 'canvas{filter:brightness(0)!important}' });
      const scene = await checkScene(page, pg.canvas2d);
      if (scene.state === 'lost') errors.push(`renderer lost: ${scene.why}`);
      if (scene.state === 'blank') errors.push(`blank scene: ${scene.colours} colours, spread ${scene.spread.toFixed(1)}`);
      if (scene.state === 'none' && pg.vulkan) errors.push(pg.canvas2d ? 'no spectrum canvas on the page' : 'no 3D canvas on the page');
      if (scene.state === 'drawn') console.log(`     scene: ${scene.colours} colours, spread ${scene.spread.toFixed(1)}`);
      const status = errors.length ? 'FAIL' : 'ok  ';
      console.log(`${status} [${backend}] ${pg.name} (${((Date.now() - t0) / 1000).toFixed(1)}s)${info ? ` ${JSON.stringify(info)}` : ''}`);
    } catch (e) {
      errors.push(`navigation: ${String(e).split('\n')[0]}`);
      console.log(`FAIL [${backend}] ${pg.name}`);
    }
    for (const e of [...new Set(errors)].slice(0, 8)) console.log(`     ${e}`);
    if (errors.length) failures++;
    await ctx.close();
    await b.close();
  }
}

stopPreview();
console.log(failures ? `\n${failures} page run(s) failed` : '\nall pages clean');
process.exit(failures ? 1 : 0);
