// Rehearse an in-place /curbside/ update in a disposable Chromium profile.
// CHECK_MIGRATION=1 node scripts/curbside-upgrade.mjs
// Omit CHECK_MIGRATION for pre-migration builds. CURBSIDE_EXPECT_VERSION
// optionally pins the exact version expected on both Fresnel launches.
// CURBSIDE_DIST points at a standalone output folder, default dist-demo/curbside.
// CURBSIDE_LEGACY_DIST may supply a classic Pages build. Otherwise build a
// disposable copy of CURBSIDE_LEGACY_ROOT (default ~/dev/curbside, npm ci already run).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';
import { checkScale, gpuLaunchOptions } from './headless-gpu.mjs';

const scope = '/curbside/';
const scratch = mkdtempSync(join(tmpdir(), 'curbside-upgrade-'));
const profile = join(scratch, 'profile');
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function originalBuild() {
  if (process.env.CURBSIDE_LEGACY_DIST) return resolve(process.env.CURBSIDE_LEGACY_DIST);
  const source = resolve(process.env.CURBSIDE_LEGACY_ROOT ?? join(homedir(), 'dev/curbside'));
  const cwd = join(scratch, 'classic');
  for (const name of ['package.json', 'tsconfig.json', 'index.html', 'vite.config.ts', 'src', 'public'])
    cpSync(join(source, name), join(cwd, name), { recursive: true });
  symlinkSync(join(source, 'node_modules'), join(cwd, 'node_modules'), 'dir');
  // The runner config loader avoids creating .vite-temp in the linked dependencies.
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--configLoader', 'runner'], {
    cwd,
    env: { ...process.env, CURBSIDE_BASE: scope, GITHUB_SHA: 'fixture' },
    timeout: 120000,
  });
  return join(cwd, 'dist');
}

function bundle(dir) {
  // Snapshot both releases once. An unrelated local rebuild during the
  // browser run must not produce a mixture of old and new hashed assets.
  const files = new Map();
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    files.set(scope + relative(dir, path).split('\\').join('/'), readFileSync(path));
  }
  const manifest = JSON.parse(files.get(scope + 'manifest.webmanifest').toString('utf8'));
  const origin = 'http://localhost' + scope;
  const start = new URL(manifest.start_url, origin);
  assert.equal(start.href, origin);
  assert.equal(new URL(manifest.scope, origin).href, origin, 'Build classic with CURBSIDE_BASE=/curbside/');
  assert.equal(new URL(manifest.id ?? start.href, origin).href, origin, 'Installed application identity changed');
  const worker = files.get(scope + 'sw.js').toString('utf8');
  return { files, worker };
}

const seeded = {
  'curbside.player': JSON.stringify({ v: 1, cash: 4703, unlocks: ['scanner'], cred: { total: 124 } }),
  'curbside.save': JSON.stringify({ v: 1, cash: 4703, sharedWallet: true, packages: [2, 5], missions: [] }),
  'curbside.save.lowkey': JSON.stringify({ v: 1, cash: 4703, sharedWallet: true, packages: [1, 3] }),
  'curbside.save.northridge': JSON.stringify({ v: 1, cash: 4703, sharedWallet: true, packages: [4] }),
  'curbside.save.testlake': JSON.stringify({ v: 1, cash: 4703, sharedWallet: true, packages: [1] }),
  'curbside.world': 'city',
  'curbside.best': '43900',
};
async function readSaves(page, prefix = '') {
  return page.evaluate(
    ({ keys, prefix }) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(prefix + k)])),
    { keys: Object.keys(seeded), prefix },
  );
}

async function verifyProgress(page, before) {
  assert.deepEqual(await readSaves(page), before, 'An original save record changed');
  if (process.env.CHECK_MIGRATION !== '1') return;
  const migrated = await readSaves(page, 'curbside:' + scope + ':');
  const player = JSON.parse(migrated['curbside.player']);
  assert.equal(player?.cash, 4703, 'Classic shared wallet was not migrated');
  assert(player.unlocks?.includes('scanner'), 'Missing scanner upgrade');
  for (const key of Object.keys(seeded).filter((k) => k.startsWith('curbside.save'))) {
    const expected = JSON.parse(before[key]).packages;
    assert(expected.length > 0, 'Classic missing packages in ' + key);
    assert.deepEqual(JSON.parse(migrated[key])?.packages, expected, 'Package migration failed for ' + key);
  }
}

let serving;
let offline = false;
const misses = [];
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (offline) {
    // Even if service-worker updates bypass browser offline emulation, no
    // network response can supply a missing release asset during this check.
    if (pathname !== scope + 'sw.js') misses.push(pathname);
    res.writeHead(503).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  if (pathname === '/checkpoint') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<link rel="icon" href="data:,">');
    return;
  }
  const path = pathname === scope ? scope + 'index.html' : pathname;
  const file = serving.files.get(path);
  if (!file) {
    if (pathname !== '/favicon.ico') misses.push(pathname);
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream' });
  res.end(file);
});
const launch = async () => {
  const context = await chromium.launchPersistentContext(profile, {
    ...gpuLaunchOptions(),
    viewport: { width: 640, height: 320 },
    deviceScaleFactor: checkScale,
    hasTouch: true,
    isMobile: true,
  });
  context.setDefaultTimeout(240000);
  return context;
};

