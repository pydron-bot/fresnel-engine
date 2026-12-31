// Run against the built site. The gallery must work without starting a scene or a GPU.
import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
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
  await page.locator('summary', { hasText: 'Compare costs' }).tap();
  const entries = page.locator('.quality-list tbody tr');
  await entries.first().waitFor();
  assert.equal(requests.filter((url) => url.endsWith('.webp')).length, 0);
  const index = await page.evaluate(async () => (await fetch('../quality/index.json')).json());
  const count = await entries.count();
  assert.equal(count, Object.keys(index).length, 'Every feature needs a report');
  const visited = new Set();
  let pictures = 0;
  for (let i = 0; i < count; i++) {
    const row = entries.nth(i);
    await row.locator('button').tap();
    const dialog = page.locator('dialog.quality-view');
    await dialog.locator('[data-reference] tbody').waitFor();
    assert.equal(await dialog.locator('[data-reference] tbody tr').count(), 5);
    const slug = await dialog
      .locator('img')
      .first()
      .evaluate((el) => new URL(el.src).pathname.split('/').at(-2));
    const tiers = index[slug];
    assert.ok(tiers, slug);
    assert.ok(!visited.has(slug), slug);
    visited.add(slug);
    assert.equal(Object.keys(tiers).length, 5);
    if (tiers.phone.on.software) {
      assert.match(await row.innerText(), /Software preview/);
      assert.equal((await row.locator('td').allTextContents()).join(''), '');
      assert.equal((await dialog.locator('[data-reference] td').allTextContents()).join(''), '');
    }
    const left = dialog.getByLabel('Left quality'),
      right = dialog.getByLabel('Right quality');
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
