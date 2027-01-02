// A complete first visit. Use a new profile per device and the normal picker, file chooser and download.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const root = process.env.ROADMAP_SHOTS || mkdtempSync(join(tmpdir(), 'studio-first-hour-'));
mkdirSync(root, { recursive: true });
const kit = process.argv.includes('--kit');
const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      configFile: 'vite.config.ts',
      cacheDir: join(root, '.vite'),
      logLevel: 'error',
      server: { hmr: false, host: '127.0.0.1', port: 0 },
    });
let browser;
async function audit(phone) {
  const device = phone ? 'phone' : 'desktop';
  const page = await browser.newPage({
    acceptDownloads: true,
    hasTouch: phone,
    isMobile: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
  });
  const errors = [];
  page.on('requestfailed', (r) => console.log('Request failed', r.failure()?.errorText, r.url().slice(0, 180)));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('Browser error', m.text().slice(0, 240));
  });
  page.on('pageerror', (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  page.setDefaultTimeout(35000);
  await page.addInitScript(() => {
    window.notes = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.notes.push(this.frequency.value);
      return start.apply(this, args);
    };
    if (location.pathname.endsWith('/shell.html')) {
      const url = new URL(location.href);
      url.searchParams.set('backend', 'webgl');
      history.replaceState(null, '', url);
    }
  });
  const home = host.resolvedUrls.local[0] + 'studio/home.html';
  const $ = (s) => page.locator(s);
  const act = async (target) => (typeof target === 'string' ? $(target) : target)[phone ? 'tap' : 'click']();
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const ready = () =>
    page.waitForFunction(
      () =>
        document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    );
  const shot = async (name) => {
    console.log(device, name);
    if (!process.env.ROADMAP_SHOTS) return;
    if (process.env.PROOF_ONLY && !['trees', 'play', 'gold', 'offline', 'error'].includes(name)) return;
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.screenshot({ path: join(root, device[0] + '-' + name + '.jpg'), quality: 88 });
  };
  async function open(tab) {
    if (phone && !await $('#' + tab).isVisible()) await act('[data-for=' + tab + ']');
  }
  async function add(name) {
    await open('tree');
    await act('#add');
    if (name === 'Guard') await shot('add');
    await act(page.getByRole('dialog').getByRole('button', { name, exact: true }));
    if (name !== 'House') {
      await $('dialog[open]').waitFor({ state: 'hidden' });
      if (phone) await $('#tree').waitFor({ state: 'hidden' });
      await ready();
    }
    console.log('added', name);
  }
  async function collect(prefix = '') {
    const forward = btn('Forward');
    const session = await page.context().newCDPSession(page);
    // The walk goes on while a picture is taken: remember a message that comes and goes meanwhile.
    if (kit) await page.evaluate(() => {
      window.foundAll = false;
      new MutationObserver(() => { window.foundAll ||= document.body.textContent.includes('Found 2 / 2'); })
        .observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    if (phone) {
      await forward.waitFor();
      const b = await forward.boundingBox();
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
        { x: b.x + b.width / 2, y: b.y + b.height / 2 },
      ] });
    } else await page.keyboard.down('w');
    try {
      await page.getByText(/^Collected Gold/).waitFor({ timeout: 16000 });
      if (kit) {
        await shot(prefix + 'first');
        await page.waitForFunction(() => window.foundAll);
        await shot(prefix + 'gate-up');
        await page.getByText('Welcome to Pine Hill!', { exact: true }).waitFor();
        const notes = await page.evaluate(() => window.notes);
        console.log('Play notes (Hz)', notes);
        assert.deepEqual(notes.slice(-4), [440, 440, 196, 784]);
      }
    } finally {
      if (phone) await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.keyboard.up('w');
      await session.detach();
    }
  }
  async function download(control, ext) {
    const pending = page.waitForEvent('download');
    await act(control);
    const out = join(root, device + ext);
    await (await pending).saveAs(out);
    return out;
  }
  try {
    await page.goto(home);
    await $('#project-new').waitFor();
    await shot('start');
    await act('#project-new');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Pine Hill');
    await shot('choice');
    await act(btn('Start editing'));
    await ready();
    await shot('blank');
    await act('#ground');
    await ready();
    await shot('ground');
    await add('House');
    await act('[data-kind=cottage]');
    await act(btn('Save building'));
    const place = btn('Place in scene');
    await place.waitFor();
    await shot('savehouse');
    const rect = await place.boundingBox();
    assert.ok(rect.y >= 0 && rect.y + rect.height <= page.viewportSize().height);
    await act(place);
    await place.waitFor({ state: 'hidden' });
    await ready();
    for (let i = 0; i < 3; i++) await add('Pine');
    await shot('trees');
    await add('Guard');
    await open('inspector');
    await shot('guard');
    await act(btn('Draw patrol'));
    const canvas = $('#canvas');
    for (const x of [.27, .76]) {
      const b = await canvas.boundingBox();
      await canvas[phone ? 'tap' : 'click']({ position: { x: b.width * x, y: b.height * .6 } });
      await ready();
    }
    await shot('patrol');
    await act(btn('Done'));
    await add('Collectible');
    await open('inspector');
    await shot('collect');
    if (kit) {
      await add('Collectible');
      await open('inspector');
      await page.getByLabel('Collectible', { exact: true }).selectOption('apple');
      await ready();
      await shot('apple');
      await add('Gate');
      await open('inspector');
      assert.equal(await page.getByLabel('Open after', { exact: true }).inputValue(), '2');
      await shot('gate');
      await add('Goal');
      await open('inspector');
      const message = page.getByLabel('Finish message', { exact: true });
      assert.equal(await message.getAttribute('maxlength'), '64');
      await message.fill('   ');
      await message.press('Enter');
      assert.equal(await message.inputValue(), 'You made it!');
      await message.fill('Welcome to Pine Hill!');
      await message.press('Enter');
      await ready();
      await shot('goal');
    }
    await add('Sound point');
    await open('inspector');
    if (kit) await page.getByLabel('Range (m)', { exact: true }).fill('17');
    await act(btn('Listen'));
    await ready();
    await btn('Stop preview').waitFor();
    await shot('sound');
    await act(btn('Stop preview'));
    await ready();
    await page.reload();
    await ready();
    await act('#play');
    await $('[aria-label="Guard inspector"]').waitFor();
    await btn('Forward').waitFor();
    await page.getByText('Growing the trees…').waitFor({ state: 'hidden' });
    await shot('play');
    await collect();
    await shot('gold');
    if (kit) {
      await act(btn('Again'));
      await page.getByText('Found 0 / 2', { exact: true }).waitFor();
    }
    await act('#play');
    await ready();
    await act('#project');
    const archive = await download(btn('Export'), '.zip');
    if (kit) {
      // A fresh profile has no previous copy of the cottage or the scene.
      const fresh = await browser.newPage({ hasTouch: phone, isMobile: phone, viewport: page.viewportSize() });
      try {
        await fresh.goto(home);
        const [picker] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.locator('#project-import')[phone ? 'tap' : 'click']()]);
        await picker.setFiles(archive);
        await fresh.waitForURL('**/project.html*');
        await fresh.getByRole('button', { name: 'Edit in Studio', exact: true }).click();
        await fresh.waitForURL('**/shell.html*');
        await fresh.locator('#play').click();
        await fresh.getByText('Found 0 / 2', { exact: true }).waitFor();
        console.log('ZIP opened in a new profile');
      } finally { await fresh.close(); }
    }
    await act(btn('Publish game'));
    await act(page.locator('dialog button', { hasText: 'Single file' }));
    await page.getByText(/Open the downloaded HTML/).waitFor();
    await shot('single');
    const html = await download('dialog button.primary', '.html');
    console.log(device, readFileSync(html).length, 'bytes');
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(html).href);
    const data = readFileSync(html, 'utf8').split('id="data">')[1].split('</script>')[0];
    const { layout, models } = JSON.parse(data);
    const trees = layout.nodes.filter(n => n.name === 'Pine');
    const pines = trees.map(n => String(n.position));
    assert.ok(trees[0].model && trees.every(n => n.model === trees[0].model));
    const pine = Buffer.from(models[trees[0].model].bytes, 'base64');
    const tree = JSON.parse(pine.subarray(20, 20 + pine.readUInt32LE(12)).toString());
    assert.equal(tree.asset.extras.fresnelTree.recipe.preset, 'pine_small');
    const triangles = tree.accessors[tree.meshes[0].primitives[0].indices].count / 3;
    console.log('Pine', triangles, 'triangles,', pine.length, 'bytes');
    assert.ok(triangles > 0 && triangles < 1500);
    assert.ok(readFileSync(html).length < 5059464 + 500000);
    assert.equal(layout.nodes.find(n => n.patrolPath).patrolPath.length, 2);
    assert.equal(new Set(pines).size, 3, JSON.stringify(pines));
    console.log('opening offline', pines);
    await act('#start');
    await btn('Forward').waitFor();
    assert.equal(await $('[aria-label="Watch"]').count(), 0);
    await collect('offline-');
    await shot('offline');
    if (kit) {
      await act('#start');
      await page.getByText('Found 0 / 2', { exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(0, 500));
    await shot('error');
    throw e;
  } finally {
    await page.close();
  }
}
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const device = phone ? 'phone' : 'desktop';
    if (!process.env.VIEW || process.env.VIEW === device) await audit(phone);
  }
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
}
