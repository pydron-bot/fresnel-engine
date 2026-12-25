// Run against the production output. Serve only build artifacts, including
// at a nested URL, so escaping the installation is a genuine 404.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { checkScale, gpuLaunchOptions } from './headless-gpu.mjs';

export async function verifyOffline({
  game,
  example,
  query,
  buildSelector,
  ready,
  play,
  rootPage,
  externalLinks = [],
}) {
  const id = game.toLowerCase();
  const dir = resolve(process.env[game + '_DIST'] ?? 'dist-' + id);
  const { version } = JSON.parse(readFileSync('examples/' + example + '/release.json', 'utf8'));
  const assets = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  const paths = new Map(
    assets.map((f) => {
      const path = join(f.parentPath, f.name);
      return [path.slice(dir.length + 1).replaceAll('\\', '/'), path];
    }),
  );
  // Everything but the worker itself and the pictures that only the browser's install dialog shows.
  const shots = JSON.parse(readFileSync(join(dir, 'manifest.webmanifest'), 'utf8')).screenshots?.map((s) => s.src.replace('./', '')) ?? [];
  const expected = Array.from(paths.keys())
    .filter((p) => p !== 'sw.js' && !shots.includes(p))
    .sort();
  const prefix = '/games/operators/' + id + '/';
  const mime = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.glb': 'model/gltf-binary',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.woff2': 'font/woff2',
  };
  let serving = true;
  const misses = [];
  let nested = true;
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const path = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname.slice(1);
    const file = paths.get(path || 'index.html');
    if (!serving || !file || (nested && !pathname.startsWith(prefix))) {
      // Browsers may revalidate the worker outside their offline emulation.
      // Refuse the update, as we do all network requests, and check app files separately.
      if (serving || path !== 'sw.js') misses.push(pathname);
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      Vary: 'Origin',
      'Cache-Control': 'no-store',
    });
    res.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const base = origin + prefix;
  let context;
  try {
    context = await chromium.launchPersistentContext('', {
      viewport: { width: 850, height: 490 },
      deviceScaleFactor: checkScale,
      ...gpuLaunchOptions(),
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.text().startsWith('art:')) {
        errors.push(m.text().slice(0, 250));
        console.warn(errors.at(-1));
      }
    });
    page.setDefaultTimeout(240000);
    const session = await context.newCDPSession(page);
    await page.goto(base + query);
    await page.waitForFunction(ready);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller && document.documentElement.dataset.offline === 'ready',
    );
    const data = await page.evaluate(
      async ({ id, buildSelector }) => {
        const reg = await navigator.serviceWorker.ready;
        const manifest = document.querySelector('link[rel=manifest]').href;
        const key = (await caches.keys()).find((k) =>
          k.startsWith('fresnel-' + id + ':' + encodeURIComponent(reg.scope) + ':'),
        );
        const cache = await caches.open(key);
        return {
          scope: reg.scope,
          script: reg.active.scriptURL,
          manifest,
          key,
          files: (await cache.keys()).map((r) => r.url.slice(reg.scope.length)).sort(),
          build: document.querySelector(buildSelector).textContent,
          links: Array.from(document.links, (a) => a.href),
        };
      },
      { id, buildSelector },
    );
    assert.equal(data.scope, base);
    assert.equal(data.script, base + 'sw.js');
    assert.equal(data.manifest, base + 'manifest.webmanifest');
    assert(data.key.includes(':' + version + '-'));
    assert(data.build.includes('v' + version));
    assert(
      data.links.every((href) => href.startsWith(base) || externalLinks.includes(href)),
      JSON.stringify(data.links),
    );
    assert.deepEqual(data.files, expected);
    const manifest = await session.send('Page.getAppManifest');
    assert.equal(manifest.url, data.manifest);
    assert.deepEqual(manifest.errors, []);
    const install = await session.send('Page.getInstallabilityErrors');
    assert.deepEqual(install.installabilityErrors, []);
    console.log(game, version, expected.length, 'cached files, manifest and installability passed', prefix);

    // Clear the normal HTTP cache. Refuse requests on the server as well as
    // disconnecting Chromium, so a network fallback cannot mask missing data.
    await session.send('Network.clearBrowserCache');
    serving = false;
    await context.setOffline(true);
    console.log('Checking offline directory reload');
    const offline = await page.reload();
    assert(offline.fromServiceWorker());
    await page.waitForFunction(ready);
    console.log('Checking offline index.html');
    const route = await page.goto(base + 'index.html' + query);
    assert(route.fromServiceWorker());
    await page.waitForFunction(ready);
    await play(page, base, version);
    // A second installation at the origin root must leave the nested one intact.
    nested = false;
    serving = true;
    await context.setOffline(false);
    await page.goto(origin + '/' + rootPage);
    await page.waitForFunction(async () => {
      const reg = await navigator.serviceWorker.ready;
      return reg.active?.state === 'activated' && reg.scope === location.origin + '/';
    });
    const keys = await page.evaluate(() => caches.keys());
    assert(keys.includes(data.key));
    assert(keys.some((key) => key.startsWith('fresnel-' + id + ':' + encodeURIComponent(origin + '/') + ':')));
    await context.setOffline(true);
    serving = false;
    assert((await page.goto(origin + '/' + rootPage)).fromServiceWorker());
    assert.deepEqual(misses, []);
    assert.deepEqual(errors, []);
    console.log('Offline gameplay, index alias and independent root installation passed');
  } finally {
    await context?.close();
    server.closeAllConnections();
    server.close();
  }
}
