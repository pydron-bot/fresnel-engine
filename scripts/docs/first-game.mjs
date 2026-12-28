/**
 * Does every step of the first game run for a beginner? The project is written outside this repository with the packed
 * engine in `vendor/`, installed, type-checked and built step by step, and played from a subfolder:
 *
 *   forward goes where the camera looks · trees, the hut and the world's edge stop you · a beacon counts · win, lose, play again ·
 *   the car drives · sound runs after Start · touch works at 390x844 and 844x390 · a whole round can be driven before
 *   dark, within the phone budget · nothing in the console · with the files of `online/`, as the last lesson adds them, it
 *   is a whole app and starts without a network
 *
 *   npm run build && npm run test:first-game
 *   --backend=webgl|webgpu (default both)   --step=3 (default all)   --out=<dir> keeps pictures
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STEPS, writeProject } from '../first-game.mjs';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { npm } from '../packed-game.mjs';
import { checkScene, watchScene } from '../scene-check.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const backends = args.backend ? [args.backend] : ['webgl', 'webgpu'];
const wanted = STEPS.filter((file) => !args.step || args.step.split(',').includes(String(parseInt(file))));
const DRAWS = 165, TRIANGLES = 310_000; // the phone budget
const work = mkdtempSync(join(tmpdir(), 'first-game-'));
const project = join(work, 'first-game');
const started = Date.now();
const say = (text) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${text}`);

// ---------------------------------------------------------------- the project

/** The steps keep their names to themselves, as a game should. For the check, one line hands them out. */
const NAMES = ['pipeline', 'sky', 'camera', 'rig', 'walker', 'car', 'walls', 'trees', 'hut', 'beacons', 'touch', 'audio', 'plants', 'state', 'left', 'driving', 'trailRadius', 'EVENING', 'fire', 'glow'];
const CONFIG = `import base from './vite.config';
export default { ...base, plugins: [{ name: 'check', transform(code, id) {
  if (!id.endsWith('/src/main.ts')) return;
  const loop = '(class extends EngineLoop { constructor(o) { super(o); globalThis.gameLoop = this; } })';
  return code.replace('new EngineLoop(', 'new ' + loop + '(') + '\\nglobalThis.game = {' + ${JSON.stringify(NAMES)}
    .map((n) => 'get ' + n + '() { return typeof ' + n + ' === "undefined" ? undefined : ' + n + '; }').join(', ') + '};';
} }] };
`;

function build() {
  const engine = writeProject(project);
  npm(project, 'install', '--no-audit', '--no-fund', '--prefer-offline', '--ignore-scripts');
  npm(project, 'exec', '--', 'tsc');
  say(`installed ${engine} outside the repository; every step type-checks`);
  for (const file of STEPS) {
    const text = readFileSync(join(project, 'steps', file), 'utf8');
    for (const [, from] of text.matchAll(/from '([^']+)'/g)) assert.match(from, /^(fresnel-engine(\/\w+)?|three(\/.+)?)$/, `${file} imports ${from}`);
  }
  writeFileSync(join(project, 'check.config.ts'), CONFIG);
  for (const file of wanted) {
    cpSync(join(project, 'steps', file), join(project, 'src/main.ts'));
    npm(project, 'exec', '--', 'vite', 'build', '--logLevel=warn', '--config=check.config.ts', `--outDir=${join(work, 'site/play', String(parseInt(file)))}`);
  }
  say(`built ${wanted.length} steps`);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/\/$/, '/index.html');
  try {
    const file = readFileSync(join(work, 'site', path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(file);
  } catch {
    res.writeHead(404).end();
  }
});

// ---------------------------------------------------------------- in the page

