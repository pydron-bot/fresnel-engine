// Build Studio first. ROADMAP_SHOTS can name an empty directory for review.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright';
const host = await preview({ configFile: 'tools/editor/vite.config.ts', preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
try {
  for (const [label, width, height] of [
    ['portrait', 390, 844],
    ['landscape', 844, 390],
    ['desktop', 1360, 920],
  ]) {
    const touch = label !== 'desktop';
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const requests = [],
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.endsWith('.json')) requests.push(r.url());
    });
    let accept = true,
      dialogs = 0;
    page.on('dialog', async (d) => {
      dialogs++;
      if (accept) await d.accept();
      else await d.dismiss();
    });
    const click = (s) => page.locator(s)[touch ? 'tap' : 'click']();
    const draft = () => page.evaluate(() => JSON.parse(localStorage.getItem('fresnel:studio:music:1')));
    const fit = async () =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const shot = async (name) => {
      await fit();
      if (folder) await page.screenshot({ path: folder + '/' + label + '-' + name + '.jpg', quality: 92 });
    };
    const pick = async (title) => {
      await page.fill('#songSearch', title);
      assert.equal(await page.locator('#preset optgroup option').count(), 1);
      const result = await page.locator('#preset optgroup option').innerText();
      await page.selectOption('#preset', { label: result });
      await page.waitForSelector('#preset:not([aria-busy])');
      return result;
    };
    const edit = async (selector, value) => {
      await page.fill(selector, value);
      await page.locator(selector).blur();
    };
    await page.goto(host.resolvedUrls.local[0] + 'music.html');
    await page.waitForSelector('.se-roll');
    assert.equal(requests.length, 0);
    assert.equal(await page.locator('#preset optgroup option').count(), 42);
    assert.equal(await page.locator('#preset optgroup').count(), 5);
    assert.equal(await page.locator('aside details[open]').count(), 0);
    await pick('bright works');
    const original = await draft();
    assert.equal(requests.length, 1);
    assert.deepEqual(original, JSON.parse(readFileSync('tools/editor/music/songs/day-bright-works.json', 'utf8')));
    await click('.mp-play');
    if (touch) await click('#sound');
    if (!touch) await page.evaluate(() => window.scrollTo(0, 0));
    await shot('closed');
    await click('#instrument-pad summary');
    await click('#instrument-pad [aria-label="Help with Detune"]');
    await page.evaluate(() => document.querySelector('#instrument-pad').scrollIntoView({ block: 'start' }));
    await page.locator('#help-detune').scrollIntoViewIfNeeded();
    await shot('open');
    const edits = { detune: 19, glide: 140, warble: 0.25, vibrato: 0.65, brightness: 1.4 };
    for (const [key, n] of Object.entries(edits)) {
      await edit('#mix-' + key, String(n));
      assert.equal((await draft())[key], n);
    }
    assert.deepEqual(await draft(), { ...original, ...edits });
    await click('#undo');
    delete edits.brightness;
    const edited = { ...original, ...edits };
    assert.deepEqual(await draft(), edited);
    assert.match(await page.textContent('.mp-play'), /Stop/);
    await click('.mp-play');
    accept = false;
    await pick('lantern');
    assert.equal(dialogs, 1);
    assert.deepEqual(await draft(), edited);
    accept = true;
    await pick('lantern');
    assert.notDeepEqual(await draft(), edited);
    await click('#undo');
    assert.deepEqual(await draft(), edited);
    await page.reload();
    await page.waitForSelector('#mix-detune', { state: 'attached' });
    assert.equal(await page.inputValue('#mix-detune'), '19');
    const download = page.waitForEvent('download');
    await click('#export');
    const path = await (await download).path();
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), edited);
    await click('#instrument-pad summary');
    await edit('#mix-detune', '');
    assert.equal(Object.hasOwn(await draft(), 'detune'), false);
    assert.equal(await page.getAttribute('#mix-detune', 'placeholder'), '0');
    await page.setInputFiles('#file', {
      name: 'sound.json',
      mimeType: 'application/json',
      buffer: readFileSync(path),
    });
    await page.waitForFunction(() => document.querySelector('#mix-detune').value === '19');
    assert.deepEqual(await draft(), edited);
    await click('#part-sections summary');
    const n = edited.sections?.length ?? 0;
    await click('#part-sections > button');
    assert.equal((await draft()).sections.length, n + 1);
    await click('#part-sections .part:last-of-type .partLayers button:first-child');
    assert.equal((await draft()).sections[n].layers, 'bass bells');
    await click('#undo');
    await click('#undo');
    assert.deepEqual(await draft(), edited);
    await pick('landfall');
    await click('#instrument-bells summary');
    assert.match(await page.locator('#instrument-bells').innerText(), /written score|during drift/);
    await fit();
    assert.deepEqual(errors, []);
    console.log(
      label,
      'search, 5 edits while playing, undo, confirmation, reload, export/import, defaults and sections passed',
    );
    await page.close();
  }
} finally {
  await browser.close();
  host.httpServer.close();
}
