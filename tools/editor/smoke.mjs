import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('.', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: { host: '127.0.0.1', port: 0, fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] } },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0] + '?webgl');
  await page.waitForFunction(() => document.querySelector('#perf').textContent.length > 0);
  await page.click('#add');
  const nodes = page.locator('#nodes button');
  assert.equal(await nodes.count(), 2);
  await page.click('#undo');
  assert.equal(await nodes.count(), 1);
  await page.click('#redo');
  assert.equal(await nodes.count(), 2);
  const x = page.locator('#props input').first();
  await x.fill('3');
  await x.press('Enter');
  await x.blur();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  await page.click('#undo');
  await page.setInputFiles('#file', await download.path());
  await page.waitForFunction(() => document.querySelector('#msg').textContent.startsWith('Opened'));
  assert.equal(await x.inputValue(), '3');

  const y = page.locator('#props input').nth(1);
  await y.fill('5');
  await y.press('Enter');
  await y.blur();
  await page.click('#play');
  await page.click('#play');
  const before = Number((await page.textContent('#msg')).split(' ').pop());
  await page.click('#step');
  assert.equal(await page.textContent('#msg'), 'Gravity · tick ' + (before + 1));
  await page.click('#stop');
  assert.equal(await y.inputValue(), '5');
  assert.deepEqual(errors, []);
  console.log('WebGL editor smoke passed');
} finally {
  await browser?.close();
  await server.close();
}