/** Game time without waiting for a software renderer: the game's own loop, stepped by hand, drawing only when asked. */
function hands() {
  const { game, gameLoop } = globalThis;
  gameLoop.stop();
  let now = 1e6;
  gameLoop.step(now);
  gameLoop.step(now);
  const draw = game.pipeline.render;
  /** Play `seconds`. `each` runs before every 1/15 s and may end it by returning true. */
  globalThis.advance = async (seconds, each) => {
    for (let i = 0; i < seconds * 15 && !each?.(); i++) {
      game.pipeline.render = () => {};
      gameLoop.step((now += 1000 / 15));
      game.pipeline.render = draw;
      // The engine reads its own sky back from the GPU some frames later, and must get to hear the answer.
      if (i % 4 === 3) await new Promise(requestAnimationFrame);
    }
  };
  globalThis.drawn = async () => {
    for (let i = 0; i < 2; i++) {
      gameLoop.step((now += 1000 / 60));
      await new Promise(requestAnimationFrame);
    }
    const { draws, triangles } = game.pipeline.stats;
    return { draws, triangles };
  };
  globalThis.put = (who, x, z, yaw) => {
    who.position.x = x;
    who.position.z = z;
    who.yaw = yaw;
    who.resetInterpolation();
  };
}

const errors = [];
async function open(browser, url, step, backend, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver Message/.test(m.text()) && errors.push(m.text()));
  await watchScene(page);
  await page.goto(`${url}/play/${step}/?tier=phone&backend=${backend}`);
  await page.waitForFunction(() => globalThis.game?.pipeline?.stats.draws > 0);
  assert.equal(await page.evaluate(() => game.pipeline.isWebGPU), backend === 'webgpu', 'the wrong renderer started');
  return page;
}

async function picture(page, name) {
  const { draws, triangles } = await page.evaluate(() => drawn());
  assert.ok(draws <= DRAWS && triangles <= TRIANGLES, `${name}: ${draws} draws and ${triangles} triangles are over the phone budget`);
  const scene = await checkScene(page);
  assert.equal(scene.state, 'drawn', `${name}: ${scene.why ?? scene.state}`);
  if (args.out) {
    mkdirSync(args.out, { recursive: true });
    await page.screenshot({ path: join(args.out, name + '.jpg'), quality: 85 });
  }
  return `${draws} draws, ${triangles} triangles`;
}

const hold = async (page, key, seconds) => {
  await page.keyboard.down(key);
  await page.evaluate((s) => advance(s), seconds);
  await page.keyboard.up(key);
  await page.evaluate(() => advance(0.2));
};
/** Hold the pedal from `at`, looking along `yaw`: the highest speed, how far, and where it ended. */
async function drive(page, [x, z], yaw, seconds) {
  await page.evaluate(([x, z, yaw]) => ((game.car.speed = 0), put(game.car, x, z, yaw), advance(0.2)), [x, z, yaw]);
  await page.keyboard.down('KeyW');
  const end = await page.evaluate(async (seconds) => {
    let fast = 0;
    await advance(seconds, () => void (fast = Math.max(fast, game.car.speed)));
    return { fast, x: game.car.position.x, z: game.car.position.z };
  }, seconds);
  await page.keyboard.up('KeyW');
  return { ...end, far: Math.hypot(end.x - x, end.z - z) };
}
const text = (page, id) => page.textContent('#' + id);

// ---------------------------------------------------------------- what each step brings, and must keep

