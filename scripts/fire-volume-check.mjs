#!/usr/bin/env node
/**
 * Does the volumetric fire burn? The GPU half of `tests/fireVolumeLayer.test.ts`: the solver and its shaders run in
 * headless Chromium on SwiftShader, on the feature page.
 *
 *   node scripts/fire-volume-check.mjs [--size=480x270] [--shots=dir] [--only=burn,blast,smoke,out,far,mid,close,end]
 *
 * SwiftShader has no `texture-formats-tier1` (storage textures with 16-bit floats), so the page is given 32-bit ones in
 * their place, and an explosion is evenly hot: its noise, eight times inlined, is more than SwiftShader's compiler can
 * hold. The shaders are the same otherwise. It says nothing of speed.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const [width, height] = (args.size ?? '480x270').split('x').map(Number);
const port = Number(args.port ?? 4417);
if (args.shots) mkdirSync(args.shots, { recursive: true });

/** In the page, before anything else. */
export function wideStorage() {
  const wide = { r16float: 'r32float', rg16float: 'rg32float' };
  const even = (code) => code.replace(/(fn burstVariation\([^{]*\{)[^]*?\n\}/, '$1\n  return vec2f(1);\n}');
  const count = (globalThis.__made = { modules: 0, pipelines: 0, sync: 0, compute: 0 });
  const patch = (proto, name, make) => { const was = proto[name]; proto[name] = make(was); };
  patch(GPUSupportedFeatures.prototype, 'has', (was) => function (f) { return was.call(this, f === 'texture-formats-tier1' ? 'float32-filterable' : f); });
  patch(GPUAdapter.prototype, 'requestDevice', (was) => function (d = {}) {
    const wanted = new Set([...(d.requiredFeatures ?? []), 'float32-filterable']);
    wanted.delete('texture-formats-tier1');
    return was.call(this, { ...d, requiredFeatures: [...wanted] });
  });
  const P = GPUDevice.prototype;
  patch(P, 'createTexture', (was) => function (d) {
    if (!wide[d.format] || !(d.usage & GPUTextureUsage.STORAGE_BINDING)) return was.call(this, d);
    const t = was.call(this, { ...d, format: wide[d.format] });
    Object.defineProperty(t, 'format', { value: d.format });
    return t;
  });
  patch(P, 'createShaderModule', (was) => function (d) {
    count.modules++;
    return was.call(this, { ...d, code: even(d.code).replace(/(texture_storage_3d<)(rg?16float)/g, (_, a, f) => a + wide[f]) });
  });
  patch(P, 'createBindGroupLayout', (was) => function (d) {
    return was.call(this, { ...d, entries: [...d.entries].map((e) => (wide[e.storageTexture?.format] ? { ...e, storageTexture: { ...e.storageTexture, format: wide[e.storageTexture.format] } } : e)) });
  });
  patch(P, 'createRenderPipeline', (was) => function (d) { count.pipelines++; count.sync++; return was.call(this, d); });
  patch(P, 'createRenderPipelineAsync', (was) => function (d) { count.pipelines++; return was.call(this, d); });
  patch(P, 'createComputePipeline', (was) => function (d) { count.compute++; count.sync++; return was.call(this, d); });
  patch(P, 'createComputePipelineAsync', (was) => function (d) { count.compute++; return was.call(this, d); });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore', detached: true });
  const stop = () => { try { process.kill(-server.pid); } catch { /* It is gone. */ } };
  const faults = [];
  const must = (ok, what) => { console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}`); if (!ok) faults.push(what); };
  let browser;
  try {
    const url = `http://127.0.0.1:${port}/features/fire-volume/index.html?tier=ultra&hour=22&auto=none`;
    let up = false;
    for (let i = 0; i < 300 && !up; i++) up = await fetch(url).then((r) => r.ok, () => false) || (await sleep(200), false);
    if (!up) throw new Error('the page is not served');
    browser = await launchGpuBrowser('vulkan');
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (!m.location().url.endsWith('/favicon.ico') && (m.type() === 'error' || /FireVolume|validation|invalid/i.test(m.text()))) errors.push(`${m.text()} ${m.location().url}`); });
    await page.addInitScript(wideStorage);
    await page.goto(url, { timeout: 120_000 });
    await page.waitForFunction(() => globalThis.fireLab?.frames > 3, null, { timeout: 420_000, polling: 250 });
    const shot = (name) => (args.shots ? page.screenshot({ path: join(args.shots, `${name}.png`), timeout: 180_000 }) : null);
    const look = () => page.evaluate(() => ({ ...globalThis.fireLab.look(), made: { ...globalThis.__made } }));
    const before = await look();
    console.log('before', JSON.stringify(before));
    must(before.volume, 'the solver was made on this device');
    if (!before.volume) throw new Error(errors.slice(0, 6).join(' | ').slice(0, 1500));
    must(!before.drawn, 'the late pass is off while nothing burns');
    await shot('0-idle');
    let last = before;
    for (const [name, seconds] of [['burn', 2], ['blast', 0.6], ['smoke', 2], ['out', 12], ['far', 1.5], ['mid', 3], ['close', 7], ['end', 22]]) {
      if (args.only && !args.only.split(',').includes(name)) continue;
      await page.evaluate((n) => globalThis.fireLab.play(n), name);
      const from = await page.evaluate(() => globalThis.fireLab.time);
      await page.waitForFunction((t) => globalThis.fireLab.time >= t, from + seconds, { timeout: name === 'end' ? 1_500_000 : 420_000, polling: 100 });
      last = await look();
      console.log(name, JSON.stringify(last));
      await shot(name);
      if (name === 'out') {
        must(!last.drawn && last.voxels === 0, 'it goes out, and the late pass with it');
        must(last.slices === 0, 'the screen-sized memory is given back');
      } else if (name === 'far') {
        must(last.drawn && last.voxels === 0 && last.slices === 0, 'a fire 80 m away burns, and takes no voxels and no screen-sized memory');
      } else if (name === 'end') {
        must(!last.drawn && last.slices === 0 && last.memory < before.memory * 1.1, `the memory is back where it was, of itself (${before.memory} -> ${last.memory})`);
      } else if (name === 'mid') {
        must(last.burning === 1 && last.voxels > 0 && last.voxelSize > 0.15, `35 m away it burns in large voxels (${last.voxelSize.toFixed(2)} m)`);
      } else if (name === 'close') {
        must(last.burning === 1 && last.voxels > 0 && last.voxelSize < 0.13, `and close by in fine ones again (${last.voxelSize.toFixed(2)} m)`);
      } else must(last.drawn && last.voxels > 0, `${name}: voxels burn, and the late pass draws them`);
    }
    const made = last.made.pipelines + last.made.compute - before.made.pipelines - before.made.compute;
    must(made === 0, `no pipeline is compiled in play (${made})`);
    must(errors.length === 0, `no errors${errors.length ? `: ${errors.slice(0, 6).join(' | ').slice(0, 1500)}` : ''}`);
  } catch (e) {
    must(false, String(e?.stack ?? e));
  } finally {
    await browser?.close();
    stop();
  }
  process.exit(faults.length ? 1 : 0);
}
