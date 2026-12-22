// The offline editions' real worker and registration, around two tiny releases:
// a downloaded release must start on the next launch, and never under another open window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { transformWithEsbuild } from 'vite';

const read = (path) => readFileSync(new URL('../examples/standalone/' + path, import.meta.url), 'utf8');
const register = (await transformWithEsbuild(read('register.ts'), 'register.ts')).code;
let release = 1;
const files = {
  'index.html': () => `<!doctype html><title>${release}</title><script type="module" src="./register.js"></script>`,
  'register.js': () => register,
  'sw.js': () =>
    read('sw.template.js')
      .replace('__GAME__', 'fixture')
      .replace('__REVISION__', String(release))
      .replace('__PRECACHE__', JSON.stringify(['index.html', 'register.js'])),
};
const server = createServer((req, res) => {
  const file = new URL(req.url, 'http://localhost').pathname.slice('/game/'.length);
  if (!files[file]) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(files[file]());
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/game/index.html?play=1`;
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  let loads = 0;
  page.on('load', () => loads++);
  const downloaded = () => page.waitForFunction(() => document.documentElement.dataset.update === 'ready');
  const shows = (n) => page.waitForFunction((n) => document.title === n, String(n), { timeout: 10000 });

  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller && document.documentElement.dataset.offline === 'ready');
  assert.equal(loads, 1, 'a first install must not reload the page');

  release = 2;
  await page.reload();
  await downloaded();
  assert.equal(await page.title(), '1', 'a release that arrives during play waits');
  await page.reload();
  await shows(2);
  assert.equal(page.url(), url);
  await page.waitForTimeout(500);
  assert.equal(loads, 4, 'the switch reloads once');

  release = 3;
  await page.reload();
  await downloaded();
  const other = await context.newPage();
  await other.goto(url);
  await page.waitForTimeout(500);
  assert.equal(await page.title(), '2');
  assert.equal(await other.title(), '2', 'no switch while another window is open');
  await other.close();
  await page.reload();
  await shows(3);
  console.log('Offline update passed: next launch switches once, other windows are left alone');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
