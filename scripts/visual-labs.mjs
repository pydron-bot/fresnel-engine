// Check a hardware renderer. Identical starting views aid visual comparison across releases.
// Build first with npm run build:demo, then run under xvfb-run -a if there is no display.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const gl = process.argv.includes('--webgl');
const expected = gl ? 'WebGL 2' : 'WebGPU';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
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
  for (const [name, path, selector] of [
    ['wet', 'features/weather-wet-streets/index.html?mode=rain&hour=17&auto=0', '.lab-stats'],
    ['cloud', 'cloud-lab/index.html?tier=phone&hour=17&at=below&type=Cumulonimbus&seed=1234&panel=0', '#stats'],
    ['render', 'render-lab/index.html?preset=Phone', '#td-ver'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.setDefaultTimeout(240000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && errors.length < 5) {
        errors.push(m.text().slice(0, 500));
        console.error(name, m.location().url, errors.at(-1));
      }
    });
    await page.goto(server.resolvedUrls.local[0] + path + (gl ? '&backend=webgl' : ''));
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 40);
    const info = await page.evaluate(() => window.__fresnel.stats());
    const label = await page.textContent(selector);
    console.log(name, info.backend, label);
    assert.equal(info.backend, expected);
    assert.ok(label.includes('v' + version));
    assert.doesNotMatch(label, /(?:-|NaN|Infinity)\d* fps/);
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + name + (gl ? '-gl' : '-gpu') + '.png' });
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
