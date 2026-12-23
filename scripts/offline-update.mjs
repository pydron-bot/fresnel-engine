// The real worker and registration of fresnel-engine/offline, around two tiny releases:
// a downloaded release must start on the next launch, even while another window is closing, and never under an open one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { transformWithEsbuild } from 'vite';

const compile = async (file) =>
  (await transformWithEsbuild(readFileSync(new URL('../src/offline/' + file, import.meta.url), 'utf8'), file, { sourcemap: false })).code;
const register = (await compile('install.ts')) + '\nvoid installOffline();';
const { offlineWorkerSource } = await import('data:text/javascript,' + encodeURIComponent(await compile('worker.ts')));
let release = 1;
const files = {
  'index.html': () => `<!doctype html><title>${release}</title><script type="module" src="./register.js"></script>`,
  'register.js': () => register,
  'sw.js': () => offlineWorkerSource({ id: 'fixture', revision: String(release), files: ['index.html', 'register.js'] }),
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

  // Another window that is just closing holds the switch up; it must not call it off until the launch after.
  release = 4;
  await page.reload();
  await downloaded();
  const closing = await context.newPage();
  await closing.route('**/register.js', (route) => route.abort()); // it only plays: it asks for nothing
  await closing.goto(url);
  await page.reload();
  await page.waitForTimeout(400);
  await closing.close();
  await shows(4);

  // However a stored release comes to take over, the page it takes over from has lost its files and starts again.
  release = 5;
  await page.reload();
  await downloaded();
  const before = loads;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).waiting.postMessage('activate-update'));
  await shows(5);
  await page.waitForTimeout(500);
  assert.equal(loads, before + 1, 'and only once');
  console.log('Offline update passed: next launch switches once, waits for a closing window, leaves an open one alone');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
