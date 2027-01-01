import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const out = process.argv[2];
const backend = process.argv.includes('--webgl') ? 'webgl' : 'webgpu';
mkdirSync(out, { recursive: true });
const prod = process.argv.includes('--preview');
const phone = !process.argv.includes('--desktop');
const local = { host: '127.0.0.1', port: 0 };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
const browser = await launchGpuBrowser();
try {
  if (!prod) await server.listen();
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 },
    hasTouch: phone,
    isMobile: phone,
  });
  const press = (selector) => (phone ? page.tap(selector) : page.click(selector));
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text().slice(0, 240));
      errors.push(m.text().slice(0, 240));
    }
  });
  for (const style of ['brick', 'garage']) {
    const shot = async (name) => page.screenshot({ path: out + '/' + style + '-' + name + '.jpg', quality: 92 });
    await page.goto(
      server.resolvedUrls.local[0] +
        'features/buildings/index.html?style=' +
        style +
        '&seed=17&collapse&tier=' + (phone ? 'phone' : 'high') + '&backend=' +
        backend,
    );
    await page.waitForSelector('#cover.gone', { state: 'attached', timeout: 60000 });
    await page.waitForTimeout(1100);
    await shot('whole');
    for (let i = 0; i < 2; i++) {
      await press('#cut');
      await page.waitForFunction(() => !document.querySelector('#cut').disabled, null, { timeout: 60000 });
      const msg = await page.textContent('#busy');
      console.log(style, msg);
      assert.match(msg, i ? /· [1-9]\d* spans down/ : /· 0 spans down/);
    }
    await shot('cut');
    await press('#walk');
    await press('#go');
    await page.evaluate(() => {
      for (let i = 0; i < 22; i++) document.getElementById('go').click();
    });
    const height = await page.textContent('#busy');
    console.log('Walk', height);
    assert.ok(parseFloat(height.split('·')[1]) > 0.25);
    await shot('walk');
    await press('#restore');
    await page.waitForFunction(() => !document.querySelector('#cut').disabled);
    assert.match(await page.textContent('#busy'), /Tap a pier/);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  if (prod) server.httpServer.close();
  else await server.close();
}