let context;
try {
  const current = bundle(resolve(process.env.CURBSIDE_DIST ?? 'dist-demo/curbside'));
  const revision = current.worker.match(/const name = prefix \+ (['"])(.+?)\1/)?.[2];
  assert(revision, 'Expected the Fresnel standalone worker');
  const version = revision.split('-')[0];
  const pictures = JSON.parse(current.files.get(scope + 'manifest.webmanifest').toString('utf8')).screenshots ?? [];
  if (process.env.CURBSIDE_EXPECT_VERSION) assert.equal(version, process.env.CURBSIDE_EXPECT_VERSION);
  serving = bundle(originalBuild());
  assert.match(serving.worker, /precacheAndRoute/);
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const base = origin + scope;
  const key = 'fresnel-curbside:' + encodeURIComponent(base) + ':' + revision;
  const errors = [];
  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', (error) => {
      errors.push(error.message);
      console.error(error);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.warn(m.text().slice(0, 200));
    });
    page.on('response', (r) => {
      if (r.status() >= 400) console.warn(r.status(), r.url());
    });
    return page;
  };
  context = await launch();
  // This tab is outside the worker scope, so it can observe activation
  // while every game tab is closed.
  const probe = await open();
  await probe.goto(origin + '/checkpoint');
  await probe.evaluate((data) => {
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
  }, seeded);
  // Use the game's unmodified production worker. Seed the registration
  // from the checkpoint so the very first game navigation must hit Workbox.
  const registration = await probe.evaluateHandle(
    (base) => navigator.serviceWorker.register(base + 'sw.js', { scope: base }),
    base,
  );
  const active = (reg) => reg.active?.state === 'activated' && !reg.waiting && !reg.installing;
  await probe.waitForFunction(active, registration, { polling: 100 });
  const classic = await open();
  const oldResponse = await classic.goto(base);
  assert(oldResponse.fromServiceWorker(), 'Classic Workbox cache did not serve its own launch');
  await classic.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector('#app canvas'));
  const original = await classic.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, script: reg.active.scriptURL, keys: await caches.keys() };
  });
  assert.equal(original.scope, base);
  assert.equal(original.script, base + 'sw.js');
  assert(original.keys.some((k) => k.includes('workbox-precache')));
  assert(!original.keys.includes(key));
  console.log('Classic Workbox launch verified at', base);

  serving = current;
  await registration.evaluate((reg) => reg.update().then(() => true));
  await probe.waitForFunction((reg) => reg.waiting?.state === 'installed', registration, { polling: 100 });
  console.log('Fresnel service worker installed and waiting.');
  assert(
    await classic.evaluate(
      async () => navigator.serviceWorker.controller === (await navigator.serviceWorker.ready).active,
    ),
  );
  assert(await classic.evaluate(async (key) => caches.has(key), key));
  await classic.close();
  await probe.bringToFront();
  await probe.waitForFunction(active, registration, { polling: 100 });
  // Classic normalizes the save on load and may write on close. Compare
  // against its final record, including any formatting changes it made.
  const before = await readSaves(probe);
  assert(Object.values(before).every(Boolean), 'Missing classic save fixture');
  assert.equal(JSON.parse(before['curbside.player']).cash, 4703);
  console.log('New worker waited for the last classic game tab to close.');

  const play = async (route) => {
    const page = await open();
    const response = await page.goto(base + route + '?play=1&backend=webgpu&tier=phone&view=chase&seed=17');
    assert(response.fromServiceWorker(), 'An HTTP response bypassed the installed worker');
    await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames >= 2);
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    const state = await page.evaluate(async (key) => {
      const reg = await navigator.serviceWorker.ready;
      return {
        scope: reg.scope,
        script: navigator.serviceWorker.controller?.scriptURL,
        badge: document.querySelector('.badge')?.textContent,
        files: (await (await caches.open(key)).keys()).length,
        cars: window.curbsideDemo.detail.coachwork,
        draws: window.__fresnel.stats().draws,
      };
    }, key);
    assert.equal(state.scope, base);
    assert.equal(state.script, base + 'sw.js');
    assert.equal(state.badge, 'v' + version);
    // The worker itself isn't an app asset, and the install dialog's pictures aren't kept for offline play.
    assert.equal(state.files, current.files.size - 1 - pictures.length);
    assert(state.cars && state.draws > 0, 'Expected rendered Curbside with Blender cars');
    await verifyProgress(page, before);
    console.log(offline ? 'Cold offline' : 'Online', state);
    return page;
  };
  const online = await play('');
  await (await context.newCDPSession(online)).send('Network.clearBrowserCache');
  await context.close();
  offline = true;
  context = await launch();
  await context.setOffline(true);
  const cold = await play('index.html');
  const start = await cold.evaluate(() => ({
    x: window.curbsideDemo.playerPhys.x,
    z: window.curbsideDemo.playerPhys.z,
  }));
  await cold.keyboard.down('KeyW');
  await cold.waitForFunction((start) => {
    const car = window.curbsideDemo.playerPhys;
    return Math.hypot(car.x - start.x, car.z - start.z) > 0.5;
  }, start);
  await cold.keyboard.up('KeyW');
  await verifyProgress(cold, before);
  if (process.env.CHECK_MIGRATION === '1')
    console.log('Wallet, scanner and all four map package collections migrated.');
  assert.deepEqual(misses, []);
  assert.deepEqual(errors, []);
  console.log(
    'Same-scope update and cold offline drive passed.',
    Object.keys(before).length,
    'classic records intact.',
  );
} finally {
  await context?.close();
  server.closeAllConnections();
  server.close();
  rmSync(scratch, { recursive: true, force: true });
}
