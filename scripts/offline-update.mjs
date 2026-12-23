// The real worker and registration of fresnel-engine/offline, around a few tiny releases: a release that has been
// downloaded opens on the next launch, whatever the browser does with its workers, and an open window keeps its files.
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
let broken = false; // the release's level can't be downloaded
let online = true;
const files = {
  'index.html': () => `<!doctype html><title>${release}</title><script type="module" src="./register.js"></script>`,
  'register.js': () => register,
  'level.txt': () => (broken ? null : `level ${release}`),
  // A worker that the page starts reads the page's release too.
  'crew.js': () => `onmessage = async () => postMessage(await (await fetch('./level.txt')).text());`,
  'sw.js': () => offlineWorkerSource({ id: 'fixture', revision: String(release), files: ['index.html', 'register.js', 'level.txt', 'crew.js'] }),
};
const server = createServer((req, res) => {
  const file = new URL(req.url, 'http://localhost').pathname.slice('/game/'.length);
  const body = online && files[file]?.();
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'text/html', 'Cache-Control': 'no-cache' }).end(body);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/game/index.html?play=1`;
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  let loads = 0;
  page.on('load', () => loads++);
  const offline = (page) => page.waitForFunction(() => navigator.serviceWorker.controller && document.documentElement.dataset.offline === 'ready');
  const updated = (page) => page.waitForFunction(() => document.documentElement.dataset.update === 'ready');
  const level = (page) => page.evaluate(async () => (await fetch('./level.txt')).text());
  const crew = (page) =>
    page.evaluate(() => new Promise((done, fail) => {
      const worker = new Worker('./crew.js');
      worker.onmessage = (event) => done(event.data);
      worker.onerror = () => fail(Error('the worker did not start'));
      worker.postMessage(0);
    }));
  const plays = async (page, n) => {
    assert.equal(await page.title(), String(n));
    assert.equal(await level(page), `level ${n}`);
    assert.equal(await crew(page), `level ${n}`);
  };
  const workers = (page) => page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return { waiting: !!r.waiting, installing: !!r.installing };
  });
  const releases = (page) => page.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith('fresnel-fixture:')).map((key) => key.split(':').at(-1)).sort());

  await page.goto(url);
  await offline(page);
  assert.equal(loads, 1, 'a first install must not reload the page');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.update), undefined);

  release = 2;
  await page.reload();
  await updated(page);
  await plays(page, 1); // what arrives during play waits
  await page.reload();
  await offline(page);
  await plays(page, 2);
  assert.equal(page.url(), url);
  assert.equal((await workers(page)).waiting, true, 'the browser has not let the new worker in, and it does not matter');
  await page.waitForTimeout(300);
  assert.equal(loads, 3, 'and nothing had to be loaded twice');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.update), undefined, 'this is the newest release');

  // Two windows, two releases: each keeps its own files.
  release = 3;
  await page.reload();
  await updated(page);
  const other = await context.newPage();
  await other.goto(url);
  await offline(other);
  await plays(other, 3);
  await plays(page, 2);

  // The release of an open window is published again, and its download fails: the window still has its files.
  release = 2;
  broken = true;
  const failed = other.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    const found = new Promise((done) => r.addEventListener('updatefound', () => {
      const worker = r.installing;
      worker.addEventListener('statechange', () => worker.state === 'redundant' && done('failed'));
    }));
    r.update().catch(() => {});
    return found;
  });
  assert.equal(await failed, 'failed');
  await plays(page, 2);
  await other.reload();
  await plays(other, 3);
  // Then it arrives: a roll back.
  broken = false;
  await other.reload();
  await updated(other);
  await other.reload();
  await offline(other);
  await plays(other, 2);
  await other.close();

  // The browser lets a new worker in under an open game, sooner or later: the game keeps its files.
  release = 4;
  await page.reload();
  await updated(page);
  const before = loads;
  await page.evaluate(async () => {
    const waiting = (await navigator.serviceWorker.getRegistration()).waiting;
    const active = new Promise((done) => waiting.addEventListener('statechange', () => waiting.state === 'activated' && done()));
    waiting.postMessage('activate-update');
    await active;
  });
  await plays(page, 2);
  assert.equal(loads, before);

  // Without a network, and with nothing left of the releases before.
  online = false;
  await context.setOffline(true);
  await page.reload();
  await plays(page, 4);
  await context.setOffline(false);
  online = true;
  release = 5;
  await page.reload();
  await updated(page);
  await page.goto('about:blank');
  const last = await context.newPage();
  await last.waitForTimeout(1500);
  await last.goto(url);
  await offline(last);
  await plays(last, 5);
  assert.deepEqual(await releases(last), ['5']);
  console.log('Offline update passed: the next launch opens the newest release at once, every window keeps its own files');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
