// Curbside on a phone that misbehaves: node scripts/reliability-curbside.mjs [--backend=webgpu|webgl] [--only=name,…]
// --home: opened from an iPhone's Home Screen (`navigator.standalone`), which only iOS says.
// Needs `npm run build:curbside` (or CURBSIDE_DIST). The browser draws on the CPU, so a map takes most of a minute to open here.
import { assert, loseGpu, option, runChecks } from './reliability-lib.mjs';

const TURNED = { width: 844, height: 390 };
const CANVAS = 'body > canvas';
const HOME = process.argv.includes('--home');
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
  dist: process.env.CURBSIDE_DIST ?? 'dist-curbside',
  size: TURNED,
  async open({ page, base, backend, turn }) {
    if (HOME) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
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
        await tap('.hud-pause');
        await pausedIs(page, true);
        await tap('#paused .pause-resume');
        await pausedIs(page, false);
      });
      // By the buttons: the stick is drawn clear of them.
      const base = () => page.evaluate(() => {
        const b = document.querySelector('.stick-base.active')?.getBoundingClientRect();
        return b && [...document.querySelectorAll('#radar-wrap, #topbar button')].filter((el) => {
          const o = el.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          return Math.hypot(Math.max(o.left - x, 0, x - o.right), Math.max(o.top - y, 0, y - o.bottom)) < b.width / 2 - 1;
        }).map((el) => el.id || el.className);
      });
      await phone.holding({ x: 176, y: 190 }, async () => assert.deepEqual(await base(), [], 'the stick is up, and not under a button'));
      // A thumb whose release never comes: the next touch, on any button, lets go of the stick.
      await phone.holding(holds['the stick'], async () => {
        assert(await base());
        await page.evaluate(() => window.__phone.loseReleases(true));
      });
      await page.evaluate(() => window.__phone.loseReleases(false));
      await phone.holding(await phone.centre('#view-btn'), async () => assert.equal(await base(), undefined, 'the stick is let go of'));
      await phone.holding(holds['the stick'], async () => assert(await base(), 'and answers again'));
      const dead = await page.evaluate(() => [...document.querySelectorAll('#topbar button, #weapon-hud')].filter((b) => b.checkVisibility()).filter((b) => getComputedStyle(b).touchAction !== 'none').map((b) => b.id || b.className));
      assert.deepEqual(dead, [], 'a second finger there can start a pinch, which cancels both');
      assert.deepEqual(await phone.outside('#topbar button, .pedal, #weapon-hud'), [], 'controls clear of the notch and home bar');
      await phone.shot('curbside-thumbs');
    },
    /** Pause, Settings, Performance report: the text a player pastes, from the menu alone. */
    async report(phone) {
      const { page } = phone;
      await resume(phone);
      await page.evaluate(() => {
        window.__copied = [];
        // As on a phone: only from inside a tap.
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
          writeText: async (text) => (window.event?.type === 'click' ? void window.__copied.push(text) : Promise.reject(new Error('not from a tap'))),
        } });
      });
      await page.tap('.hud-pause');
      await pausedIs(page, true);
      await page.locator('#paused button', { hasText: 'Settings' }).tap();
      const copy = page.locator('[data-setting="report"] button');
      await copy.scrollIntoViewIfNeeded();
      await phone.shot('curbside-report');
      await copy.tap();
      await page.waitForFunction(() => document.querySelector('[data-setting="report"] button').textContent === 'Copied');
      const copied = await page.evaluate(() => window.__copied);
      assert.equal(copied.length, 1, 'copied once');
      const text = copied[0];
      console.log(text.slice(0, 5000));
      for (const part of [/slow places in play/, /worst hitches in play/, /lowkey -?\d+,-?\d+ · (driving|on foot) · km\/h \d+ · view \S+ · (dry|rain|snow) · \d\d:\d\d/, /presses \(/, /hud-pause: \d+|pause/i]) assert.match(text, part);
      // The module that counts it is started from the page's own script (`standalone/register.ts`), and read from the game.
      const home = /^Home Screen: page \d+x\d+, .* \d+ turns, .*$/m.exec(text)?.[0];
      assert.equal(JSON.parse(/^state: (.*)$/m.exec(text)[1]).homeScreen, home ?? '', 'the same in the state');
      assert.equal(!!home, HOME, `the Home Screen's line: ${home}`);
      await page.locator('.ui-sheet-close:visible').first().tap();
      await resume(phone);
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
    /** The usual way in, through the title: the renderer lost there, in play, and once more (opens the map four times). */
    async title(phone) {
      const { page, base, backend, expected } = phone;
      expected.push(/lost|destroy/i);
      const scene = () => page.evaluate(() => document.body.dataset.scene);
      const where = () => page.evaluate(() => [window.curbsideDemo.car.position.x, window.curbsideDemo.car.position.z]);
      const lost = async (then) => {
        await page.evaluate(() => (window.__samePage = true));
        await lose(page);
        await then?.();
        await page.waitForFunction(() => !window.__samePage);
        await up(page);
        await page.waitForTimeout(1500);
      };
      // The check before this one leaves play waiting to be picked up, and the title is only for whoever has none.
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(url(base, backend).replace('play=1&view=chase&', ''));
      // Away and back, and turned, while it loads: the title doesn't come up paused.
      await page.waitForFunction(() => window.curbsideDemo?.pipeline && document.getElementById('rotate'));
      await phone.visible(false);
      await page.waitForTimeout(500);
      await phone.visible(true);
      await up(page);
      await page.waitForTimeout(1500);
      assert.equal(await scene(), 'title', 'opened without ?play=1: the title');
      assert(!(await paused(page)), 'the title is not paused');
      await lost();
      assert.equal(await scene(), 'title', 'lost at the title: the title again');
      await page.evaluate(() => sessionStorage.removeItem('curbside.gpuRecovered'));
      await page.tap('.title-modes button');
      await page.waitForFunction(() => document.body.dataset.scene === 'play');
      await page.evaluate(() => window.curbsideDemo.teleport(-20, -10, Math.PI / 2));
      await page.waitForTimeout(1500);
      for (const lighter of [false, true]) {
        const before = await where();
        if (lighter) await page.evaluate(() => sessionStorage.setItem('curbside.gpuRecovered', String(Date.now())));
        await lost(lighter ? () => page.tap('#curbside-gpu-lost button:last-of-type') : undefined);
        assert.equal(await scene(), 'play', lighter ? 'lighter graphics go on playing' : 'lost in play: play goes on, no title');
        const after = await where();
        assert(Math.hypot(after[0] - before[0], after[1] - before[1]) < 25, `back where they were: ${before} -> ${after}`);
        assert((await phone.contrast(CANVAS)) > 40, 'a picture');
        await phone.shot(lighter ? 'curbside-title-lighter' : 'curbside-title-recovered');
      }
    },
    /** In a car that blows up they are thrown out of it, and get up again: a body led by another skeleton than the one it walks with. */
    async thrown(phone) {
      const { page } = phone;
      await resume(phone);
      const now = () => page.evaluate(() => ({ down: window.curbsideDemo.player.ragdoll, wreck: window.curbsideDemo.carDamage.wrecked }));
      assert.deepEqual(await now(), { down: false, wreck: false }, 'in a car that runs');
      await page.evaluate(() => Object.assign(window.curbsideDemo.carDamage, { health: 0, burning: true }));
      await page.waitForFunction(() => window.curbsideDemo.player.ragdoll);
      await frames(page, 5);
      await phone.shot('curbside-thrown');
      await page.waitForFunction(() => !window.curbsideDemo.player.ragdoll);
      await frames(page, 5);
      assert.equal((await now()).wreck, true);
    },
  },
});
