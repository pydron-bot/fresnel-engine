import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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
      cacheDir: 'node_modules/.vite-missions',
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
let browser;
try {
  if (!prod) await studio.listen();
  browser = await launchGpuBrowser();
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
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
  await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('empty');
  await act('Create');
  await page.waitForURL('**/project.html?id=p-*');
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
  // The scene is edited in another tab while the mission has unsaved changes here. Both are kept.
  await act('Objectives');
  await fill('Reward', '326');
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 1200, height: 760 });
  await tab.goto(page.url().replace('project.html', 'shell.html'));
  // The workspace opens the mission's own scene, not the first one of the project.
  const marker = tab.locator('#rows button', { hasText: 'Marker' });
  await marker.first().tap();
  const markers = await marker.count();
  await marker.first().press('Delete');
  await tab.getByRole('button', { name: 'Delete objects' }).tap();
  await tab.waitForFunction((n) => [...document.querySelectorAll('#rows button')].filter((b) => b.textContent.includes('Marker')).length < n, markers);
  await tab.waitForFunction(() => document.getElementById('saved')?.textContent === '✓ Saved');
  await tab.locator('#files button', { hasText: 'Last signal' }).tap();
  await tab.getByRole('button', { name: 'Open document' }).tap();
  await tab.getByRole('dialog', { name: 'Mission editor' }).waitFor();
  assert.ok(!tab.url().includes('mission='));
  await tab.close();
  await fill('Reward', '325');
  await fill('Mission title', 'Last signal of the night');
  await act('Save');
  await page.getByText('Saved in project', { exact: true }).waitFor();
  await fill('Mission title', 'Last signal');
  await act('Save');
  await page.getByText('Saved in project', { exact: true }).waitFor();
  console.log('Saved a mission whose scene changed in another tab');
  await act('Done');
  await save('source.fresnel.zip', () => act('Export'));
  await act('Publish game');
  await page.locator('dialog button', { hasText: 'Single file' }).tap();
  await save('game.html', () => page.locator('dialog button.primary').tap());
  execFileSync(
    process.execPath,
    [
      resolve(process.env.FRESNEL_CLI ?? 'dist/cli.mjs'),
      'export',
      'source.fresnel.zip',
      '--preset',
      'single',
      '--out',
      'cli.html',
    ],
    { cwd: work, stdio: 'inherit' },
  );
  const html = readFileSync(join(work, 'game.html'));
  assert.ok(html.equals(readFileSync(join(work, 'cli.html'))));
  console.log('Matching mission bytes', html.length);
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(join(work, 'game.html')).href + '?backend=webgl');
  await act('Play');
  await mode('intro');
  await act('Pause');
  await mode('paused');
  await act('Continue');
  await page.waitForTimeout(1100);
  await shot('opening');
  await mode('story');
  assert.equal(await page.locator('#mission').getAttribute('data-cast'), '2');
  await shot('dialogue');
  await act('Get directions');
  await page.locator('#mission[data-goal="0"]').waitFor();
  await page.keyboard.down('w');
  await page.locator('#mission[data-goal="1"]').waitFor();
  await page.keyboard.up('w');
  await page.locator('#mission[data-phase=pressure]').waitFor();
  await shot('handoff');
  await page.waitForFunction(() => Number(document.querySelector('#mission')?.dataset.bar) > 0);
  await act('Pause');
  await field('Effects').fill('47');
  await act('Save checkpoint');
  const saved = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('studio:mission:'));
      return key ? JSON.parse(localStorage.getItem(key)) : null;
    });
  const before = await saved();
  assert.equal(before.mix.effects, 0.47);
  assert.equal(before.index, 1);
  assert.ok(before.bar > 0 && before.pawn.z < 2.1);
  assert.equal(before.cast.length, 2);
  assert.equal(before.cast[0].name, 'Guide');
  assert.deepEqual(before.replies, [0]);
  await page.reload();
  await act('Resume checkpoint');
  await page.locator('#mission[data-goal="1"][data-phase=pressure]').waitFor();
  await act('Pause');
  await act('Save checkpoint');
  const after = await saved();
  for (const k of ['cast', 'pawn', 'replies', 'index', 'mix', 'phase', 'revision'])
    assert.deepEqual(after[k], before[k]);
  assert.ok(after.bar >= before.bar && after.elapsed >= before.elapsed);
  console.log('Resumed at', after.pawn.z, 'bar', after.bar);
  await act('Continue');

  // Left without a word: the browser hides the page before it takes it away, and the walk so far is kept.
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction((z) => Number(/(\d+) m/.exec(document.querySelector('#mission strong').textContent)?.[1]) < z, Math.ceil(after.pawn.z + 8) - 1);
  await page.keyboard.up('ArrowUp');
  await page.goto(pathToFileURL(join(work, 'game.html')).href + '?backend=webgl');
  assert.ok((await saved()).pawn.z < after.pawn.z);
  console.log('Kept without being asked at', (await saved()).pawn.z);

  // Turned while it is paused, and then the browser takes the graphics away: the picture keeps its shape, the player is
  // told, and the walk so far is there after a reload.
  await act('Resume checkpoint');
  await mode('play');
  await act('Pause');
  await page.setViewportSize({ width: 760, height: 390 });
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas');
    return Math.abs(c.width / c.height - 760 / 390) < 0.01;
  });
  await page.setViewportSize({ width: 390, height: 760 });
  await act('Continue');
  const kept = await saved();
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowUp');
  await page.evaluate(() => document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.getByText('The browser stopped the graphics.').waitFor();
  const lost = errors.splice(0);
  assert.ok(lost.length === 1 && lost[0].includes('Device Lost'), lost.join());
  assert.ok(await page.getByRole('button', { name: 'Resume checkpoint' }).isHidden());
  await Promise.all([page.waitForEvent('load'), act('Try again')]);
  await page.getByRole('button', { name: 'Resume checkpoint' }).waitFor();
  assert.ok((await saved()).pawn.z < kept.pawn.z);
  console.log('Lost the graphics and kept the walk');

  // The same mission, changed since: its checkpoint no longer fits, and the player is told. No sound here, a gamepad.
  writeFileSync(join(work, 'changed.html'), readFileSync(join(work, 'game.html'), 'utf8').replace(/"revision":"[^"]+"/, '"revision":"changed"'));
  const other = await context.newPage();
  await other.addInitScript(() => {
    delete window.AudioContext;
    const pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    window.pad = pad;
    navigator.getGamepads = () => [pad];
  });
  other.on('pageerror', (e) => errors.push(e.message));
  await other.goto(pathToFileURL(join(work, 'changed.html')).href + '?backend=webgl');
  await other.getByText('has changed since your checkpoint').waitFor();
  assert.equal(await other.getByRole('button', { name: 'Resume checkpoint' }).count(), 0);
  // A pad is asked once a frame, and the first frames compile shaders: hold each button until the game has answered.
  const press = async (n, answer) => {
    await other.evaluate((n) => (window.pad.buttons[n].pressed = true), n);
    await answer.waitFor();
    await other.evaluate((n) => (window.pad.buttons[n].pressed = false), n);
    await other.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const at = (state) => other.locator('#mission' + state);
  const on = (name) => other.locator('#mission button:focus', { hasText: name });
  await press(0, at('[data-mode=intro]')); // Play
  await press(13, on('Skip'));
  await press(0, at('[data-mode=story]'));
  await press(13, on('Get directions'));
  await press(13, on('Straight to the relay'));
  await press(0, at('[data-goal="1"]'));
  await press(9, at('[data-mode=paused]'));
  await press(1, at('[data-mode=play]'));
  await other.close();
  await page.reload();
  await page.getByText('has changed since your checkpoint').waitFor();
  console.log('A changed mission starts again. Played with a gamepad and without sound');
  await act('Play');
  await act('Skip');
  await act('Straight to the relay');
  await page.setViewportSize({ width: 760, height: 390 });
  await shot('resumed');
  const cdp = await page.context().newCDPSession(page);
  const rect = await page.getByRole('button', { name: 'Forward' }).boundingBox();
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: rect.x + 20, y: rect.y + 20 }],
  });
  await page.getByText('COMPLETE · +325', { exact: true }).waitFor();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await saved(), null);
  await act('Play again');
  await mode('intro');
  console.log('Offline mission complete and replayed');
  await page.context().setOffline(false);
  await page.goto(studio.resolvedUrls.local[0] + 'studio/home.html');
  await page.tap('#project-new');
  await field('Name').fill('Relay run');
  await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('drive');
  await act('Create');
  await page.waitForURL('**/project.html?id=p-*');
  await act('Missions');
  await page.locator('dialog button', { hasText: 'Pine Sprint' }).tap();
  assert.equal(await field('Action').first().inputValue(), 'drive');
  await act('Play');
  const driveAct = (name) => previewFrame.getByRole('button', { name, exact: true }).tap();
  await driveAct('Play');
  await driveAct('Skip');
  await driveAct('Straight to the relay');
  await previewFrame.locator('#mission[data-goal="1"]').waitFor();
  await driveAct('Settings');
  await driveAct('Resume');
  assert.ok(await previewFrame.locator('canvas').evaluate((c) => c === document.activeElement));
  // The scene's displays, the mission's line and the controls each have their own place, whichever way the phone is held.
  for (const [name, width, height] of [['drive-sideways', 760, 390], ['drive', 390, 760]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await shot(name);
    const boxes = await previewFrame.locator('#hud [data-widget], #mission section, #pad button').evaluateAll((all) =>
      all.filter((el) => el.checkVisibility()).map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { is: el.dataset.widget ?? (el.getAttribute('aria-label') || 'line'), left, top, right, bottom };
      }),
    );
    assert.ok(boxes.some((b) => b.is === 'line') && boxes.some((b) => b.is === 'speed') && boxes.length >= 8, JSON.stringify(boxes));
    for (const a of boxes)
      for (const b of boxes)
        if (a !== b) assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, name + ': ' + a.is + ' covers ' + b.is);
  }
  await page.keyboard.down('w');
  await previewFrame.getByText('COMPLETE · +250', { exact: true }).waitFor();
  await page.keyboard.up('w');
  await act('Back to mission');
  console.log('Driving mission reached the relay with the scene HUD');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await studio.close();
  rmSync(work, { recursive: true, force: true });
}
