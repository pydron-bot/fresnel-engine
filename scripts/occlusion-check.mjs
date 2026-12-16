#!/usr/bin/env node
/**
 * Occlusion culling check on a real GPU (6.16): Render Lab's forest from fixed spots with the orbit, wind and clock
 * frozen. Per spot: a screenshot with culling on and off and their pixel difference (culling must not change the
 * image), the culler's live counters, and a shot of Show → occlusion culling. Console / WebGPU errors fail it.
 *
 *   node scripts/occlusion-check.mjs [--port=4353] [--out=DIR] [--size=1280x720] [--preset=High]
 *   (headed Chromium: under Xvfb on a headless box; env VK_ICD=<vulkan ICD json>)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : 'true']; }));
const port = Number(args.port ?? 4353);
const out = args.out ?? 'occlusion-check-out';
const [W, H] = (args.size ?? '1280x720').split('x').map(Number);
mkdirSync(out, { recursive: true });
const SPOTS = {
  forest1: [[-170.8, 15.23, -155.6], [-6.66, 15.13, -38.26]],
  forest2: [[25.07, 7.81, -115.58], [-6.66, 7.71, -38.26]],
  forest3: [[-131.33, 2.28, -43.14], [-6.66, 2.18, -38.26]],
  meadow: [[-25, 2.8, -14], [-38, 2.4, -2]],
  overview: [[60, 40, 90], [0, 0, 0]],
};
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stopPreview = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch { await sleep(200); } }
const browser = await chromium.launch({
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--disable-features=Vaapi,VaapiVideoDecoder'],
});
const report = { spots: {}, errors: [] };
let failed = false;
try {
  const pg = await browser.newPage({ viewport: { width: W, height: H } });
  pg.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message.split('\n')[0]}`));
  pg.on('console', (m) => { const t = m.text(); if (/Failed to load resource/.test(t)) return; if (m.type() === 'error' || /validation|WebGPU.*error|WGSL/i.test(t)) report.errors.push(t.slice(0, 400)); });
  await pg.goto(`http://localhost:${port}/render-lab/index.html${args.preset ? `?preset=${args.preset}` : ''}`, { timeout: 120_000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300_000, polling: 500 });
  report.backend = await pg.evaluate(() => globalThis.td.backend);
  await pg.evaluate(() => {
    const td = globalThis.td;
    td.s.autoRotate = false; td.controls.autoRotate = false; td.apply('autoRotate');
    td.s.windAnim = false; td.apply('windAnim');
    td.s.timeFlow = false; td.apply('timeFlow');
    td.controls.enableDamping = false;
  });
  const set = (kv) => pg.evaluate((o) => { const td = globalThis.td; for (const [k, v] of Object.entries(o)) { td.s[k] = v; td.apply(k); } }, kv);
  let spot = null;
  const pin = () => pg.evaluate(([p, t]) => { const td = globalThis.td; td.camera.position.set(...p); td.controls.target.set(...t); td.controls.update(); }, spot);
  const shot = async (name) => { await pin(); await pg.waitForTimeout(2500); await pin(); return pg.screenshot({ path: `${out}/${name}.png`, clip: { x: 0, y: 40, width: Math.min(W, 900), height: H - 80 } }); };
  /**
   * GPU ms per frame, culling on vs off in alternating windows (the culler's `active` flag: no chain rebuild): render
   * passes from Render Lab's GpuTimer (smoothed; each window's first 0.6 s skipped) and compute passes resolved here.
   */
  const measureAB = (windows, sec) => pg.evaluate(async ([windows, sec]) => {
    const td = globalThis.td;
    const r = td.renderer;
    const pool = () => r.backend?.timestampQueryPool?.compute;
    const acc = { on: { render: [], comp: 0, frames: new Set(), fps: [] }, off: { render: [], comp: 0, frames: new Set(), fps: [] } };
    const seen = new Set();
    for (let w = 0; w < windows; w++) {
      const mode = w % 2 === 0 ? 'on' : 'off';
      td.occlusion.active = mode === 'on';
      try { await r.resolveTimestampsAsync('compute'); for (const [u] of pool()?.timestamps ?? []) seen.add(u); } catch {}
      await new Promise((res) => setTimeout(res, 600));
      const end = performance.now() + sec * 1000;
      while (performance.now() < end) {
        await new Promise((res) => setTimeout(res, 100));
        acc[mode].render.push(td.gpu.total);
        acc[mode].fps.push(globalThis.__fresnel.stats().fps);
        try {
          await r.resolveTimestampsAsync('compute');
          for (const [uid, v] of pool()?.timestamps ?? []) { if (!seen.has(uid)) { seen.add(uid); acc[mode].comp += v; acc[mode].frames.add(uid.slice(uid.lastIndexOf(':f'))); } }
        } catch {}
      }
    }
    td.occlusion.active = true;
    const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    const out = (m) => ({ renderMs: +avg(acc[m].render).toFixed(3), computeMs: acc[m].frames.size ? +(acc[m].comp / acc[m].frames.size).toFixed(3) : 0, fps: +avg(acc[m].fps).toFixed(1) });
    return { on: out('on'), off: out('off') };
  }, [windows, sec]);
  for (const [name, [pos, tgt]] of Object.entries(SPOTS)) {
    spot = [pos, tgt];
    await pin();
    await set({ occlusion: true, view: 'final' });
    await pg.waitForTimeout(5000);
    const on = await shot(`${name}-on`);
    const time = args['no-time'] ? null : await measureAB(Number(args.windows ?? 10), 1.5);
    await pg.waitForTimeout(2000); // fresh counters (read back every 30 frames)
    const stats = await pg.evaluate(() => ({ ...globalThis.td.occlusion.stats, active: globalThis.td.occlusion.active }));
    await set({ occlusion: false });
    await pg.waitForTimeout(5000);
    const off = await shot(`${name}-off`);
    await set({ occlusion: true, view: 'occlusion culling' });
    await pg.waitForTimeout(4000);
    await shot(`${name}-debug`);
    await set({ view: 'final' });
    const diff = await pg.evaluate(async ([a, b]) => {
      const load = (b64) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = `data:image/png;base64,${b64}`; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const px = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; };
      const pa = px(ia), pb = px(ib);
      let big = 0, sum = 0;
      const n = pa.length / 4;
      for (let i = 0; i < pa.length; i += 4) {
        const d = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2]));
        sum += d; if (d > 48) big++;
      }
      return { meanDiff: +(sum / n).toFixed(3), pixelsOver48: big, share: +(big / n * 100).toFixed(3) };
    }, [on.toString('base64'), off.toString('base64')]);
    report.spots[name] = { stats, time, diff };
    console.log(name, JSON.stringify(report.spots[name]));
  }
  // Motion: the same camera path twice (culling on, then off), a shot 2 frames after each jump: the frame where newly
  // visible trees must already be there (no one-frame holes).
  if (args['no-path'] !== 'true') {
    await set({ occlusion: true, view: 'final', boat: 'off' });
    await pg.waitForTimeout(4000);
    const path = [];
    const a = SPOTS.forest1, b = SPOTS.forest3, c = SPOTS.forest2;
    const lerp = (p, q, t) => p.map((v, k) => v + (q[k] - v) * t);
    for (let k = 0; k <= 6; k++) path.push([lerp(a[0], b[0], k / 6), lerp(a[1], b[1], k / 6)]);
    for (let k = 1; k <= 6; k++) path.push([lerp(b[0], c[0], k / 6), lerp(b[1], c[1], k / 6)]);
    const run = async (tag) => {
      const shots = [];
      for (let k = 0; k < path.length; k++) {
        await pg.evaluate(async ([p, t]) => {
          const td = globalThis.td; td.camera.position.set(...p); td.controls.target.set(...t); td.controls.update();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        }, path[k]);
        shots.push(await pg.screenshot({ path: `${out}/path-${tag}-${k}.png`, clip: { x: 0, y: 40, width: Math.min(W, 900), height: H - 80 } }));
      }
      return shots;
    };
    // Same start state for both runs: park at the first spot for a while.
    const park = async () => { await pg.evaluate(([p, t]) => { const td = globalThis.td; td.camera.position.set(...p); td.controls.target.set(...t); td.controls.update(); }, path[0]); await pg.waitForTimeout(3000); };
    await park();
    const onShots = await run('on');
    await set({ occlusion: false });
    await pg.waitForTimeout(4000);
    await park();
    const offShots = await run('off');
    report.path = [];
    for (let k = 0; k < path.length; k++) {
      const d = await pg.evaluate(async ([a, b]) => {
        const load = (b64) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = `data:image/png;base64,${b64}`; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const px = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; };
        const pa = px(ia), pb = px(ib);
        let big = 0;
        for (let i = 0; i < pa.length; i += 4) if (Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2])) > 48) big++;
        return +(big / (pa.length / 4) * 100).toFixed(3);
      }, [onShots[k].toString('base64'), offShots[k].toString('base64')]);
      report.path.push(d);
    }
    console.log('path diff % per step', JSON.stringify(report.path));
  }
} finally {
  await browser.close();
  stopPreview();
}
if (report.errors.length) { failed = true; console.log(`errors:\n  ${report.errors.slice(0, 12).join('\n  ')}`); }
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
process.exit(failed ? 1 : 0);
