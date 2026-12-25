import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const server = await createServer({
  configFile: 'vite.config.ts',
  cacheDir: 'node_modules/.vite-shell-files',
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const context = await browser.newContext({ viewport: { width: 1160, height: 710 }, deviceScaleFactor: 0.5 });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  const ready = () =>
    page.waitForFunction(
      () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    ).catch(async (error) => {
      console.error(page.url(), (await page.locator('body').innerText()).slice(0, 900));
      throw error;
    });
  const action = async (name) => page.getByRole('button', { name, exact: true }).click();
  await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
  await page.click('#project-new');
  await page.getByLabel('Name').fill('Valley');
  await action('Create');
  await action('Edit in Studio');
  await ready();
  await page.click('#new');
  await action('Trail valley');
  await action('Create');
  await ready();
  await page.fill('#search', 'Marker post');
  await action('Marker post');
  const x = page.getByLabel('Position X');
  assert.equal(await x.inputValue(), '19');
  await x.fill('21');
  await x.press('Enter');
  await ready();
  await action('▶ Play');
  await page.locator('#telemetry', { hasText: '9 tiles' }).waitFor();
  await action('■ Stop');
  assert.equal(await x.inputValue(), '21');
  console.log('World move and streamed Play passed');
  const picker = page.waitForEvent('filechooser');
  await page.click('#import');
  await (await picker).setFiles('tools/editor/music/night-ferry.json');
  await page.locator('#docs option', { hasText: 'Night Ferry' }).waitFor({ state: 'attached' });
  await ready();
  await page.selectOption('#docs', { label: 'Night Ferry' });
  await page.waitForURL('**/music.html*');
  await page.locator('.se-roll').waitFor();
  await page.fill('#tempo', '101');
  await page.locator('#tempo').blur();
  await page.waitForFunction(() => localStorage.getItem('fresnel:studio:music:1')?.includes('"pulseRate":101'));
  await page.getByRole('link', { name: '‹ Studio' }).click();
  await page.waitForURL('**/shell.html*');
  await ready();
  const stored = async () => {
    await page.click('#project');
    await page.waitForFunction(
      () => document.body.classList.contains('ready') && !document.body.classList.contains('busy'),
    );
    const tempo = await page.evaluate(async () => {
      const p = window.__project.current();
      const id = Object.keys(p.manifest.documents).find((id) => p.manifest.documents[id].kind === 'music');
      return (await p.read(id)).pulseRate;
    });
    await action('Edit in Studio');
    await ready();
    return tempo;
  };
  assert.equal(await stored(), 101);
  await page.click('#undo');
  await ready();
  assert.notEqual(await stored(), 101);
  await page.click('#undo');
  await ready();
  assert.equal(await page.locator('#docs option').count(), 1);
  await page.click('#undo');
  await ready();
  await page.fill('#search', 'Marker post');
  await action('Marker post');
  assert.equal(await x.inputValue(), '19');
  console.log('Editor file import, Music round trip and interleaved undo passed');
  await page.click('#add');
  await action('Car');
  await ready();
  await action('▶ Play');
  await action('Test turn');
  await page.locator('#telemetry', { hasText: 'Finish' }).waitFor();
  await action('■ Stop');
  assert.equal(await x.inputValue(), '0');
  console.log('Vehicle Play on world terrain passed');
  // Editing in a second tab during Play must refresh the existing document on Stop.
  const other = await page.context().newPage();
  await other.goto(await page.locator('#project').evaluate((a) => a.href));
  await other.waitForFunction(() => window.__project?.current() && !document.body.classList.contains('busy'));
  const editElsewhere = (silent) => other.evaluate(async (silent) => {
    const p = window.__project.current();
    const id = Object.keys(p.manifest.documents).find((id) => p.manifest.documents[id].kind === 'world');
    // Model a delivery delayed past the Undo click.
    const backend = p.store.backend, notify = backend.announce;
    if (silent) backend.announce = () => {};
    try {
      await p.commit('Other tab', async (draft) => {
        const d = await draft.read(id);
        const car = d.tiles.flatMap((t) => t.nodes).find((n) => n.drive);
        car.position[0] = silent ? 3 : 2;
        await draft.write(id, d);
      });
    } finally {
      backend.announce = notify;
    }
  }, silent);
  await action('▶ Play');
  await editElsewhere(false);
  await page.locator('#notice', { hasText: 'another tab' }).waitFor();
  await action('■ Stop');
  await ready();
  const afterPlay = await x.inputValue();
  await page.evaluate(() => { document.getElementById('notice').hidden = true; });
  await editElsewhere(true);
  await page.click('#undo');
  await ready();
  const explained = await page.locator('#notice').isVisible() && /undo/i.test(await page.locator('#notice').innerText());
  assert.equal(await x.inputValue(), '3');
  await other.close();
  // A file on the shelf is metadata until requested by a scene or by the author.
  const upload = page.waitForEvent('filechooser');
  await page.click('#import');
  await (await upload).setFiles('examples/public/studio-samples/trail-windmill.glb');
  await page.locator('#files button', { hasText: 'trail-windmill' }).waitFor();
  await ready();
  await page.addInitScript(() => {
    window.assetReads = 0;
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (String(key).startsWith('asset:')) window.assetReads++;
      return get.call(this, key);
    };
  });
  await page.reload();
  await ready();
  const onOpen = await page.evaluate(() => window.assetReads);
  await page.locator('#files button', { hasText: 'trail-windmill' }).click();
  await page.getByRole('button', { name: 'Place in scene' }).waitFor();
  assert.equal(await page.evaluate(() => window.assetReads), 1);
  assert.deepEqual({ afterPlay, explained, onOpen }, { afterPlay: '2', explained: true, onOpen: 0 });
  console.log('Cross-tab Play, Undo feedback and on-demand asset loading passed');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