const CHECKS = {
  1: async (page) => {
    const from = await page.evaluate(() => game.camera.position.toArray());
    await page.evaluate(() => advance(3));
    const to = await page.evaluate(() => game.camera.position.toArray());
    assert.ok(Math.hypot(to[0] - from[0], to[2] - from[2]) > 2, 'the camera stands still');
  },
  2: async (page) => {
    await page.evaluate(() => drawn());
    const { meshes, pictures, cover } = await page.evaluate(() => game.plants.stats);
    assert.ok(meshes + pictures > 100 && cover > 500, `hardly a plant: ${meshes} near, ${pictures} far, ${cover} low`);
  },
  3: async (page) => {
    for (const yaw of [2.2, 0.4]) {
      const from = await page.evaluate(async (yaw) => ((game.rig.yaw = yaw), await advance(0.1), game.walker.position.toArray()), yaw);
      const look = await page.evaluate(() => [-Math.sin(game.rig.yaw), -Math.cos(game.rig.yaw)]);
      await hold(page, 'KeyW', 1);
      const to = await page.evaluate(() => game.walker.position.toArray());
      const dx = to[0] - from[0], dz = to[2] - from[2], far = Math.hypot(dx, dz);
      assert.ok(far > 2 && (dx * look[0] + dz * look[1]) / far > 0.95, `forward went ${dx.toFixed(1)}, ${dz.toFixed(1)}, the camera looks along ${look}`);
    }
    // Straight at a tree.
    const near = await page.evaluate(async () => {
      const tree = game.trees[0];
      put(game.walker, tree.x + 3, tree.z, 0);
      game.rig.yaw = Math.PI / 2;
      let near = 9;
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
      await advance(2, () => void (near = Math.min(near, Math.hypot(game.walker.position.x - tree.x, game.walker.position.z - tree.z))));
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
      return near;
    });
    assert.ok(near > 0.4 && near < 1.6, `the walker came ${near.toFixed(2)} m from the middle of a trunk`);
    // West, where no mountains are: the world must not end under your feet.
    await page.evaluate(() => (put(game.walker, -222, 20, 0), (game.rig.yaw = Math.PI / 2)));
    await hold(page, 'KeyW', 3);
    const west = await page.evaluate(() => game.walker.position.x);
    assert.ok(west < -224 && west > -230, `the walker left the world: ${west.toFixed(0)} m`);
  },
  4: async (page) => {
    assert.match(await text(page, 'hud'), /0 of 6/);
    await page.evaluate(() => {
      const { place } = game.beacons[2];
      const toCentre = Math.hypot(place.x, place.z);
      put(game.walker, place.x * (1 - 12 / toCentre), place.z * (1 - 12 / toCentre), 0);
      game.rig.yaw = Math.atan2(-place.x, -place.z);
    });
    await hold(page, 'KeyW', 3);
    assert.match(await text(page, 'hud'), /1 of 6/, 'walking up to a beacon does not light it');
  },
  5: async (page) => {
    // Beside a lit beacon: sparks in the air, and the lamp at the fire.
    await page.evaluate(() => ((game.rig.yaw = 0), advance(1)));
    const { sparks, lamp } = await page.evaluate(() => ({ sparks: game.fire.meshes.reduce((n, m) => n + m.count, 0), lamp: game.glow.intensity }));
    assert.ok(sparks > 0 && lamp > 50, `a lit beacon does not burn: lamp ${lamp}, ${sparks} sparks`);
  },
  6: async (page) => {
    const visit = (n) => page.evaluate(async (n) => {
      for (const { place } of game.beacons.slice(0, n)) {
        put(game.walker, place.x + 4, place.z, 0);
        await advance(0.2);
      }
    }, n);
    const again = async () => {
      await page.click('#go');
      await page.evaluate(() => advance(0.2));
      assert.equal(await page.evaluate(() => `${game.state} ${document.getElementById('card').hidden}`), 'playing true');
      assert.match(await text(page, 'hud'), /0 of 6/, 'a new round starts with old fires');
    };
    await page.evaluate(() => document.getElementById('go').onclick()); // a fresh round
    await visit(2);
    await page.evaluate(() => advance(game.EVENING + 1));
    assert.equal(await page.evaluate(() => game.state), 'lost');
    assert.match(await text(page, 'text'), /^2 of 6/);
    await picture(page, `${page.where}-lost`);
    await again();
    await visit(6);
    assert.equal(await page.evaluate(() => game.state), 'won');
    await page.evaluate(() => advance(10));
    assert.equal(await page.evaluate(() => game.sky.hour), 22, 'night never came');
    await picture(page, `${page.where}-won`);
    await again();
  },
  7: async (page) => {
    await page.evaluate(() => (put(game.walker, game.car.position.x + 3, game.car.position.z, 0), advance(0.2)));
    assert.match(await text(page, 'hint'), /get in/);
    await hold(page, 'KeyE', 0.2);
    assert.equal(await page.evaluate(() => game.driving), true, 'E does not get in');
    const go = await drive(page, [12, 71], -1.5, 2);
    assert.ok(go.fast > 5 && go.far > 6, `the car only reached ${go.fast.toFixed(1)} m/s in ${go.far.toFixed(1)} m`);
    // Straight into a beacon, pedal held: the wheel must get it out again.
    const { x, z } = await page.evaluate(() => game.beacons[0].place);
    await drive(page, [x + 9, z], -Math.PI / 2, 2);
    await page.keyboard.down('KeyA');
    await hold(page, 'KeyW', 3);
    await page.keyboard.up('KeyA');
    const free = await page.evaluate(([x, z]) => Math.hypot(game.car.position.x - x, game.car.position.z - z), [x, z]);
    assert.ok(free > 5, `the car sticks at the beacon: ${free.toFixed(1)} m away after 3 s of steering`);
    await hold(page, 'KeyE', 0.2);
    assert.equal(await page.evaluate(() => game.driving || !game.walker.group.visible), false, 'E does not get out');
  },
  8: async (page) => {
    await page.evaluate(() => (put(game.walker, game.car.position.x + 3, game.car.position.z, 0), advance(0.2)));
    await hold(page, 'KeyE', 0.2);
    const [x, , z] = await page.evaluate(() => game.hut.position.toArray());
    const run = await drive(page, [x, z - 17], 0, 4);
    assert.ok(run.fast > 5 && run.z > z - 12 && run.z < z - 3, `the hut's wall is at ${z - 3}: the car did ${run.fast.toFixed(1)} m/s and stopped at ${run.z.toFixed(1)}`);
    await hold(page, 'KeyE', 0.2);
  },
  9: async (page) => {
    // Before anything else: the title is up, the clock stands, and nothing sounds until the tap.
    assert.equal(await page.evaluate(() => `${game.state} ${game.audio.isEnabled}`), 'title false');
    await page.evaluate(() => advance(2));
    assert.equal(await page.evaluate(() => game.left === game.EVENING), true, 'the clock runs behind the title');
    await picture(page, `${page.where}-title`);
    await page.click('#go');
    await page.waitForFunction(() => game.audio.isEnabled && game.audio.context?.state === 'running');
    await page.waitForFunction((from) => game.audio.context.currentTime > from, await page.evaluate(() => game.audio.context.currentTime));
    await page.evaluate(() => advance(0.2));
    assert.equal(await page.evaluate(() => game.state), 'playing');
  },
};

