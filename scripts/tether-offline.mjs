// Run against the production output. Serve only build artifacts, including
// at a nested URL, so escaping the installation is a genuine 404.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const dir = resolve(process.env.TETHER_DIST ?? 'dist-tether');
const { version } = JSON.parse(readFileSync('examples/tethered/release.json', 'utf8'));
const assets = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const paths = new Map(
  assets.map((f) => {
    const path = join(f.parentPath, f.name);
    return [path.slice(dir.length + 1).replaceAll('\\', '/'), path];
  }),
);
const expected = Array.from(paths.keys())
  .filter((p) => p !== 'sw.js')
  .sort();
const prefix = '/games/operators/tether/';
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
    ...(process.env.TETHER_GPU === '1'
      ? {
          headless: false,
          args: [
            '--use-angle=vulkan',
            '--enable-features=Vulkan,VulkanFromANGLE',
            '--disable-features=Vaapi,VaapiVideoDecoder',
          ],
        }
      : { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] }),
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
  page.setDefaultTimeout(60000);
  const session = await context.newCDPSession(page);
  const query = '?tier=phone&backend=webgl&seed=17';
  await page.goto(base + query);
  await page.waitForFunction(
    () =>
      window.__tether &&
      navigator.serviceWorker.controller &&
      document.documentElement.dataset.offline === 'ready',
  );
  const data = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const manifest = document.querySelector('link[rel=manifest]').href;
    const key = (await caches.keys()).find((k) =>
      k.startsWith('fresnel-tether:' + encodeURIComponent(reg.scope) + ':'),
    );
    const cache = await caches.open(key);
    return {
      scope: reg.scope,
      script: reg.active.scriptURL,
      manifest,
      key,
      files: (await cache.keys()).map((r) => r.url.slice(reg.scope.length)).sort(),
      build: document.querySelector('#build').textContent,
      links: Array.from(document.links, (a) => a.href),
    };
  });
  assert.equal(data.scope, base);
  assert.equal(data.script, base + 'sw.js');
  assert.equal(data.manifest, base + 'manifest.webmanifest');
  assert(data.key.includes(':' + version + '-'));
  assert(data.build.includes('v' + version));
  assert(
    data.links.every((href) => href.startsWith(base)),
    JSON.stringify(data.links),
  );
  assert.deepEqual(data.files, expected);
  const manifest = await session.send('Page.getAppManifest');
  assert.equal(manifest.url, data.manifest);
  assert.deepEqual(manifest.errors, []);
  const install = await session.send('Page.getInstallabilityErrors');
  assert.deepEqual(install.installabilityErrors, []);
  console.log('TETHER', version, expected.length, 'cached files, manifest and installability passed', prefix);

  // Clear the normal HTTP cache. Refuse requests on the server as well as
  // disconnecting Chromium, so a network fallback cannot mask missing data.
  await session.send('Network.clearBrowserCache');
  serving = false;
  await context.setOffline(true);
  console.log('Checking offline directory reload');
  const offline = await page.reload();
  assert(offline.fromServiceWorker());
  await page.waitForFunction(() => window.__tether);
  console.log('Checking offline index.html');
  const route = await page.goto(base + 'index.html' + query);
  assert(route.fromServiceWorker());
  await page.waitForFunction(() => window.__tether);
  console.log('Deploying');
  await page.locator('.team-btn[data-team="1"]').click();
  await page.locator('#deploy').click();
  await page.waitForFunction(() => window.__tether.match.human >= 0);
  const state = () =>
    page.evaluate(() => {
      const m = window.__tether.match,
        p = m.world.players[m.human];
      return { team: p.team, x: p.pos.x, z: p.pos.z, ammo: p.ammo[p.weapon], time: m.world.time };
    });
  const before = await state();
  console.log('Deployed', before);
  await page.keyboard.down('KeyW');
  await page.mouse.down();
  await page.waitForFunction((initial) => {
    const m = window.__tether.match,
      p = m.world.players[m.human];
    return (
      m.world.time > initial.time &&
      Math.hypot(p.pos.x - initial.x, p.pos.z - initial.z) > 0.5 &&
      p.ammo[p.weapon] < initial.ammo
    );
  }, before);
  await page.mouse.up();
  await page.keyboard.up('KeyW');
  const after = await state();
  assert.equal(after.team, 1);
  console.log('Offline match', before, after);

  for (const file of ['editor.html', 'lab.html', 'anim.html']) {
    console.log('Opening offline', file);
    const res = await page.goto(base + file);
    assert(res.ok() && res.fromServiceWorker(), file);
    if (file === 'editor.html') await page.locator('#btn-play').waitFor();
    else assert(await page.locator('a[href="./"]').count(), file + ' link to game');
  }
  // A second installation at the origin root must leave the nested one intact.
  nested = false;
  serving = true;
  await context.setOffline(false);
  await page.goto(origin + '/lab.html');
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state === 'activated' && reg.scope === location.origin + '/';
  });
  const keys = await page.evaluate(() => caches.keys());
  assert(keys.includes(data.key));
  assert(keys.some((key) => key.startsWith('fresnel-tether:' + encodeURIComponent(origin + '/') + ':')));
  await context.setOffline(true);
  serving = false;
  assert((await page.goto(origin + '/lab.html?offline=1')).fromServiceWorker());
  assert.deepEqual(misses, []);
  assert.deepEqual(errors, []);
  console.log('Offline reload, index alias, movement, firing and auxiliary pages passed');
} finally {
  await context?.close();
  server.closeAllConnections();
  server.close();
}
