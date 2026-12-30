#!/usr/bin/env node
/**
 * Studio home on a phone and a desktop: every link answers, both games import, list, edit and play a map, and an
 * unsaved TETHER session is not replaced without asking. Uses the built site: `npm run build:demo` first.
 *
 *   node scripts/studio-home-smoke.mjs [--shots=dir]
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const server = await preview({ preview: { port: 4391, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
const home = server.resolvedUrls.local[0] + 'studio/home.html';
const browser = await launchGpuBrowser();
try {
  for (const [name, options] of [
    ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ['desktop', { viewport: { width: 1280, height: 800 } }],
  ]) {
    const context = await browser.newContext({ ...options, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(home);
    await page.getByText('No Curbside maps yet').waitFor();
    if (shots) await page.screenshot({ path: `${shots}/${name}-empty.png`, fullPage: true });
    for (const href of new Set(await page.locator('a').evaluateAll((els) => els.map((a) => a.href))))
      assert.ok((await page.request.get(href)).ok(), href);

    // Curbside: import, list, open in the editor, come back.
    const testlake = readFileSync('examples/public/assets/curbside/maps/testlake.json');
    await page.setInputFiles('#file', { name: 'lake.json', mimeType: 'application/json', buffer: testlake });
    await page.locator('#status', { hasText: 'into Curbside' }).waitFor();
    await page.locator('#curbside-projects').getByText('Edit', { exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('main')?.inert && document.querySelector('#status')?.textContent !== 'Opening world…');
    assert.equal(await page.locator('#world').inputValue(), 'import');
    await page.getByLabel('Studio home').click();

    // TETHER: a new arena survives a reload, unsaved, and is protected.
    await page.getByText('New arena', { exact: true }).click();
    await page.waitForFunction(() => window.__editor);
    assert.equal(await page.evaluate(() => window.__editor.st.doc.name), 'New Arena 1');
    await page.evaluate(() => {
      const { st } = window.__editor;
      st.doc.spawns = [];
      st.dirty = true;
      st.emit('doc');
    });
    await page.waitForFunction(() => localStorage.getItem('tethered.editor.autosave')?.includes('"dirty":true'));
    page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()));
    await page.goto(home);
    await page.getByText('Unsaved session').waitFor();
    await page.getByText('Start from Terminal').click();
    assert.equal(page.url(), home, 'opening another map asks first');
    if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
    await page.locator('#tether-projects').getByText('Edit', { exact: true }).click();
    await page.waitForFunction(() => window.__editor);
    assert.equal(await page.evaluate(() => window.__editor.st.doc.name), 'New Arena 1');

    await page.goto(home);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${name} scrolls sideways by ${wide}px`);
    for (const box of await page.locator('button:visible, .button:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height)))
      assert.ok(box >= 44, 'touch target ' + box);

    // The designers: the first one makes a project, the next asks which project keeps the model.
    for (const [title, kind] of [['Tree designer', 'trees'], ['Building designer', 'building'], ['Vehicle designer', 'vehicle']]) {
      await page.goto(home);
      if (kind !== 'trees') await page.locator('#projects').getByText('My models').waitFor();
      await page.locator(`[data-design=${kind}]`).click();
      if (kind !== 'trees') await page.locator('dialog .choices button', { hasText: 'My models' }).first().click();
      await page.waitForURL(/shell\.html/);
      await page.getByRole('dialog', { name: title }).waitFor({ timeout: 60000 });
      assert.ok(!page.url().includes('design='), 'a reload shows the project');
      if (shots) await page.screenshot({ path: `${shots}/${name}-${kind}.png` });
    }
    assert.deepEqual(errors, []);
    console.log(name, 'ok');
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
