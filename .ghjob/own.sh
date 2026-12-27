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
const { say, open, snap, run, project, work, join, writeFileSync, readFileSync } = L;
L.mkdirSync(work, { recursive: true });
L.setup();
const page = readFileSync('docs/start/get-the-engine.md', 'utf8');
const blocks = [...page.matchAll(/```(\S+)[^\n]*\n([\s\S]*?)```/g)].map(([, lang, text]) => ({ lang, text }));
const config = blocks.find((b) => b.text.includes('defineConfig')).text, main = blocks.find((b) => b.text.includes('BoxGeometry')).text;
const installs = blocks.find((b) => b.text.includes('./vendor/fresnel-engine.tgz')).text.trim().split('\n');
const url = await L.serve();
const browser = await L.launchGpuBrowser('vulkan');
for (const vite of ['6.4.6', 'latest']) {
  const name = 'own-' + vite.replaceAll('.', '-'), dir = join(work, name);
  say(run(work, 'npm', 'create', 'vite@latest', name, '--yes', '--', '--template', 'vanilla-ts', '--no-interactive').out.slice(-400));
  L.mkdirSync(join(dir, 'vendor')); L.cpSync(join(project, 'vendor/fresnel-engine.tgz'), join(dir, 'vendor/fresnel-engine.tgz'));
  for (const line of installs) { const r = run(dir, ...line.split(' ')); say(line, r.code, r.out.slice(-500)); }
  if (vite !== 'latest') say(run(dir, 'npm', 'install', '-D', 'vite@' + vite).out.slice(-300));
  say('vite', JSON.parse(readFileSync(join(dir, 'node_modules/vite/package.json'), 'utf8')).version, 'three', JSON.parse(readFileSync(join(dir, 'node_modules/three/package.json'), 'utf8')).version, 'ts', JSON.parse(readFileSync(join(dir, 'node_modules/typescript/package.json'), 'utf8')).version);
  writeFileSync(join(dir, 'src/main.ts'), main);
  const bare = run(dir, 'npm', 'run', 'build'); say('without vite.config.ts', bare.code, bare.out.slice(0, 900));
  writeFileSync(join(dir, 'vite.config.ts'), config);
  const b = run(dir, 'npm', 'run', 'build'); say('with it', b.code, b.out.slice(-900));
  L.cpSync(join(dir, 'dist'), join(work, 'site', name), { recursive: true });
  const p = await open(browser, `${url}/${name}/`, {}, () => document.querySelector('canvas')); await p.waitForTimeout(15000);
  say(p.said, await p.evaluate(() => ({ body: getComputedStyle(document.body).margin, scroll: [document.documentElement.scrollWidth, innerWidth, document.documentElement.scrollHeight, innerHeight] })));
  await snap(p, name, 80); await p.context().close();
}
await browser.close(); L.server.closeAllConnections(); L.server.close(); process.exit(0);
EOF_RUN
timeout 3000 node scripts/docs/_run.mjs
