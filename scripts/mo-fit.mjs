import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage();
  const out = process.env.ROADMAP_SHOTS,
    errors = [];
  if (out) mkdirSync(out, { recursive: true });
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(
    server.resolvedUrls.local[0] +
      'mo-person/fit.html?inspect' +
      (process.argv.includes('--webgl') ? '&webgl' : ''),
  );
  await page.waitForFunction(() => window.fit !== undefined);
  for (let i = 0; i < 6; i++) {
    const { name, pair, diff, ...stats } = await page.evaluate(async (i) => {
      await new Promise(requestAnimationFrame);
      return window.fit(i);
    }, i);
    console.log(name, JSON.stringify(stats));
    if (out) {
      writeFileSync(out + '/' + i + '.jpg', Buffer.from(pair.split(',')[1], 'base64'));
      writeFileSync(out + '/' + i + '.png', Buffer.from(diff.split(',')[1], 'base64'));
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
