import { preview } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { launchGpuBrowser } from './headless-gpu.mjs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const server = process.env.BAY_BASE
  ? null
  : await preview({
      build: { outDir: process.env.BAY_DIST ?? '../dist-demo' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url() + ' ' + r.status());
  });
  await page.goto(process.env.BAY_BASE || server.resolvedUrls.local[0]);
  await page.waitForSelector('.rel-ver');
  const badge = await page.locator('.ver').textContent();
  assert.equal(badge, 'v' + version);
  assert.ok((await page.locator('.rel-ver').first().textContent()).includes(version));
  const cards = page.locator('#filmstrip button');
  assert.equal(await cards.count(), 7);
  // The front page's own links, and those of the milestones, which have a page to themselves.
  const history = await browser.newPage({ viewport: { width: 320, height: 844 } });
  await history.goto(new URL('milestones/index.html', page.url()).href);
  assert.ok(await history.evaluate(() => document.body.scrollWidth <= document.documentElement.clientWidth), 'milestones: overflow at 320');
  const milestones = await history.locator('.milestones a').evaluateAll((els) => els.map((a) => a.href));
  assert.ok(milestones.length > 100);
  await history.close();
  const links = [...milestones, ...(await page.locator('.wrap a').evaluateAll((els) => els.map((a) => a.href)))].map((url) => url.replace(/#.*$/, ''));
  const href = () => page.locator('#field-open').evaluate((a) => a.href);
  const first = await href();
  for (const width of [320, 390, 685, 852, 1152]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= document.documentElement.clientWidth),
      'overflow at ' + width,
    );
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/gallery-' + width + '.png' });
  }
  const games = page.locator('#games article');
  assert.equal(await games.count(), 4);
  const city = games.filter({ hasText: 'Curbside' });
  assert.equal(await city.locator('a:has(img)').getAttribute('href'), await city.locator('.btn.primary').getAttribute('href'));
  assert.equal(new URL(await city.locator('.btn.primary').evaluate(a => a.href)).searchParams.get('vehicle'), 'sports');
  for (const cover of await games.locator('img').all()) {
    await cover.scrollIntoViewIfNeeded();
    await cover.evaluate((img) => img.decode());
  }
  await page.locator('#field-guide').scrollIntoViewIfNeeded();
  const opened = new Set();
  for (let i = 0; i < 7; i++) {
    const current = await href();
    assert.ok(links.includes(current), current);
    opened.add(current);
    const active = page.locator('#filmstrip [aria-pressed=true]');
    assert.equal(await active.getAttribute('aria-label'), await page.locator('#field-title').textContent());
    await page.locator('#field-photo').evaluate((image) => image.decode());
    const guide = await page.locator('#field-docs').getAttribute('href');
    assert.ok(readFileSync('docs/roadmap/' + guide.split('/').pop(), 'utf8').length > 100);
    await page.tap('#field-next');
  }
  assert.equal(opened.size, 7);
  assert.equal(await href(), first);
  await page.tap('#field-prev');
  assert.notEqual(await href(), first);
  await cards.last().press('ArrowRight');
  assert.equal(await href(), first);
  await cards.nth(1).tap();
  assert.ok((await href()).includes('stop=moon'));
  for (const url of new Set(links)) {
    // A page of this repository is checked in the checkout: GitHub turns the build machines away now and then.
    const own = url.match(/^https:\/\/github\.com\/pydron-bot\/fresnel-engine\/blob\/main\/([^#?]+)/);
    if (own) {
      assert.ok(existsSync(decodeURIComponent(own[1])), url);
      continue;
    }
    const response = await page.request.get(url);
    assert.ok(response.ok(), url);
    await response.dispose();
  }
  // The HTML shell alone returns 200 even if tree shaking removed the editor bootstrap.
  const worlds = links.find((url) => url.includes('/studio/world.html?world=sample'));
  assert.ok(worlds);
  await page.goto(worlds);
  await page.waitForFunction(() => window.__world?.metrics.firstFrameMs > 0);
  await page.tap('#play');
  await page.waitForFunction(() => window.__world.play?.ready);
  assert.deepEqual(errors, []);
  console.log(badge, opened.size, 'scenes,', links.length, 'links, 5 viewport widths');
} finally {
  await browser.close();
  await server?.close();
}
