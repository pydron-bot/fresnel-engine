// Tap through the actual phone menus and sample the signal sent to Web Audio, even on muted CI hosts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preview } from 'vite';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';

const { version } = JSON.parse(readFileSync('examples/curbside-city/release.json', 'utf8'));
const server = process.env.GAME_BASE
  ? null
  : await preview({
      ...(process.env.DIST ? { build: { outDir: process.env.DIST } } : {}),
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
let browser;
try {
  browser = await launchGpuBrowser('vulkan', { extraArgs: ['--autoplay-policy=user-gesture-required'] });
  const page = await browser.newPage({
    viewport: { width: 852, height: 338 },
    deviceScaleFactor: checkScale,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(240000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  await page.addInitScript(() => {
    const meters = [];
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...args) {
      if (to === this.context.destination) {
        const meter = this.context.createAnalyser();
        meter.fftSize = 8192;
        connect.call(this, meter);
        meters.push(meter);
      }
      return connect.call(this, to, ...args);
    };
    window.levels = () =>
      meters.map((meter) => {
        if (meter.context.state !== 'running') return 0;
        const samples = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(samples);
        return Math.max(...samples);
      });
    window.interrupt = () => meters[0].context.suspend();
    window.states = () => meters.map((meter) => meter.context.state);
    window.leave = (away) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (away ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  const folder = process.argv.includes('--standalone') ? 'curbside' : 'curbside-city';
  const backend = process.argv.includes('--webgl') ? '&backend=webgl' : '';
  await page.goto(base + folder + '/index.html?play=1&view=chase&tier=phone&seed=17' + backend);
  const ready = () => page.waitForFunction(() => window.__fresnel?.stats?.().frames > 10);
  const levels = () => page.evaluate(() => window.levels());
  const sound = () => page.evaluate(() => window.__fresnel.sound());
  /** Played in 3D, its walls are asked about, and only then. */
  const inSpace = async (on) => {
    const from = await sound();
    assert.equal(from.plain, !on);
    if (on) await page.waitForFunction((n) => window.__fresnel.sound().lines > n + 20, from.lines);
    else await page.waitForTimeout(3000);
    const to = await sound();
    console.log(on ? 'In 3D' : 'Plain', to);
    if (!on) assert.equal(to.lines, from.lines);
    // The limits of a phone.
    assert.deepEqual([to.voices, to.loops], [16, 10]);
    assert.ok(to.playing > 0 && to.playing <= 16);
  };
  /**
   * The effects and the radio, wherever their outputs come among the others: two that go on for more than a moment.
   * (After a reload the menus' output is there before the radio's, and a click of theirs was taken for it, if it was caught.)
   */
  const audible = async () => {
    await page.evaluate(() => (window.heard = []));
    await page.waitForFunction(
      () => {
        const now = performance.now();
        window.levels().forEach((v, i) => {
          if (v > 0.00001) (window.heard[i] ??= [now, now])[1] = now;
        });
        return window.heard.filter((h) => h && h[1] - h[0] > 1500).length >= 2;
      },
      null,
      { polling: 50 },
    );
    console.log('Effects and radio', await levels());
  };
  const quiet = async () => {
    await page.waitForTimeout(1100);
    const v = await levels();
    console.log('Quiet', v);
    assert.ok(v.every((x) => x < 0.00001));
  };
  const settings = async () => {
    await page.locator('.hud-pause:visible').tap();
    await page
      .locator('button:visible')
      .filter({ hasText: /^SETTINGS$/i })
      .tap();
    await page.locator('[data-setting="testSound"]').waitFor({ state: 'visible' });
  };
  const resume = async () => {
    await page.locator('.ui-settings-sheet .ui-sheet-close').tap();
    await page.locator('.pause-resume:visible').tap();
  };
  const toggle = page.locator('[data-setting="sound"] button');
  const space = page.locator('[data-setting="sound3d"] button');
  const test = page.locator('[data-setting="testSound"] button');
  await ready();
  // The outputs are made behind the title, so that the touch needn't: nothing may be heard from them before it.
  const early = await levels();
  console.log('Before the touch', early, await page.evaluate(() => window.states()));
  assert.ok(early.every((v) => v === 0));
  await page.touchscreen.tap(402, 210);
  await audible();
  await inSpace(true);
  // Beyond the nearest three, the traffic is one road.
  await page.waitForFunction(() => window.__fresnel.sound().road > 0.01);
  await page.evaluate(() => window.interrupt());
  await page.touchscreen.tap(402, 210);
  await audible();
  await settings();
  await quiet();
  if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/settings.png' });
  // Effects, radio and the menus' own sounds have an output each by now; the sound check brings one of its own.
  const outputs = (await levels()).length;
  await test.tap();
  // By the clock: the chime is over in 0.6 s, and software frames can be further apart than that.
  await page.waitForFunction((n) => window.levels()[n] > 0.001, outputs, { polling: 50 });
  console.log('Paused preview', await levels());
  const history = page.locator('[data-setting="versions"] button');
  assert.equal(await history.textContent(), 'v' + version);
  await history.tap();
  await page.waitForSelector('#versions .release.current');
  assert.equal(await page.textContent('#versions .release.current b'), 'v' + version);
  await page.locator('#versions .sheet-close').tap();
  // 3D sound is on until it is turned off, which changes nothing about there being sound.
  assert.equal(await space.getAttribute('aria-pressed'), 'true');
  await space.tap();
  assert.equal(await space.getAttribute('aria-pressed'), 'false');
  await resume();
  await audible();
  await inSpace(false);
  // Another app in front: every sound stops, and the game waits behind its pause menu.
  await page.evaluate(() => window.leave(true));
  await page.waitForFunction(() => window.states().every((s) => s !== 'running'));
  await quiet();
  await page.evaluate(() => window.leave(false));
  await page.locator('.pause-resume:visible').tap();
  await audible();
  await settings();
  await toggle.tap();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await resume();
  await quiet();
  await page.reload();
  await ready();
  await settings();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(await space.getAttribute('aria-pressed'), 'false');
  await space.tap();
  assert.deepEqual(await levels(), []);
  await toggle.tap();
  await quiet();
  await resume();
  await audible();
  await inSpace(true);
  assert.deepEqual(errors, []);
  console.log('Touch, pause, test chime, 3D sound, leaving, saved mute and resume passed');
} finally {
  await browser?.close();
  await server?.close();
}
