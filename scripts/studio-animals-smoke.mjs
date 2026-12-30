import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';
const host = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser, page;
const capture = async (name) => {
  if (shots) await page.screenshot({ path: join(shots, name + '.jpg'), quality: 92 });
};
try {
  await host.listen();
  browser = await launchGpuBrowser();
  const gl = process.argv.includes('--webgl');
  page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(34000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
      console.error(m.text().slice(0, 300));
      errors.push(m.text().slice(0, 300));
    }
  });
  if (gl)
    await page.addInitScript(() => {
      if (location.pathname.endsWith('shell.html')) {
        const u = new URL(location.href);
        u.searchParams.set('backend', 'webgl');
        history.replaceState(null, '', u);
      }
    });
  await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
  await page.locator('[data-design=animal]').tap();
  const panel = page.locator('.animalStudio'),
    field = (n) => panel.getByLabel(n, { exact: true }),
    tap = (name) => panel.getByRole('button', { name, exact: true }).tap();
  const ready = async () => {
    await panel.getByText(/triangles/).waitFor();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
    );
    assert(
      await panel.evaluate((d) => d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight + 1),
    );
  };
  await ready();
  assert.equal(await panel.locator('canvas').getAttribute('data-backend'), gl ? 'webgl' : 'webgpu');
  console.log('opened', await panel.locator('[role=status]').textContent());
  await capture('dog');
  for (const name of ['Cat', 'Deer', 'Horse', 'Cow']) {
    console.log(name);
    await field('Species').selectOption(name);
    await ready();
    await tap('Side');
    await ready();
    await capture(name);
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await field('Species').selectOption('Dog');
  await field('Breed').selectOption('Golden retriever');
  await field('Age').selectOption('Young');
  await field('Markings').selectOption('Socks');
  await field('Detail').selectOption('Far');
  await field('Motion').selectOption('Sit');
  await ready();
  await capture('sit');
  await field('Motion').selectOption('Sleep');
  await ready();
  await capture('sleep');
  await tap('Undo');
  assert.equal(await field('Motion').inputValue(), 'Sit');
  await tap('Redo');
  assert.equal(await field('Motion').inputValue(), 'Sleep');
  await field('Detail').selectOption('Near');
  await ready();
  const pending = page.waitForEvent('download');
  await tap('Export GLB');
  const file = readFileSync(await (await pending).path());
  const doc = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  assert.equal(doc.animations.length, 6);
  assert.equal(doc.animations[0].name, 'Sleep');
  await field('Species').selectOption('Horse');
  const pick = page.waitForEvent('filechooser');
  await tap('Open GLB');
  await (await pick).setFiles({ name: 'Pup.glb', mimeType: 'model/gltf-binary', buffer: file });
  await page.waitForFunction(() => document.querySelector('.animalStudio [name=species]').value === 'Dog');
  await field('Name').fill('Oak');
  await tap('Save animal');
  await panel.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator('[data-for=assets]').tap();
  await page.locator('#files button').filter({ hasText: 'Oak' }).first().tap();
  await page.getByRole('button', { name: 'Edit animal', exact: true }).tap();
  await ready();
  assert.equal(await field('Breed').inputValue(), 'Golden retriever');
  assert.equal(await field('Markings').inputValue(), 'Socks');
  assert.equal(await field('Motion').inputValue(), 'Sleep');
  await field('Motion').selectOption('Run');
  await tap('Save animal');
  await panel.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Edit animal', exact: true }).tap();
  await ready();
  assert.equal(await field('Motion').inputValue(), 'Run');
  await tap('Close');
  assert.deepEqual(errors, []);
  console.log('Animal designer, both orientations, six clips, export, reload and replace passed');
} catch (e) {
  if (page) {
    await capture('error');
    console.log((await page.locator('body').innerText()).slice(-520));
  }
  throw e;
} finally {
  await browser?.close();
  await host.close();
}
