// A complete first visit. Use a new profile per device and the normal picker, file chooser and download.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const root = process.env.ROADMAP_SHOTS || mkdtempSync(join(tmpdir(), 'studio-first-hour-'));
mkdirSync(root, { recursive: true });
const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      configFile: 'vite.config.ts',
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
    viewport: phone ? { width: 360, height: 740 } : { width: 1280, height: 820 },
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
  page.setDefaultTimeout(90000);
  await page.addInitScript(() => {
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
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const info = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      ...Array.from(document.querySelectorAll('body *'))
        .filter(
          (e) =>
            e.clientWidth &&
            e.scrollWidth - e.clientWidth > 3 &&
            ['scroll', 'auto'].includes(getComputedStyle(e).overflowX),
        )
        .map((e) => (e.id || e.className || e.tagName) + '+' + (e.scrollWidth - e.clientWidth)),
    ]);
    if (name !== 'error') {
      assert.equal(info[0], page.viewportSize().width, name + ' overflowed the page');
      assert.deepEqual(info.slice(1), [], name + ' required sideways scrolling');
    }
    console.log(device, name, info, new Date().toISOString().slice(11, 19));
    await page.screenshot({ path: join(root, device + '-' + name + '.png') });
  };
  const create = async (key, name) => {
    await page.goto(home);
    await $('#project-new').waitFor();
    if (key === 'drive') await shot('home');
    await act('#project-new');
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption(key);
    if (key === 'drive') await shot('create');
    await act(btn('Create'));
    await btn('Edit in Studio').waitFor();
    if (key === 'drive') await shot('project');
  };
  /** Hold Forward, by finger or by key, until something shows. */
  const forward = async (until) => {
    if (!phone) {
      await page.keyboard.down('w');
      await until.waitFor();
      await page.keyboard.up('w');
      return;
    }
    const point = await btn('Forward').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: point.x + 10, y: point.y + 10 }],
    });
    await until.waitFor();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
  const edit = async () => {
    await act(btn('Edit in Studio'));
    await ready();
  };
  const publish = async () => {
    await act(btn('Publish game'));
    const preset = $('dialog button').filter({ hasText: 'Single file' });
    await preset.waitFor();
    await shot('publish');
    await act(preset);
    const download = $('dialog button.primary');
    await download.waitFor();
    await shot('review');
    const pending = page.waitForEvent('download');
    await act(download);
    const file = await pending;
    assert.ok(statSync(await file.path()).size > 1000);
    assert.match(file.suggestedFilename(), /\.html$/);
    console.log(device, 'published', file.suggestedFilename());
  };
  try {
    for (const [key, name] of [
      ['drive', 'Pine Sprint'],
      ['walk', 'Lantern Trail'],
      ['empty', 'Harbor'],
    ]) {
      await create(key, name);
      await edit();
      await shot(key);
      if (key === 'empty') {
        if (phone) await act('[data-for=tree]');
        assert.equal(
          await $('#rows')
            .getByText(/Finish stripe \d/)
            .count(),
          8,
        );
        await shot('tree');
        if (phone) await act('[data-for=assets]');
        await shot('assets');
        const picked = page.waitForEvent('filechooser');
        await act('#import');
        await (await picked).setFiles(resolve('examples/public/studio-samples/trail-windmill.glb'));
        const asset = $('#files button')
          .filter({ hasText: /trail-windmill/i })
          .first();
        await asset.waitFor({ state: 'attached' });
        await ready();
        await btn('Place in scene').waitFor();
        await shot('imported');
        assert.ok(await $('#fields img.modelPreview').isVisible());
        await shot('model');
        await act(btn('Place in scene'));
        await ready();
        if (phone && (await $('#inspector').isVisible())) await act('[data-for=inspector]');
        await act('#focus');
        await shot('placed');
      }
      await act('#play');
      await $('#pad').waitFor();
      if (key === 'drive')
        assert.match(await $('.courseHint').innerText(), phone ? /Hold ↑.*steer/ : /W drive.*A D steer/);
      if (key === 'walk') {
        assert.match(await $('.courseHint').innerText(), /gold finish/);
        await page.waitForTimeout(1400);
        assert.match(await $('.gameHud').innerText(), /Trail · 0 s/);
      }
      await shot(key + '-play');
      if (key === 'drive') await forward($('#pad').getByText(/Finish · \d/));
      if (key === 'walk') {
        await forward($('.gameHud').getByText(/Trail · [1-9]/));
        await forward($('#pad').getByText(/Finish · \d/));
      }
      if (key !== 'empty') {
        await shot(key + '-finish');
        // Letting go of Forward must not press what has taken its place.
        await page.waitForTimeout(500);
        const time = await $('.courseHint').innerText();
        assert.match(time, /Finish · \d/);
        await page.waitForTimeout(500);
        assert.equal(await $('.courseHint').innerText(), time, 'The clock runs on after the finish');
        await act(btn('Again'));
        await btn('Forward').waitFor();
        assert.match(await $('.courseHint').innerText(), /gold/);
        await forward($('#pad').getByText(/Finish · \d/));
        await act(btn('Edit'));
        await ready();
        assert.equal(await $('#pad').isVisible(), false);
        continue;
      }
      await act('#play');
      await ready();
      if (key === 'empty') {
        await act('#project');
        await publish();
      }
    }
    await create('', 'Mountain radio');
    await act(btn('Stories'));
    const pass = $('dialog button').filter({ hasText: 'Beacon Pass' }).first();
    await pass.waitFor();
    await shot('stories');
    await act(pass);
    await page.getByLabel('Branch on').first().waitFor();
    assert.equal(
      await page.getByLabel('Reply', { exact: true }).locator('option:checked').textContent(),
      'Go straight through',
    );
    const labelFits = await page.getByLabel('Reply', { exact: true }).evaluate((select) => {
      const measure = document.createElement('canvas').getContext('2d');
      measure.font = getComputedStyle(select).font;
      return measure.measureText(select.selectedOptions[0].text).width + 36 <= select.clientWidth;
    });
    assert.ok(labelFits, 'The reply is clipped');
    await shot('beacon');
    await act(btn('Play'));
    const frame = page.frameLocator('.missionPreview iframe');
    await act(frame.locator('#start'));
    await frame.getByRole('button', { name: 'Repair the relay' }).waitFor();
    await shot('choice');
    await act(btn('Back to story'));
    await act(btn('Done'));
    await create('', 'Greenway');
    await edit();
    await act('#new');
    const park = $('dialog button').filter({ hasText: 'Park walk' });
    await park.waitFor();
    await shot('new');
    await act(park);
    await $('#docs option').filter({ hasText: 'Park walk' }).waitFor({ state: 'attached' });
    await ready();
    await shot('park');
    await act('#play');
    await $('#pad').waitFor();
    await shot('park-play');
    await act('#play');
    assert.deepEqual(errors, []);
  } catch (e) {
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
