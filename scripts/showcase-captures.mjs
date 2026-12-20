// Recreate the showcase stills from rendered frames of the production build.
import { chromium } from 'playwright';
import { preview } from 'vite';
const server = await preview({
  build: { outDir: process.env.BAY_DIST ?? '../dist-demo' },
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await chromium.launch({
  headless: false,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const base = server.resolvedUrls.local[0];
  for (const scene of process.argv.length > 2
    ? process.argv.slice(2)
    : ['moon', 'cove', 'handling', 'recover', 'reach', 'crowd', 'stream']) {
    const page = await browser.newPage({ viewport: { width: 980, height: 560 } });
    page.setDefaultTimeout(90000);
    page.on('pageerror', (e) => console.error(e.message));
    if (scene === 'stream') {
      await page.goto(base + 'stream-lab/index.html?paused&tier=high');
      await page.waitForFunction(() => {
        const s = JSON.parse(document.getElementById('meter').dataset.stats || 'null');
        return s && s.resident > 0 && s.resident === s.wanted;
      });
      await page.addStyleTag({ content: 'main {display:none!important}' });
    } else {
      await page.goto(base + 'bay/index.html?tier=high&stop=' + scene);
      await page.addStyleTag({ content: 'body > :not(#view) {display:none!important}' });
      await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 24);
      if (scene === 'recover') await page.waitForFunction(() => window.__fresnel.stats().trialSeconds > 3.15);
      if (scene === 'reach') await page.waitForFunction(() => window.__fresnel.stats().reach.pressed);
    }
    await page.screenshot({ type: 'jpeg', quality: 90, path: 'examples/hub/field/' + scene + '.jpg' });
    console.log(scene);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
