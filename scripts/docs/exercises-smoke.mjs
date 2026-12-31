// Run after npm run build:docs. Set DOCS_SHOTS to save the edited examples at phone width.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { pagesOf } from './links.mjs';

const cases = {
  async logic({ fill, press, check }) {
    await fill('Counts to open', '2');
    await press('Advance 1 s');
    await check(/Waiting for 1 more/);
    await press('Advance 1 s');
    await check(/Gate raised 3 m/);
  },
  async motion({ fill, check, box }) {
    await fill('Speed in m/s', '0.8');
    await check(/Idle \+ Walk/);
    assert.deepEqual(await box.locator('meter').evaluateAll((ms) => ms.map((m) => m.value)), [0.5, 0.5, 0]);
  },
  async screens({ choose, press, check }) {
    await check(/Add a Back/);
    await press('Add Back');
    await choose('List source', 'Empty live list');
    await check(/No stops/);
    await choose('List source', 'Live rows');
    await check(/way back · 3 stops/);
  },
  async languages({ choose, fill, check }) {
    await choose('Requested language', 'fr');
    await check(/first language fallback/);
    await choose('Requested language', 'es-MX');
    await fill('Trips', '2');
    await check(/2 viajes/);
  },
  async faces({ fill, check }) {
    await fill('Line', '');
    await check(/Enter a line/);
    await fill('Line', 'Moon');
    await fill('Reading speed', '2');
    await check(/4 cues/);
  },
  async game({ choose, check }) {
    await choose('Second road from Bay', 'Reuse east');
    await check(/already uses this exit/);
    await choose('Second road from Bay', 'Use south');
    await choose('Starts in', 'Ridge');
    await check(/Start in Ridge/);
  },
  async layers({ choose, fill, check, box }) {
    await check(/2 overlays/);
    await choose('Preview', 'Phone');
    await check(/1 overlay/);
    await fill('Rust amount (%)', '0');
    assert.equal(await box.locator('.current').innerText(), 'Steel');
    await fill('Rust amount (%)', '45');
    assert.equal(await box.locator('.current').innerText(), 'Rust 45%');
  },
  async ages({ fill, check, box }) {
    await fill('Year viewed', '1890');
    await check(/not there yet/);
    assert.ok(await box.locator('.house').isHidden());
    await fill('Year viewed', '2050');
    await fill('Upkeep', '10');
    await check(/150 years/);
  },
  async recording({ fill, check }) {
    await fill('Slow interval (ms)', '49');
    await check(/0 at 50/);
    await fill('Slow interval (ms)', '50');
    await check(/1 at 50/);
    await fill('Slow interval (ms)', '96');
    await fill('Slow frames', '6');
    await check(/p95 96 ms.*6 at 50/);
  },
};
const pages = pagesOf(JSON.parse(readFileSync('docs/site.json', 'utf8'))).filter((p) => p.exercise);
assert.deepEqual(pages.map((p) => p.exercise).sort(), Object.keys(cases).sort());
const shots = process.env.DOCS_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = await preview({
  configFile: false,
  build: { outDir: 'dist-demo' },
  preview: { host: '127.0.0.1', port: 0 },
});
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/docs/';
const browser = await chromium.launch();
const problems = [];
try {
  for (const width of [390, 320, 1280]) {
    const touch = width < 800;
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: touch,
      isMobile: touch,
      colorScheme: width === 390 ? 'light' : 'dark',
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => problems.push([page.url(), e.message]));
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push([page.url(), m.text()]);
    });
    const box = page.locator('[data-exercise]');
    const press = (name) => box.getByRole('button', { name, exact: true })[touch ? 'tap' : 'click']();
    const fill = (name, value) => box.getByLabel(name, { exact: true }).fill(value);
    const choose = (name, value) => box.getByRole('combobox', { name, exact: true }).selectOption(value);
    const check = async (re) => assert.match(await box.innerText(), re);
    const result = () => box.locator('output').innerText();
    for (const { name, exercise } of pages) {
      try {
        await page.goto(url + name + '.html');
        await press('Run on this page');
        const initial = await result();
        await cases[exercise]({ press, fill, choose, check, box });
        assert.notEqual(await result(), initial);
        assert.ok(
          await box.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          'overflow',
        );
        if (shots && width === 390)
          await box.screenshot({ path: join(shots, exercise + '.jpg'), quality: 90 });
        await press('Reset');
        assert.equal(await result(), initial);
        await press('Close example');
        assert.equal(await box.locator('output').count(), 0);
        console.log(width, exercise, 'passed');
      } catch (e) {
        console.error(width, name, e.message);
        problems.push([width, name, e.message]);
      }
    }
    await page.close();
  }
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
  await server.close();
}
