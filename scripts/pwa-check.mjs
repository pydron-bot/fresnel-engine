/**
 * Are Curbside, TETHER and Storm Rescue whole apps? For each one, in the built site:
 *
 *   1. the manifest is complete and every icon and screenshot is there with the size it states; the page has the tags
 *      an iPhone reads; the worker lists every file;
 *   2. Chromium finds it installable, stores it, and asks no other server for anything;
 *   3. with the network gone and the browser started again, it opens and draws, on WebGPU and on WebGL 2.
 *
 * All three are installed side by side in one browser at one address, as players have them.
 *
 *   npm run build:site && npm run build && npm run build:storm-rescue && npm run test:pwa
 *   --site=<dir> --games=curbside,tether,storm-rescue --backend=webgpu|webgl --static (part 1 only) --shots=<dir>
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { transformWithEsbuild } from 'vite';
import { checkScale, gpuLaunchOptions } from './headless-gpu.mjs';
import { checkScene, watchScene } from './scene-check.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const site = resolve(args.site ?? 'dist-demo');
/** How each game is opened, when there is something to look at, and what a player does first. Curbside also changes its map. */
const GAMES = {
  curbside: { queries: ['map=city&view=chase&play=1&seed=17', 'map=lowkey&view=chase&play=1&seed=17'], drawn: () => window.__fresnel?.stats?.().frames >= 2 },
  tether: {
    queries: ['seed=17'],
    drawn: () => Boolean(window.__tether),
    async start(page) {
      await page.locator('.team-btn[data-team="1"]').click();
      await page.locator('#deploy').click();
      await page.waitForFunction(() => window.__tether.match.human >= 0 && !document.body.innerText.includes('Preparing the arena'));
    },
  },
  'storm-rescue': { queries: [''], drawn: () => document.documentElement.dataset.ready === 'true' },
};
const games = (args.games ?? Object.keys(GAMES).join()).split(',');
const backends = args.backend ? [args.backend] : ['webgpu', 'webgl'];
const started = Date.now();
const say = (text) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${text}`);

const source = readFileSync(new URL('../src/vite/manifest.ts', import.meta.url), 'utf8');
const { installScreenshots, manifestProblems, pictureSize } = await import(
  'data:text/javascript,' + encodeURIComponent((await transformWithEsbuild(source, 'manifest.ts', { sourcemap: false })).code)
);

// ---------------------------------------------------------------- 1. the files

function checkFiles(game) {
  const dir = join(site, game);
  const read = (path) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path)) : null);
  const problems = [];
  for (const path of ['index.html', 'manifest.webmanifest', 'sw.js']) if (!read(path)) problems.push(`${path} is missing`);
  assert.deepEqual(problems, [], game);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  problems.push(...manifestProblems(manifest, read));
  // Changing one of these makes a second app beside the one that players have installed.
  for (const key of ['id', 'start_url', 'scope']) if (manifest[key] !== './') problems.push(`${key} is “${manifest[key]}”`);
  if ((manifest.screenshots?.length ?? 0) < 2) problems.push('no screenshots for the install dialog');

  const page = read('index.html').toString();
  const tag = (kind, key, name, attr) => {
    const found = [...page.matchAll(new RegExp(`<${kind}\\b[^>]*>`, 'g'))].map((m) => m[0]).filter((t) => t.includes(`${key}="${name}"`));
    if (found.length !== 1) problems.push(`${found.length} ${name} tags in the page`);
    return new RegExp(`${attr}="([^"]*)"`).exec(found[0] ?? '')?.[1] ?? '';
  };
  if (!tag('meta', 'name', 'viewport', 'content').includes('viewport-fit=cover')) problems.push('the page stays out of the corners of a phone: no viewport-fit=cover');
  if (tag('meta', 'name', 'theme-color', 'content') !== manifest.theme_color) problems.push('theme-color differs from the manifest');
  if (tag('meta', 'name', 'apple-mobile-web-app-title', 'content') !== manifest.short_name) problems.push('the name under an iPhone’s icon differs from the manifest');
  if (tag('meta', 'name', 'apple-mobile-web-app-capable', 'content') !== 'yes') problems.push('an iPhone starts the game with a white screen: no apple-mobile-web-app-capable');
  tag('link', 'rel', 'manifest', 'href');
  const icon = tag('link', 'rel', 'apple-touch-icon', 'href');
  const size = pictureSize(read(icon.replace('./', '')) ?? new Uint8Array());
  if (size?.width !== 180 || size.height !== 180 || size.alpha) problems.push(`the iPhone’s icon ${icon} is ${JSON.stringify(size)}, not 180x180 without transparency`);

  const worker = read('sw.js').toString();
  const listed = JSON.parse(/^const files = (\[.*?\])\.map/m.exec(worker)[1]);
  const shipped = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dir, join(f.parentPath, f.name)).split(sep).join('/'))
    .filter((f) => f !== 'sw.js' && !installScreenshots(manifest).includes(f));
  assert.deepEqual([...listed].sort(), shipped.sort(), `${game}: the worker’s list`);
  assert.deepEqual(problems, [], game);
  const bytes = shipped.reduce((n, f) => n + read(f).byteLength, 0);
  say(`${game}: manifest, icons, page and worker are whole; ${shipped.length} files, ${(bytes / 1e6).toFixed(1)} MB to store`);
  return bytes;
}
const sizes = Object.fromEntries(games.map((game) => [game, checkFiles(game)]));
if ('static' in args) process.exit(0);

