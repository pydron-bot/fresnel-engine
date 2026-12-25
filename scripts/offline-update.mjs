// The real worker and registration of fresnel-engine/offline, around a few tiny releases: a release that has been
// downloaded opens on the next launch, whatever the browser does with its workers, and an open window keeps its files.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'vite';

const compile = async (file) => {
  const entry = fileURLToPath(new URL('../src/offline/' + file, import.meta.url));
  const [{ output }] = await build({ configFile: false, logLevel: 'error', build: { write: false, minify: false, lib: { entry, formats: ['es'] } } });
  return output[0].code;
};
const register = (await compile('install.ts')) + '\nvoid installOffline({ onChange: (status) => (window.offline = status) });';
const { offlineWorkerSource } = await import('data:text/javascript,' + encodeURIComponent(await compile('worker.ts')));
let release = 1;
let broken = false; // the release's level can't be downloaded
let online = true;
const asked = {}; // how often each file was fetched
const files = {
  'index.html': () => `<!doctype html><title>${release}</title><script type="module" src="./register.js"></script>`,
  'register.js': () => register,
  'level.txt': () => (broken ? null : `level ${release}`),
  // A worker that the page starts reads the page's release too.
  'crew.js': () => `onmessage = async () => postMessage(await (await fetch('./level.txt')).text());`,
  'sw.js': () => offlineWorkerSource({ id: 'fixture', revision: String(release), files: ['index.html', 'register.js', 'level.txt', 'crew.js'], sizes: [90, 9000, 7, 80] }),
};
const server = createServer((req, res) => {
  const file = new URL(req.url, 'http://localhost').pathname.slice('/game/'.length);
  const body = online && files[file]?.();
  asked[file] = (asked[file] ?? 0) + 1;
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
  await context.close();

  // A first download that breaks off goes on where it stopped: at once when the network is back, or at the next visit.
  release = 6;
  const later = await browser.newContext();
  later.setDefaultTimeout(10000);
  const visitor = await later.newPage();
  const isState = (page, wanted) => page.waitForFunction((wanted) => document.documentElement.dataset.offline === wanted, wanted);
  broken = true;
  await visitor.goto(url);
  await isState(visitor, 'unavailable');
  assert.deepEqual(await releases(visitor), ['6'], 'what did arrive is kept');
  broken = false;
  const crewBefore = asked['crew.js'];
  const wait = visitor.waitForFunction(() => document.documentElement.dataset.offline === 'ready');
  await visitor.evaluate(() => window.dispatchEvent(new Event('online')));
  await wait;
  assert.equal(asked['crew.js'], crewBefore, 'a file that had arrived was fetched again');
  await visitor.reload();
  await offline(visitor);
  await plays(visitor, 6);

  // Something else deletes one of the files: it is fetched again at the next launch.
  const drop = () =>
    visitor.evaluate(async () => {
      const key = (await caches.keys()).find((key) => key.startsWith('fresnel-fixture:'));
      await (await caches.open(key)).delete(new URL('./level.txt', location.href).href);
      return key;
    });
  const there = (key) => visitor.evaluate(async (key) => !!(await (await caches.open(key)).match(new URL('./level.txt', location.href).href)), key);
  const key = await drop();
  await visitor.reload();
  await visitor.waitForFunction(async (key) => !!(await (await caches.open(key)).match(new URL('./level.txt', location.href).href)), key);
  await isState(visitor, 'ready');
  // Not when it can't be: the page says so. Nor from another release's files, which would mix two games.
  await drop();
  broken = true;
  await visitor.reload();
  await isState(visitor, 'unavailable');
  broken = false;
  release = 7;
  await visitor.reload();
  await updated(visitor);
  assert.equal(await there(key), false);
  await visitor.reload();
  await isState(visitor, 'ready');
  await visitor.waitForFunction(() => window.offline.size === 9177 && window.offline.stored === 9177);
  await plays(visitor, 7);
  await later.close();

  // No space: the page says why, nothing is left lying about, and the game runs from the network.
  const small = await browser.newContext();
  small.setDefaultTimeout(10000);
  const tight = await small.newPage();
  const session = await small.newCDPSession(tight);
  await session.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: 100 });
  await tight.goto(url);
  await isState(tight, 'unavailable');
  assert.equal(await tight.title(), '7');
  assert.deepEqual(await releases(tight), []);
  await tight.waitForFunction(() => window.offline.why === 'full');
  await small.close();
  console.log('Offline storage passed: a broken-off download goes on, a missing file is fetched again, and a full disk is said plainly');
  console.log('Offline update passed: the next launch opens the newest release at once, every window keeps its own files');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
