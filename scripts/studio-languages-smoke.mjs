import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({
  optimizeDeps: { entries: ['studio/languages.html'] },
  server: { host: '127.0.0.1', hmr: false, port: 0 },
  logLevel: 'error',
});
let browser;
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1180, height: 720 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(15000);
  await page.goto(server.resolvedUrls.local[0] + 'studio/languages.html');
  const shot = async (name) => {
    if (out) await page.screenshot({ path: join(out, name + '.png'), fullPage: true });
  };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const open = async (file) => {
    const chooser = page.waitForEvent('filechooser');
    await button('Open file').tap();
    await (await chooser).setFiles(file);
  };
  const save = async (name) => {
    const download = page.waitForEvent('download');
    await button(name).tap();
    return readFileSync(await (await download).path(), 'utf8');
  };
  await button('example.count').tap();
  await page.selectOption('#locale', 'en');
  await page.fill('#count', '1');
  assert.equal(await page.innerText('#sentence'), '1 word');
  await page.fill('#count', '1250');
  assert.equal(await page.innerText('#sentence'), '1,250 words');
  await shot('plurals');
  await page.getByLabel('en · one').fill('');
  assert.match(await page.innerText('#errors'), /Missing one/);
  await button('Undo').tap();
  assert.equal(await page.innerText('#errors'), '');
  const file = process.argv[2] ? resolve(process.argv[2], 'game/UI/words.mo-words.json') : null;
  if (file) {
    await open(file);
    await page.locator('#source', { hasText: 'Mơ' }).waitFor();
    const d = JSON.parse(readFileSync(file, 'utf8'));
    const expected = new Map(d.learnWords.map((w) => ['word.' + w.id, w.vi]));
    for (const line of d.lines) {
      expected.set('line.' + line.id, line.vi);
      line.parts.forEach((s, i) => expected.set('line.' + line.id + '.' + (i + 1), s.vi));
    }
    const csv = await save('Export CSV');
    const csvFile = (text) => ({ name: 'review.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await open(csvFile(csv.replace(d.learnWords[0].vi, 'changed')));
    await page.locator('#errors', { hasText: 'Original table kept' }).waitFor();
    await open(csvFile(csv));
    await page.locator('#errors:empty').waitFor({ state: 'attached' });
    const t = JSON.parse(await save('Save JSON'));
    assert.equal(Object.keys(t.lines).length, expected.size);
    for (const [k, v] of expected) assert.equal(t.lines[k].vi, v);
    assert.ok(await page.locator('textarea[lang=vi]').evaluate((field) => field.readOnly));
    console.log(
      'Checked Vietnamese across JSON and CSV',
      expected.size,
      'entries, rejected an edited source',
    );
  }
  await button('line.grandma_loves_ella').tap();
  await page.setViewportSize({ width: 390, height: 740 });
  await page.selectOption('#locale', 'vi');
  await shot('vi-phone');
  await page.selectOption('#locale', 'en');
  const initial = (await page.locator('#sentence').boundingBox()).height;
  const line = 'Grandma loves you. '.repeat(9);
  await page.locator('textarea[lang=en]').fill(line);
  assert.ok((await page.locator('#sentence').boundingBox()).height > initial);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('Count, checks, undo and expanding touch preview passed');
} finally {
  await browser?.close();
  await server.close();
}