// ---------------------------------------------------------------- 2. and 3. the browser

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary',
};
const prefix = '/fresnel-engine/';
let serving = true;
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const path = pathname.slice(prefix.length) + (pathname.endsWith('/') ? 'index.html' : '');
  const file = join(site, path);
  if (!serving || !pathname.startsWith(prefix) || !games.includes(path.split('/')[0]) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = mkdtempSync(join(tmpdir(), 'pwa-check-'));
const errors = [];
let context;
async function launch() {
  context = await chromium.launchPersistentContext(profile, { viewport: { width: 852, height: 393 }, deviceScaleFactor: args.shots ? 1 : checkScale, ...gpuLaunchOptions() });
  context.setDefaultTimeout(240_000);
}
async function open(address) {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  page.on('request', (r) => !r.url().startsWith(origin) && /^(http|ws)/.test(r.url()) && errors.push('asked another server: ' + r.url()));
  await watchScene(page);
  await page.goto(address);
  return page;
}
try {
  await launch();
  for (const game of games) {
    const page = await open(`${origin}${prefix}${game}/?tier=phone&backend=webgl&${GAMES[game].queries[0]}`);
    await page.waitForFunction(() => document.documentElement.dataset.offline === 'ready');
    const session = await context.newCDPSession(page);
    const manifest = await session.send('Page.getAppManifest');
    assert.deepEqual(manifest.errors, [], game);
    assert.deepEqual((await session.send('Page.getInstallabilityErrors')).installabilityErrors, [], game);
    const stored = await page.evaluate(async () => {
      const mine = (await caches.keys()).filter((key) => key.startsWith('fresnel-') && key.includes(encodeURIComponent(new URL('./', location.href).href)));
      return { caches: mine, usage: (await navigator.storage.estimate()).usage };
    });
    assert.equal(stored.caches.length, 2, `${game}: one release and its notes, not ${stored.caches}`);
    say(`${game}: installable and stored; ${(stored.usage / 1e6).toFixed(0)} MB in use at this address`);
    await page.close();
  }
  await context.close();
  serving = false;
  assert.deepEqual(errors, []);

  for (const backend of backends) {
    await launch(); // A new browser: nothing is left in memory.
    await context.setOffline(true);
    for (const game of games) {
      for (const query of GAMES[game].queries) {
        const t = Date.now();
        const page = await open(`${origin}${prefix}${game}/?tier=phone&backend=${backend}&${query}`);
        await page.waitForFunction(GAMES[game].drawn);
        await page.waitForFunction(() => document.documentElement.dataset.offline === 'ready');
        await GAMES[game].start?.(page);
        const scene = await checkScene(page);
        const name = [game, /map=(\w+)/.exec(query)?.[1], backend].filter(Boolean).join(' ');
        assert.equal(scene.state, 'drawn', `${name}: ${scene.why ?? scene.state}`);
        if (args.shots) {
          mkdirSync(args.shots, { recursive: true });
          await page.screenshot({ path: join(args.shots, `offline-${name.replaceAll(' ', '-')}.png`) });
        }
        say(`${name}: starts without a network, ${((Date.now() - t) / 1000).toFixed(0)} s in software`);
        await page.close();
      }
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  say(`${games.join(', ')} passed: ${(Object.values(sizes).reduce((a, b) => a + b) / 1e6).toFixed(0)} MB for all`);
} catch (error) {
  if (errors.length) console.error('The pages reported:', errors);
  throw error;
} finally {
  await context?.close().catch(() => {});
  server.closeAllConnections();
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
