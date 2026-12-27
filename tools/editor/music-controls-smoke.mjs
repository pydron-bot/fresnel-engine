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
    assert.equal(await page.inputValue('#songSearch'), '');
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
    const slider = page.locator('#instrument-pad [aria-label="Brightness slider"]');
    await slider.evaluate((s) => {
      for (const value of ['1.1', '0.6', '0']) {
        s.value = value;
        s.dispatchEvent(new Event('input'));
      }
      s.dispatchEvent(new Event('change'));
    });
    assert.equal((await draft()).brightness, 0);
    await click('#undo');
    assert.equal((await draft()).brightness, 1.4);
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
    assert.equal(
      await page.evaluate(() => document.activeElement.getAttribute('aria-label')),
      'Section ' + (n + 1),
    );
    await click('#part-sections .part:last-of-type .partLayers button:first-child');
    assert.equal((await draft()).sections[n].layers, 'bass bells');
    await click('#undo');
    await click('#undo');
    assert.deepEqual(await draft(), edited);
    await pick('landfall');
    await click('#instrument-bells summary');
    assert.match(await page.locator('#instrument-bells').innerText(), /written score|during drift/);
    await fit();
    await page.selectOption('#preset', '1');
    await page.waitForSelector('#preset:not([aria-busy])');
    assert.equal((await draft()).name, 'Night Ferry');
    const row = page.locator('.se-seq-row').first();
    const step = row.locator('.se-cell').nth(1);
    for (const [field, value] of [
      ['level', '0.33'],
      ['pan', '0.4'],
    ]) {
      const before = await step.textContent();
      await row.locator('[aria-label="Drum 1 ' + field + '"]').fill(value);
      await step[touch ? 'tap' : 'click']();
      assert.notEqual(await step.textContent(), before, 'first tap lost after ' + field);
      assert.equal((await draft()).drumTracks[0][field], Number(value));
    }
    await edit('[aria-label="Drum 1 level"]', '');
    assert.equal(await page.inputValue('[aria-label="Drum 1 level"]'), '0.33');
    await click('#instrument-drums summary');
    await page.fill('#mix-drums', '1.5');
    const before = await step.textContent();
    await step[touch ? 'tap' : 'click']();
    assert.notEqual(await step.textContent(), before, 'first step lost after mix edit');
    assert.equal((await draft()).drums, 1.5);
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot('steps');
    for (const b of await row.locator('.se-seq-r button').all()) assert.ok((await b.boundingBox()).width >= 40);
    const missing = page.locator('.se-chip:not(.on)');
    const count = await missing.count();
    for (let i = 0; i < count; i++) await missing.first()[touch ? 'tap' : 'click']();
    assert.equal((await draft()).score[0].layers.split(' ').length, await page.locator('.se-chip').count());
    assert.ok((await draft()).score[0].layers.includes('crash'));
    await click('.se-tab:nth-child(2)');
    await click('.se-lane:text-is("Bells")');
    assert.equal(await page.textContent('.se-lane.sel'), 'Bells');
    await edit('#tempo', '78');
    await click('[title="Play this section over and over"]');
    await click('#instrument-track summary');
    await edit('#mix-key', 'Am');
    assert.equal((await draft()).key, 'A minor');
    await edit('#mix-key', 'H Minor');
    assert.equal(await page.inputValue('#mix-key'), 'A minor');
    assert.equal(await page.getAttribute('#mix-key', 'aria-invalid'), 'true');
    assert.match(await page.textContent('.mp-play'), /Stop/);
    await edit('#mix-key', 'B Minor');
    await edit('#mix-scoreThenLayers', 'bells unknown');
    assert.equal(await page.getAttribute('#mix-scoreThenLayers', 'aria-invalid'), 'true');
    await edit('#mix-scoreThenLayers', 'bells');
    await click('#instrument-track .partLayers button:text-is("pad")');
    assert.equal((await draft()).scoreThenLayers, 'bells pad');
    await page.waitForFunction(() => document.querySelector('.mp-now').innerText.includes('looping · bar 2'));
    const bar = async () => Number(/bar (\d+)/.exec(await page.textContent('.mp-now'))?.[1]);
    const at = await bar();
    await edit('#mix-level', '0.6');
    assert.ok(at >= 2 && (await bar()) >= at, 'live edit rewound playback');
    await click('#undo');
    assert.match(await page.textContent('.mp-now'), /looping/);
    assert.equal(await page.textContent('.se-tab.sel'), 'B');
    assert.equal(await page.textContent('.se-lane.sel'), 'Bells');
    assert.equal((await draft()).key, 'B minor');
    // Leaving a field with a tap: the tap counts, whatever the change redraws.
    await page.fill('.se-name', 'Verse');
    await click('.se-tabs .se-tab:first-child');
    assert.match(await page.textContent('.se-tab.sel'), /^(?!Verse)/, 'first tap lost after renaming a section');
    assert.ok((await draft()).form.split(' ').includes('Verse'));
    await page.waitForFunction(() => [...document.querySelectorAll('.se-tab')].some((b) => b.textContent === 'Verse'));
    await click('#undo');
    await click('#part-chords summary');
    if (!(await page.locator('#instrument-bass[open]').count())) await click('#instrument-bass summary');
    const chords = (await draft()).chords?.length ?? 0;
    await page.fill('#mix-pulse', '0.35');
    await click('#part-chords > button:text-is("Add chord")');
    assert.equal((await draft()).chords?.length, chords + 1, 'first tap lost after typing the pulse');
    assert.equal(await page.getAttribute('#part-overlays input >> nth=-1', 'placeholder'), '0.35');
    await click('#undo');
    await click('#undo');
    await page.fill('#tempo', '81');
    await page.locator('.se-head')[touch ? 'tap' : 'click']({ position: { x: 20, y: 10 } });
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.se-pop').count(), 1, 'a bar opened after typing the tempo must stay open');
    await page.keyboard.press('Escape');
    // The step sequencer by keyboard keeps its place.
    await page.locator('.se-seq-row').first().locator('.se-cell').nth(2).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    assert.match(await page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? ''), /^Step 3 /);
    await click('#undo');
    await click('#undo');
    // Text half typed in a row is safe while the music moves on to the next section.
    await click('.mp-play');
    await page.fill('#tempo', '300');
    await page.locator('#tempo').blur();
    const follow = page.locator('.se-follow input');
    if (!(await follow.isChecked())) await follow[touch ? 'tap' : 'click']();
    await click('.mp-play');
    const tab = await page.textContent('.se-tab.sel');
    await page.locator('[aria-label="Drum 1 level"]').focus();
    await page.fill('[aria-label="Drum 1 level"]', '0.4');
    await page.waitForFunction((t) => document.querySelector('.se-tab.sel').textContent !== t, tab);
    assert.equal(await page.inputValue('[aria-label="Drum 1 level"]'), '0.4', 'typing lost when the section changed');
    await page.locator('[aria-label="Drum 1 level"]').blur();
    assert.equal((await draft()).drumTracks[0].level, 0.4);
    await page.fill('#songSearch', 'bright works');
    await page.press('#songSearch', 'Enter');
    await page.waitForFunction(() => document.querySelector('#songSearch').value === '');
    assert.equal((await draft()).name, original.name);
    assert.match(await page.textContent('.mp-play'), /Stop/);
    await click('.mp-play');
    const heading = page.locator('#instrument-track summary');
    await heading.focus();
    await page.keyboard.press('Space');
    assert.match(await page.textContent('.mp-play'), /Listen/);
    // A slider has no undo of its own, and a drag that comes back or turns into a scroll changes nothing.
    await page.evaluate(() => document.querySelectorAll('aside details').forEach((d) => (d.open = true)));
    const vibrato = page.locator('[aria-label="Pad vibrato slider"]');
    const plain = await draft();
    await vibrato.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal((await draft()).vibrato, 0.05);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await draft(), plain, 'undo from a slider');
    assert.equal(
      await page.evaluate(() => document.activeElement.getAttribute('aria-label')),
      'Pad vibrato slider',
      'undo keeps the keyboard on the slider',
    );
    await vibrato.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const box = await vibrato.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    if (touch) {
      const cdp = await page.context().newCDPSession(page);
      const finger = (type, dy) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] });
      await finger('touchStart', 0);
      for (let i = 1; i <= 6; i++) await finger('touchMove', -i * 20);
      await finger('touchEnd');
    } else {
      await page.mouse.move(box.x + 8, y);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 3 });
      await page.mouse.move(box.x + 8, y, { steps: 3 });
      await page.mouse.up();
    }
    await page.waitForFunction(() => document.querySelector('#mix-vibrato').value === '');
    await edit('#mix-detune', '7');
    assert.deepEqual(await draft(), { ...plain, detune: 7 }, 'a slider only brushed must not be saved');
    // Text the reader would refuse goes back with the reason beside its field.
    const figure = page.locator('#part-overlays label:has-text("Ostinato") input').first();
    await figure.fill('1 q');
    await figure.blur();
    assert.equal(await figure.inputValue(), plain.overlays?.ostinato ?? '');
    assert.match(await page.textContent('#part-overlays .field-warning:not([hidden])'), /numbers, dots/);
    await pick('landfall');
    await page.locator('.se-head')[touch ? 'tap' : 'click']({ position: { x: 20, y: 10 } });
    await page.fill('[data-item="score-bar.beat"] input', 'nosuch');
    await page.keyboard.press('Enter');
    assert.match(await page.textContent('.se-pop .field-warning:not([hidden])'), /No beat is called/);
    await page.keyboard.press('Escape');
    await page.fill('.se-name', 'Verse');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.se-tab').textContent === 'Verse');
    await click('#undo');
    // Undo from a free mood back to its score starts the score, not after the chord under way.
    if (!(await draft()).chords?.length) await click('#part-chords > button:text-is("Add chord")');
    await click('.mp-play');
    await click('#part-chords > button:text-is("Use palette without score")');
    await page.waitForFunction(() => /^chord 1/.test(document.querySelector('.mp-now').textContent));
    await click('#undo');
    await page.waitForFunction(() => /^bar 1 of \d+ · intro/.test(document.querySelector('.mp-now').textContent), null, {
      timeout: 3000,
    });
    await click('.mp-play');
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
