// Run after build:demo. Use GAME_BASE to check the published build.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { preview } from 'vite';

const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const backend = process.argv.includes('--webgl') ? '&backend=webgl' : '';
const short = { width: 852, height: 306 };
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: [
      '--use-angle=vulkan',
      '--enable-features=Vulkan,VulkanFromANGLE',
      '--disable-features=Vaapi,VaapiVideoDecoder',
    ],
  });
  const page = await browser.newPage({
    ...devices['iPhone 15 Pro'],
    viewport: short,
    screen: { width: 852, height: 393 },
  });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  const shot = async (name) => {
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + name + '.png', scale: 'css' });
  };
  const camera = page.locator('#view-btn');
  async function cycle(name) {
    await shot(name);
    assert.equal(await page.locator('.engine-tool:visible, #roadmap-weather-hud, #pause-btn').count(), 0);
    assert.equal(await page.locator('.hud-pause').isVisible(), true);
    const box = await camera.boundingBox();
    console.log(name, box, await page.evaluate(() => window.__fresnel.stats().backend));
    assert.ok(box.width >= 44 && box.height >= 44);
    // Beside the radar, in the top corner over the steering thumb.
    const radar = await page.locator('#radar-wrap').boundingBox();
    const [first, second] = name === 'phone-left' || name === 'phone-weather' ? [box, radar] : [radar, box];
    assert.ok(first.x + first.width <= second.x && second.x - first.x - first.width <= 16);
    assert.ok(name === 'phone-left' || name === 'phone-weather' ? box.x > short.width / 2 : box.x < short.width / 4);
    assert.ok(box.y >= 0 && box.y <= 24);
    for (const mode of ['firstPerson', 'overhead', 'chase']) {
      // Tap the same screen coordinates even if a label or another control moves.
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForSelector('#view-btn[data-mode="' + mode + '"]', { timeout: 4000 });
      assert.deepEqual(await camera.boundingBox(), box);
    }
    assert.deepEqual(errors, []);
  }
  for (const weather of [false, true]) {
    const launch = weather ? 'demo=auto&roadmap=1' : 'play=1';
    await page.goto(base + 'curbside-city/index.html?view=chase&seed=1234&' + launch + backend);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 10);
    await page.waitForSelector('body[data-scene="play"] #view-btn[data-mode="chase"]');
    await cycle(weather ? 'phone-weather' : 'phone-car');
    if (weather) {
      assert.ok(await page.evaluate(() => window.curbsideDemo.roadmapWeather.snapshot.tick > 0));
      await page.tap('#auto-btn');
    } else {
      await page.tap('.btn-door', { timeout: 5000 });
      await page.waitForFunction(() => window.curbsideDemo.onFoot);
      await cycle('phone-foot');
      await page.setViewportSize({ width: 393, height: 852 });
      await page.waitForSelector('#rotate');
      await page.setViewportSize({ width: 852, height: 393 });
      await page.waitForSelector('body[data-scene="play"] .hud-pause');
      await page.evaluate(() => window.curbsideDemo.applyCurbsideSettingsPatch({ leftHanded: true }));
      await page.waitForSelector('body[data-hand="left"]');
      await cycle('phone-left');
      await page.setViewportSize(short);
    }
    assert.equal(await page.locator('#auto-btn').isVisible(), false);
  }
  await page.goto(base + 'tethered/index.html?autoplay=1&roadmap=1&tier=phone' + backend);
  await page.waitForFunction(() => window.__tether?.roadmapCapture?.report().frame.count > 10);
  assert.equal(await page.locator('#roadmap-capture-hud').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Touch controls and background capture passed');
} finally {
  await browser?.close();
  await server?.close();
}
