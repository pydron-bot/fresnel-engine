#!/usr/bin/env node
/**
 * Occlusion culling check on any box (7.1): Render Lab on SwiftShader WebGPU, orbit / wind / clock frozen, the camera
 * pinned at fixed spots. Per spot: the culler's counters, and a screenshot with culling on and one with it off (the
 * culler's `active` flag: same chain), compared pixel by pixel. Waits are counted in frames (SwiftShader draws a frame
 * every few seconds). WebGPU errors are listed. GPU times need a real GPU: `scripts/occlusion-check.mjs`.
 *
 *   npm run build:demo && node scripts/occlusion-headless-check.mjs [preset=Medium] [spots=forest3,meadow]
 *   SPLIT=1 …   force one pool per batch (a device without indirect-first-instance)
 *   OUT=dir …   where the shots and report.json go (default occlusion-headless-out/)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
const OUT = process.env.OUT ?? 'occlusion-headless-out';
mkdirSync(OUT, { recursive: true });
const port = Number(process.env.PORT ?? 4392);
const preset = process.argv[2] ?? 'Medium';
const spots = (process.argv[3] ?? 'forest3,meadow').split(',');
const SPOTS = {
  forest1: [[-170.8, 15.23, -155.6], [-6.66, 15.13, -38.26]],
  forest2: [[25.07, 7.81, -115.58], [-6.66, 7.71, -38.26]],
  forest3: [[-131.33, 2.28, -43.14], [-6.66, 2.18, -38.26]],
  meadow: [[-25, 2.8, -14], [-38, 2.4, -2]],
  hill: [[-60, 3, 60], [200, 10, 300]],
  overview: [[60, 40, 90], [0, 0, 0]],
};
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch { await sleep(200); } }
const b = await launchGpuBrowser('vulkan');
const errors = [];
const report = {};
try {
  const pg = await b.newPage({ viewport: { width: 640, height: 360 } });
  pg.on('pageerror', (e) => errors.push(`pageerror: ${e.message.split('\n')[0]}`));
  pg.on('console', (m) => { const t = m.text(); if (/Failed to load resource/.test(t)) return; if (m.type() === 'error' || /validation|WebGPU.*error|WGSL/i.test(t)) errors.push(t.slice(0, 600)); });
  await pg.goto(`http://localhost:${port}/render-lab/index.html?preset=${preset}`, { timeout: 120_000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 10, null, { timeout: 500_000, polling: 1000 });
  await pg.evaluate(() => {
    const td = globalThis.td;
    td.s.autoRotate = false; td.controls.autoRotate = false; td.apply('autoRotate');
    td.s.windAnim = false; td.apply('windAnim');
    td.s.timeFlow = false; td.apply('timeFlow');
    td.controls.enableDamping = false;
    for (const k of ['boat']) { if (k in td.s) { td.s[k] = 'off'; td.apply(k); } }
  });
  if (process.env.SPLIT) await pg.evaluate(() => { const o = globalThis.td.occlusion; Object.defineProperty(o, 'merged', { get: () => false }); o.dirty = true; });
  const frames = () => pg.evaluate(() => globalThis.__fresnel.stats().frames);
  const waitFrames = async (n) => { const f0 = await frames(); await pg.waitForFunction((t) => globalThis.__fresnel.stats().frames >= t, f0 + n, { timeout: 900_000, polling: 500 }); };
  for (const name of spots) {
    const [p, t] = SPOTS[name];
    await pg.evaluate(([p, t]) => { const td = globalThis.td; td.camera.position.set(...p); td.controls.target.set(...t); td.controls.update(); td.occlusion.active = true; }, [p, t]);
    await waitFrames(34); // ≥ one counter read-back (every 30 culled frames) after the jump, TAA settled
    const stats = await pg.evaluate(() => ({ ...globalThis.td.occlusion.stats }));
    const on = await pg.screenshot({ path: `${OUT}/${name}-on.png` });
    await pg.evaluate(() => { globalThis.td.occlusion.active = false; });
    await waitFrames(12);
    const off = await pg.screenshot({ path: `${OUT}/${name}-off.png` });
    await pg.evaluate(() => { globalThis.td.occlusion.active = true; });
    const diff = await pg.evaluate(async ([a, b]) => {
      const load = (b64) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = `data:image/png;base64,${b64}`; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const px = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 40, im.width, im.height - 80).data; };
      const pa = px(ia), pb = px(ib);
      let big = 0, sum = 0;
      for (let i = 0; i < pa.length; i += 4) { const d = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2])); sum += d; if (d > 48) big++; }
      return { meanDiff: +(sum / (pa.length / 4)).toFixed(3), sharePixelsOver48: +(big / (pa.length / 4) * 100).toFixed(3) };
    }, [on.toString('base64'), off.toString('base64')]);
    report[name] = { stats, diff };
    console.log(name, JSON.stringify(report[name]));
  }
} finally {
  console.log('errors', errors.length, JSON.stringify(errors.slice(0, 6), null, 1));
  process.exitCode = errors.length ? 1 : 0;
  writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, errors }, null, 1));
  await b.close();
  try { process.kill(-preview.pid); } catch {}
}
