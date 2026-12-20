/** After build:demo. WEATHER_URL can point to the deployed showcase root. */
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const server = process.env.WEATHER_URL
  ? null
  : await preview({
      configFile: false,
      build: { outDir: resolve('dist-demo') },
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.WEATHER_URL ?? server.resolvedUrls.local[0];
const browser = await chromium.launch({
  headless: !process.env.DISPLAY,
  args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
});
try {
  for (const webgl of [false, true]) {
    const label = webgl ? 'WebGL 2' : 'WebGPU';
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 500));
    });
    page.setDefaultTimeout(150000);
    const capture = async (name) => {
      if (process.env.CLOUD_SHOTS)
        await page.screenshot({ path: resolve(process.env.CLOUD_SHOTS, label + '-' + name + '.png') });
    };
    const query = 'tier=phone' + (webgl ? '&backend=webgl' : '');
    await page.goto(base + 'cloud-lab/formations.html?tornado=1&pause=1&' + query);
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 10);
    assert.equal(await page.evaluate(() => window.__fresnel.stats().backend), label);
    assert.ok(await page.evaluate(() => window.__fresnel.storm.tornado.intensity > 0.9));
    await capture('funnel');
    await page.tap('#tune');
    await page.selectOption('#event', 'snow');
    await page.waitForFunction(
      () => window.__fresnel.storm.ice.value === 1 && !window.__fresnel.storm.tornado.intensity,
    );
    assert.ok(await page.evaluate(() => document.getElementById('lab').search.includes('event=snow')));
    assert.equal(await page.evaluate(() => window.__fresnel.pipeline.failed), null);
    await page.goto(
      base + 'curbside-city/index.html?map=city&' + query + (webgl ? '&storm=1&rain=snow' : '&tornado=1'),
    );
    await page.waitForFunction(() => window.curbsideDemo?.sky.stormFront?.time > 0.25);
    assert.equal(await page.evaluate(() => window.curbsideDemo.pipeline.backendName), label);
    await capture('avenue');
    const seek = async (time) => {
      const sample = await page.evaluate((t) => {
        const w = window.curbsideDemo.localWeather;
        w.seek(t);
        return { ...w.sample, grip: w.grip };
      }, time);
      await page.waitForFunction((t) => window.curbsideDemo.sky.stormFront.time > t + 0.12, time);
      await capture('avenue-' + time);
      return sample;
    };
    const gust = await seek(11);
    if (!webgl) assert.ok(Math.hypot(gust.windX, gust.windZ) > 15);
    const wet = await seek(18);
    assert.ok((webgl ? wet.snow : wet.rain) > 0.7);
    assert.ok(wet.grip < 0.9);
    const dry = await seek(44);
    assert.ok(dry.rain === 0 && dry.snow === 0 && dry.grip > wet.grip);
    assert.equal(await page.evaluate(() => window.curbsideDemo.pipeline.failed), null);
    console.log(label, { wetGrip: wet.grip, dryGrip: dry.grip, rain: wet.rain, snow: wet.snow });
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server?.close();
}
