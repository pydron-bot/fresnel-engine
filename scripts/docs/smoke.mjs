// The built documentation in a browser: every page on a phone, some on other screens, then the menu, search, code,
// a page without JavaScript and pages offline. `npm run test:docs` builds first. DOCS_SHOTS=folder keeps pictures.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { pagesOf } from './links.mjs';

const site = JSON.parse(readFileSync('docs/site.json', 'utf8'));
const pages = pagesOf(site);
const shots = process.env.DOCS_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const packed = gzipSync(readFileSync('dist-demo/docs/search.json')).length;
assert.ok(packed <= 60 * 1024, `search.json is ${packed} bytes packed; keep it under 60 KiB`);
const words = gzipSync(readFileSync('dist-demo/docs/words.json')).length;
assert.ok(words <= 90 * 1024, `words.json is ${words} bytes packed; keep it under 90 KiB`);

const server = await preview({
  configFile: false,
  build: { outDir: 'dist-demo' },
  preview: { host: '127.0.0.1', port: 0 },
});
const url = `http://127.0.0.1:${server.httpServer.address().port}/docs/`;
const browser = await chromium.launch();
const problems = [];

const SIZES = {
  phone: { width: 390, height: 844 },
  small: { width: 320, height: 568 },
  sideways: { width: 740, height: 355 },
  desktop: { width: 1280, height: 800 },
};
async function open(size, colorScheme = 'light', options = {}) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    colorScheme,
    hasTouch: size !== 'desktop',
    isMobile: size !== 'desktop',
    deviceScaleFactor: shots ? 2 : 1,
    serviceWorkers: 'block',
    ...options,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${page.url()}: ${error.message}`));
  page.on('response', (answer) => {
    // Another part of the site may not be built beside this one.
    if (answer.status() >= 400 && answer.url().startsWith(url)) problems.push(`${page.url()}: ${answer.url()} answers ${answer.status()}`);
  });
  return page;
}
async function keep(page, name, at) {
  if (!shots) return;
  if (at !== undefined) await page.evaluate((to) => (typeof to === 'number' ? scrollTo(0, to) : document.querySelector(to).scrollIntoView({ block: 'center' })), at);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, name + '.png') });
}

/** Everything a reader could trip over in a page at this size. */
const faults = (touch) => {
  const out = [];
  const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (wide > 0) {
    const guilty = [...document.querySelectorAll('article *')].find((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('pre, .table'));
    out.push(`moves sideways by ${wide} px (${guilty?.outerHTML.slice(0, 90)})`);
  }
  if (document.querySelectorAll('h1').length !== 1) out.push('needs one h1');
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length) out.push(`the same id twice: ${twice}`);
  for (const image of document.images) if (image.complete && !image.naturalWidth) out.push(`picture missing: ${image.src}`);
  for (const cell of document.querySelectorAll('.wide td')) if (cell.childNodes.length !== 1) out.push(`a cell in pieces: ${cell.textContent.slice(0, 30)}`);
  // A short name in a table stays in one piece.
  for (const code of document.querySelectorAll('td code'))
    if (/^[\w.]{1,16}$/.test(code.textContent) && code.getClientRects().length > 1) out.push(`a name broken in a table: ${code.textContent}`);
  if (touch)
    for (const control of document.querySelectorAll(
      '.top a, .where a, .links a, .card, .contents a, .contents summary, .uses a, .uses summary, .tools a, .steps a, .doors a, .list a, .code button',
    )) {
      const box = control.getBoundingClientRect();
      if (box.width && (box.height < 43.5 || box.width < 43.5)) out.push(`${control.textContent.trim().slice(0, 30)} is ${Math.round(box.width)}×${Math.round(box.height)} px`);
    }
  return out;
};
async function look(page, name, size) {
  await page.goto(url + name + '.html');
  for (const fault of await page.evaluate(faults, size !== 'desktop')) problems.push(`${name} at ${SIZES[size].width} px: ${fault}`);
}

try {
  const phone = await open('phone');
  for (const { name } of [{ name: 'index' }, ...pages]) await look(phone, name, 'phone');

  // One look at the front page on a phone says where to begin: the three ways in stand whole on the first screen.
  await phone.goto(url);
  const doors = await phone.locator('.door').all();
  assert.equal(doors.length, 3);
  for (const door of doors) {
    const { y, height } = await door.boundingBox();
    assert.ok(y + height <= SIZES.phone.height, `“${await door.locator('b').textContent()}” ends at ${Math.round(y + height)} px`);
  }
  await keep(phone, 'index-phone-first-screen');

  // Every kind of page on the other screens, in light and in dark.
  const samples = ['index', 'rigid-bodies', 'architecture', 'hud-and-menus', 'moving-from-6', 'rendering-modules'];
  for (const size of ['small', 'sideways', 'desktop'])
    for (const colour of ['light', 'dark']) {
      const page = await open(size, colour);
      for (const name of samples) {
        await look(page, name, size);
        await keep(page, `${name}-${size}-${colour}`);
      }
      await page.context().close();
    }
  if (shots)
    for (const colour of ['light', 'dark']) {
      const page = await open('phone', colour);
      for (const name of samples) {
        await look(page, name, 'phone');
        await keep(page, `${name}-phone-${colour}`);
        await keep(page, `${name}-phone-${colour}-further`, 1500);
      }
      // Tables, a drawing, pictures, the end of a page, and a page with rows of links.
      for (const [name, at] of [['rigid-bodies', '.table'], ['moving-from-6', '.wide tr:nth-child(3)'], ['trees', '.wide tr:nth-child(2)'], ['trees', '.shots'], ['architecture', '.drawing'], ['rigid-bodies', 'article > footer'], ['checks', '.wide'], ['storm-rescue', 'article h2'], ['curbside-places', '.wide']]) {
        await look(page, name, 'phone');
        await keep(page, `${name}-phone-${colour}-${at.replace(/\W+/g, '')}`, at);
      }
      await page.context().close();
    }

  // Menu.
  await phone.goto(url + 'rigid-bodies.html');
  await phone.locator('.menu-button').tap();
  await phone.locator('#menu [aria-current]').waitFor({ state: 'visible' });
  const current = await phone.locator('#menu [aria-current]').boundingBox();
  assert.ok(current && current.y > 0 && current.y < SIZES.phone.height, 'the menu opens at the page being read');
  assert.ok(current.height > 43.5, `the rows of the menu are ${current.height} px high`);
  assert.ok(await phone.evaluate(() => document.querySelector('#menu').contains(document.activeElement)), 'the menu holds the focus');
  await keep(phone, 'menu-phone-light');
  await phone.keyboard.press('Escape');
  assert.equal(await phone.locator('.menu-button').getAttribute('aria-expanded'), 'false');
  await phone.locator('.menu-button').tap();
  await phone.locator('#menu a', { hasText: 'Things that break' }).tap();
  await phone.waitForURL('**/things-that-break.html');

  // The name of the page takes the place of the brand once its title has gone.
  await phone.evaluate(() => scrollTo(0, 900));
  await phone.locator('.here').waitFor({ state: 'visible' });
  assert.equal(await phone.locator('.here').textContent(), 'Things that break');

  // Search finds a guide by a word and an export by its name.
  const search = async (page, words) => {
    if (!(await page.locator('#search').isVisible())) await page.locator('.search-button').click();
    await page.locator('#search input').fill(words);
    await page.locator('.found li, .count:text("Nothing")').first().waitFor();
    return page.locator('.found a').first();
  };
  assert.match(await (await search(phone, 'joints')).textContent(), /joints/i);
  await keep(phone, 'search-phone-light');
  await (await search(phone, 'wind')).waitFor();
  assert.match(await (await search(phone, 'playground')).textContent(), /playground/, 'a word in the text of a page');
  assert.match(await (await search(phone, 'PhysicsWorld')).textContent(), /PhysicsWorld/);
  assert.match(await phone.locator('.found a').first().getAttribute('href'), /learn\/index\.html#experimental\/PhysicsWorld$/);
  // What people type who know another engine, ask a question or miss a letter.
  for (const [asked, page] of [['raycast', 'rigid-bodies'], ['pathfinding', 'navigation'], ['Joystick', 'hud-and-menus'], ['multipalyer', 'several-players'], ['animations', 'animation'], ['unity', 'from-unity-or-godot'], ['house', 'buildings']])
    assert.equal(await (await search(phone, asked)).getAttribute('href'), `./${page}.html`, asked);
  // In code or in Studio? Both lessons are among the first three answers, in any order.
  await search(phone, 'how do I add a car');
  const cars = (await phone.locator('.found a').evaluateAll((all) => all.map((one) => one.getAttribute('href')))).slice(0, 3);
  for (const page of ['night-round-4', 'first-studio-game']) assert.ok(cars.includes(`./${page}.html`), `${page} is not in ${cars}`);
  await phone.locator('#search input').fill('xyzzyq');
  await phone.locator('.count', { hasText: 'Nothing' }).waitFor();
  await phone.locator('#search input').fill('gold rush');
  await phone.locator('.found a').first().waitFor();
  await phone.keyboard.press('Enter');
  await phone.waitForURL('**/gold-rush.html*');

  // Copy and wrap.
  const desk = await open('desktop', 'dark', { permissions: ['clipboard-read', 'clipboard-write'] });
  await desk.goto(url + 'rigid-bodies.html');
  const code = desk.locator('figure.code').first();
  await code.getByRole('button', { name: 'Copy' }).click();
  await code.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal(await desk.evaluate(() => navigator.clipboard.readText()), await code.locator('pre').textContent());
  await code.getByRole('button', { name: 'Wrap' }).click();
  await desk.reload();
  assert.equal(await desk.locator('figure.code button', { hasText: 'Wrap' }).first().getAttribute('aria-pressed'), 'true', 'wrap is remembered');
  assert.equal(await desk.locator('figure.code pre').first().evaluate((e) => e.scrollWidth - e.clientWidth), 0);
  await desk.keyboard.press('/');
  await search(desk, 'contact');
  await keep(desk, 'search-desktop-dark');
  await desk.keyboard.press('Escape');

  // Next and previous lead through the menu's order.
  const at = pages.findIndex((page) => page.name === 'rigid-bodies');
  await desk.locator('.steps .next').click();
  await desk.waitForURL(`**/${pages[at + 1].name}.html`);
  await desk.locator('.steps .back').click();
  await desk.waitForURL('**/rigid-bodies.html');

  // The reader's own choice of colours stands against the device's.
  await desk.locator('.light select').selectOption('light');
  await desk.reload();
  assert.equal(await desk.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(255, 255, 255)');

  // Paper is white, also from a dark screen, and shows long lines of code whole.
  await desk.locator('.light select').selectOption('dark');
  await desk.emulateMedia({ media: 'print' });
  assert.equal(await desk.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(255, 255, 255)');
  assert.equal(await desk.locator('.top').isVisible(), false);
  assert.equal(await desk.locator('pre').first().evaluate((e) => getComputedStyle(e).whiteSpaceCollapse + getComputedStyle(e).textWrapMode), 'preservewrap');

  // Without JavaScript the page reads, the menu opens and Search leads to the list of pages.
  const plain = await open('phone', 'light', { javaScriptEnabled: false });
  await plain.goto(url + 'rigid-bodies.html');
  assert.ok((await plain.locator('article').innerText()).length > 4000);
  await plain.locator('.menu-button').tap();
  await plain.locator('#menu a', { hasText: 'Animation' }).first().waitFor({ state: 'visible' });
  await keep(plain, 'menu-phone-without-javascript');
  await plain.locator('#menu .close').tap();
  await plain.locator('.search-button').tap();
  await plain.waitForURL('**/index.html');
  assert.ok((await plain.locator('.list a').count()) >= pages.length);

  // Offline: pages nobody has opened, and search.
  const away = await open('phone', 'light', { serviceWorkers: 'allow' });
  await away.goto(url);
  await away.locator('#network', { hasText: 'Saved offline' }).waitFor({ state: 'attached', timeout: 60_000 });
  await away.evaluate(() => navigator.serviceWorker.ready);
  await away.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async (key) => (await (await caches.open(key)).keys()).length))).some((n) => n > 25), undefined, { timeout: 60_000 });
  await away.reload();
  await away.context().setOffline(true);
  for (const name of ['animation', 'checks', 'curbside-places']) {
    await away.goto(url + name + '.html');
    assert.ok((await away.locator('article').innerText()).length > 1500, name + ' reads offline');
  }
  assert.match(await (await search(away, 'EngineLoop')).textContent(), /EngineLoop/);
  // No example has been opened in this context. The animator should be available on a first offline read.
  await away.goto(url + 'blend-walk.html');
  const example = away.locator('[data-exercise]');
  await example.getByRole('button', { name: 'Run on this page' }).tap();
  await example.getByLabel('Speed in m/s').fill('0.8');
  assert.match(await example.locator('output').innerText(), /Idle \+ Walk/);
  await away.context().setOffline(false);

  assert.equal(problems.length, 0, 'the problems listed here');
  const heaviest = Math.max(...pages.map((page) => statSync(`dist-demo/docs/${page.name}.html`).size));
  console.log(`Documentation: ${pages.length} pages, search index ${packed} bytes packed, heaviest page ${heaviest} bytes. Phone, small phone, sideways, desktop, light, dark, menu, search, copy, wrap, print, no JavaScript and offline passed.`);
} finally {
  if (problems.length) console.error(problems.join('\n'));
  await browser.close();
  await server.close();
}
