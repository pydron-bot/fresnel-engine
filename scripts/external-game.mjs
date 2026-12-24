/**
 * Does the published package make a whole game, on its own? This packs the engine, copies `external/storm-rescue` to a
 * directory outside the repository, installs the packed file there and plays what comes out:
 *
 *   1. every engine import is a public entry point, and every name it takes is in the documentation that ships;
 *   2. typecheck and build, against the installed package only;
 *   3. a whole game to the results screen, on WebGL 2 and on WebGPU, one ending each, within the phone budget all the way;
 *   4. offline: reload without a network and carry on from the checkpoint;
 *   5. publish a second release with a new save format: it installs in the background, starts on the next launch and
 *      keeps the checkpoint;
 *   6. put the first release back: its own checkpoint returns, and the second release's is still there afterwards.
 *
 *   npm run build && npm run test:external        (--out=<dir> keeps screenshots, --backend=webgl|webgpu plays one)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { checkScene, watchScene } from './scene-check.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
const work = mkdtempSync(join(tmpdir(), 'storm-rescue-'));
const game = join(work, 'game');
const started = Date.now();
const say = (text) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${text}`);

function npm(cwd, ...command) {
  const cli = process.env.npm_execpath;
  return execFileSync(cli ? process.execPath : 'npm', [...(cli ? [cli] : []), ...command], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}
const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

// ---------------------------------------------------------------- the copy

function install() {
  const [artifact] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', work));
  cpSync(join(root, 'external/storm-rescue'), game, {
    recursive: true,
    filter: (path) => !/[\\/](node_modules|dist)$/.test(path),
  });
  const pkg = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'));
  pkg.dependencies['fresnel-engine'] = 'file:../' + artifact.filename;
  // The versions this repository is tested with; ranges would test whatever came out last night.
  for (const group of [pkg.dependencies, pkg.devDependencies])
    for (const name of Object.keys(group)) if (name !== 'fresnel-engine') group[name] = lock['node_modules/' + name].version;
  writeFileSync(join(game, 'package.json'), JSON.stringify(pkg, null, 2));
  npm(game, 'install', '--no-audit', '--no-fund', '--prefer-offline', '--ignore-scripts');
  say(`installed ${artifact.filename} (${(artifact.size / 1e6).toFixed(1)} MB) outside the repository`);
}

function checkImports() {
  const engine = join(game, 'node_modules/fresnel-engine');
  const entries = new Set(Object.keys(JSON.parse(readFileSync(join(engine, 'package.json'), 'utf8')).exports).map((k) => 'fresnel-engine' + k.slice(1)));
  const documents = filesIn(engine).filter((f) => f.endsWith('.md') && !relative(engine, f).split(sep).includes('archive'));
  const words = new Set(documents.flatMap((f) => readFileSync(f, 'utf8').match(/[A-Za-z_]\w+/g) ?? []));
  const problems = [];
  const names = new Set();
  const sources = filesIn(game).filter((f) => /\.(ts|mjs)$/.test(f) && !relative(game, f).startsWith('node_modules'));
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    const where = relative(game, file);
    for (const [, clause = '', from] of text.matchAll(/^(?:import|export)\s+(?:([^'";]*?)\s+from\s+)?['"]([^'"]+)['"]/gm)) {
      if (from.startsWith('.')) {
        if (relative(game, resolve(file, '..', from)).startsWith('..')) problems.push(`${where} reaches outside the game: ${from}`);
      } else if (from.startsWith('fresnel-engine')) {
        if (!entries.has(from)) problems.push(`${where} imports ${from}, which the package doesn't export`);
        for (const name of clause.replace(/^type\s+/, '').replace(/[{}]/g, '').split(',')) {
          const id = name.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0];
          if (!id) continue;
          names.add(id);
          if (!words.has(id)) problems.push(`${where} uses ${id} from ${from}, which no shipped document mentions`);
        }
      } else if (!/^(three|vite|node:)/.test(from)) problems.push(`${where} imports ${from}`);
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(names.size > 20, 'the import check found nothing to check');
  say(`${names.size} engine names, all public and documented`);
}

function build(release) {
  npm(game, 'run', 'build');
  const out = join(work, 'release-' + release);
  cpSync(join(game, 'dist'), out, { recursive: true });
  rmSync(join(game, 'dist'), { recursive: true });
  const files = filesIn(out);
  say(`release ${release} typechecked and built: ${files.length} files, ${(files.reduce((n, f) => n + readFileSync(f).byteLength, 0) / 1e6).toFixed(1)} MB`);
  return out;
}

/** The second release: a new version number, and a save format that moved its settings and counts launches. */
function editForSecondRelease() {
  const edit = (path, ...changes) => {
    const file = join(game, path);
    let text = readFileSync(file, 'utf8');
    for (const [from, to] of changes) {
      assert.equal(text.split(from).length, 2, `${path} no longer holds exactly one “${from}”`);
      text = text.replace(from, () => to);
    }
    writeFileSync(file, text);
  };
  edit('package.json', ['"version": "1.0.0"', '"version": "1.1.0"']);
  edit(
    'src/save.ts',
    ['SAVE_VERSION = 1', 'SAVE_VERSION = 2'],
    ['  endings: Ending[];\n', '  endings: Ending[];\n  launches: number;\n'],
    ['  endings: [],\n', '  endings: [],\n  launches: 0,\n'],
    [
      '(_old: Record<string, unknown>, _from: number): Partial<SaveData> | null => null',
      '(old: Record<string, unknown>, from: number): Partial<SaveData> | null => (from === 1 ? { ...(old as Partial<SaveData>), launches: 1 } : null)',
    ],
  );
}

