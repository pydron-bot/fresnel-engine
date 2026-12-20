import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    headless: false,
    args: [
      '--use-angle=vulkan',
      '--enable-features=Vulkan,VulkanFromANGLE',
      '--disable-features=Vaapi,VaapiVideoDecoder',
    ],
  });
  const failures = [];
  for (const gpu of [true, false]) {
    const page = await browser.newPage(
      gpu
        ? { viewport: { width: 1200, height: 760 } }
        : { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true },
    );
    page.on('pageerror', (e) => {
      console.log(e.message);
      failures.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.log(m.text());
        failures.push(m.text());
      }
    });
    await page.goto(
      server.resolvedUrls.local[0] + 'stream-lab/?paused&tier=' + (gpu ? 'high' : 'phone&backend=webgl'),
    );
    const settle = async (tier, distance = 0) => {
      await page.waitForFunction(
        ([tier, distance]) => {
          const e = document.getElementById('meter'),
            s = JSON.parse(e.dataset.stats ?? 'null');
          return (
            !document.getElementById('error').hidden ||
            (s && s.resident === s.wanted && s.originZ <= distance && s.budget.tiles === tier)
          );
        },
        [tier, distance],
      );
      assert.equal(await page.textContent('#error'), '');
      const stats = JSON.parse(await page.getAttribute('#meter', 'data-stats'));
      for (const [actual, limit] of [
        ['bytes', 'bytes'],
        ['triangles', 'triangles'],
        ['resident', 'tiles'],
        ['peakBuild', 'builds'],
        ['peakRelease', 'releases'],
      ])
        assert.ok(stats[actual] <= stats.budget[limit], actual);
      assert.equal(stats.failed, 0);
      console.log(await page.textContent('#backend'), stats.originZ, stats.levels, stats.bytes, stats.triangles);
    };
    await settle(gpu ? 137 : 45);
    assert.equal(await page.textContent('#backend'), gpu ? 'WebGPU' : 'WebGL 2');
    const proof = process.env.STREAM_PROOF;
    if (proof) await page.screenshot({ path: proof + (gpu ? '-desktop.png' : '-phone.png') });
    await page.click('#meter');
    await page.click('#tint');
    await page.click('#jump');
    await settle(gpu ? 137 : 45, -4096000);
    if (proof) await page.screenshot({ path: proof + (gpu ? '-desktop-map.png' : '-phone-map.png') });
    await page.selectOption('#tier', gpu ? 'phone' : 'medium');
    await settle(gpu ? 45 : 97, -4096000);
    await page.click('#speed');
    await page.click('#pause');
    await page.waitForFunction(() => document.getElementById('location').textContent.includes('64 m/s'));
    await page.close();
  }
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
