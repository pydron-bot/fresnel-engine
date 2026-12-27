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
const { say, build, open, snap, hands } = L;
L.setup();
const V = {
  'l1-noon': [1, [['hour: 19.3', 'hour: 12']], () => advance(1)],
  'l1-ring': [2, [['85 + 16 * Math.sin(3 * angle)', '85 + 30 * Math.sin(5 * angle)']], () => advance(1)],
  'l1-winter': [2, [["season: 'autumn'", "season: 'winter'"]], () => advance(1)],
  'l1-spring': [2, [["season: 'autumn'", "season: 'spring'"]], () => advance(1)],
  'l1-birch': [2, [["['birch', 'maple', 'spruce', 'spruce']", "['birch', 'birch', 'birch', 'maple']"]], () => advance(1)],
  'l2-far': [3, [['chaseScale: 0.55', 'chaseScale: 1.2'], ['rig.pitch = 0.16', 'rig.pitch = 0.5']], async () => { key('KeyW'); await advance(1); }],
  'l2-capsule': [3, [['walker.attachSkinnedModel(model.scene, model.animations);', '']], async () => { key('KeyW'); await advance(1); }],
  'l3-green': [5, [['GOLD = 0xffa040', 'GOLD = 0x50ff90']], async () => { const b = game.beacons[0].place; put(game.walker, b.x + 6, b.z + 3, -1.8); game.rig.snap(); await advance(1.5); }],
  'l4-fast': [7, [["let driving = false;", 'car.maxSpeed = 30;\ncar.accel = 20;\nlet driving = false;']], async () => { put(game.walker, 15, 75, 0); await advance(0.2); key('KeyE'); await advance(0.2); key('KeyE', false); put(game.car, 14, 70, -1.4); game.rig.snap(); key('KeyW'); let top = 0; await advance(3, () => void (top = Math.max(top, game.car.speed))); console.error('top speed ' + top); }],
  'l6-jump': [10, [["  { id: 'run', label: 'Run', hold: true },", "  { id: 'run', label: 'Run', hold: true },\n  { id: 'jump', label: 'Jump', hold: true },"], ['  pressed.boost ||= holds.run;', '  pressed.boost ||= holds.run;\n  pressed.jump ||= holds.jump;']], async () => { document.getElementById('go').click(); await advance(0.3); const b = [...document.querySelectorAll('.fe-act-btn')].find((e) => /Jump/.test(e.textContent)); const y = game.walker.position.y; b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 5 })); let top = 0; await advance(0.5, () => void (top = Math.max(top, game.walker.position.y - y))); console.error('jumped ' + top); }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }],
};
for (const [name, [step, changes]] of Object.entries(V)) build(name, step, changes);
const url = await L.serve();
const browser = await L.launchGpuBrowser('vulkan');
for (const [name, [, , play, options]] of Object.entries(V)) {
  try {
    const page = await open(browser, `${url}/${name}/?tier=phone&backend=webgl`, options);
    await page.evaluate(hands); await page.evaluate(play);
    const s = await page.evaluate(() => drawn(5));
    await snap(page, name, 80);
    say(name, s.draws, s.triangles, page.said.join(' | '));
    await page.context().close();
  } catch (e) { say(name, 'FAILED', e.message); }
}
await browser.close(); L.server.closeAllConnections(); L.server.close();
EOF_RUN
timeout 3000 node scripts/docs/_run.mjs
