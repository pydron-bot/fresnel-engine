import { preview } from 'vite';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const page = await browser.newPage({
  viewport: { width: 390, height: 790 },
  deviceScaleFactor: checkScale,
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block',
});
const errors = [];
page.setDefaultTimeout(240000);
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.error(e);
});
const tap = async (name) => page.getByRole('button', { name, exact: true }).tap();
const shot = async (name) => {
  if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + name + '.png' });
};
try {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    window.peak = 0;
    AudioNode.prototype.connect = function (dest, ...args) {
      if (dest instanceof AudioDestinationNode) {
        const a = this.context.createAnalyser();
        connect.call(this, a);
        const samples = new Float32Array(256);
        setInterval(() => {
          a.getFloatTimeDomainData(samples);
          window.peak = Math.max(window.peak, ...samples);
        }, 40);
      }
      return connect.call(this, dest, ...args);
    };
  });
  const webgl = process.env.BACKEND === 'webgl' ? '&backend=webgl' : '';
  await page.goto(base + 'studio/director.html?map=testlake' + webgl);
  await page.getByLabel('Title', { exact: true }).waitFor();
  for (const id of ['city', 'northridge', 'lowkey', 'dead-air', 'testlake']) {
    await page.selectOption('#world', id);
    await page.waitForURL('**/director.html?map=' + id + webgl);
    if (id === 'dead-air') assert.match(await page.locator('#legend').innerText(), /Dead Air/);
  }
  await shot('director');
  await tap('+ New');
  await tap('+ Objective');
  await tap('Move target');
  await page.tap('#route', { position: { x: 145, y: 100 } });
  const v = await page.getByLabel('X', { exact: true }).inputValue();
  await tap('Undo');
  assert.notEqual(await page.getByLabel('X', { exact: true }).inputValue(), v);
  await tap('Redo');
  await page.reload();
  await page.locator('#panel select').first().selectOption('deck');
  page.once('dialog', (d) => d.accept());
  await page.locator('#panel select').first().selectOption({ index: 3 });
  await tap('Delete mission');
  await page.locator('#panel select').first().selectOption('deck');
  await tap('Story');
  await shot('story');
  await tap('+ Linked line');
  await tap('Undo');
  await tap('Cinema');
  await page.waitForFunction(() => {
    // The preview has drawn once it has sized its canvas to the page, at whatever scale this check draws.
    const stage = document.querySelector('#stage');
    return stage.clientWidth > 300 && stage.width === Math.floor(stage.clientWidth * Math.min(devicePixelRatio, 1.5));
  });
  await tap('+ Person');
  await page.getByLabel('Animation', { exact: true }).selectOption('Cheer');
  await tap('Undo');
  await tap('Undo');
  await tap('▶ Preview');
  await page.waitForTimeout(1100);
  await shot('stage');
  await page.waitForFunction(() => window.peak > 0.0001);
  await tap('Sound');
  await tap('+ Cue');
  await tap('Undo');
  await page.getByLabel('Cue 1 subtitle').fill('Radio check');
  await page.getByLabel('Cue 1 subtitle').blur();
  await page.locator('.ds-mix button').filter({ hasText: 'Locate' }).first().tap();
  await page.locator('.caption').getByText('Radio check').waitFor();
  await shot('audio');
  await tap('Publish');
  await shot('publish');
  const [file] = await Promise.all([page.waitForEvent('download'), tap('Publish file')]);
  await page
    .getByLabel('Campaign file')
    .setInputFiles({ name: 'invalid.fdirector', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.getByText('Choose a version 1 .fdirector campaign.', { exact: false }).waitFor();
  await page.getByLabel('Campaign file').setInputFiles(await file.path());
  await page.waitForURL('**/director.html?map=import*');
  assert.equal(await page.locator('#world').inputValue(), 'import');
  await page.setViewportSize({ width: 812, height: 390 });
  if (process.env.CAMPAIGN) {
    await tap('Campaign');
    await shot('campaign');
    await tap('Play campaign');
  } else {
    await tap('Publish');
    await tap('Debug selected mission');
  }
  await page.waitForURL('**/curbside-city/**');
  await page.waitForFunction(() => window.__fresnel?.stats().frames > 4);
  await tap('Start');
  await page.locator('.subtitle').getByText('Radio check').waitFor();
  await tap('Pause shot');
  await shot('cutscene');
  await tap('Resume shot');
  if (!process.env.WATCH_TAKE) await tap('Skip');
  await tap('Give me the shortcut.');
  await tap('Skip the signal check');
  await page.locator('.directorHud').waitFor();
  await page.waitForFunction(() => document.querySelector('.directorHud').textContent.includes('2/2'));
  await shot('route');
  if (process.env.CAMPAIGN) {
    await page.reload();
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 4);
    await tap('Resume checkpoint');
    await page.waitForFunction(() => document.querySelector('.directorHud')?.textContent.includes('2/2'));
  }
  if (process.env.CAMPAIGN) await page.evaluate(() => window.curbsideDemo.warpTo(75, 6));
  else {
    await tap('Inspect');
    await shot('inspector');
    await tap('Jump to target');
  }
  await page.getByText('Mission complete', { exact: true }).waitFor();
  await shot('reward');
  if (process.env.CAMPAIGN) {
    await page.getByText('Next · Neon Pickup', { exact: true }).waitFor();
    const data = await page.evaluate(() =>
      JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('director:progress:')))),
    );
    assert.deepEqual(data, { completed: ['deck'] });
    for (const job of [
      { title: 'Neon Pickup', reply: 'On it.', from: [0, -75], to: [-75, -150] },
      { title: 'First Frequency', reply: 'Go live', from: [-150, 0], to: [-150, -75] },
    ]) {
      console.log('Starting', job.title);
      await Promise.all([page.waitForEvent('load'), tap('Next · ' + job.title)]);
      await page.waitForFunction(() => window.__fresnel?.stats().frames > 4);
      await tap('Start');
      await tap(job.reply);
      await page.evaluate(([x, z]) => window.curbsideDemo.warpTo(x, z), job.from);
      await page.waitForFunction(() => document.querySelector('.directorHud')?.textContent.includes('2/2'));
      await page.evaluate(([x, z]) => window.curbsideDemo.warpTo(x, z), job.to);
    }
    await page.getByText('Campaign complete', { exact: true }).waitFor();
    await shot('finale');
  }
  await tap('Studio');
  await page.locator('#panel button').first().waitFor();
  if (!process.env.CAMPAIGN) await page.getByText(/Would award/).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS · four worlds, touch edits, undo, restore, dialogue, Curbside route, parking, reward, return');
} catch (e) {
  console.error(page.url(), (await page.locator('body').innerText()).slice(0, 500));
  await shot('error');
  throw e;
} finally {
  await browser.close();
  await server?.close();
}