/** Drive the whole round with the stick, as a person would: along the trail, slower in the bends. */
async function round(page) {
  await page.evaluate(() => (put(game.walker, game.car.position.x + 3, game.car.position.z, 0), advance(0.2)));
  await hold(page, 'KeyE', 0.2);
  const got = await page.evaluate(async () => {
    const { car, touch, beacons, trailRadius } = game;
    const most = { draws: 0, triangles: 0 };
    for (let part = 0; part < 40 && game.state === 'playing'; part++) {
      await advance(3, () => {
        const { x, z } = car.position, dark = beacons.find((b) => !b.lit);
        const next = beacons.find((b) => !b.lit && b.place.distanceTo(car.position) < 24);
        const ahead = Math.atan2(z, x) + 0.16, r = trailRadius(ahead);
        const aim = next ? next.place : { x: Math.cos(ahead) * r, z: Math.sin(ahead) * r };
        let turn = Math.atan2(aim.x - x, aim.z - z) - car.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        touch.state.moveX = Math.max(-1, Math.min(1, -turn * 2.5));
        touch.state.moveY = car.speed > 15 || (Math.abs(turn) > 0.5 && car.speed > 7) ? 0 : 1;
        return game.state !== 'playing' || !dark;
      });
      const { draws, triangles } = await drawn();
      most.draws = Math.max(most.draws, draws);
      most.triangles = Math.max(most.triangles, triangles);
    }
    touch.state.moveX = touch.state.moveY = 0;
    return { state: game.state, lit: beacons.filter((b) => b.lit).length, left: game.left, most };
  });
  assert.equal(got.state, 'won', `driving the trail lit ${got.lit} of 6`);
  assert.ok(got.most.draws <= DRAWS && got.most.triangles <= TRIANGLES, `over the phone budget: ${JSON.stringify(got.most)}`);
  return `a whole round driven with ${got.left.toFixed(0)} s to spare, at most ${got.most.draws} draws and ${got.most.triangles} triangles`;
}

