set -e
npm run build > /tmp/build.log 2>&1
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
L.setup(); build('6', 6); build('10', 10);
const url = await L.serve(); const browser = await L.launchGpuBrowser('vulkan');
{
  const p = await open(browser, `${url}/10/?tier=phone`, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluate(hands);
  await p.evaluate(async () => { document.getElementById('go').click(); await advance(0.3); put(game.walker, 15, 75, 0); await advance(0.2); });
  const box = await p.locator('.fe-act-btn', { hasText: 'Car' }).boundingBox();
  await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await p.evaluate(async () => { await advance(0.3); if (!game.driving) throw Error('not driving'); const b = game.beacons[0].place; put(game.car, b.x + 13, b.z + 5, -1.6); game.rig.yaw = 1.6; game.rig.snap(); key('KeyW'); await advance(0.7); key('KeyW', false); await advance(0.6); });
  const s = await p.evaluate(() => drawn(8)); await snap(p, '10-play'); say('10-play', s.draws, s.triangles, p.said); await p.context().close();
}
{
  const p = await open(browser, `${url}/6/?tier=high`, { viewport: { width: 1280, height: 720 } });
  await p.evaluate(hands);
  await p.evaluate(async () => { const all = game.beacons; for (const { place } of all.slice(0, 5)) { put(game.walker, place.x + 6, place.z + 3, -1.5); await advance(0.2); } await advance(118); const { place } = all[5]; put(game.walker, place.x + 6, place.z + 3, -1.5); game.rig.snap(); await advance(6); });
  const s = await p.evaluate(() => drawn(8)); await snap(p, '6-won'); say('6-won', s.draws, s.triangles, p.said);
}
process.exit(0);
EOF_RUN
timeout 1500 node scripts/docs/_run.mjs
