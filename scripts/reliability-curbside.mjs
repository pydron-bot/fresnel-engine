// Curbside on a phone that misbehaves: node scripts/reliability-curbside.mjs [--backend=webgpu|webgl] [--only=name,…]
// Needs `npm run build:curbside`. The browser draws on the CPU, so a map takes most of a minute to open here.
import { assert, loseGpu, option, runChecks } from './reliability-lib.mjs';

const TURNED = { width: 844, height: 390 };
const CANVAS = 'body > canvas';
const url = (base, backend) => `${base}index.html?play=1&view=chase&tier=phone&seed=17&map=${option('map', 'lowkey')}&backend=${backend}`;
const up = (page) => page.waitForFunction(() => window.__fresnel?.stats?.().frames > 12 && (document.getElementById('cs-loader')?.classList.contains('done') ?? true));
const paused = (page) => page.evaluate(() => !document.getElementById('paused').hidden);
const pausedIs = (page, on) => page.waitForFunction((on) => document.getElementById('paused').hidden !== on, on);
const frames = (page, n) => page.evaluate(() => window.__fresnel.stats().frames).then((f) => page.waitForFunction((t) => window.__fresnel.stats().frames >= t, f + n));
const lose = (page) => page.evaluate(`(${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
const view = (page) => page.getAttribute('#view-btn', 'data-mode');

/** Is the picture the shape of the screen, and is the player still asked to turn the phone? */
const sized = (page) => page.evaluate((c) => {
  const el = document.querySelector(c);
  const window_ = innerWidth / innerHeight, buffer = el.width / el.height, aspect = window.curbsideDemo.camera.aspect;
  return { window: window_, buffer, aspect, fits: Math.abs(buffer - window_) < 0.02 && Math.abs(aspect - window_) < 0.02, asking: !document.getElementById('rotate').hidden };
}, CANVAS);

async function resume({ page }) {
  if (await paused(page)) await page.tap('#paused .pause-resume');
  await pausedIs(page, false);
}

await runChecks({
  dist: 'dist-curbside',
  size: TURNED,
  async open({ page, base, backend, turn }) {
    // Opened upright, and turned while it loads.
    await turn(390, 844);
    await page.goto(url(base, backend));
    await page.waitForFunction((c) => document.querySelector(c), CANVAS);
    await turn(TURNED.width, TURNED.height);
    await up(page);
  },
  checks: {
    async 'turned-while-loading'(phone) {
      const { page } = phone;
      const s = await sized(page);
      assert(s.fits && !s.asking, JSON.stringify(s));
      assert((await phone.contrast(CANVAS)) > 40, 'a picture');
    },
    async thumbs(phone) {
      const { page } = phone;
      const holds = { 'the accelerator': await phone.centre('.pedal-gas'), 'the stick': { x: 90, y: 310 } };
      for (const [name, at] of Object.entries(holds)) {
        for (let i = 0; i < 2; i++) {
          const before = await view(page);
          await phone.holding(at, async (tap) => {
            await tap('#view-btn');
            await page.waitForFunction((b) => document.getElementById('view-btn').dataset.mode !== b, before, { timeout: 15_000 }).catch(() => assert.fail(`the camera button is dead while ${name} is held`));
          });
          // Once: the tap must not also count as a click.
          const after = await view(page);
          await page.waitForTimeout(500);
          assert.equal(await view(page), after);
        }
      }
      // Pause, and the menu it opens, with the pedal still down; then every button of the top bar.
      await phone.holding(holds['the accelerator'], async (tap) => {
        await tap('#cs-hud .hud-pause');
        await pausedIs(page, true);
        await tap('#paused .pause-resume');
        await pausedIs(page, false);
      });
      const dead = await page.evaluate(() => [...document.querySelectorAll('#topbar button, #cs-hud button, #weapon-hud')].filter((b) => b.checkVisibility()).filter((b) => getComputedStyle(b).touchAction !== 'none').map((b) => b.id || b.className));
      assert.deepEqual(dead, [], 'a second finger there can start a pinch, which cancels both');
      assert.deepEqual(await phone.outside('#topbar button, #cs-hud button, .pedal, #weapon-hud'), [], 'controls clear of the notch and home bar');
      await phone.shot('curbside-thumbs');
    },
    async rotation(phone) {
      const { page } = phone;
      await resume(phone);
      await phone.turn(390, 844);
      await page.waitForFunction(() => !document.getElementById('rotate').hidden);
      await phone.shot('curbside-upright');
      await phone.turn(TURNED.width, TURNED.height);
      await page.waitForFunction(() => document.getElementById('rotate').hidden);
      // Back by itself, after the countdown.
      await pausedIs(page, false);
      await frames(page, 3);
      const s = await sized(page);
      assert(s.fits, JSON.stringify(s));
      assert((await phone.contrast(CANVAS)) > 40, 'a picture after turning');
    },
    async background(phone) {
      const { page } = phone;
      await resume(phone);
      await page.touchscreen.tap(420, 150);
      await page.waitForFunction(() => window.__phone.contexts.some((c) => c.state === 'running'));
      await phone.visible(false);
      await page.waitForFunction(() => window.__phone.contexts.every((c) => c.state !== 'running'), null, { polling: 100 });
      await phone.visible(true);
      assert(await paused(page), 'play waits at the pause menu');
      await page.waitForFunction(() => window.__phone.contexts.every((c) => c.state === 'running' || c.state === 'closed'));
      await resume(phone);
      await frames(page, 3);
      // Away again while the countdown after a turn runs: it stops, and play still waits.
      await phone.turn(390, 844);
      await page.waitForFunction(() => !document.getElementById('rotate').hidden);
      await phone.turn(TURNED.width, TURNED.height);
      await page.waitForFunction(() => !document.getElementById('countdown').hidden, null, { polling: 30 });
      await phone.visible(false);
      await page.waitForTimeout(3000);
      await phone.visible(true);
      assert(await paused(page), 'play waits at the pause menu after a countdown in the background');
      await resume(phone);
    },
    /** The GPU taken in the background; play picked up where it was; taken again, no loop. */
    async loss(phone) {
      const { page, expected } = phone;
      expected.push(/lost|destroy/i);
      await resume(phone);
      const where = () => page.evaluate(() => {
        const { car } = window.curbsideDemo;
        return [car.position.x, car.position.z];
      });
      const before = await where();
      await page.evaluate(() => (window.__samePage = true));
      await phone.visible(false);
      await lose(page);
      await page.waitForTimeout(2500);
      assert(await page.evaluate(() => window.__samePage), 'nothing reloads in the background');
      await phone.visible(true);
      await page.waitForFunction(() => !window.__samePage);
      await up(page);
      const after = await where();
      assert(Math.hypot(after[0] - before[0], after[1] - before[1]) < 25, `back where they were: ${before} -> ${after}`);
      assert((await phone.contrast(CANVAS)) > 40, 'a picture after the reload');
      await phone.shot('curbside-recovered');
      // Again straight after: no loop. The player chooses.
      // (Opening a map on the CPU can outlast the two and a half minutes that count as "straight after".)
      const last = await page.evaluate(() => sessionStorage.getItem('curbside.gpuRecovered'));
      assert(Number(last) > 0, 'the recovery is remembered');
      await page.evaluate(() => {
        window.__samePage = true;
        sessionStorage.setItem('curbside.gpuRecovered', String(Date.now() - 30_000));
      });
      await lose(page);
      await page.waitForSelector('#curbside-gpu-lost');
      await page.waitForTimeout(1500);
      assert(await page.evaluate(() => window.__samePage), 'no reload loop');
      assert.equal(await page.locator('#curbside-gpu-lost').count(), 1);
      await phone.shot('curbside-gave-up');
      await page.tap('#curbside-gpu-lost button:last-of-type');
      await page.waitForFunction(() => !window.__samePage);
      assert.match(page.url(), /tier=phone/);
      assert.match(page.url(), /backend=webgl/);
      assert(await page.evaluate(() => !!sessionStorage.getItem('curbside.crossing')), 'play is handed on');
    },
  },
});
