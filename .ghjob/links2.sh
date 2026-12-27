cat > scripts/zz-links.mjs <<'E'
import { spawn } from 'node:child_process';
import { launchGpuBrowser } from './headless-gpu.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('npx', ['vite', '--port', '5199', '--strictPort'], { stdio: 'ignore' });
await wait(8000);
const root = 'http://localhost:5199/';
const browser = await launchGpuBrowser('swiftshader');
let bad = 0;
for (const path of ['learn/index.html', 'first-game/index.html', 'storm-rescue/index.html']) {
  const page = await (await fetch(root + path)).text();
  console.log(path, /<title>(.*?)<\/title>/s.exec(page)?.[1]);
}
const names = 'characters/CharacterActor characters/mergeRigidParts core/AudioBus core/CollisionWorld core/EngineLoop core/GameCameraRig core/GamePipeline core/GpuBudgetGovernor core/InputManager core/QualityManager core/SeededRandom core/TerrainSystem core/TouchControls offline/installOffline offline/offlineText vehicles/VehicleActor vite/offlineApp webgpu/FOLIAGE_BUDGETS webgpu/FoliageField webgpu/FoliagePlant webgpu/GamePipeline webgpu/GameSky webgpu/buildWind'.split(' ');
for (const name of names) {
  const p = await browser.newPage();
  try {
    await p.goto(root + 'learn/index.html#' + name, { timeout: 90000 });
    const word = name.split('/')[1];
    await p.waitForFunction((w) => [...document.querySelectorAll('h1,h2,h3')].some((h) => h.textContent.includes(w)), word, { timeout: 30000 });
    console.log('API ok', name);
  } catch (e) { bad++; console.log('API BAD', name, e.message.slice(0, 120)); }
  await p.close();
}
for (let step = 1; step <= 10; step++) {
  const p = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  try {
    await p.goto(root + `first-game/index.html?step=${step}&tier=phone&backend=webgl`, { timeout: 90000 });
    await p.waitForFunction(() => globalThis.__fresnel?.stats().frames > 5, null, { timeout: 180000 });
    const stats = await p.evaluate(() => globalThis.__fresnel.stats());
    if (stats.step !== step || errors.length) bad++;
    console.log('step', step, JSON.stringify(stats), errors.join(' | '));
  } catch (e) { bad++; console.log('step BAD', step, e.message.slice(0, 120), errors.join(' | ')); }
  await p.close();
}
await browser.close();
server.kill();
console.log('bad', bad);
process.exit(bad ? 1 : 0);
E
npx vite --version
node scripts/zz-links.mjs
