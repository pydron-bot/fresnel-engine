// TETHER on a phone that misbehaves: node scripts/reliability-tether.mjs [--backend=webgpu|webgl] [--only=name,…]
// Needs `npm run build:tether` (or TETHER_DIST). Upright from the start, never turned before the first picture is judged.
import { assert, loseGpu, runChecks } from './reliability-lib.mjs';

const UPRIGHT = { width: 393, height: 700 };
const state = (page) => page.evaluate(() => {
  const t = window.__tether;
  const r = t.renderer;
  const c = r.pipeline.renderer.domElement;
  return {
    screen: document.body.dataset.screen,
    tick: t.match.world.tick,
    failed: r.pipeline.failed,
    recovering: t.recovery.active,
    buffer: c.width / c.height,
    aspect: r.camera.aspect,
    window: innerWidth / innerHeight,
    backend: r.pipeline.backendName,
    calls: r.pipeline.renderer.info.render.drawCalls ?? r.pipeline.renderer.info.render.calls,
    canvases: document.querySelectorAll('#view canvas').length,
  };
});
const screenIs = (page, s) => page.waitForFunction((s) => document.body.dataset.screen === s, s);
const drawn = (page) => page.waitForFunction(() => {
  const t = window.__tether;
  return !t.recovery.active && !t.renderer.busy && !t.renderer.pipeline.failed && t.renderer.pipeline.renderer.info.frame > 2;
});
const lose = (page) => page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer)`);

async function play(phone) {
  const { page } = phone;
  if ((await state(page)).screen === 'playing') return;
  if ((await state(page)).screen === 'menu') await page.tap('#deploy');
  else await page.tap('#btn-resume');
  await screenIs(page, 'playing');
  await drawn(page);
}

async function moving(page) {
  const { tick } = await state(page);
  await page.waitForFunction((t) => window.__tether.match.world.tick > t + 5, tick);
}

async function survived(phone, label) {
  const { page } = phone;
  await drawn(page);
  const s = await state(page);
  assert.equal(s.screen, 'paused', 'play waits at the pause screen');
  assert.equal(s.canvases, 1);
  assert.equal(s.backend, phone.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2');
  await play(phone);
  await moving(page);
  assert((await phone.contrast('#view canvas')) > 40, 'the new renderer draws the arena');
  await phone.shot(label);
}

await runChecks({
  dist: process.env.TETHER_DIST ?? 'dist-tether',
  size: UPRIGHT,
  async open({ page, base, backend, turn }) {
    await turn(UPRIGHT.width, UPRIGHT.height);
    await page.goto(`${base}index.html?seed=1&tier=phone&backend=${backend}`);
    await page.waitForFunction(() => window.__tether);
  },
  checks: {
    async portrait(phone) {
      const { page } = phone;
      await play(phone);
      const s = await state(page);
      assert(Math.abs(s.buffer - s.window) < 0.02 && Math.abs(s.aspect - s.window) < 0.01, `sized for the screen: ${JSON.stringify(s)}`);
      assert((await phone.contrast('#view canvas')) > 40, 'the arena is on the screen, upright, with no turn');
      await page.waitForTimeout(3200);
      assert(await page.locator('#picture').isHidden(), 'no blank-picture warning');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('tether.gpuRecovered')), null, 'the first renderer drew it: none was built again');
      assert(s.calls > 0 && s.calls <= 200, `phone tier draw calls regression: ${s.calls} > 200`);
      assert.deepEqual(await phone.outside('#touch-controls button'), [], 'controls clear of the notch and home bar');
      await phone.shot('tether-portrait');
    },
    async rotation(phone) {
      const { page } = phone;
      await play(phone);
      for (const [w, h] of [[667, 375], [393, 700]]) {
        await phone.turn(w, h);
        await page.waitForFunction(() => Math.abs(window.__tether.renderer.camera.aspect - innerWidth / innerHeight) < 0.01);
        const s = await state(page);
        assert(Math.abs(s.buffer - w / h) < 0.02, `buffer ${s.buffer} for ${w}x${h}`);
        assert.deepEqual(await phone.outside('#touch-controls button'), [], `controls clear of the notch at ${w}x${h}`);
        await moving(page);
        assert((await phone.contrast('#view canvas')) > 40, `a picture at ${w}x${h}`);
        await phone.shot(`tether-${w}x${h}`);
      }
    },
    async thumbs(phone) {
      const { page } = phone;
      await play(phone);
      const stick = await phone.centre('#touch-controls [data-action=stick]');
      for (let i = 0; i < 3; i++) {
        await phone.holding(stick, async (tap) => {
          await tap('#touch-controls [data-action=pause]');
          await screenIs(page, 'paused');
          await tap('#btn-resume');
          await screenIs(page, 'playing');
        });
      }
      // A lone finger: the browser sends its own click as well, and it still counts once.
      await page.evaluate(() => {
        window.__presses = 0;
        document.getElementById('btn-resume').addEventListener('click', () => window.__presses++);
      });
      await page.tap('#touch-controls [data-action=pause]');
      await screenIs(page, 'paused');
      await page.tap('#btn-resume');
      await screenIs(page, 'playing');
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => window.__presses), 1);
    },
    async background(phone) {
      const { page } = phone;
      await play(phone);
      await phone.visible(false);
      const { tick } = await state(page);
      await page.waitForFunction(() => window.__phone.contexts.every((c) => c.state !== 'running'), null, { polling: 100 });
      await page.waitForTimeout(500);
      await phone.visible(true);
      await page.waitForFunction(() => window.__phone.contexts.length && window.__phone.contexts.every((c) => c.state === 'running'));
      const s = await state(page);
      assert.equal(s.screen, 'paused', 'back at the pause screen');
      assert.deepEqual(await phone.outside('#pause button, .hud .topbar, .hud .vitals, .hud .weapon'), [], 'the pause screen clear of the notch and home bar');
      assert(s.tick <= tick + 1, 'the match stood still');
      await play(phone);
      await moving(page);
      const [a] = await phone.audio();
      await page.waitForTimeout(300);
      const [b] = await phone.audio();
      assert(b.time > a.time, 'the sound clock runs again');
    },
    async loss(phone) {
      const { page, expected } = phone;
      expected.push(/lost|destroy/i);
      await play(phone);
      await page.evaluate(() => ((window.__samePage = true), sessionStorage.removeItem('tether.gpuRecovered')));
      const before = await state(page);
      const score = await page.evaluate(() => JSON.stringify(window.__tether.match.world.players.map((p) => [p.team, p.role])));
      await lose(page);
      await page.waitForFunction(() => window.__tether.recovery.active);
      await survived(phone, 'tether-recovered');
      const after = await state(page);
      assert(after.tick > before.tick && after.tick < before.tick + 2000, 'the same match goes on');
      assert.equal(await page.evaluate(() => JSON.stringify(window.__tether.match.world.players.map((p) => [p.team, p.role]))), score);
      assert.equal(await page.evaluate(() => window.__samePage), true, 'without reloading the page');
      // Again straight after: no loop. The player chooses.
      await lose(page);
      await page.waitForSelector('#renderer-lost');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('#renderer-lost').count(), 1);
      assert((await state(page)).recovering);
      await phone.shot('tether-gave-up');
      await page.tap('#renderer-lost button:first-of-type');
      await survived(phone, 'tether-tried-again');
    },
    async 'loss-hidden'(phone) {
      const { page, expected } = phone;
      expected.push(/lost|destroy/i);
      await play(phone);
      await page.evaluate(() => {
        sessionStorage.removeItem('tether.gpuRecovered');
        window.__old = window.__tether.renderer;
      });
      await phone.visible(false);
      await lose(page);
      // (By the clock: a hidden page gets no frames to look on.)
      await page.waitForFunction(() => window.__tether.recovery.active, null, { polling: 100 });
      await page.waitForTimeout(2000);
      assert(await page.evaluate(() => window.__old === window.__tether.renderer), 'nothing is rebuilt in the background');
      await phone.visible(true);
      await phone.shot('tether-restoring');
      await survived(phone, 'tether-recovered-hidden');
    },
  },
});