async function onAPhone(browser, url, step, backend, width, height) {
  const page = await open(browser, url, step, backend, { viewport: { width, height }, isMobile: true, hasTouch: true });
  const name = `${step}-${backend}-${width}x${height}`;
  await page.evaluate(hands);
  await picture(page, name + '-title');
  await page.tap('#go');
  await page.waitForFunction(() => game.audio.context?.state === 'running');
  await page.evaluate(() => advance(0.3));

  // Everything to press or read is on the screen, and nothing lies over another.
  const boxes = await page.evaluate(() => [...document.querySelectorAll('#hud, .fe-act-btn, .fe-stick-base')].map((e) => {
    const r = e.getBoundingClientRect();
    return { what: e.id || e.textContent || e.className, l: r.left, t: r.top, r: r.right, b: r.bottom };
  }).filter((b) => b.r > b.l));
  assert.ok(boxes.length >= 3, 'no buttons on a touch screen');
  for (const b of boxes) assert.ok(b.l >= 0 && b.t >= 0 && b.r <= width && b.b <= height, `off the screen: ${JSON.stringify(b)}`);

  const cdp = await page.context().newCDPSession(page);
  const finger = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
  const drag = async (x, y, dx, dy, seconds) => {
    await finger('touchStart', [x, y]);
    for (let i = 1; i <= 5; i++) await finger('touchMove', [x + (dx * i) / 5, y + (dy * i) / 5]);
    await page.evaluate((s) => advance(s), seconds);
    await finger('touchEnd');
    await page.evaluate(() => advance(0.2));
  };
  const before = await page.evaluate(() => ({ at: game.walker.position.toArray(), look: [-Math.sin(game.rig.yaw), -Math.cos(game.rig.yaw)] }));
  const stick = boxes.find((b) => /stick/.test(b.what)) ?? { l: 40, r: 120, t: height - 130, b: height - 50 };
  await drag((stick.l + stick.r) / 2, (stick.t + stick.b) / 2, 0, -60, 1);
  const at = await page.evaluate(() => game.walker.position.toArray());
  const along = (at[0] - before.at[0]) * before.look[0] + (at[2] - before.at[2]) * before.look[1];
  assert.ok(along > 2, `the stick pushed up moved the walker ${along.toFixed(1)} m forward`);
  const yaw = await page.evaluate(() => game.rig.yaw);
  await drag(width * 0.62, height * 0.4, 70, 0, 0.1);
  assert.ok(Math.abs((await page.evaluate(() => game.rig.yaw)) - yaw) > 0.1, 'a drag does not look round');
  // Both thumbs at once.
  const thumb = [(stick.l + stick.r) / 2, (stick.t + stick.b) / 2], other = [width * 0.62, height * 0.4];
  const both = () => page.evaluate(() => ({ yaw: game.rig.yaw, x: game.walker.position.x, z: game.walker.position.z }));
  const first = await both();
  await finger('touchStart', thumb);
  await finger('touchMove', [thumb[0], thumb[1] - 60]);
  await finger('touchStart', [thumb[0], thumb[1] - 60], other);
  for (let i = 1; i <= 4; i++) await finger('touchMove', [thumb[0], thumb[1] - 60], [other[0] - 20 * i, other[1]]);
  await page.evaluate(() => advance(0.5));
  await finger('touchEnd');
  const then = await both();
  assert.ok(then.yaw - first.yaw > 0.1 && Math.hypot(then.x - first.x, then.z - first.z) > 1, 'walking and looking at once does not work');
  await picture(page, name + '-walk');

  await page.evaluate(() => (put(game.walker, game.car.position.x + 3, game.car.position.z, 0), advance(0.2)));
  assert.match(await text(page, 'hint'), /Tap Car/);
  await page.tap('.fe-act-btn.accent');
  await page.evaluate(() => advance(0.2));
  assert.equal(await page.evaluate(() => game.driving), true, 'the Car button does not get in');
  await drag((stick.l + stick.r) / 2, (stick.t + stick.b) / 2, 0, -60, 2);
  await picture(page, name + '-drive');
  await page.context().close();
  say(`${name}: title, sound, stick, look and Car work by touch`);
}

