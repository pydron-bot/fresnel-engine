cat > scripts/zz-game.mjs <<'EOF_GAME'
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { wideStorage } from './fire-volume-check.mjs';
const [tier = 'ultra', backend = 'webgpu', shots = '', size = '480x270', hour = '22'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
if (shots) mkdirSync(shots, { recursive: true });
const server = spawn('npx', ['vite', '--port', '4418', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore', detached: true });
const t0 = Date.now(); const log = console.log; console.log = (...a) => log(((Date.now() - t0) / 1000).toFixed(0), ...a);
const faults = [], errors = [], files = [];
const must = (ok, what) => { console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}`); if (!ok) faults.push(what); };
let browser;
try {
  const url = `http://127.0.0.1:4418/curbside-city/index.html?play=1&smoke&view=chase&tier=${tier}&seed=17&hour=${hour}&rain=0&pace=fixed&map=city&backend=${backend}`;
  for (let i = 0; i < 300; i++) { if (await fetch(url).then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await launchGpuBrowser('vulkan');
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (/FireVolume|validation|invalid|lost|destroyed/i.test(m.text())) errors.push(m.text().slice(0, 400)); });
  page.on('console', (m) => { if (m.text().startsWith('@')) console.log(m.text()); });
  page.on('request', (r) => { if (/fireVolume/.test(r.url())) files.push(r.url()); });
  if (backend === 'webgpu') await page.addInitScript(wideStorage);
  await page.addInitScript(() => {
    if (!globalThis.GPUDevice) return;
    const live = (globalThis.__live = { buffers: 0, bytes: 0, textures3d: 0 });
    for (const [make, kind] of [['createBuffer', 'buffers'], ['createTexture', 'textures3d']]) {
      const was = GPUDevice.prototype[make];
      GPUDevice.prototype[make] = function (d) {
        const o = was.call(this, d);
        if (kind === 'textures3d' && !(d.dimension === '3d' && d.usage & GPUTextureUsage.STORAGE_BINDING)) return o;
        const n = kind === 'buffers' ? d.size : 0;
        live[kind]++; live.bytes += n;
        const end = o.destroy; let gone = false;
        o.destroy = function () { if (!gone) { gone = true; live[kind]--; live.bytes -= n; } return end.call(o); };
        return o;
      };
    }
  });
  await page.goto(url, { timeout: 180_000 });
  await page.waitForFunction(() => window.curbsideDemo?.glbModelsLoaded, null, { timeout: 900_000 });
  console.log('models');
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  console.log('assets');
  await page.waitForFunction(() => window.__fresnel.stats().frames > 5, null, { timeout: 900_000 });
  console.log('loaded; volume files', files.length);
  if (tier !== 'ultra' || backend !== 'webgpu') {
    must(files.length === 0, `${tier} ${backend} loads none of the volume`);
  }
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.loop.stop(); d.playerHealth.invulnerable = true;
    const draw = d.pipeline.render.bind(d.pipeline);
    const T = (window.T = { t: performance.now() + 50, n: 0, every: 4, most: 0, lit: new Set() });
    d.pipeline.render = (dt, sun) => { if (T.n++ % T.every) return; draw(dt, sun); T.most = Math.max(T.most, window.__fresnel.stats().draws); };
    T.run = async (s) => { for (let i = Math.round(s * 15); i > 0; i--) { const a = performance.now(); d.loop.step((T.t += 1000 / 15)); console.log('@step', Math.round(performance.now() - a)); await new Promise((r) => setTimeout(r)); } };
    T.look = () => ({ made: globalThis.__made && { ...globalThis.__made }, live: globalThis.__live && { ...globalThis.__live }, vol: d.curbsideFx.volumeStats(), flips: d.curbsideFx.system.flipbooks.activeCount, fires: d.curbsideFx.system.fires.active, active: d.curbsideFx.system.active, inPlay: d.pipeline.perf.compiledInPlay ?? null, late: d.pipeline.perf.compileLog.slice(-4).map((c) => `${c.kind} ${c.label} ${c.async}`), governor: d.pipeline.governor.level });
    // A wreck of our own, ahead of the camera, by the game's own calls.
    const p = d.car.position; T.key = {}; T.key2 = {};
    T.at = [p.x + Math.sin(d.car.heading ?? 0) * 11, p.y, p.z + Math.cos(d.car.heading ?? 0) * 11];
    const frame = d.curbsideFx.endCarFires.bind(d.curbsideFx);
    T.burn = 0;
    d.curbsideFx.endCarFires = () => {
      const rates = { smoke: 20, smokeSize: 1, fire: 42, glow: 1, embers: 0 }, [x, y, z] = T.at;
      if (T.burn > 0) d.curbsideFx.carFire(T.key, x, y, z, rates, true, true, 1 / 60);
      if (T.burn > 1) d.curbsideFx.carFire(T.key2, x + 4, y, z, rates, true, true, 1 / 60);
      frame();
    };
  });
  const step = async (name, s, before) => {
    if (before) await page.evaluate(before);
    await page.evaluate((x) => window.T.run(x), s);
    const l = await page.evaluate(() => window.T.look());
    console.log(name, JSON.stringify(l));
    if (shots) { await page.evaluate(() => { window.T.every = 1; }); await page.evaluate(() => window.T.run(0.07)); await page.screenshot({ path: `${shots}/${tier}-${name}.png`, timeout: 120_000 }); await page.evaluate(() => { window.T.every = 4; }); }
    return l;
  };
  const a = await step('before', 0.4);
  const vol = tier === 'ultra' && backend === 'webgpu';
  must(!!a.vol === vol, `the volume is ${vol ? '' : 'not '}there`);
  if (vol) {
    const far = await step('far', 1.5, () => { const T = window.T, p = window.curbsideDemo.car.position; T.near = T.at; T.at = [p.x + 80, p.y, p.z]; T.burn = 1; });
    must(far.vol.activeVoxels === 0 && far.vol.sliceBytes === 0 && far.vol.volumetricFires === 0 && far.flips >= 1, 'a car 80 m away burns as sprites and takes nothing');
    const mid = await step('mid', 1.5, () => { const T = window.T, p = window.curbsideDemo.car.position; T.at = [p.x + 24, p.y, p.z]; });
    must(mid.vol.volumetricFires === 1 && mid.vol.activeVoxels > 0 && mid.vol.voxelSize > 0.13, 'closer it is a volume of larger voxels');
    const near = await step('near', 3, () => { window.T.at = window.T.near; });
    must(near.vol.volumetricFires === 1 && near.vol.voxelSize < 0.13, 'and beside the car one of fine voxels');
    await step('stop', 0.1, () => { window.T.burn = 0; });
  }
  const b = await step('blast', 1.5, () => { const T = window.T, d = window.curbsideDemo; d.curbsideFx.carExplosion(...T.at, 0xff3300, 0); });
  if (vol) must(b.vol.activeVoxels > 0 && b.active, 'the blast burns voxels');
  const c = await step('burn', 0.6, () => { window.T.burn = 2; });
  if (vol) must(c.vol.volumetricFires === 1 && c.flips >= 1, 'one car is the volume, the other burns as sprites');
  else must(c.flips >= 2, 'both cars burn as sprites');
  if (vol) must(c.made.pipelines === a.made.pipelines && c.made.compute === a.made.compute, `nothing compiled in play: ${c.made.pipelines - a.made.pipelines} render, ${c.made.compute - a.made.compute} compute`);
  if (vol) {
    const g = await step('strained', 3, () => { const d = window.curbsideDemo, fx = d.curbsideFx, was = fx.ease.bind(fx); fx.ease = (_s, dt) => was(true, dt); });
    must(g.vol.volumetricFires === 0 && g.flips >= 2, 'a slow card gets sprites');
    const z = await page.evaluate(() => { const d = window.curbsideDemo; const l = window.T.look().live; d.curbsideFx.system.extras.filter((e) => e.drawCalls === 1 && !e.active).length; d.curbsideFx.volume.dispose(); return [l, window.T.look().live]; });
    console.log('freed', JSON.stringify(z));
    must(z[1].textures3d === 0 && z[1].buffers < z[0].buffers, 'its textures and buffers are destroyed');
    await page.evaluate(() => { window.curbsideDemo.curbsideFx.volume = null; });
    await step('after', 0.4);
  }
  console.log('most draws', await page.evaluate(() => window.T.most));
  must(errors.length === 0, `no errors ${errors.slice(0, 6).join(' | ')}`);
} catch (e) { must(false, `${e?.stack ?? e} ${errors.slice(0, 6).join(' | ')}`); }
finally { await browser?.close(); try { process.kill(-server.pid); } catch {} }
process.exit(faults.length ? 1 : 0);

EOF_GAME
timeout 1500 node scripts/zz-game.mjs high webgl '' 240x135 13; A=$?
timeout 1500 node scripts/zz-game.mjs high webgpu '' 240x135 13 && exit $A
