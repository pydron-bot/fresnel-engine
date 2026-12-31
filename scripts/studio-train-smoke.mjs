// Exercise the joins between designers, touch home, publishing and rehearsal.
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { launchGpuBrowser } from './headless-gpu.mjs';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const host = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await host.listen();
  browser = await launchGpuBrowser();
  for (const profile of ['desktop', 'phone']) {
    const phone = profile === 'phone';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 860 },
      isMobile: phone,
      hasTouch: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text().slice(0, 220));
        errors.push(m.text().slice(0, 220));
      }
    });
    page.setDefaultTimeout(90000);
    const go = () => page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
    const use = (element) => (phone ? element.tap() : element.click());
    const choose = (name) => use(page.getByRole('button', { name, exact: true }));
    const photo = async (name) => {
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        profile + ' ' + name + ' width',
      );
      if (shots) await page.screenshot({ path: join(shots, profile + '-' + name + '.jpg'), quality: 91 });
      console.log(profile, name);
    };
    await go();
    await page.locator('.quickTools a[href$="faces.html"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('.quickTools a[href$="languages.html"]').count(), 1);
    assert.equal(await page.locator('[data-design]').count(), 4);
    await photo('home');
    await use(page.locator('[data-design=animal]'));
    const animal = page.locator('.animalStudio');
    await animal.getByText(/triangles/).waitFor();
    await animal.getByLabel('Species', { exact: true }).selectOption('Deer');
    await choose('Side');
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
    );
    await photo('animal');
    await go();
    await use(page.locator('#project-new'));
    await page.getByLabel('Name', { exact: true }).fill('Harbour Sprint');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('drive');
    await choose('Create');
    await page.waitForURL('**/project.html?id=p-*');
    await choose('Publish game');
    await use(page.locator('dialog button', { hasText: 'Web page' }));
    await use(page.locator('dialog summary'));
    await photo('review');
    await choose('Try on phone');
    const iframe = page.locator('.rehearsal iframe');
    assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts');
    const game = iframe.contentFrame();
    await game.locator('#start:visible').waitFor();
    assert.equal(await game.locator('h1').textContent(), 'Harbour Sprint');
    const box = await iframe.boundingBox();
    const [x, y] = await game.locator('#start').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight];
    });
    const px = box.x + x * box.width,
      py = box.y + y * box.height;
    if (phone) await page.touchscreen.tap(px, py);
    else await page.mouse.click(px, py);
    await game.locator('#pad').waitFor();
    await page.waitForFunction(() => document.querySelector('.rehearsal iframe')?.isConnected);
    await photo('rehearsal');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await host.close();
}
