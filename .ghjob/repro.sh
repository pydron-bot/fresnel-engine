set -e
npm run build > /tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
cat > scripts/docs/_lab.mjs <<'EOF_LAB'
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { STEPS, writeProject } from '../first-game.mjs';
import { launchGpuBrowser, gpuLaunchOptions } from '../headless-gpu.mjs';
export { STEPS, writeProject, launchGpuBrowser, gpuLaunchOptions, spawn, existsSync, cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, join, assert };
export const work = mkdtempSync(join(tmpdir(), 'lab-'));
export const project = join(work, 'first-game');
const t0 = Date.now();
export const say = (...x) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s `, ...x);
export function run(cwd, cmd, ...args) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
  return { code: r.status, out: (r.stdout + r.stderr).trim() };
}
const NAMES = ['pipeline', 'sky', 'camera', 'rig', 'walker', 'car', 'walls', 'trees', 'hut', 'beacons', 'touch', 'audio', 'plants', 'state', 'left', 'driving', 'trailRadius', 'EVENING', 'fire', 'glow', 'quality'];
export const CONFIG = `import base from './vite.config';
export default { ...base, plugins: [{ name: 'check', transform(code, id) {
  if (!id.endsWith('/src/main.ts')) return;
  const loop = '(class extends EngineLoop { constructor(o) { super(o); globalThis.gameLoop = this; } })';
  return code.replace('new EngineLoop(', 'new ' + loop + '(') + '\\nglobalThis.game = {' + ${JSON.stringify(NAMES)}
    .map((n) => 'get ' + n + '() { return typeof ' + n + ' === "undefined" ? undefined : ' + n + '; }').join(', ') + '};';
} }] };
`;
export function setup() {
  say(writeProject(project));
  const r = run(project, 'npm', 'install', '--no-audit', '--no-fund');
  say(r.out.slice(-600)); assert.equal(r.code, 0);
  writeFileSync(join(project, 'check.config.ts'), CONFIG);
}
/** Builds a step, changed by pairs of [from, to], into site/<name>. */
export function build(name, step, changes = [], config = 'check.config.ts') {
  let text = readFileSync(join(project, 'steps', STEPS[step - 1]), 'utf8');
  for (const [a, b] of changes) { assert.ok(text.includes(a), name + ' has no ' + a); text = text.replaceAll(a, b); }
  writeFileSync(join(project, 'src/main.ts'), text);
  const t = run(project, 'npx', 'tsc');
  const r = run(project, 'npx', 'vite', 'build', '--logLevel=warn', '--emptyOutDir', `--config=${config}`, `--outDir=${join(work, 'site', name)}`);
  if (t.code || r.code) say(name, 'tsc', t.code, t.out.slice(0, 1500), 'vite', r.code, r.out.slice(0, 1500));
  return { tsc: t, vite: r };
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/\/$/, '/index.html');
  try { const file = readFileSync(join(work, 'site', path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(file); }
  catch { res.writeHead(404).end(); }
});
export async function serve() { await new Promise((d) => server.listen(0, '0.0.0.0', d)); return `http://127.0.0.1:${server.address().port}`; }
export function hands() {
  const { game, gameLoop } = globalThis;
  gameLoop.stop();
  let now = 1e6;
  gameLoop.step(now); gameLoop.step(now);
  const draw = game.pipeline.render;
  globalThis.advance = async (seconds, each) => {
    for (let i = 0; i < seconds * 15 && !each?.(); i++) {
      game.pipeline.render = () => {};
      gameLoop.step((now += 1000 / 15));
      game.pipeline.render = draw;
      if (i % 4 === 3) await new Promise(requestAnimationFrame);
    }
  };
  globalThis.drawn = async (n = 6) => { for (let i = 0; i < n; i++) { gameLoop.step((now += 1000 / 60)); await new Promise(requestAnimationFrame); } return { ...game.pipeline.stats, tier: game.pipeline.tier }; };
  globalThis.put = (who, x, z, yaw) => { who.position.x = x; who.position.z = z; who.yaw = yaw; who.resetInterpolation(); };
  globalThis.key = (code, down = true) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
}
export async function open(browser, url, options = {}, ready = () => globalThis.game?.pipeline?.stats.draws > 0) {
  const context = await browser.newContext({ viewport: { width: 844, height: 475 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(400_000);
  page.said = [];
  page.on('pageerror', (e) => page.said.push('pageerror: ' + e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver Message/.test(m.text()) && page.said.push(m.type() + ': ' + m.text().slice(0, 700)));
  await page.goto(url);
  if (ready) await page.waitForFunction(ready);
  return page;
}
export async function snap(page, name, quality = 86) {
  const jpg = await page.screenshot({ type: 'jpeg', quality });
  console.log('PIC ' + name);
  console.log(jpg.toString('base64').replace(/.{1000}/g, '$&\n'));
  console.log('PICEND');
}
EOF_LAB
cat > scripts/docs/_run.mjs <<'EOF_RUN'
import * as L from './_lab.mjs';
import { networkInterfaces } from 'node:os';
import { chromium } from 'playwright';
const { say, build, open, snap, hands, run, project, work, join, writeFileSync, readFileSync, cpSync, rmSync } = L;
const part = async (name, f) => { say('=== ' + name); try { await f(); } catch (e) { say(name, 'FAILED', e.stack?.slice(0, 700)); } };
L.setup();
const url = await L.serve();
const browser = await L.launchGpuBrowser('vulkan');
const main = (step) => readFileSync(join(project, 'steps', L.STEPS[step - 1]), 'utf8');
const look = (page) => page.evaluate(() => ({ canvas: [...document.querySelectorAll('canvas')].map((c) => [c.width, c.height, c.clientWidth, c.clientHeight]), loading: getComputedStyle(document.getElementById('loading')).display, card: !document.getElementById('card').hidden, hud: document.getElementById('hud').textContent }));
const wait = (page, ms) => page.waitForTimeout(ms);

await part('npm install fresnel-engine', async () => { const d = join(work, 'e'); L.mkdirSync(d); run(d, 'npm', 'init', '-y'); say(run(d, 'npm', 'install', 'fresnel-engine').out); });
await part('build in the default target', async () => {
  const c = readFileSync(join(project, 'vite.config.ts'), 'utf8');
  writeFileSync(join(project, 'vite.config.ts'), c.replace("target: 'es2022', ", ''));
  writeFileSync(join(project, 'src/main.ts'), main(3));
  say(run(project, 'npm', 'run', 'build').out.slice(0, 2500));
  writeFileSync(join(project, 'vite.config.ts'), c);
  const ok = run(project, 'npm', 'run', 'build'); say(ok.code, ok.out.slice(-900));
});
await part('model missing, built', async () => {
  build('nomodel', 3); rmSync(join(work, 'site/nomodel/walker.glb'));
  const p = await open(browser, url + '/nomodel/?tier=phone&backend=webgl', {}, null); await wait(p, 9000);
  say(p.said, await look(p)); await snap(p, 'nomodel', 70); await p.context().close();
});
let dev;
await part('npm run dev', async () => {
  writeFileSync(join(project, 'src/main.ts'), main(3));
  dev = L.spawn('npm', ['run', 'dev'], { cwd: project, env: { ...process.env, NO_COLOR: '1' }, detached: true });
  let out = ''; dev.stdout.on('data', (d) => (out += d)); dev.stderr.on('data', (d) => (out += d));
  await new Promise((r) => setTimeout(r, 6000)); say(out);
  const ip = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
  for (const host of ['localhost', ip]) {
    const p = await open(browser, `http://${host}:5173/?tier=phone`, {}, () => document.querySelector('canvas')); await wait(p, 12000);
    say(host === ip ? 'network address' : host, 'gpu' , await p.evaluate(() => ({ gpu: !!navigator.gpu, secure: isSecureContext, sw: 'serviceWorker' in navigator })), p.said, await look(p));
    await p.context().close();
  }
  rmSync(join(project, 'public/walker.glb'));
  const p = await open(browser, `http://localhost:5173/?tier=phone&backend=webgl`, {}, null); await wait(p, 12000);
  say('dev, model missing', p.said, await look(p)); await p.context().close();
  cpSync('examples/first-game/project/public/walker.glb', join(project, 'public/walker.glb'));
});
if (dev) process.kill(-dev.pid);
await part('no start', async () => {
  build('nostart', 3, [['}).start();', '});']]);
  const p = await open(browser, url + '/nostart/?tier=phone&backend=webgl', {}, () => document.querySelector('canvas')); await wait(p, 9000);
  say(p.said, await look(p)); await snap(p, 'nostart', 70); await p.context().close();
});
await part('no interpolate', async () => {
  build('nointer', 3, [['    walker.interpolate(alpha);\n', '']]);
  const p = await open(browser, url + '/nointer/?tier=phone&backend=webgl'); await p.evaluate(hands);
  say(await p.evaluate(async () => { const a = game.walker.group.position.toArray(), r = game.walker.renderPosition.toArray(); key('KeyW'); await advance(1); return { group: [a, game.walker.group.position.toArray()], render: [r, game.walker.renderPosition.toArray()] }; }));
  await p.context().close();
});
await part('camera yaw', async () => {
  for (const [name, to] of [['right', 'rig.yaw'], ['minus', '-rig.yaw'], ['zero', '0'], ['walker', 'walker.yaw'], ['pi', 'rig.yaw + Math.PI']]) {
    build('yaw-' + name, 3, [['cameraYaw: rig.yaw', 'cameraYaw: ' + to]]);
    const p = await open(browser, `${url}/yaw-${name}/?tier=phone&backend=webgl`); await p.evaluate(hands);
    say(name, await p.evaluate(async () => { const a = game.walker.position.clone(); const look = [-Math.sin(game.rig.yaw), -Math.cos(game.rig.yaw)]; key('KeyW'); await advance(1); const d = game.walker.position.clone().sub(a); return { along: (d.x * look[0] + d.z * look[1]) / Math.hypot(d.x, d.z), far: Math.hypot(d.x, d.z) }; }));
    await p.context().close();
  }
});
await part('teleport without reset and snap', async () => {
  build('glide', 6, [['  walker.resetInterpolation(); // jump there, don\'t glide\n', ''], ['  rig.snap();\n', '']]);
  build('jump', 6);
  for (const n of ['glide', 'jump']) {
    const p = await open(browser, `${url}/${n}/?tier=phone&backend=webgl`); await p.evaluate(hands);
    say(n, await p.evaluate(async () => { const b = game.beacons[2].place; put(game.walker, b.x + 9, b.z, 0); game.rig.snap(); await advance(0.5); document.getElementById('go').onclick(); const out = []; for (let i = 0; i < 6; i++) { await advance(0.05); out.push([game.walker.renderPosition.distanceTo(game.walker.position).toFixed(1), game.camera.position.distanceTo(game.walker.position).toFixed(1)]); } return out; }));
    await p.context().close();
  }
});
await part('sparks in the pre-pass', async () => {
  build('squares', 5, [['pipeline.hideFromPrePass(...fire.meshes);\n', '']]); build('sparks', 5);
  for (const n of ['squares', 'sparks']) {
    const p = await open(browser, `${url}/${n}/?tier=high&backend=webgl`); await p.evaluate(hands);
    await p.evaluate(async () => { const b = game.beacons[0].place; put(game.walker, b.x + 5, b.z + 2, -1.8); game.rig.yaw = 1.5; game.rig.snap(); await advance(1.5); await drawn(5); });
    await snap(p, n, 80); say(n, p.said); await p.context().close();
  }
});
await part('subfolder without base', async () => {
  const c = readFileSync(join(project, 'vite.config.ts'), 'utf8');
  writeFileSync(join(project, 'nobase.config.ts'), c.replace(/  base:.*\n/, ''));
  build('deep/nobase', 1, [], 'nobase.config.ts');
  const p = await open(browser, url + '/deep/nobase/', {}, null); await wait(p, 4000);
  say(p.said, await look(p)); await snap(p, 'nobase', 70); await p.context().close();
  const f = await open(browser, 'file://' + join(work, 'site/nostart/index.html'), {}, null); await wait(f, 4000);
  say('file://', f.said, await look(f)); await snap(f, 'file', 70); await f.context().close();
});
await part('sound before a tap', async () => {
  const args = L.gpuLaunchOptions('vulkan').args.filter((a) => !/autoplay/.test(a));
  const quiet = await chromium.launch({ ...L.gpuLaunchOptions('vulkan'), args });
  build('early', 9, [["element('go').onclick = begin;", "element('go').onclick = begin;\naudio.toggle();"]]);
  build('sound', 9);
  for (const n of ['early', 'sound']) {
    const p = await open(quiet, `${url}/${n}/?tier=phone&backend=webgl`);
    const st = () => p.evaluate(() => [game.audio.isEnabled, game.audio.context?.state]);
    say(n, 'before', await st()); await p.click('#go'); await wait(p, 3000); say(n, 'after Start', await st(), p.said);
    await p.context().close();
  }
  await quiet.close();
});
await part('no gpu at all', async () => {
  const none = await chromium.launch({ args: ['--disable-gpu', '--disable-3d-apis', '--disable-software-rasterizer'] });
  build('1', 1);
  const p = await open(none, url + '/1/', {}, null); await wait(p, 6000); say(p.said, await look(p)); await snap(p, 'nogpu', 70); await none.close();
});
await part('picture sizes', async () => {
  for (const [w, h, dpr, q] of [[390, 844, 3, 'phone'], [390, 844, 3, 'medium'], [1280, 720, 1, 'high'], [1280, 720, 2, 'high'], [1280, 720, 2, 'ultra']]) {
    const p = await open(browser, `${url}/1/?tier=${q}&backend=webgl`, { viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    say(w, h, dpr, q, (await look(p)).canvas, await p.evaluate(() => game.pipeline.renderer.getPixelRatio())); await p.context().close();
  }
});
await part('stale offline copy', async () => {
  for (const f of ['vite.config.ts', 'app.json']) cpSync(join(project, 'online', f), join(project, f));
  cpSync(join(project, 'online/offline.ts'), join(project, 'src/offline.ts'));
  const put = (title) => { writeFileSync(join(project, 'src/main.ts'), main(10).replace(/^import /m, "import './offline';\nimport ").replace("card('Night Round'", `card('${title}'`)); const r = run(project, 'npm', 'run', 'build'); say(r.code, r.out.slice(-700)); rmSync(join(work, 'site/stale'), { recursive: true, force: true }); cpSync(join(project, 'dist'), join(work, 'site/stale'), { recursive: true }); };
  put('Night Round');
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const visit = async (what) => { const p = await context.newPage(); p.setDefaultTimeout(300000); await p.goto(url + '/stale/?tier=phone&backend=webgl'); await p.waitForFunction(() => document.getElementById('title').textContent); await p.waitForFunction(() => document.documentElement.dataset.offline === 'ready'); await wait(p, 5000); say(what, await p.evaluate(() => [document.getElementById('title').textContent, document.querySelector('#card small').textContent, { ...document.documentElement.dataset }])); if (what === 'first') await snap(p, 'online', 80); return p; };
  let p = await visit('first'); await p.close();
  put('Second Round');
  p = await visit('second build, first visit'); await wait(p, 20000); say('later', await p.evaluate(() => [document.getElementById('title').textContent, document.querySelector('#card small').textContent]));
  await p.reload(); await p.waitForFunction(() => document.getElementById('title').textContent); say('after a reload', await p.evaluate(() => document.getElementById('title').textContent)); await context.close();
});
await part('two copies of three', async () => {
  const d = join(work, 'linked'); cpSync(project, d, { recursive: true, filter: (f) => !/node_modules|dist$/.test(f) });
  writeFileSync(join(d, 'vite.config.ts'), readFileSync('examples/first-game/project/vite.config.ts'));
  const pkg = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')); pkg.dependencies['fresnel-engine'] = 'file:' + process.cwd(); writeFileSync(join(d, 'package.json'), JSON.stringify(pkg));
  say(run(d, 'npm', 'install', '--no-audit', '--no-fund').out.slice(-500)); say(run(d, 'ls', '-la', 'node_modules').out);
  writeFileSync(join(d, 'src/main.ts'), main(3));
  say('tsc', run(d, 'npx', 'tsc').out.slice(0, 1500));
  const b = run(d, 'npx', 'vite', 'build', '--outDir=' + join(work, 'site/twice'), '--emptyOutDir'); say(b.code, b.out.slice(-800));
  let p = await open(browser, url + '/twice/?tier=phone&backend=webgl', {}, null); await wait(p, 20000); say('two', p.said.slice(0, 6), await look(p)); await snap(p, 'twice', 70); await p.context().close();
  writeFileSync(join(d, 'vite.config.ts'), readFileSync(join(d, 'vite.config.ts'), 'utf8').replace("  base:", "  resolve: { dedupe: ['three'] },\n  base:"));
  say(run(d, 'npx', 'vite', 'build', '--outDir=' + join(work, 'site/once'), '--emptyOutDir').out.slice(-500));
  p = await open(browser, url + '/once/?tier=phone&backend=webgl', {}, null); await wait(p, 20000); say('dedupe', p.said.slice(0, 6), await look(p)); await snap(p, 'once', 70);
});
await browser.close(); L.server.closeAllConnections(); L.server.close();
process.exit(0);
EOF_RUN
timeout 3000 node scripts/docs/_run.mjs
