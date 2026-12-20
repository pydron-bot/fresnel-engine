// The DOM scoreboard can be live even when the GPU surface is blank. Check
// pixels in the presented image, independently of the game's canvas readback.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const server = process.env.PROD
  ? null
  : await preview({
      configFile: false,
      build: { outDir: 'dist-tether' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.PROD || server.resolvedUrls.local[0];
const portrait = { width: 393, height: 648 };
const safari = process.argv.includes('--webkit');
const compat = process.argv.includes('--webgl');
let browser;
try {
  browser = safari
    ? await webkit.launch({ headless: false })
    : await chromium.launch({
        headless: false,
        args: ['--use-angle=vulkan', '--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE'],
      });
  const page = await browser.newPage({
    viewport: portrait,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    serviceWorkers: 'block',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(90000);
  await page.goto(base + 'index.html?watch&seed=1&map=rift' + (compat ? '&tier=phone&backend=webgl' : ''));
  await page.waitForFunction(() => window.__tether?.match?.world.time > 1);
  const backend = await page.evaluate(() => window.__tether.renderer.pipeline.backendName);
  console.log('Spectating', backend, await page.locator('#build').textContent());
  if (compat) assert.equal(backend, 'WebGL 2');
  async function scene(name) {
    await page.waitForFunction(() => {
      const { renderer } = window.__tether;
      return Math.abs(renderer.camera.aspect - innerWidth / innerHeight) < 0.001;
    });
    const image = await page.screenshot({
      scale: 'css',
      path: process.env.TETHER_SHOTS ? process.env.TETHER_SHOTS + '/' + name + '.png' : undefined,
    });
    const bright = await page.evaluate(
      async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 48;
        c.height = 24;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, img.width * 0.24, img.height * 0.35, img.width * 0.52, img.height * 0.3, 0, 0, 48, 24);
        const data = ctx.getImageData(0, 0, 48, 24).data;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) > 32) count++;
        return count;
      },
      'data:image/png;base64,' + image.toString('base64'),
    );
    assert(bright > 115, name + ' shows a blank scene');
    assert.equal(await page.locator('#picture').isVisible(), false);
    console.log(name, bright, 'visible samples');
  }
  await scene('portrait');
  await page.tap('#spec-view');
  await page.waitForFunction(() => document.querySelector('#spec-view').textContent === 'Eyes');
  await scene('eyes');
  await page.setViewportSize({ width: 852, height: 330 });
  await scene('landscape');
  await page.setViewportSize(portrait);
  await scene('returned');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