// ---------------------------------------------------------------- the server: whichever release is out

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary',
  '.webmanifest': 'application/manifest+json',
};
let published = '';
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/play\//, '') || 'index.html';
  try {
    const body = readFileSync(join(published, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

// ---------------------------------------------------------------- playing

const errors = [];
async function open(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(240_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await watchScene(page);
  return page;
}
const state = (page) => page.evaluate(() => window.stormRescue.state);
async function ready(page) {
  const step = setInterval(() => page.textContent('#load-text').then((t) => say(`loading: ${t}`), () => {}), 30_000);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true' || document.querySelector('[data-panel="stopped"].open')).finally(() => clearInterval(step));
  const s = await state(page);
  assert.equal(s.failed, null);
  return s;
}
async function picture(page, name) {
  const scene = await checkScene(page);
  assert.equal(scene.state, 'drawn', `${name}: ${scene.why ?? scene.state}`);
  if (args.out) {
    mkdirSync(args.out, { recursive: true });
    await page.screenshot({ path: join(args.out, name + '.png') });
  }
}
/** Let the game's own pilot sail, drawing once in every fifteen seconds, until `stage` or `mode` is reached. */
async function sail(page, until) {
  const got = await page.evaluate(async (until) => {
    const play = window.stormRescue;
    play.pilot(true);
    // The choice opens once the talking is over, which a slow renderer would take minutes to draw.
    const there = (s) => (until === 'choice' ? s.panel === 'choice' : s.stage === until || s.mode === until);
    let cameIn = 1;
    const over = [], most = { draws: 0, triangles: 0 };
    for (let s = 0; s < 700 && !there(play.state); s++) {
      if (play.state.mode === 'play') cameIn = play.state.hull;
      play.advance(1);
      if (s % 15) continue;
      for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
      const { draws, triangles, stage, x, z } = play.state;
      most.draws = Math.max(most.draws, draws);
      most.triangles = Math.max(most.triangles, triangles);
      if (draws > 165 || triangles > 310_000) over.push(`${stage} at ${Math.round(x)}, ${Math.round(z)}: ${draws} draws, ${triangles} triangles`);
    }
    play.pilot(false);
    return { ...play.state, cameIn, over, most };
  }, until);
  assert.ok(got.stage === until || got.mode === until, `never got to “${until}”: ${JSON.stringify(got)}`);
  assert.deepEqual(got.over, [], 'over the phone budget');
  return got;
}

async function wholeGame(browser, url, backend, call, ending) {
  // A phone's own shape: wider pictures hold more of the village.
  const context = await browser.newContext({ viewport: { width: 844, height: 390 } });
  const page = await open(context);
  const t = Date.now();
  // Software rendering is always slow, so the game would thin its scene out: count the whole of it.
  await page.goto(`${url}?tier=phone&backend=${backend}&governor=0`);
  await ready(page);
  assert.match(await page.evaluate(() => window.stormRescue.backend), backend === 'webgl' ? /webgl/i : /webgpu/i, 'the wrong renderer started');
  say(`${backend}: title screen after ${((Date.now() - t) / 1000).toFixed(0)} s`);
  // Before the picture, which hides every button and so takes the focus away.
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'start', 'Enter or a gamepad would press nothing');
  await picture(page, `${backend}-title`);

  // A person's part: the button, and the throttle.
  await page.click('#start');
  await page.waitForFunction(() => window.stormRescue.state.mode === 'play');
  const from = await state(page);
  await page.keyboard.down('KeyW');
  await page.waitForFunction((from) => Math.hypot(window.stormRescue.state.x - from.x, window.stormRescue.state.z - from.z) > 6, from);
  await page.keyboard.up('KeyW');
  await picture(page, `${backend}-harbour`);

  await sail(page, 'teeth');
  await page.waitForTimeout(1500);
  await picture(page, `${backend}-sea`);
  const out = await sail(page, 'choice');
  await page.click(`#choose-${call}`);
  const s = await sail(page, 'results');
  assert.deepEqual(s.endings, [ending]);
  assert.ok(Math.abs(parseInt(await page.textContent('#end-hull')) - s.cameIn * 100) < 3, 'the results show the hull as it came in, before the harbour patched it');
  await page.waitForTimeout(1500);
  await picture(page, `${backend}-results`);
  assert.equal(await page.textContent('#end-people'), '8 of 8');
  say(`${backend}: played to “${await page.textContent('#end-title')}” in ${Math.floor(s.elapsed / 60)} min ${Math.round(s.elapsed % 60)} s of game time, at most ${Math.max(out.most.draws, s.most.draws)} draws and ${Math.max(out.most.triangles, s.most.triangles)} triangles`);
  await page.click('#again');
  assert.equal((await state(page)).checkpoint, 'choice', 'the other call would be lost with a reload');
  await context.close();
}

/** What the page runs and what the browser has stored, for a release that doesn't start. */
const installed = (page) =>
  page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    const loading = document.getElementById('load-text')?.textContent;
    const failed = performance.getEntriesByType('resource').filter((e) => e.responseStatus >= 400).map((e) => e.name);
    const workers = { installing: r?.installing?.state, waiting: r?.waiting?.state, active: r?.active?.state, controlled: !!navigator.serviceWorker.controller };
    return JSON.stringify({ version: window.stormRescue?.version, html: { ...document.documentElement.dataset }, loading, failed, workers, caches: await caches.keys() });
  });

async function releases(browser, url, first, second) {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const page = await open(context);
  const address = `${url}?tier=phone&backend=webgl`;
  const launch = () => page.reload();
  const runs = async (version) => {
    try {
      await page.waitForFunction((version) => window.stormRescue?.version === version && document.documentElement.dataset.ready === 'true', version, { timeout: 120_000 });
    } catch (error) {
      say(`${version} didn't start: ${await installed(page)}`);
      if (args.out) await page.screenshot({ path: join(args.out, `stuck-before-${version}.png`) });
      throw error;
    }
  };
  const update = () => page.waitForFunction(() => document.documentElement.dataset.update === 'ready');
  const carryOn = async (stage) => {
    await page.click('#continue');
    await page.waitForFunction((stage) => window.stormRescue.state.stage === stage && /play|choice/.test(window.stormRescue.state.mode), stage);
  };

  await page.goto(address);
  await runs('1.0.0');
  await page.waitForFunction(() => document.documentElement.dataset.offline === 'ready');
  await page.click('#start');
  assert.equal((await sail(page, 'home')).checkpoint, 'home');

  published = join(work, 'nothing');
  await context.setOffline(true);
  await launch();
  await runs('1.0.0');
  await carryOn('home');
  await picture(page, 'offline');
  say('offline: reloaded, and carried on from the checkpoint');

  await context.setOffline(false);
  published = second;
  await launch();
  await runs('1.0.0');
  await update();
  await carryOn('home');
  say('update: 1.1.0 downloaded behind 1.0.0, which plays on');
  await launch();
  await runs('1.1.0');
  await carryOn('home');
  assert.equal((await sail(page, 'choice')).checkpoint, 'choice');
  say('update: 1.1.0 started on the next launch with the checkpoint, and moved it on');

  published = first;
  await launch();
  await runs('1.1.0');
  await update();
  await launch();
  await runs('1.0.0');
  await carryOn('home');
  await picture(page, 'rolled-back');
  say('roll back: 1.0.0 is back with the checkpoint it left');

  published = second;
  await launch();
  await runs('1.0.0');
  await update();
  await launch();
  await runs('1.1.0');
  await carryOn('choice');
  say('released again: 1.1.0 finds its own checkpoint');
  await context.close();
}

let browser;
try {
  install();
  checkImports();
  const first = build('1.0.0');
  editForSecondRelease();
  const second = build('1.1.0');
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}/play/`;
  browser = await launchGpuBrowser('vulkan');
  published = first;
  if (args.backend !== 'webgpu') await wholeGame(browser, url, 'webgl', 'light', 'light');
  if (args.backend !== 'webgl') await wholeGame(browser, url, 'webgpu', 'lanterns', 'lanterns');
  await releases(browser, url, first, second);
  assert.deepEqual(errors, []);
  say(`Storm Rescue passed on the packed fresnel-engine ${manifest.version}`);
} catch (error) {
  if (errors.length) say(`the page reported: ${errors.join(' | ')}`);
  throw error;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  rmSync(work, { recursive: true, force: true });
}
