// Touch editing and interrupted work in both Studio editors, with real touch events from the browser.
// WebGL 2 by default; --webgpu for WebGPU. TOUCH_PROOF=dir saves screenshots. TOUCH_ONLY=scene|world runs one part.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const repo = fileURLToPath(new URL('../../', import.meta.url));
const gpu = process.argv.includes('--webgpu');
const backend = gpu ? 'WebGPU' : 'WebGL 2';
const flag = gpu ? '' : '&webgl';
const only = process.env.TOUCH_ONLY;
const proof = process.env.TOUCH_PROOF;
if (proof) mkdirSync(proof, { recursive: true });
const server = await createServer({
  root,
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0, fs: { allow: [repo] } },
});
const windmill = await readFile(repo + 'examples/public/studio-samples/trail-windmill.glb');
const glb = (name, buffer) => ({ name, mimeType: 'model/gltf-binary', buffer });
/** A download that stopped half way, and a file that is not a model at all. */
const damaged = [glb('half.glb', windmill.subarray(0, windmill.length >> 1)), glb('notes.glb', Buffer.from('not a model'))];
const errors = [];
const step = (name) => console.log('·', name, new Date().toISOString().slice(11, 19));
let browser;

/** Fingers on the glass of one page. Each call says where every finger is, as the browser's own input does. */
async function hands(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const moves = async (from, to, steps = 6) => {
    for (let i = 1; i <= steps; i++)
      await send('touchMove', ...from.map((p, k) => p.map((v, axis) => v + ((to[k][axis] - v) * i) / steps)));
  };
  return {
    down: (...points) => send('touchStart', ...points),
    up: (...left) => send('touchEnd', ...left),
    /**
     * What a phone call or a system gesture does to a finger that is down. The browser doesn't wait for the page to
     * hear of it, as it does for a press or a lift (the next question was answered first in 9 of 369 tries), so wait here.
     */
    async taken() {
      await send('touchCancel');
      await frames(page);
    },
    moves,
    async drag(from, to, end = 'up') {
      await send('touchStart', from);
      await moves([from], [to]);
      if (end !== 'hold') await this[end]();
    },
    async tap(p) {
      await send('touchStart', p);
      await send('touchEnd');
    },
    /** Two fingers together: down one after the other, then moved. */
    async pinch(a, b, by) {
      const shift = (p) => [p[0] + by[0], p[1] + by[1]];
      await send('touchStart', a);
      await send('touchStart', a, b);
      await moves([a, b], [shift(a), shift(b)]);
      await send('touchEnd');
    },
    /** The tab dies: no goodbye, so nothing can be saved on the way out. */
    async crash() {
      const settle = (p) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
      await settle(cdp.send('Page.crash'));
      await settle(page.close());
    },
  };
}
const watch = (page) => {
  page.setDefaultTimeout(60_000);
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
};
const shot = async (page, name) => proof && (await page.screenshot({ path: `${proof}/${name}-${gpu ? 'webgpu' : 'webgl'}.png` }));
/** Two frames on screen, so what was just changed has been drawn and measured. */
const frames = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function sceneStudio(base) {
  const tablet = await browser.newContext({ viewport: { width: 1024, height: 700 }, isMobile: true, hasTouch: true });
  const open = async () => {
    const page = await tablet.newPage();
    watch(page);
    await page.goto(base + '?' + flag);
    await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Orbit'), null, {
      timeout: 120_000,
    });
    assert.equal(await page.getAttribute('#perf', 'data-backend'), backend);
    return page;
  };
  let page = await open();
  let hand = await hands(page);
  const scene = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.tap('#save')]);
    const project = JSON.parse(await readFile(await file.path(), 'utf8'));
    return project.scene ?? project;
  };
  const view = await page.locator('canvas').boundingBox();
  const centre = [view.x + view.width / 2, view.y + view.height / 2];
  const at = (dx, dy) => [centre[0] + dx, centre[1] + dy];
  /** Where the box is. Which axis a finger pulls depends on where the camera stands. */
  const place = async () => (await page.locator('#props input').evaluateAll((all) => all.slice(0, 3).map((i) => i.value))).join();
  const origin = await place();
  const picture = async () => {
    await frames(page);
    return (await page.locator('canvas').screenshot()).toString('base64');
  };
  // On the handle in the middle of the gizmo, and away from it and the box.
  const handle = at(3, 3),
    pulled = at(32, 18),
    empty = at(-150, 120);

  step('scene: a finger drags the gizmo');
  await page.tap('#focus');
  await frames(page);
  await hand.drag(handle, pulled);
  assert.notEqual(await place(), origin, 'the drag moved the box');
  await page.tap('#undo');
  assert.equal(await place(), origin);

  step('scene: the system takes the finger away mid-drag');
  const untouched = await picture();
  await hand.drag(handle, pulled, 'taken');
  assert.equal(await place(), origin, 'the box went back');
  assert.ok((await picture()) === untouched, 'on screen too, and the gizmo let go');
  await page.tap('#add');
  assert.equal(await page.locator('#nodes button').count(), 2, 'edits are not refused');
  await page.tap('#undo');
  await page.locator('#nodes button').first().tap();
  const still = await picture();
  await hand.drag(empty, at(-60, 90));
  assert.notEqual(await picture(), still, 'one finger orbits');
  assert.equal(await place(), origin, 'and does not go on with the drag');

  step('scene: a second finger ends a drag');
  await page.tap('#focus');
  await frames(page);
  await hand.down(handle);
  await hand.moves([handle], [pulled]);
  await hand.down(pulled, empty);
  await hand.moves([pulled, empty], [at(60, 40), at(-120, 140)]);
  await hand.up();
  assert.equal(await place(), origin, 'the box went back');
  await page.tap('#focus');
  await frames(page);
  await hand.drag(handle, pulled);
  assert.notEqual(await place(), origin, 'the gizmo works again');
  await page.tap('#undo');

  step('scene: a pinch selects nothing, a tap does');
  await page.tap('#add');
  await page.tap('#focus');
  await page.locator('#nodes button').first().tap();
  await frames(page);
  const chosen = () => page.locator('#nodes button[aria-pressed=true]').textContent();
  const first = await chosen();
  // The second box is in the middle, the first one chosen. The second finger lands on the box and hardly moves.
  await hand.down(empty);
  await hand.down(empty, centre);
  await hand.up();
  assert.equal(await chosen(), first, 'a pinch');
  await hand.tap(centre);
  assert.notEqual(await chosen(), first, 'a tap');
  await page.tap('#undo');
  await page.locator('#nodes button').first().tap();

  step('scene: sculpting with one finger, moving the camera with two');
  await page.selectOption('#brush', 'raise');
  /** On the ground beside the box, seen from where Frame puts the camera; and below its near edge. */
  const [ground, further, beyond] = [at(-190, -20), at(-120, -10), at(-60, 200)];
  const frame = async () => {
    await page.tap('#focus');
    await frames(page);
  };
  await frame();
  await hand.drag(ground, further, 'taken');
  assert.equal((await scene()).terrain, undefined, 'a stroke taken away leaves no terrain');
  const before = await picture();
  await hand.pinch(ground, further, [60, -50]);
  assert.equal((await scene()).terrain, undefined, 'nor does a pinch');
  assert.notEqual(await picture(), before, 'two fingers move the camera');
  await frame();
  await hand.pinch(beyond, ground, [20, 10]);
  assert.equal((await scene()).terrain, undefined, 'nor one whose first finger is off the ground');
  await frame();
  await hand.drag(ground, further);
  const { terrain } = await scene();
  assert.ok(terrain.heights.some((h) => h > 0), 'one finger raises the ground');
  await shot(page, 'scene-sculpt');

  step('scene: a tap places, a pinch does not');
  await page.selectOption('#brush', 'pine');
  await hand.pinch(ground, further, [20, 20]);
  await frame();
  await hand.drag(ground, ground, 'taken');
  assert.equal(await page.locator('#nodes button').count(), 1);
  await hand.down(ground);
  assert.equal(await page.locator('#nodes button').count(), 1, 'nothing before the finger lifts');
  await hand.up();
  assert.equal(await page.locator('#nodes button').count(), 2);
  await page.tap('#undo');
  await page.tap('#undo');
  assert.equal((await scene()).terrain, undefined, 'one undo each for the pine and the stroke');
  await page.tap('#done');

  step('scene: a damaged model changes nothing');
  for (const file of damaged) {
    await page.setInputFiles('#glb', file);
    await page.waitForFunction(() => !document.querySelector('header').inert);
    const said = await page.textContent('#msg');
    assert.doesNotMatch(said, /^(Imported|Reading)/, file.name + ' is refused: ' + said);
    assert.equal(await page.locator('#nodes button').count(), 1);
    assert.equal(await page.locator('#assets button').count(), 0);
  }
  await page.setInputFiles('#glb', glb('windmill.glb', windmill));
  await page.waitForFunction(() => document.getElementById('msg').textContent.startsWith('Imported'));
  await page.waitForFunction(() => document.getElementById('draft').textContent.includes('Autosaved locally'));

  step('scene: the tab dies during a drag, and again during an import');
  const kept = await scene();
  assert.equal(kept.nodes.length, 2);
  await page.tap('#focus');
  await frames(page);
  await hand.drag(handle, pulled, 'hold');
  await hand.crash();
  for (const interrupt of [
    () => page.setInputFiles('#glb', glb('again.glb', windmill)).catch(() => {}),
    undefined,
  ]) {
    page = await open();
    hand = await hands(page);
    await page.tap('#restore');
    await page.waitForFunction(() => document.getElementById('msg').textContent.includes('Restored local autosave'));
    assert.deepEqual((await scene()).nodes, kept.nodes, 'the draft is the last finished edit');
    if (interrupt) {
      await interrupt();
      await hand.crash();
    }
  }
  await page.tap('#add');
  assert.equal(await page.locator('#nodes button').count(), 3, 'and can be edited');
  await shot(page, 'scene-restored');
  await tablet.close();
}