/** The last lesson: the three files of `online/`, one line in main.ts, `npm run build`, and then no network. */
async function online(browser, url) {
  cpSync(join(project, 'online/vite.config.ts'), join(project, 'vite.config.ts'));
  cpSync(join(project, 'online/app.json'), join(project, 'app.json'));
  cpSync(join(project, 'online/offline.ts'), join(project, 'src/offline.ts'));
  const main = readFileSync(join(project, 'steps', STEPS.at(-1)), 'utf8');
  writeFileSync(join(project, 'src/main.ts'), main.replace(/^import /m, "import './offline';\nimport "));
  npm(project, 'run', 'build');
  const dist = join(project, 'dist');
  const { manifestProblems } = await import(pathToFileURL(join(project, 'node_modules/fresnel-engine/dist/vite/index.js')).href);
  const manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'));
  assert.deepEqual(manifestProblems(manifest, (path) => (existsSync(join(dist, path)) ? readFileSync(join(dist, path)) : null)), []);
  cpSync(dist, join(work, 'site/play/online'), { recursive: true });

  const context = await browser.newContext({ viewport: { width: 844, height: 390 } });
  const page = await context.newPage();
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => errors.push(e.message));
  const title = () => page.waitForFunction(() => document.getElementById('title').textContent === 'Night Round');
  await page.goto(`${url}/play/online/?tier=phone&backend=webgl`);
  await title();
  await page.waitForFunction(() => document.documentElement.dataset.offline === 'ready');
  await page.waitForFunction(() => /^Ready to play offline · \d+ MB$/.test(document.querySelector('#card small').textContent));
  const says = await page.textContent('#card small');
  await context.setOffline(true);
  await page.reload();
  await title();
  await context.close();
  say(`online: a whole app, "${says}", and it starts without a network`);
}

let browser;
try {
  build();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  browser = await launchGpuBrowser('vulkan');
  for (const backend of backends) {
    for (const file of wanted) {
      const step = parseInt(file);
      const page = await open(browser, url, step, backend, { viewport: { width: 844, height: 390 } });
      page.where = `${step}-${backend}`;
      await page.evaluate(hands);
      const cost = await picture(page, page.where);
      // The title first, where there is one, then everything the steps before could do.
      if (step >= 9) await CHECKS[9](page);
      for (let k = step < 3 ? step : 3; k <= Math.min(step, 8); k++) await CHECKS[k](page);
      let more = '';
      if (step === STEPS.length) {
        await page.evaluate(async () => {
          await advance(game.EVENING + 1);
          document.getElementById('go').click();
          await advance(0.2);
        });
        more = '; ' + (await round(page));
      }
      await page.context().close();
      say(`${file} on ${backend}: plays; ${cost}${more}`);
      assert.deepEqual(errors, []);
    }
    if (wanted.includes(STEPS.at(-1)))
      for (const [width, height] of [[390, 844], [844, 390]]) await onAPhone(browser, url, STEPS.length, backend, width, height);
    if (wanted.includes(STEPS.at(-1)) && backend === 'webgl') await online(browser, url);
    assert.deepEqual(errors, []);
  }
  say(`the first game passed: ${wanted.length} steps on ${backends.join(' and ')}`);
} catch (error) {
  if (errors.length) say(`the page reported: ${errors.join(' | ')}`);
  throw error;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  rmSync(work, { recursive: true, force: true });
}
