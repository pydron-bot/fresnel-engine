import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const work = mkdtempSync(join(tmpdir(), 'mission-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview');
const studio = prod
  ? await preview({ configFile: 'vite.config.ts', preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      configFile: 'vite.config.ts',
      cacheDir: 'node_modules/.vite-first-mission',
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
let browser;
try {
  if (!prod) await studio.listen();
  browser = await launchGpuBrowser();
  const context = await browser.newContext({
    viewport: { width: 390, height: 760 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.log(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.log(m.text().slice(0, 300));
      errors.push(m.text().slice(0, 160));
    }
  });
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: join(shots, 'mission-' + name + '.png') });
  };
  const act = (name) => page.getByRole('button', { name, exact: true }).tap();
  const field = (name) => page.getByLabel(name, { exact: true });
  const fill = async (name, value) => {
    await field(name).fill(value);
    await field(name).blur();
  };
  const mode = (state) => page.locator('#mission[data-mode=' + state + ']').waitFor();
  const save = async (name, run) => {
    const pending = page.waitForEvent('download');
    await run();
    await (await pending).saveAs(join(work, name));
  };
  await page.goto(studio.resolvedUrls.local[0] + 'studio/home.html');
  await page.tap('#project-new');
  await field('Name').fill('Night shift');
  await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
  await act('Create');
  await page.waitForURL('**/project.html?id=p-*');
  await shot('blank');
  await act('Missions');
  await page.locator('dialog button', { hasText: 'Signal Ridge' }).tap();
  await fill('Reward', '325');
  await act('Undo');
  assert.equal(await field('Reward').inputValue(), '250');
  await act('Redo');
  assert.equal(await field('Reward').inputValue(), '325');
  await shot('route');
  await act('Story');
  await fill('Reply 1', 'Get directions');
  await shot('story');
  await act('Shots');
  await fill('FOV · °', '47');
  await shot('shots');
  await act('Sound');
  await fill('Effects %', '62');
  await shot('mix');
  await act('Save');
  await page.getByText('Saved in project', { exact: true }).waitFor();
  console.log('Saved edits');
  await act('Play');
  const previewFrame = page.frameLocator('iframe');
  await previewFrame.getByRole('button', { name: 'Play', exact: true }).tap();
  await previewFrame.locator('#mission[data-mode=intro]').waitFor();
  await previewFrame.getByRole('button', { name: 'Skip' }).tap();
  await previewFrame.getByRole('button', { name: 'Straight to the relay' }).tap();
  await previewFrame.locator('#mission[data-goal="1"][data-phase=pressure]').waitFor();
  await act('Back to mission');
  await act('Done');
  await act('Edit Last signal');
  await act('Story');
  assert.equal(await field('Reply 1').inputValue(), 'Get directions');
  await act('Done');
  await save('source.fresnel.zip', () => act('Export'));
  await act('Publish game');
  await page.locator('dialog button', { hasText: 'Web page' }).tap();
  await shot('review');
  await save('game.zip', () => page.locator('dialog button.primary').tap());
  execFileSync('python3', ['-m', 'zipfile', '-e', 'game.zip', 'public/night-shift'], { cwd: work });
  const host = await preview({
    configFile: false,
    build: { outDir: join(work, 'public') },
    preview: { host: '127.0.0.1', port: 0 },
  });
  try {
    await page.goto(host.resolvedUrls.local[0] + 'night-shift/');
    await act('Play');
    await act('Skip');
    await shot('published');
    await act('Get directions');
    await page.locator('#mission[data-goal="0"]').waitFor();
    await page.setViewportSize({ width: 760, height: 390 });
    const cdp = await page.context().newCDPSession(page);
    const rect = await page.getByRole('button', { name: 'Forward' }).boundingBox();
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rect.x + 20, y: rect.y + 20 }],
    });
    await page.getByText('COMPLETE · +325', { exact: true }).waitFor();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await shot('won');
    await act('Play again');
    await mode('intro');
    assert.deepEqual(errors, []);
    console.log('Blank project, preview, project archive, hosted ZIP, 325 points and replay passed');
  } finally {
    await host.close();
  }
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) {
    console.error((await page.locator('body').innerText()).slice(-550));
    if (shots) await page.screenshot({ path: join(shots, 'failure.png') });
  }
  throw error;
} finally {
  await browser?.close();
  await studio.close();
  rmSync(work, { recursive: true, force: true });
}