async function worlds(base) {
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  const open = async (query) => {
    const page = await phone.newPage();
    watch(page);
    await page.goto(base + 'world.html?world=sample' + query + flag);
    await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
    assert.equal(await page.evaluate(() => window.__world.backend()), backend);
    return page;
  };
  let page = await open('&reset');
  let hand = await hands(page);
  const on = (x, z) =>
    page.evaluate(
      ([x, z]) => {
        const p = window.__world.project(x, window.__world.ground(x, z), z);
        return [p.x, p.y];
      },
      [x, z],
    );
  const doc = () =>
    page.evaluate(() => {
      const { doc } = window.__world;
      return {
        version: doc.version,
        busy: doc.inTransaction,
        objects: [...doc.tiles.values()].reduce((sum, t) => sum + t.nodes.length, 0),
      };
    });
  const saved = async () => {
    await page.tap('#save');
    await page.evaluate(() => window.__world.saving());
    assert.deepEqual(await page.evaluate(() => window.__world.doc.dirtyKeys()), []);
  };
  await page.evaluate(() => window.__world.lookAt(0, 0));
  await frames(page);
  const spots = [await on(-7, -5), await on(-3, -4)];
  const start = await doc();

  step('worlds: pinching with each tool that puts something down');
  for (const tool of ['pine', 'rock', 'grove', 'spawn', 'erase', 'raise']) {
    await page.tap(`[data-tool=${tool}]`);
    await hand.pinch(...spots, [15, 10]);
    assert.deepEqual(await doc(), start, tool);
    await hand.drag(spots[0], spots[0], 'taken');
    assert.deepEqual(await doc(), start, tool + ', taken away');
  }
  // The pinches moved the camera.
  await page.evaluate(() => window.__world.lookAt(0, 0));
  await frames(page);

  step('worlds: a tap places on release, erases on release');
  await page.tap('[data-tool=pine]');
  const spot = await on(-7, -5);
  await hand.down(spot);
  assert.deepEqual(await doc(), start, 'nothing before the finger lifts');
  await hand.up();
  const planted = await doc();
  assert.equal(planted.objects, start.objects + 1);
  await page.tap('[data-tool=erase]');
  const trunk = await page.evaluate(() => {
    const p = window.__world.project(-7, window.__world.ground(-7, -5) + 0.7, -5);
    return [p.x, p.y];
  });
  await hand.pinch(trunk, spots[1], [10, 10]);
  assert.equal((await doc()).objects, planted.objects, 'a pinch erases nothing');
  await page.evaluate(() => window.__world.lookAt(0, 0));
  await frames(page);
  const again = await page.evaluate(() => {
    const p = window.__world.project(-7, window.__world.ground(-7, -5) + 0.7, -5);
    return [p.x, p.y];
  });
  await hand.tap(again);
  assert.equal((await doc()).objects, start.objects, 'a tap erases');

  step('worlds: the system takes a move away');
  await page.tap('[data-tool=move]');
  const post = await page.evaluate(() => window.__world.doc.node('marker-post').position);
  await page.evaluate(([x, , z]) => window.__world.lookAt(x, z), post);
  await frames(page);
  const from = await page.evaluate(([x, y, z]) => {
    const p = window.__world.project(x, y, z);
    return [p.x, p.y];
  }, post);
  const target = [from[0] + 50, from[1] + 20];
  await hand.drag(from, target, 'taken');
  assert.deepEqual(await page.evaluate(() => window.__world.doc.node('marker-post').position), post);
  await hand.drag(from, target);
  assert.notDeepEqual(await page.evaluate(() => window.__world.doc.node('marker-post').position), post);
  await shot(page, 'world-moved');
  await saved();

  step('worlds: a tap right after a quick flick counts');
  // The browser took the flick for a scroll, and most taps on Save within the next moment for the finger that stops it.
  await page.evaluate(() => {
    window.saveTaps = 0;
    document.getElementById('save').addEventListener('click', () => window.saveTaps++);
  });
  for (let i = 0; i < 6; i++) {
    const far = [target[0] + 100 * (i % 2 ? -1 : 1), target[1] + 100];
    await hand.down(target);
    await hand.moves([target], [far], 4);
    await hand.up();
    await page.tap('#save');
  }
  await page.waitForFunction(() => window.saveTaps === 6, null, { timeout: 5_000 });
  await page.evaluate(() => window.__world.lookAt(0, 0));
  await saved();

  step('worlds: a damaged model changes nothing');
  const steady = await doc();
  for (const file of damaged) {
    await page.setInputFiles('#modelFile', file);
    await page.waitForFunction(() => document.getElementById('msg').textContent.includes('Nothing was changed'));
    assert.deepEqual(await doc(), steady);
    assert.equal(await page.evaluate(() => window.__world.models.size), 0);
    await page.evaluate(() => (document.getElementById('msg').textContent = ''));
  }

  step('worlds: the tab dies during an import, then during a stroke');
  await page.setInputFiles('#modelFile', glb('windmill.glb', windmill));
  await hand.crash();
  page = await open('');
  hand = await hands(page);
  assert.equal((await doc()).objects, steady.objects, 'the world opens as it was saved');
  await page.setInputFiles('#modelFile', glb('windmill.glb', windmill));
  await page.waitForFunction(() => /Tap the ground to place it/.test(document.getElementById('msg').textContent));
  await page.evaluate(() => window.__world.lookAt(0, 0));
  await frames(page);
  await hand.pinch(...spots, [10, 10]);
  assert.equal((await doc()).objects, steady.objects, 'a pinch places no model');
  await hand.tap(await on(-7, -5));
  assert.equal((await doc()).objects, steady.objects + 1, 'a tap does');
  await page.waitForFunction(() => window.__world.view.standIns() === 0);
  await frames(page);
  await shot(page, 'world-model');
  await saved();
  const height = await page.evaluate(() => window.__world.ground(-3, -4));
  await page.tap('[data-tool=raise]');
  await hand.drag(await on(-3, -4), await on(-1, -4), 'hold');
  assert.ok((await doc()).busy, 'the stroke is under way');
  await hand.crash();
  page = await open('');
  hand = await hands(page);
  assert.equal(await page.evaluate(() => window.__world.ground(-3, -4)), height, 'the unfinished stroke is gone');
  assert.equal((await doc()).objects, steady.objects + 1, 'the finished edits are not');
  await page.evaluate(() => window.__world.lookAt(0, 0));
  await frames(page);
  await page.tap('[data-tool=raise]');
  await hand.drag(await on(-3, -4), await on(-1, -4));
  assert.ok((await page.evaluate(() => window.__world.ground(-3, -4))) > height, 'and sculpting goes on');
  await phone.close();
}

try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await launchGpuBrowser('vulkan');
  if (only !== 'world') await sceneStudio(base);
  if (only !== 'scene') await worlds(base);
  assert.deepEqual(errors, []);
  console.log(`PASS · touch editing and interrupted work · ${backend}`);
} finally {
  await browser?.close();
  await server.close();
}
