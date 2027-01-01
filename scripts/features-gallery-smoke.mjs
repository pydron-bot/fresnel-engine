// Run against the built site. The gallery must work without starting a scene or a GPU.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

import { resolve } from 'node:path';
const build = resolve(process.argv.find((s) => s.startsWith('--build='))?.slice(8) ?? 'dist-demo');
const server = await preview({ build: { outDir: build }, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  const errors = [],
    requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().includes('/quality/')) requests.push(r.url());
  });
  await page.goto(server.resolvedUrls.local[0] + 'features/index.html');
  assert.deepEqual(requests, []);
  const cards = page.locator('.fcard');
  await cards.first().waitFor();
  assert.ok(
    await cards
      .nth(1)
      .locator('h2')
      .evaluate((el) => el.getBoundingClientRect().bottom < innerHeight),
  );
  const extra = page.locator('.cat-more summary');
  await extra.tap();
  assert.equal(await page.locator('#trials a:visible').count(), 4);
  await extra.tap();
  const search = page.locator('.cat-filters input');
  await search.fill('clustered local');
  assert.ok(await cards.filter({ hasText: 'Clustered local lighting' }).first().isVisible());
  await search.fill('');
  assert.deepEqual(requests, []);
  await page.locator('summary', { hasText: 'Compare' }).tap();
  const entries = page.locator('.quality-gallery button');
  await entries.first().waitFor();
  assert.equal(requests.filter((url) => url.endsWith('.webp')).length, 0);
  const index = await page.evaluate(async () => (await fetch('../quality/index.json')).json());
  const labs = readdirSync(build + '/features').filter((name) =>
    existsSync(build + '/features/' + name + '/index.html'),
  );
  for (const name of labs) {
    const html = readFileSync(build + '/features/' + name + '/index.html', 'utf8');
    assert.equal(html.includes('name="quality-pictures"'), !!index[name], name + ' picture availability');
  }
  const count = await entries.count();
  if (process.argv.includes('--all')) assert.deepEqual(Object.keys(index).sort(), labs.sort());
  assert.equal(count, Object.keys(index).length, 'Every feature needs a report');
  if (Object.values(index).every((t) => t.phone.on.software)) {
    assert.equal(await page.locator('.quality-list table').count(), 0);
    assert.match(await page.locator('body').innerText(), /Not measured yet/);
  }
  const visited = new Set();
  let pictures = 0;
  for (let i = 0; i < count; i++) {
    const row = entries.nth(i);
    await row.tap();
    const dialog = page.locator('dialog.quality-view');
    await dialog.locator('.quality-pair').waitFor();
    const slug = await dialog
      .locator('img')
      .first()
      .evaluate((el) => new URL(el.src).pathname.split('/').at(-2));
    const tiers = index[slug];
    assert.ok(tiers, slug);
    const similar = ['low', 'medium', 'high', 'ultra'].every((tier) => tiers[tier].on.same);
    assert.equal(await dialog.locator('[data-more]').isVisible(), similar, slug);
    if (similar) {
      assert.equal(await dialog.locator('img[src]').count(), 1);
      assert.equal(await dialog.locator('img:visible').count(), 1);
      assert.match(await dialog.innerText(), /All five levels look similar/);
      if (process.env.ROADMAP_SHOTS && slug === 'rooms') {
        await dialog.locator('img[src]').evaluate((img) => img.decode());
        await page.waitForTimeout(500); // Let the touch highlight fade for the proof.
        await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/phone-similar.png' });
      }
      await dialog.locator('[data-more]').tap();
      await dialog.getByLabel('Left quality').waitFor();
    }
    assert.ok(!visited.has(slug), slug);
    visited.add(slug);
    assert.equal(Object.keys(tiers).length, 5);
    if (tiers.phone.on.software) {
      assert.match(await row.innerText(), /Software preview/);
      const counts = dialog.locator('[data-counts]');
      assert.match(await counts.innerText(), /Software preview/);
      assert.doesNotMatch(await counts.innerText(), /fps|frames per second|\bms\b/i);
      assert.equal(await counts.locator('tbody tr').count(), 5);
      for (const [i, tier] of Object.keys(tiers).entries()) {
        const frame = tiers[tier].on.frame;
        assert.ok(frame?.resolution && frame.backend);
        const values = await counts.locator('tbody tr').nth(i).innerText();
        assert.ok(values.includes(frame.resolution) && values.includes(frame.backend));
        assert.equal(tiers[tier].on.cpu, undefined);
        assert.equal(tiers[tier].on.gpu, undefined);
      }
      if (process.env.ROADMAP_SHOTS && ['burning', 'game-feel', 'rooms'].includes(slug)) {
        await dialog.locator('img').evaluateAll((images) => Promise.all(images.map((im) => im.decode())));
        await counts.scrollIntoViewIfNeeded();
        await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/phone-' + slug + '.png' });
      }
      if (tiers.phone.off) {
        await counts.getByLabel('Picture counts').selectOption('off');
        assert.ok((await counts.innerText()).includes(tiers.phone.off.frame.resolution));
      }
      assert.equal(await dialog.locator('[data-reference] table').count(), 0);
      assert.match(await dialog.locator('[data-reference]').innerText(), /Not measured yet/);
    } else {
      assert.equal(await dialog.locator('[data-reference] tbody tr').count(), 5);
    }
    const left = dialog.getByLabel('Left quality'),
      right = dialog.getByLabel('Right quality');
    if (slug === 'liquids' && !similar) {
      const zoom = dialog.locator('[data-zoom]');
      assert.equal(await zoom.innerText(), 'Zoom 4×');
      const images = dialog.locator('img');
      const origins = await images.evaluateAll(async (els) => {
        await Promise.all(els.map((e) => e.decode()));
        return els.map((e) => [e.style.transformOrigin, e.style.transform]);
      });
      assert.deepEqual(origins[0], origins[1]);
      assert.equal(origins[0][1], 'scale(4)');
      if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/phone-detail.png' });
      await zoom.tap();
      assert.equal(await zoom.innerText(), 'Zoom 1×');
    }
    if (tiers.phone.off) await right.selectOption('off');
    for (const [tier, pair] of Object.entries(tiers)) {
      await left.selectOption(tier);
      const loaded = await dialog.locator('img').evaluateAll((els) =>
        Promise.all(
          els.map(async (e) => {
            await e.decode();
            return [e.src.split('/').at(-1), e.naturalWidth, e.naturalHeight];
          }),
        ),
      );
      assert.equal(loaded[0][0], pair.on.picture);
      if (pair.off) assert.equal(loaded[1][0], pair.off.picture);
      assert.ok(loaded.every(([, w, h]) => w > 0 && w * 9 === h * 16));
      pictures += pair.off ? 2 : 1;
    }
    assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), slug + ' overflows');
    await dialog.getByRole('button', { name: 'Close', exact: true }).tap();
    await dialog.waitFor({ state: 'detached' });
  }
  assert.deepEqual(errors, []);
  console.log(count, 'galleries,', pictures, 'pictures decoded by touch');
} finally {
  await browser.close();
  server.httpServer.close();
}
